/**
 * Prices from a map (settings.instant_quote): a visitor to the business's own page draws the fence,
 * the drive or the lawn on a map, or types the size, picks the style and any extras, and sees what
 * it would come to, as a range, from the price list's own prices. The web page shows the price as
 * they draw, and the server works it out again from the price list before anything is saved.
 */
import { priceRange } from "./estimates";
import { FT_PER_M, SQFT_PER_SQM, SQFT_PER_SQYD } from "./geo";
import { lineTotal, quoteTotals, toCents, type Amount } from "./money";

/** How much of something is measured: along a line, over an area, or counted. */
export type InstantMeasure = "line" | "area" | "count";

const LINE_UNITS: Record<string, number> = { m: 1, bm: 1, mb: 1, lm: 1, meter: 1, metre: 1, meters: 1, metres: 1, ft: FT_PER_M, foot: FT_PER_M, feet: FT_PER_M, lf: FT_PER_M, "lin ft": FT_PER_M, "linear ft": FT_PER_M, yd: FT_PER_M / 3, yard: FT_PER_M / 3 };
const AREA_UNITS: Record<string, number> = {
  m2: 1, "m²": 1, sqm: 1, "sq m": 1, "sq ft": SQFT_PER_SQM, sqft: SQFT_PER_SQM, ft2: SQFT_PER_SQM, "ft²": SQFT_PER_SQM, sf: SQFT_PER_SQM,
  "sq yd": SQFT_PER_SQM / SQFT_PER_SQYD, sqyd: SQFT_PER_SQM / SQFT_PER_SQYD, sy: SQFT_PER_SQM / SQFT_PER_SQYD, ha: 1 / 10_000, acre: SQFT_PER_SQM / 43_560, acres: SQFT_PER_SQM / 43_560,
};

