/**
 * The ERP beside this app (whitelabel/erp.mjs makes its branded version: Odoo Community with the add-on in whitelabel/erp/addons/suite), when the server is told
 * where it is: the switch at the top of the screen goes to it. With SUITE_SECRET, the same in both
 * servers, an owner or admin arrives signed in, by a ticket the ERP takes once within a minute
 * (models/suite_ticket.py there). Everyone else signs in there with their own password.
 */
import { createHmac, randomBytes } from "node:crypto";
import { businessCountry } from "@crewtavo/core/countries";
import { clientTaxIds } from "@crewtavo/core/legal";
import { discountSplit } from "@crewtavo/core/money";
import type { Env } from "../env";
import { must } from "../lib/http";
import type { Db } from "../lib/supabase";

/** The ERP's address for a business. It holds one business's books, so on a server with several only the one named in ERP_COMPANY_ID has it. */
export const erpUrl = (env: Env, companyId: string) => besideUrl(env, env.ERP_URL, companyId);

/** The B2B tools' address for a business, on the same terms: they hold one business's leads and mailboxes. */
export const b2bUrl = (env: Env, companyId: string) => ((env.SUITE_SECRET?.length ?? 0) >= 32 ? besideUrl(env, env.B2B_URL, companyId) : null);

function besideUrl(env: Env, address: string | undefined, companyId: string): string | null {
  if (!address || (env.CREWTAVO_SINGLE_COMPANY !== "1" && env.ERP_COMPANY_ID !== companyId)) return null;
  try {
    const url = new URL(address);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href.replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
}

export function erpTicket(secret: string, who: { email: string; name: string; role: string }, now = Date.now(), aud: "erp" | "b2b" = "erp"): string {
  const body = Buffer.from(JSON.stringify({ aud, ...who, exp: Math.floor(now / 1000) + 60, jti: randomBytes(16).toString("hex") })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

/** Where the switch sends this person. */
export function erpEntry(env: Env, companyId: string, who: { email?: string | null; name: string; role: string }): string | null {
  const base = erpUrl(env, companyId);
  if (!base) return null;
  const signedIn = (who.role === "owner" || who.role === "admin") && who.email && (env.SUITE_SECRET?.length ?? 0) >= 32;
  return signedIn ? `${base}/suite/sign-in?ticket=${erpTicket(env.SUITE_SECRET!, { email: who.email!, name: who.name, role: who.role })}` : `${base}/web`;
}

/** Where the switch sends an owner or admin for the B2B tools; there's no other way in there. */
export function b2bEntry(env: Env, companyId: string, who: { email?: string | null; name: string; role: string }): string | null {
  const base = b2bUrl(env, companyId);
  if (!base || !who.email || (who.role !== "owner" && who.role !== "admin")) return null;
  return `${base}/api/auth/suite/sign-in?ticket=${erpTicket(env.SUITE_SECRET!, { email: who.email, name: who.name, role: who.role }, Date.now(), "b2b")}`;
}

const PAGE = 200;

/** An invoice as the ERP takes it. The discount comes apart into what it takes off taxed and untaxed work, so the VAT stays the same. */
function erpInvoice(i: {
  id: string; number: number | null; client_id: string; status: string; issued_on: string; due_on: string | null; supplied_on: string | null; reverse_charge: boolean; subject: string | null;
  tax_rate: number; discount_amount: number; total: number; lines: { name: string; quantity: number; unit_price: number; taxable: boolean; sort: number }[];
}) {
  const off = discountSplit(i.discount_amount, i.lines);
  return {
    id: i.id, number: i.number, client_id: i.client_id, void: i.status === "void", issued_on: i.issued_on, due_on: i.due_on, supplied_on: i.supplied_on, reverse_charge: i.reverse_charge, subject: i.subject,
    tax_rate: Number(i.tax_rate), total: Number(i.total), discount_taxed: off.taxed, discount_untaxed: off.untaxed,
    lines: [...i.lines].sort((a, b) => a.sort - b.sort).map((l) => ({ name: l.name, quantity: Number(l.quantity), unit_price: Number(l.unit_price), taxable: l.taxable })),
  };
}

/** One signed request to the ERP. False when it didn't take it. */
async function give(env: Env, base: string, what: "clients" | "invoices", items: unknown[]): Promise<boolean> {
  const body = JSON.stringify({ [what]: items });
  const time = String(Math.floor(Date.now() / 1000));
  const sent = await fetch(`${base}/suite/${what}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Suite-Time": time, "X-Suite-Signature": createHmac("sha256", env.SUITE_SECRET!).update(`${time}.${body}`).digest("hex") },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  return Boolean(sent?.ok);
}

/**
 * Sends the business's clients to the ERP, then its issued invoices: customers there, and drafts for the accountant to
 * post, under the numbers they have here. One sent before is changed, not added again. False when the ERP didn't take them.
 */
export async function sendToErp(env: Env, db: Db, companyId: string): Promise<boolean> {
  const base = erpUrl(env, companyId);
  // In one database everything is shared as it's saved (supabase/migrations/20261229000100_shared_records.sql).
  if (base && env.ERP_SHARED_DB === "1") return true;
  if (!base || (env.SUITE_SECRET?.length ?? 0) < 32) return false;
  const country = businessCountry(must(await db.from("companies").select("country, timezone").eq("id", companyId).maybeSingle(), "Company not found."));
  for (let from = 0; ; from += PAGE) {
    const rows = must(await db.from("clients").select("id, display_name, company_name, email, phone, billing_address, tax_ids, properties(line1, city, postal_code)").eq("company_id", companyId).order("id").range(from, from + PAGE - 1));
    const clients = rows.map((c) => {
      const billing = (c.billing_address ?? {}) as { line1?: string; city?: string; postal_code?: string };
      const at = billing.line1 ? billing : (c.properties[0] ?? {});
      const ids = clientTaxIds(c.tax_ids);
      return { id: c.id, name: c.display_name, company: Boolean(c.company_name || ids.ico), email: c.email, phone: c.phone, street1: at.line1 || null, city: at.city || null, zip: at.postal_code || null, country, registry: ids.ico || null, vat: ids.ic_dph || null, dic: ids.dic || null };
    });
    if (clients.length && !(await give(env, base, "clients", clients))) return false;
    if (rows.length < PAGE) break;
  }
  for (let from = 0; ; from += PAGE) {
    const rows = must(
      await db
        .from("invoices")
        .select("id, number, client_id, status, issued_on, due_on, supplied_on, reverse_charge, subject, tax_rate, discount_amount, total, lines:invoice_line_items(name, quantity, unit_price, taxable, sort)")
        .eq("company_id", companyId)
        .neq("status", "draft")
        .not("number", "is", null)
        .order("id")
        .range(from, from + PAGE - 1),
    );
    const invoices = rows.map(erpInvoice);
    if (invoices.length && !(await give(env, base, "invoices", invoices))) return false;
    if (rows.length < PAGE) return true;
  }
}
