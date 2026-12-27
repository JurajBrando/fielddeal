/**
 * Prices from a map (settings.instant_quote, core instantQuote.ts): the business's own page where a
 * visitor draws the fence, drive or lawn, picks a style and extras, and sees a price range from the
 * price list's own prices.
 *
 * Asking for it makes the client (or finds the one FieldDeal has), a request, the drawing as a
 * measurement and a quote out as a price range, so everything after is the usual way: the client
 * says yes to the range in the Client Hub, picks a time to be measured (services/quoteTimes.ts),
 * and signs once the exact price is set.
 *
 * Whoever fills in the page is unknown: someone may type another person's email. A client FieldDeal
 * already had is never opened to the page: their link goes to the email or phone on file, and the
 * page only says the business will be in touch.
 */
import { asInstantItems, instantPrice, instantQuoteSettings, type InstantItem, type InstantPick } from "@crewtavo/core/instantQuote";
import type { FeatureCollection } from "@crewtavo/core/geo";
import type { Env } from "../env";
import { mustWrite, noteFailedWrite } from "../lib/dbWrite";
import { asJson, HttpError, must } from "../lib/http";
import { clientLink } from "../lib/links";
import { emailReady, smsReady } from "../lib/notify";
import { reportError } from "../lib/monitoring";
import type { Db } from "../lib/supabase";
import { saveMeasurement } from "./measurements";
import { sendQuote } from "./sales";

export interface InstantCompany {
  id: string;
  name: string;
  phone: string | null;
  country: string | null;
  currency: string | null;
  settings: unknown;
}

/** The items the page offers now: the ones picked for it that are still on the price list, at its prices. */
export async function instantItems(admin: Db, company: Pick<InstantCompany, "id" | "settings">): Promise<InstantItem[]> {
  const { items } = instantQuoteSettings(company.settings);
  if (!items.length) return [];
  const rows = must(
    await admin.from("services").select("id, name, description, unit, unit_price, taxable").eq("company_id", company.id).eq("active", true).in("id", items.map((i) => i.service_id)),
  );
  return asInstantItems(items, rows);
}

const taxRateOf = (settings: unknown) => Number((settings as { default_tax_rate?: unknown } | null)?.default_tax_rate ?? 0) || 0;

/** What the page needs, or a 404 while it's off or has nothing to price. */
export async function instantPage(admin: Db, company: InstantCompany) {
  const settings = instantQuoteSettings(company.settings);
  const items = settings.on ? await instantItems(admin, company) : [];
  if (!items.some((i) => !i.extra)) throw new HttpError(404, "This page isn't open.");
  const all = (company.settings ?? {}) as { depot?: { lat?: unknown; lng?: unknown } | null; maps?: { esri_key?: unknown } | null };
  const depot = typeof all.depot?.lat === "number" && typeof all.depot.lng === "number" ? { lat: all.depot.lat, lng: all.depot.lng } : null;
  return {
    title: settings.title,
    intro: settings.intro,
    items,
    room_pct: settings.room_pct,
    round: settings.round,
    least: settings.least,
    tax_rate: taxRateOf(company.settings),
    // Where the map opens: around the business.
    center: depot,
    // A browser key, sent only once the business chose to show the aerial photo here.
    esri_key: settings.aerial && typeof all.maps?.esri_key === "string" ? all.maps.esri_key : null,
  };
}

export interface InstantAsk {
  name: string;
  email?: string;
  phone?: string;
  address: { line1: string; city?: string; postal_code?: string };
  /** Where the drawing is, for the property's place on the map. */
  place?: { lat: number; lng: number };
  picks: InstantPick[];
  /** The line or area drawn, as GeoJSON positions; missing when the size was typed. */
  drawing?: { kind: "line" | "area"; points: [number, number][] };
  notes?: string;
  /** The range on their screen: another one means the prices changed since the page opened. */
  shown?: { low: number; high: number };
}

const drawn = (drawing: NonNullable<InstantAsk["drawing"]>, label: string): FeatureCollection => ({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: crypto.randomUUID(),
      properties: { label: label.slice(0, 80), kind: drawing.kind === "line" ? "Length" : "Area" },
      geometry: drawing.kind === "line" ? { type: "LineString", coordinates: drawing.points } : { type: "Polygon", coordinates: [[...drawing.points, drawing.points[0]!]] },
    },
  ],
});

/**
 * Makes the client, request, drawing and quote (out as a range), and gives the page the client's own
 * link when it's safe to: only for a client made just now. Else the link is sent to what's on file.
 */
