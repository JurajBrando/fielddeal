/**
 * What makes one white-label version different from the next: its name and logo, the country it
 * starts businesses in, the apps it leaves out and the partner (affiliate) links it carries. The
 * values are brand.data.json, which whitelabel/make.mjs writes for each version; here they're the
 * original's, which changes nothing.
 */
import data from "./brand.data.json";

/** A tool the version's maker recommends. The link may pay them, and the page always says so. */
export interface Partner {
  id: string;
  name: string;
  category: string;
  description: string;
  url: string;
  /** What the business gets through the link, when there is something: "20% off the first year". */
  offer?: string;
  /** The main limit or cost behind the offer: "Bring your own mailboxes". */
  terms?: string;
  /** Only for businesses in these countries (ISO codes); everywhere when left out. */
  countries?: string[];
}

export interface Brand {
  name: string;
  tagline: string;
  /** Who runs this version, as named beside partner links. */
  operator: string | null;
  supportEmail: string | null;
  /** This version's public source code, which the AGPL asks it to offer. */
  sourceUrl: string;
  /** Whether usage and error reports may go to the original project. */
  telemetry: boolean;
  /** The logo mark as the inside of an SVG; null draws the original's. */
  mark: { viewBox: string; body: string } | null;
  defaults: { country?: string; currency?: string; timezone?: string; trade?: string; /** The language for anyone who hasn't chosen: "en", "es" or "sk". */ language?: string };
  /** Apps this version doesn't list, by id (a country's own supplier, say). */
  hiddenApps: string[];
  /** Partner links for opening an account with an app on the Apps page, by the app's id. */
  appLinks: Record<string, string>;
  partners: Partner[];
}

export const BRAND: Brand = data as Brand;

/** The recommended tools a business in `country` sees. */
export const partnersFor = (country: string | null | undefined, brand: Brand = BRAND): Partner[] =>
  brand.partners.filter((p) => !p.countries?.length || p.countries.includes(country ?? ""));
