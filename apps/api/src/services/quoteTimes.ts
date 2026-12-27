/**
 * A time picked right after saying yes to a quote (settings.quote_times, core fieldTools.ts):
 *
 *   a signed quote           a time for the job itself: the quote becomes its job, with its first visit then
 *   a price range accepted   a time to come and measure, so the exact price can be set
 *
 * Offered on the quote's own page in the Client Hub, only while nothing is booked for it yet: never
 * for a change order or repeating work (their visits come from the job), nor while the deposit it
 * asks for is unpaid when the business waits for that. Times come from the same rules a booking form
 * uses (services/onlineBooking.ts), and the database checks again as it books (book_quote_time).
 */
import { quoteTimesSettings, type QuoteTimesSettings } from "@crewtavo/core/fieldTools";
import { inRangeMode } from "@crewtavo/core/estimates";
import { localDate } from "@crewtavo/core/time";
import type { Env } from "../env";
import { dbError, HttpError, must } from "../lib/http";
import type { Db } from "../lib/supabase";
import { tellOffice } from "./inboundTexts";
import { bookingCalendar, bookingView, callOffBookedNotice, confirmBooking, firstOpenWeek, formOpenings, type BookingForm } from "./onlineBooking";

const COMPANY = "id, name, phone, timezone, country, settings";
export type TimesKind = "job" | "measure";

/** What the quote is waiting for a time for, or null when it isn't. `owed`: what's left of its deposit. */
export function timesKind(
  quote: { status: string; change_order_for: string | null; recurrence_rule: string | null; range_low: number | string | null; range_accepted_at: string | null; priced_on_site_at: string | null; exact_sent_at: string | null },
  settings: QuoteTimesSettings,
  owed: number,
): TimesKind | null {
  if (!settings.on || quote.change_order_for || quote.recurrence_rule) return null;
  if (quote.status === "approved" || quote.status === "converted") return settings.after_deposit && owed > 0 ? null : "job";
  return inRangeMode(quote) && quote.status !== "draft" && quote.range_accepted_at ? "measure" : null;
}

/** The settings as the rules a booking form has. */
const asForm = (s: QuoteTimesSettings, kind: TimesKind): BookingForm => ({
  // No form of its own: nothing is counted against a day's most bookings.
  id: "00000000-0000-0000-0000-000000000000", name: "", kind: "booking", requires_approval: false, pick_time: true, max_per_day: null,
  crew_id: s.crew_id, lead_time_days: s.lead_days, slot_minutes: kind === "job" ? s.job_minutes : s.measure_minutes,
});

async function waiting(admin: Db, companyId: string, quoteId: string) {
  const [company, quote] = await Promise.all([
    admin.from("companies").select(COMPANY).eq("id", companyId).maybeSingle().then((r) => must(r)),
    admin
      .from("quotes")
      .select("id, status, title, client_id, change_order_for, recurrence_rule, range_low, range_accepted_at, priced_on_site_at, exact_sent_at, deposit_amount, deposit:invoices!quotes_deposit_invoice_fkey(balance_due, status), jobs!jobs_company_id_quote_id_fkey(id), property:properties(line1, city)")
      .eq("company_id", companyId)
      .eq("id", quoteId)
      .maybeSingle()
      .then((r) => must(r, "Quote not found.")),
  ]);
  // A business that never said which days it works is offered Monday to Friday here, not Sundays too.
  const all = (company.settings ?? {}) as { working_hours?: { days?: unknown } };
  if (!Array.isArray(all.working_hours?.days)) company.settings = { ...all, working_hours: { ...all.working_hours, days: [1, 2, 3, 4, 5] } } as typeof company.settings;
  const settings = quoteTimesSettings(company.settings);
  const deposit = quote.deposit as { balance_due: number | string | null; status: string } | null;
  // Asked for but with no invoice to pay it on yet counts as owed: the office collects it another way.
  const owed = deposit ? (deposit.status === "void" ? 0 : Number(deposit.balance_due ?? 0)) : Number(quote.deposit_amount ?? 0);
  return { company, quote, settings, kind: timesKind(quote, settings, owed) };
}

