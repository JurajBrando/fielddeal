/**
 * Sizes as people where the business works measure them: square feet and feet in the US and Canada, square
 * meters and meters elsewhere (core regional.ts usesMetric). Everything is still stored and worked
 * out in feet, so a drawing, a formula and a price agree whatever is shown; only words and what's
 * typed are changed, here.
 */
import { FT_PER_M, SQFT_PER_SQM } from "@crewtavo/core/geo";
import { usesMetric } from "@crewtavo/core/regional";
import { companyCountry, formatNumber } from "./format";
import { t } from "./i18n";

export const metric = () => usesMetric(companyCountry());

/** A size with the decimals worth showing: a tenth under 100. */
const shown = (n: number) => formatNumber(n, Math.abs(n) < 100 ? 1 : 0, 0);

/** An area kept in square feet: "1,240 sq ft", "115 m²". */
export const areaText = (sqft: number, digits = 0) => (metric() ? `${shown(sqft / SQFT_PER_SQM)} m²` : t("{amount} sq ft", { amount: formatNumber(sqft, digits) }));
/** One taken off the rest: "−120 sq ft". */
export const cutText = (sqft: number) => (metric() ? `−${shown(sqft / SQFT_PER_SQM)} m²` : t("−{amount} sq ft", { amount: formatNumber(sqft) }));
/** A length kept in feet: "120 ft", "36.6 m". */
export const lengthText = (ft: number, digits = 0) => (metric() ? `${shown(ft / FT_PER_M)} m` : t("{amount} ft", { amount: formatNumber(ft, digits) }));

/** A total and its unit apart, for the big figures. */
export const areaValue = (sqft: number) => (metric() ? sqft / SQFT_PER_SQM : sqft);
export const lengthValue = (ft: number) => (metric() ? ft / FT_PER_M : ft);
export const areaUnit = () => (metric() ? "m²" : t("sq ft"));
export const lengthUnit = () => (metric() ? "m" : t("ft"));
/** A size typed in the unit shown, in square feet. */
export const typedArea = (n: number) => (metric() ? n * SQFT_PER_SQM : n);

/** Hectares where a site is big enough to say them: "1.2 ha". */
export const hectares = (sqft: number) => `${formatNumber(sqft / SQFT_PER_SQM / 10_000, 2)} ha`;
