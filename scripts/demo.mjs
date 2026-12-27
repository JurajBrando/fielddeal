#!/usr/bin/env node
/**
 * Fills a new FieldDeal instance with a demo: a fence and gate maker, with made-up customers and
 * placeholder prices. Only for an instance that has no business yet.
 *
 *   APP_URL=http://localhost:8080 JWT_SECRET=<from .env.instance> node scripts/demo.mjs
 */
import { createHmac, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const APP = process.env.APP_URL ?? "http://localhost:8080";
const SECRET = process.env.JWT_SECRET;
if (!SECRET) throw new Error("Set JWT_SECRET, from .env.instance.");
const EMAIL = "demo@example.com";
const PASSWORD = process.env.DEMO_PASSWORD ?? randomBytes(9).toString("base64url");

const b64 = (d) => Buffer.from(JSON.stringify(d)).toString("base64url");
const key = (role) => {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role, iss: "supabase", iat: 1_760_000_000, exp: 2_075_000_000 })}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
};
const admin = createClient(APP, key("service_role"), { auth: { persistSession: false } });
const db = createClient(APP, key("anon"), { auth: { persistSession: false } });
const must = async (p, what) => {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};
const O = { defaultToNull: false };

const user = async (email, name) => (await must(admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: name } }), email)).user.id;
const any = await must(admin.from("companies").select("id").limit(1), "companies");
if (any.length) throw new Error("This instance already has a business, so nothing was added.");
await user(EMAIL, "Ukážka Majiteľ");
const montaz = [await user("montaz1@example.com", "Montér Jeden"), await user("montaz2@example.com", "Montér Dva")];
const signed = await must(db.auth.signInWithPassword({ email: EMAIL, password: PASSWORD }), "sign in");
const { termsVersion } = await (await fetch(`${APP}/api/config`)).json();
const res = await fetch(`${APP}/api/companies`, {
  method: "POST",
  headers: { Authorization: `Bearer ${signed.session.access_token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ name: "FieldDeal", trade_preset: "general", timezone: "Europe/Bratislava", country: "SK", currency: "EUR", terms_version: termsVersion }),
});
if (!res.ok) throw new Error(`Setting up: ${res.status} ${await res.text()}`);
const { id: company } = await res.json();
const c = (row) => ({ company_id: company, ...row });

await must(db.from("companies").update({ phone: "0900 000 000", email: "info@example.com", address: { line1: "Ukážková 1", city: "Žilina", postal_code: "010 01" } }).eq("id", company), "company");
await must(db.rpc("merge_company_settings", { p_company: company, p_settings: { default_tax_rate: 0.23, tax_name: "DPH", branding: { color: "#0d5c4b" }, payment_terms_days: 14, working_hours: { start: "07:00", end: "16:00" } } }), "settings");
await must(db.from("memberships").insert(montaz.map((user_id, i) => c({ user_id, role: i ? "field_crew" : "crew_lead", labor_rate: 15 }))), "team");
const [crew] = await must(db.from("crews").insert([c({ name: "Montáž", color: "#c9852a", lead_user_id: montaz[0] })], O).select("id"), "crew");
await must(db.from("crew_members").insert(montaz.map((user_id) => c({ crew_id: crew.id, user_id }))), "crew members");

// --- Products: at placeholder prices ----------------------------------------------
await must(db.from("services").update({ active: false }).eq("company_id", company), "starter services");
const P = "Ukážková cena";
const products = [
  ["Lamelový plot, výplň do murovaných stĺpov", "m²", 119, "Ploty"], ["Lamelový plot s hliníkovými stĺpmi", "m²", 149, "Ploty"], ["Príplatok za dekor dreva", "m²", 22, "Ploty"],
  ["Samonosná posuvná brána 4 m", "ks", 2450, "Brány"], ["Posuvná brána na koľajnici 4 m", "ks", 2090, "Brány"], ["Krídlová brána 3,5 m", "ks", 1790, "Brány"],
  ["Bránička, zváraný rám", "ks", 640, "Bráničky"], ["Zábradlie na balkón alebo terasu", "m", 185, "Zábradlia"],
  ["Pohon brány Nice", "ks", 690, "Pohony"], ["Videovrátnik", "ks", 420, "Pohony"], ["Montáž", "deň", 380, "Práca"], ["Doprava", "km", 0.8, "Práca"],
];
const services = await must(db.from("services").insert(products.map(([name, unit, unit_price, category], sort) => c({ name, unit, unit_price, category, sort, description: P })), O).select("id, name, unit, unit_price"), "products");
const line = (start, quantity, extra = {}) => {
  const s = services.find((x) => x.name.startsWith(start));
  if (!s) throw new Error(`No product ${start}`);
  return { service_id: s.id, name: s.name, unit: s.unit, unit_price: s.unit_price, quantity, ...extra };
};

// --- Made-up customers --------------------------------------------------------------------------
const people = [
  ["Rodina Vzorová", "active", "Google", "Vzorová 12", "Námestovo", "029 01", 49.4076, 19.4836], ["Ján Príklad", "active", "Referral", "Ukážková 5", "Trstená", "028 01", 49.3611, 19.6106],
  ["Mária Skúšobná", "active", "Website form", "Skúšobná 8", "Dolný Kubín", "026 01", 49.2098, 19.3034], ["Stavby Demo s.r.o.", "active", "Referral", "Priemyselná 1", "Ružomberok", "034 01", 49.0748, 19.3075],
  ["Peter Testovací", "lead", "Website form", "Nová 3", "Tvrdošín", "027 44", 49.3364, 19.5558], ["Zuzana Nová", "lead", "Phone", "Lipová 21", "Liptovský Mikuláš", "031 01", 49.0811, 19.6181],
];
const clients = await must(db.from("clients").insert(people.map(([display_name, status, lead_source], i) => c({ display_name, status, lead_source, email: `zakaznik${i + 1}@example.com`, tags: [i === 3 ? "Firma" : "Domácnosť"] })), O).select("id, display_name"), "clients");
const id = Object.fromEntries(clients.map((x) => [x.display_name, x.id]));
const places = await must(db.from("properties").insert(people.map(([n, , , line1, city, postal_code, lat, lng]) => c({ client_id: id[n], line1, city, postal_code, lat, lng })), O).select("id, client_id"), "places");
const at_ = Object.fromEntries(places.map((p) => [p.client_id, p.id]));
const who = (n) => ({ client_id: id[n], property_id: at_[id[n]] });

const DAY = 86_400_000;
const ago = (n) => new Date(Date.now() - n * DAY).toISOString();
const date = (n) => new Date(Date.now() + n * DAY).toLocaleDateString("en-CA", { timeZone: "Europe/Bratislava" });
/** The nth working day from today, today included when it's one. */
const work = (n) => {
  let d = 0;
  const weekend = () => [0, 6].includes(new Date(`${date(d)}T12:00:00Z`).getUTCDay());
  while (weekend()) d++;
  for (let left = n; left > 0; ) {
    d++;
    if (!weekend()) left--;
  }
  return d;
};
const at = (n, time) => {
  const day = date(n);
  const summer = new Date(`${day}T12:00:00Z`).toLocaleString("en-GB", { timeZone: "Europe/Bratislava", hour: "2-digit" }) === "14";
  return new Date(`${day}T${time}:00${summer ? "+02:00" : "+01:00"}`).toISOString();
};

await must(db.from("requests").insert([
  c({ ...who("Peter Testovací"), source: "web_form", title: "Plot a posuvná brána", details: "Plot 25 m do murovaných stĺpov, posuvná brána 4 m, antracit." }),
  c({ ...who("Zuzana Nová"), source: "phone", title: "Zábradlie na terasu", details: "Terasa 9 m, dekor dreva. Chce zameranie." }),
], O), "requests");

async function quote(name, title, status, lines, extra = {}) {
  const approved = status === "approved";
  const q = await must(db.from("quotes").insert(c({ ...who(name), title, status: approved ? "sent" : status, tax_rate: 0.23, ...(status === "draft" ? {} : { sent_at: ago(12) }) })).select("id").single(), title);
  await must(db.from("quote_line_items").insert(lines.map((l, sort) => c({ ...l, quote_id: q.id, sort })), O), title);
  if (approved) await must(db.from("quotes").update({ status, ...extra }).eq("id", q.id), title);
  return q.id;
}
await quote("Mária Skúšobná", "Krídlová brána a bránička, dekor dreva", "sent", [line("Krídlová", 1), line("Bránička", 1), line("Pohon", 1, { optional: true, selected: false, description: "Dá sa doplniť aj neskôr" }), line("Montáž", 1), line("Doprava", 84)]);
await quote("Zuzana Nová", "Zábradlie na terasu, 9 m", "draft", [line("Zábradlie", 9), line("Montáž", 1)]);
const won = await quote("Rodina Vzorová", "Plot, samonosná brána a bránička v antracite", "approved", [line("Lamelový plot, výplň", 38), line("Samonosná", 1), line("Bránička", 1), line("Pohon", 1), line("Videovrátnik", 1), line("Montáž", 2), line("Doprava", 60)], { approved_at: ago(5) });
const job = await must(db.rpc("convert_quote_to_job", { p_quote: won }), "job");
await must(db.from("jobs").update({ default_crew_id: crew.id }).eq("id", job), "job crew");

const direct = async (name, title, status, lines) => {
  const j = await must(db.from("jobs").insert(c({ ...who(name), title, status, default_crew_id: crew.id })).select("id").single(), title);
  await must(db.from("job_line_items").insert(lines.map((l) => c({ job_id: j.id, ...l })), O), title);
  return j.id;
};
const railing = await direct("Ján Príklad", "Zábradlie na balkón, 7 m", "requires_invoicing", [line("Zábradlie", 7), line("Montáž", 1)]);
const site = await direct("Stavby Demo s.r.o.", "Oplotenie bytového domu", "active", [line("Lamelový plot s", 96), line("Posuvná brána na", 1), line("Montáž", 4)]);

const visits = await must(db.from("visits").insert([
  c({ job_id: job, property_id: at_[id["Rodina Vzorová"]], title: "Zameranie a kontrola základov", starts_at: at(work(0), "08:00"), ends_at: at(work(0), "09:30"), crew_id: crew.id }),
  c({ job_id: site, property_id: at_[id["Stavby Demo s.r.o."]], title: "Montáž stĺpov, východná strana", starts_at: at(work(0), "11:00"), ends_at: at(work(0), "15:30"), crew_id: crew.id }),
  c({ job_id: site, property_id: at_[id["Stavby Demo s.r.o."]], title: "Montáž lamelových polí", starts_at: at(work(1), "07:30"), ends_at: at(work(1), "15:30"), crew_id: crew.id }),
  c({ kind: "assessment", property_id: at_[id["Peter Testovací"]], title: "Zameranie: plot a brána", starts_at: at(work(2), "09:00"), ends_at: at(work(2), "10:00"), crew_id: crew.id }),
  c({ job_id: job, property_id: at_[id["Rodina Vzorová"]], title: "Montáž brány a pohonu", starts_at: at(work(3), "07:30"), ends_at: at(work(3), "14:00"), crew_id: crew.id }),
  c({ job_id: railing, property_id: at_[id["Ján Príklad"]], title: "Montáž zábradlia", starts_at: at(-6, "08:00"), ends_at: at(-6, "14:00"), crew_id: crew.id, status: "completed" }),
], O).select("id"), "visits");
for (const v of visits) await must(admin.rpc("call_off_visit_notice", { p_visit: v.id }), "no message to made-up customers");

const paid = await must(db.rpc("create_invoice_for_job", { p_job: railing }), "invoice");
await must(db.from("invoices").update({ status: "sent", issued_on: date(-5), due_on: date(9) }).eq("id", paid), "send invoice");
await must(db.from("payments").insert(c({ invoice_id: paid, client_id: id["Ján Príklad"], amount: 1000, method: "other", notes: "Bankový prevod, záloha" })), "payment");
const part = await must(db.rpc("create_invoice_for_job", { p_job: site, p_kind: "progress", p_amount: 6000 }), "progress invoice");
await must(db.from("invoices").update({ status: "sent", issued_on: date(-24), due_on: date(-10) }).eq("id", part), "overdue invoice");
await must(admin.from("automation_runs").update({ status: "cancelled", finished_at: new Date().toISOString(), error: "Demo data" }).eq("company_id", company).eq("status", "pending"), "automations");

console.log(`Demo ready at ${APP}\n  ${EMAIL}\n  ${PASSWORD}`);