/** The visit already booked for it, if any. */
async function bookedVisit(admin: Db, companyId: string, quote: { id: string; jobs: Array<{ id: string }> | null }, kind: TimesKind) {
  const visits = admin.from("visits").select("id, starts_at, ends_at, scheduled_on").eq("company_id", companyId).not("status", "in", "(cancelled,unscheduled)").order("scheduled_on").limit(1);
  const jobs = (quote.jobs ?? []).map((j) => j.id);
  if (kind === "job" && !jobs.length) return null;
  const { data, error } = await (kind === "job" ? visits.in("job_id", jobs) : visits.eq("quote_id", quote.id).eq("kind", "assessment"));
  if (error) throw dbError(error);
  return data[0] ?? null;
}

/** For the quote's page: whether a time can be picked now, or the one that's booked. Null shows nothing. */
export async function hubTimes(admin: Db, companyId: string, quoteId: string, now = new Date()) {
  const { company, quote, settings, kind } = await waiting(admin, companyId, quoteId);
  if (!kind) return null;
  const booked = await bookedVisit(admin, companyId, quote, kind);
  const form = asForm(settings, kind);
  return { kind, booked: booked && { starts_at: booked.starts_at, date: booked.scheduled_on }, booking: bookingView(company, form, [], now) };
}

/** A week of open times. */
export async function quoteOpenings(admin: Db, companyId: string, quoteId: string, from?: string, now = new Date()) {
  const { company, settings, kind } = await waiting(admin, companyId, quoteId);
  if (!kind) throw new HttpError(409, "This quote isn't waiting for a time.");
  const form = asForm(settings, kind);
  return from ? formOpenings(admin, company, form, { from, now }) : firstOpenWeek(admin, company, form, now);
}

const TAKEN = "That time was just taken. Pick another.";

/** Books it, tells the client, and gives the page what it says next. */
export async function bookQuoteTime(env: Env, admin: Db, companyId: string, quoteId: string, startsAt: string, baseUrl: string, now = new Date()) {
  const { company, quote, settings, kind } = await waiting(admin, companyId, quoteId);
  if (!kind) throw new HttpError(409, "This quote isn't waiting for a time.");
  const form = asForm(settings, kind);
  const start = new Date(startsAt);
  const day = await formOpenings(admin, company, form, { now, from: localDate(start, company.timezone || "UTC"), days: 1 });
  const slot = day.slots.find((s) => Date.parse(s.starts_at!) === start.getTime());
  if (!slot) throw new HttpError(409, TAKEN);
  const { data, error } = await admin.rpc("book_quote_time", {
    p_company: companyId, p_quote: quoteId, p_starts: slot.starts_at!, p_ends: slot.ends_at!, ...(settings.crew_id && { p_crew: settings.crew_id }),
  });
  if (error?.code === "CBTKN") throw new HttpError(409, TAKEN);
  if (error?.code === "CBONE") throw new HttpError(409, "A time is already booked for this quote.");
  if (error) throw dbError(error);
  const made = data as { visit_id: string; job_id: string | null; client_id: string; request_id: string | null; title: string };
  const title = kind === "measure" ? `Measure: ${made.title}` : made.title;
  // Told here, so the "visit booked" rule stays quiet.
  const told = await confirmBooking(env, admin, { companyId, clientId: made.client_id, requestId: made.request_id ?? "", visitId: made.visit_id, title, startsAt: slot.starts_at!, booked: true, text: true }, baseUrl);
  await callOffBookedNotice(admin, made.visit_id);
  const { data: client } = await admin.from("clients").select("display_name").eq("id", made.client_id).maybeSingle();
  await tellOffice(admin, companyId, {
    title: `${client?.display_name ?? "A client"} booked a time`, body: title, link: made.job_id ? `/jobs/${made.job_id}` : made.request_id ? `/requests/${made.request_id}` : "/schedule",
  }).catch((error) => console.warn("Couldn't tell the office about a booked time", error));
  const property = quote.property as { line1: string; city: string | null } | null;
  return {
    ok: true as const, starts_at: slot.starts_at!, ...told,
    calendar: bookingCalendar(company, { id: made.visit_id, title, starts_at: slot.starts_at!, ends_at: slot.ends_at! }, property && { line1: property.line1, city: property.city ?? undefined }),
  };
}
