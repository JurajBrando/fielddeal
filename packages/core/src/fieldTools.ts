/**
 * Settings of the smaller field tools, as read from companies.settings, for the web app and the API:
 *   quote_times   a time picked right after saying yes to a quote
 *   live_map      where the crew is while clocked in
 *   phone_line    calls on the business's own Twilio number
 *   financing     the lender a business offers paying over time with
 */
const record = (settings: unknown, key: string) => {
  const value = (settings as Record<string, unknown> | null | undefined)?.[key];
  return (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
};
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const whole = (value: unknown, fallback: number, min: number, max: number) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : fallback;
};

export interface QuoteTimesSettings {
  on: boolean;
  /** How long the job's first visit is, and how long a visit to measure takes, in minutes. */
  job_minutes: number;
  measure_minutes: number;
  /** How many days from today the first time offered is. */
  lead_days: number;
  /** Who does it: only times this crew is free, or everyone's when none is picked. */
  crew_id: string | null;
  /** A time for the job waits until the deposit the quote asks for is paid. */
  after_deposit: boolean;
}

export function quoteTimesSettings(settings: unknown): QuoteTimesSettings {
  const raw = record(settings, "quote_times");
  return {
    on: raw.on === true,
    job_minutes: whole(raw.job_minutes, 240, 15, 480),
    measure_minutes: whole(raw.measure_minutes, 60, 15, 480),
    lead_days: whole(raw.lead_days, 2, 0, 30),
    crew_id: typeof raw.crew_id === "string" && raw.crew_id ? raw.crew_id : null,
    after_deposit: raw.after_deposit !== false,
  };
}

/** Whether the business shows where its crew is while clocked in. Off until an owner or admin turns it on. */
export const liveMapOn = (settings: unknown) => record(settings, "live_map").on === true;
/** How old a shared place may be and still show (the database never hands out an older one). */
export const LIVE_PLACE_MINUTES = 30;
/** How often a phone shares its place while the app is open. */
export const LIVE_PLACE_EVERY_MS = 60_000;

export interface PhoneLineSettings {
  on: boolean;
  /** The phones a call in rings, at once, in E.164. */
  ring: string[];
  ring_seconds: number;
  /** What a caller hears before leaving a voicemail; "" for the usual words. */
  greeting: string;
}
export const PHONE_LINE_RINGS_MAX = 5;

export function phoneLineSettings(settings: unknown): PhoneLineSettings {
  const raw = record(settings, "phone_line");
  return {
    on: raw.on === true,
    ring: (Array.isArray(raw.ring) ? raw.ring : []).filter((n): n is string => typeof n === "string" && /^\+\d{7,15}$/.test(n)).slice(0, PHONE_LINE_RINGS_MAX),
    ring_seconds: whole(raw.ring_seconds, 20, 5, 60),
    greeting: text(raw.greeting, 500),
  };
}

export interface FinancingSettings {
  on: boolean;
  lender: string;
  link: string;
  /** Shown on quotes from this total up. */
  from: number;
  /** The lender's own wording: its representative example and warnings. */
  terms: string;
}

/**
 * Paying over time through a lender the business has an agreement with. Shown only once it's
 * complete: the lender, its own page to apply on (https) and its own wording. FieldDeal works out no
 * monthly payment and asks nothing about anyone's money: that's the lender's to do.
 */
export function financingSettings(settings: unknown): FinancingSettings {
  const raw = record(settings, "financing");
  return { on: raw.on === true, lender: text(raw.lender, 120), link: text(raw.link, 500), from: whole(raw.from, 0, 0, 10_000_000), terms: text(raw.terms, 3000) };
}
export const webLink = (link: string): boolean => {
  try {
    return new URL(link).protocol === "https:";
  } catch {
    return false;
  }
};
export const financingReady = (f: FinancingSettings) => f.on && Boolean(f.lender) && Boolean(f.terms) && webLink(f.link);
/** What a quote's client sees of it, or null. */
export function financingOffer(settings: unknown, total: number): Pick<FinancingSettings, "lender" | "link" | "terms"> | null {
  const f = financingSettings(settings);
  return financingReady(f) && total > 0 && total >= f.from ? { lender: f.lender, link: f.link, terms: f.terms } : null;
}