export async function sendInstant(env: Env, admin: Db, company: InstantCompany, ask: InstantAsk, baseUrl: string) {
  const settings = instantQuoteSettings(company.settings);
  const items = settings.on ? await instantItems(admin, company) : [];
  const taxRate = taxRateOf(company.settings);
  const price = instantPrice(items, ask.picks, { ...settings, taxRate });
  if (!price) throw new HttpError(400, "Pick what you'd like and how much of it.");
  if (ask.shown && (ask.shown.low !== price.low || ask.shown.high !== price.high)) throw new HttpError(409, "Our prices changed since you opened this page. Please look at the new price and send it again.");

  const main = items.find((i) => !i.extra && ask.picks.some((p) => p.id === i.id))!;
  const found = must(
    await admin.rpc("booking_form_client", { p_company: company.id, p_name: ask.name, p_email: ask.email, p_phone: ask.phone, p_address: asJson(ask.address) }),
  ) as { client_id: string; property_id: string | null; matched: boolean; new_property: boolean };
  if (found.new_property && found.property_id && ask.place) {
    await noteFailedWrite(admin.from("properties").update({ lat: ask.place.lat, lng: ask.place.lng }).eq("id", found.property_id), "put a property on the map", { company_id: company.id });
  }

  const amount = (l: { service_id: string; quantity: number; unit: string; name: string }) => {
    const pick = ask.picks.find((p) => p.id === l.service_id);
    return `${l.name}: ${l.quantity} ${l.unit}${pick?.length && pick.height ? ` (${pick.length} m long, ${pick.height} m high)` : ""}`;
  };
  const request = must(
    await admin
      .from("requests")
      .insert({
        company_id: company.id, client_id: found.client_id, property_id: found.property_id, source: "web_form", title: main.name.slice(0, 200), created_by: null, status: "quoted",
        details: [ask.notes?.trim(), "Priced on your instant quote page:", ...price.lines.map(amount)].filter(Boolean).join("\n").slice(0, 5000),
        // A client already here keeps their details; what was typed goes on the request for the office.
        answers: asJson(found.matched ? { name: ask.name, email: ask.email, phone: ask.phone } : {}),
      })
      .select("id, number")
      .single(),
  );
  const quote = must(
    await admin
      .from("quotes")
      .insert({ company_id: company.id, client_id: found.client_id, property_id: found.property_id, request_id: request.id, title: main.name.slice(0, 200), tax_rate: taxRate, created_by: null })
      .select("id, number")
      .single(),
  );
  const lines = [
    ...price.lines,
    ...(price.minimum ? [{ service_id: null, name: "Minimum charge", description: null, unit: "ea", unit_price: price.minimum, quantity: 1, taxable: price.lines.some((l) => l.taxable) }] : []),
  ];
  const saved = must(
    await admin
      .from("quote_line_items")
      .insert(lines.map((l, i) => ({ company_id: company.id, quote_id: quote.id, service_id: l.service_id, name: l.name, description: l.description, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price, taxable: l.taxable, sort: i })))
      .select("id, service_id, name, quantity, unit, unit_price, unit_cost, taxable, sort"),
  );
  if (ask.drawing) {
    // The drawing only helps the office: a shape Measure can't take doesn't stop the quote.
    await saveMeasurement(admin, company.id, {
      title: main.name.slice(0, 200), property_id: found.property_id, request_id: request.id, quote_id: quote.id, provider: "client", geojson: drawn(ask.drawing, main.name), waste_pct: 0,
    }).catch((error) => reportError(error, { feature: "instant_quote", company: company.id }));
  }
  const now = new Date().toISOString();
  await mustWrite(
    admin
      .from("quotes")
      .update({
        status: "sent", sent_at: now, range_sent_at: now, range_low: price.low, range_high: price.high,
        range_lines: asJson(saved.sort((a, b) => a.sort - b.sort).map((l) => ({ id: l.id, option_id: null, service_id: l.service_id, name: l.name, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price, unit_cost: l.unit_cost, taxable: l.taxable, formula: null, total: Math.round(l.quantity * l.unit_price * 100) / 100 }))),
      })
      .eq("id", quote.id)
      .eq("company_id", company.id),
  );

  // Theirs to keep by email or text; the page says whether it was sent.
  const channel = ask.email && (await emailReady(env, company.id)) ? "email" : ask.phone && (await smsReady(env, company.id)) ? "sms" : null;
  let sent = false;
  if (channel) {
    sent = await sendQuote({ db: admin, env, companyId: company.id, baseUrl }, quote.id, { channel }).then((r) => r.sent, (error) => {
      if (!(error instanceof HttpError)) reportError(error, { feature: "instant_quote", company: company.id });
      return false;
    });
  }
  return {
    client_id: found.client_id, matched: found.matched, property_id: found.property_id, new_property: found.new_property,
    answer: {
      number: quote.number, low: price.low, high: price.high,
      // Only a client made just now is opened here, on a link that isn't marked as proven theirs (no `own`).
      link: found.matched ? null : await clientLink(env, baseUrl, { c: company.id, t: "quote", id: quote.id }),
      sent: channel && (sent || found.matched) ? channel : null,
    },
  };
}
