import { describe, expect, it } from "vitest";
import { financingOffer, liveMapOn, phoneLineSettings, quoteTimesSettings } from "../src/fieldTools";
import { asInstantItems, instantMeasure, instantPrice, instantQuantity, instantQuoteSettings, instantUnit } from "../src/instantQuote";

const services = [
  { id: "fence", name: "Fence", unit: "m²", unit_price: 149, taxable: true },
  { id: "rail", name: "Railing", unit: "m", unit_price: "185.00", taxable: true },
  { id: "wood", name: "Wood look", unit: "m²", unit_price: 22, taxable: true },
  { id: "gate", name: "Gate", unit: "ks", unit_price: 2450, taxable: true },
  { id: "free", name: "Free", unit: "ks", unit_price: 0, taxable: true },
];
const picked = [{ service_id: "fence", extra: false, height: 1.5 }, { service_id: "rail", extra: false }, { service_id: "wood", extra: true }, { service_id: "gate", extra: true }, { service_id: "free", extra: true }, { service_id: "gone", extra: true }];
const items = asInstantItems(picked, services);
const rules = { room_pct: 15, round: 10, least: 0, taxRate: 0.23 };

describe("prices from a map", () => {
  it("offers what's still on the price list with a price, in the page's order", () => expect(items.map((i) => i.id)).toEqual(["fence", "rail", "wood", "gate"]));
  it("knows what each unit is measured by", () => {
    expect([instantUnit("m²").measure, instantUnit("sq ft").measure, instantUnit("bm").measure, instantUnit("ks").measure, instantUnit(null).measure]).toEqual(["area", "area", "line", "count", "count"]);
    expect(instantMeasure(items[0]!)).toBe("line"); // upright: drawn along, priced by area
  });
  it("turns what's drawn into the item's unit", () => {
    expect(instantQuantity(items[0]!, 42, 1.8)).toBe(75.6);
    expect(instantQuantity(items[0]!, 40)).toBe(60);
    expect(instantQuantity({ unit: "ft" }, 10)).toBe(32.8);
  });
  it("adds the lines, the tax and the room on top", () => {
    const price = instantPrice(items, [{ id: "fence", quantity: 75.6 }, { id: "wood", quantity: 75.6 }, { id: "gate", quantity: 1 }], rules)!;
    expect(price).toMatchObject({ total: 18914.45, low: 18910, high: 21760, minimum: 0 });
  });
  it("brings a small job up to the least one costs", () => expect(instantPrice(items, [{ id: "rail", quantity: 1 }], { ...rules, least: 500 })).toMatchObject({ minimum: 315, total: 615 }));
  it("prices nothing it wasn't offered, twice over, or without one main item", () => {
    for (const picks of [[], [{ id: "gate", quantity: 1 }], [{ id: "fence", quantity: 1 }, { id: "rail", quantity: 1 }], [{ id: "fence", quantity: 1 }, { id: "fence", quantity: 1 }], [{ id: "nope", quantity: 1 }], [{ id: "fence", quantity: -3 }], [{ id: "fence", quantity: Number.NaN }], [{ id: "fence", quantity: 1e9 }]]) expect(instantPrice(items, picks, rules)).toBeNull();
  });
  it("reads odd settings as the defaults", () => {
    expect(instantQuoteSettings(null)).toMatchObject({ on: false, items: [], room_pct: 15, round: 10 });
    expect(instantQuoteSettings({ instant_quote: { on: "yes", items: [{ service_id: "a", height: 99 }, { service_id: "a" }, 5], room_pct: -4, round: 0 } })).toMatchObject({ on: false, items: [{ service_id: "a", extra: false, height: 6 }], room_pct: 0, round: 1 });
  });
});

describe("the field tools' settings", () => {
  it("are off until they're turned on", () => {
    expect(quoteTimesSettings({}).on).toBe(false);
    expect(liveMapOn({ live_map: { on: "true" } })).toBe(false);
    expect(phoneLineSettings({ phone_line: { on: true, ring: ["+421905111222", "0905", 7] } })).toMatchObject({ on: true, ring: ["+421905111222"], ring_seconds: 20 });
  });
  it("show a lender only once it's complete, on quotes big enough", () => {
    const full = { on: true, lender: "Bank", link: "https://bank.example/", from: 500, terms: "Their words" };
    expect(financingOffer({ financing: full }, 500)).toEqual({ lender: "Bank", link: "https://bank.example/", terms: "Their words" });
    for (const f of [{ ...full, on: false }, { ...full, terms: "" }, { ...full, link: "http://bank.example" }, { ...full, link: "javascript:alert(1)" }, { ...full, lender: " " }]) expect(financingOffer({ financing: f }, 900)).toBeNull();
    expect(financingOffer({ financing: full }, 499)).toBeNull();
  });
});