/** What a price list unit is measured by, and how many of it one metre (or square metre) is. */
export function instantUnit(unit: string | null | undefined): { measure: InstantMeasure; per: number } {
  const u = (unit ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (Object.hasOwn(LINE_UNITS, u)) return { measure: "line", per: LINE_UNITS[u]! };
  if (Object.hasOwn(AREA_UNITS, u)) return { measure: "area", per: AREA_UNITS[u]! };
  return { measure: "count", per: 1 };
}

/** The tallest an upright thing is priced here, in metres. */
export const HEIGHT_MAX_M = 6;
/** The most items a page offers, and the most of anything one visitor can ask a price for. */
export const INSTANT_ITEMS_MAX = 24;
export const INSTANT_QUANTITY_MAX = 100_000;

export interface InstantItemSetting {
  service_id: string;
  /** An extra goes with the main item (a gate in the fence); a main item is picked first. */
  extra: boolean;
  /**
   * For something upright priced by its area (a fence at a price per m²): its usual height in metres.
   * The visitor then draws a line and can change the height; the area is one times the other.
   */
  height?: number;
}

export interface InstantQuoteSettings {
  on: boolean;
  title: string;
  intro: string;
  items: InstantItemSetting[];
  /** The room on top of the price, in percent, and what the range is rounded to. */
  room_pct: number;
  round: number;
  /** The least a job costs before tax, in the company's money: a smaller one is priced at this. */
  least: number;
  /** Shows the aerial photo from the business's own Esri key instead of the street map. */
  aerial: boolean;
}

const num = (value: unknown, fallback: number, min: number, max: number) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

/** settings.instant_quote as read: anything missing or odd takes its default. */
export function instantQuoteSettings(settings: unknown): InstantQuoteSettings {
  const raw = ((settings as { instant_quote?: unknown } | null | undefined)?.instant_quote ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const items = (Array.isArray(raw.items) ? raw.items : []).flatMap((i): InstantItemSetting[] => {
    const item = (i && typeof i === "object" ? i : {}) as { service_id?: unknown; extra?: unknown; height?: unknown };
    if (typeof item.service_id !== "string" || seen.has(item.service_id)) return [];
    seen.add(item.service_id);
    const height = num(item.height, 0, 0, HEIGHT_MAX_M);
    return [{ service_id: item.service_id, extra: item.extra === true, ...(height > 0 && item.extra !== true ? { height } : {}) }];
  });
  return {
    on: raw.on === true,
    title: typeof raw.title === "string" ? raw.title.slice(0, 120) : "",
    intro: typeof raw.intro === "string" ? raw.intro.slice(0, 500) : "",
    items: items.slice(0, INSTANT_ITEMS_MAX),
    room_pct: num(raw.room_pct, 15, 0, 100),
    round: num(raw.round, 10, 1, 1000),
    least: num(raw.least, 0, 0, 1_000_000),
    aerial: raw.aerial === true,
  };
}

/** A price list item as the page offers it. */
export interface InstantItem {
  id: string;
  name: string;
  description?: string | null;
  unit: string;
  unit_price: Amount;
  taxable: boolean;
  extra: boolean;
  /** Its usual height in metres, for one drawn as a line and priced by area (InstantItemSetting). */
  height?: number;
}

/** What the visitor does on the map for an item: draws a line, outlines an area, or says how many. */
export const instantMeasure = (item: Pick<InstantItem, "unit" | "height">): InstantMeasure => {
  const { measure } = instantUnit(item.unit);
  return measure === "area" && item.height ? "line" : measure;
};

/** The items picked for the page that are still on the price list, in the page's order. */
export function asInstantItems(settings: readonly InstantItemSetting[], services: ReadonlyArray<Omit<InstantItem, "extra">>): InstantItem[] {
  return settings.flatMap((i) => {
    const s = services.find((x) => x.id === i.service_id);
    return s && toCents(s.unit_price) > 0 ? [{ id: s.id, name: s.name, description: s.description ?? null, unit: s.unit, unit_price: s.unit_price, taxable: s.taxable, extra: i.extra, ...(i.height && instantUnit(s.unit).measure === "area" ? { height: i.height } : {}) }] : [];
  });
}

export interface InstantPick {
  id: string;
  quantity: number;
  /** How long and tall it is in metres, for an upright one: said to the office beside the area. */
  length?: number;
  height?: number;
}

export interface InstantLine {
  service_id: string;
  name: string;
  description: string | null;
  unit: string;
  unit_price: number;
  quantity: number;
  taxable: boolean;
}

export interface InstantPrice {
  lines: InstantLine[];
  /** What brought it up to the least a job costs, before tax (0 when it's over that already). */
  minimum: number;
  total: number;
  low: number;
  high: number;
}

/**
 * What's drawn (metres of a line, or square metres), in the item's own unit, to a tenth; `height`
 * for an upright one priced by area.
 */
export function instantQuantity(item: Pick<InstantItem, "unit" | "height">, metres: number, height?: number): number {
  const { measure, per } = instantUnit(item.unit);
  if (measure === "count") return Math.max(1, Math.round(metres));
  return Math.round(metres * (instantMeasure(item) === "line" && measure === "area" ? (height ?? item.height ?? 1) : 1) * per * 10) / 10;
}

/**
 * What the picks come to, tax included, and the range shown for it. Null when nothing that can be
 * priced was picked: exactly one main item, any extras, each once and above 0.
 */
export function instantPrice(items: readonly InstantItem[], picks: readonly InstantPick[], options: Pick<InstantQuoteSettings, "room_pct" | "round" | "least"> & { taxRate: Amount }): InstantPrice | null {
  const lines: InstantLine[] = [];
  let main = 0;
  for (const pick of picks) {
    const item = items.find((i) => i.id === pick.id);
    if (!item || lines.some((l) => l.service_id === item.id) || !Number.isFinite(pick.quantity) || pick.quantity <= 0 || pick.quantity > INSTANT_QUANTITY_MAX) return null;
    const quantity = instantUnit(item.unit).measure === "count" ? Math.ceil(pick.quantity) : Math.round(pick.quantity * 10) / 10;
    if (quantity <= 0) return null;
    if (!item.extra) main++;
    lines.push({ service_id: item.id, name: item.name, description: item.description?.trim() || null, unit: item.unit || "ea", unit_price: toCents(item.unit_price) / 100, quantity, taxable: item.taxable });
  }
  if (main !== 1) return null;
  const sum = lines.reduce((cents, l) => cents + toCents(lineTotal(l.quantity, l.unit_price)), 0);
  if (sum <= 0) return null;
  const minimum = Math.max(0, toCents(options.least) - sum) / 100;
  const { total } = quoteTotals([...lines, ...(minimum ? [{ quantity: 1, unit_price: minimum, taxable: lines.some((l) => l.taxable) }] : [])], { taxRate: options.taxRate });
  return { lines, minimum, total, ...priceRange(total, { pct: options.room_pct, round: options.round }) };
}
