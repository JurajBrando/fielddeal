import { describe, expect, it } from "vitest";
import { usageReportsAllowed } from "../src/usageReport";
import { BRAND, partnersFor, type Brand } from "../src/brand";
import { currencyForCountry } from "../src/countries";
import { EUROPE_IMAGERY, inBounds, stateImageryAt, stateTileUrl } from "../src/imagery";

const partner = (id: string, countries?: string[]) => ({ id, name: id, category: "Money", description: "", url: "https://example.com", countries });

describe("a white-label version", () => {
  it("shows a partner only in the countries it's for, and one with none everywhere", () => {
    const brand = { ...BRAND, partners: [partner("all"), partner("sk", ["SK"]), partner("cz", ["CZ", "SK"])] } as Brand;
    expect(partnersFor("SK", brand).map((p) => p.id)).toEqual(["all", "sk", "cz"]);
    expect(partnersFor("DE", brand).map((p) => p.id)).toEqual(["all"]);
    expect(partnersFor(null, brand).map((p) => p.id)).toEqual(["all"]);
  });
});

describe("Europe", () => {
  it("has each country's aerials over its capital", () => {
    const capitals: Record<string, [number, number]> = { "EU-AT": [16.37, 48.21], "EU-CH": [7.45, 46.95], "EU-CZ": [14.42, 50.09], "EU-ES": [-3.7, 40.42], "EU-FR": [2.35, 48.86], "EU-NL": [4.9, 52.37] };
    for (const s of EUROPE_IMAGERY) {
      expect(inBounds(s.bounds, ...capitals[s.state]!), s.state).toBe(true);
      expect(stateImageryAt(...capitals[s.state]!).map((x) => x.state)).toContain(s.state);
      for (const part of ["{z}", "{x}", "{y}"]) expect(stateTileUrl(s), s.state).toContain(part);
    }
  });

  it("starts a business in its own money", () => {
    expect(["SK", "CZ", "PL", "CH", "DK", "NO", "SE"].map(currencyForCountry)).toEqual(["EUR", "CZK", "PLN", "CHF", "DKK", "NOK", "SEK"]);
  });
});

describe("usage reports", () => {
  it("never go out from a version that has them off, whatever the server is set to", () => {
    BRAND.telemetry = false;
    expect(usageReportsAllowed({ CREWTAVO_USAGE_REPORTS: "on" }, "1.0.0")).toEqual({ allowed: false, reason: "off" });
    BRAND.telemetry = true;
    expect(usageReportsAllowed({ CREWTAVO_USAGE_REPORTS: "on" }, "1.0.0").allowed).toBe(true);
  });
});
