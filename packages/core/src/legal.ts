/**
 * What an invoice says about who's trading, beyond names: company and tax numbers, the register, the
 * bank account and its payment QR code, and the structured e-invoice (EN 16931 as Peppol BIS Billing
 * 3.0). Written for Slovakia (section 74 of its VAT act, and section 85o from 1 January 2027), where
 * the numbers are ICO (company), DIC (tax) and IC DPH (VAT).
 */
import type { Translate } from "./i18n";
import type { Amount } from "./money";

/** The business's own (companies.settings.legal). Its VAT number is settings.tax_number, as everywhere. */
export interface CompanyLegal {
  ico: string;
  dic: string;
  /** The register it's in: "OR SR Okresného súdu Žilina, oddiel Sro, vložka č. 12345/L". */
  register: string;
  iban: string;
  bic: string;
}
/** A client's (clients.tax_ids). */
export interface ClientTaxIds {
  ico: string;
  dic: string;
  ic_dph: string;
}

const words = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const code = (v: unknown, max: number) => words(v, 60).replace(/\s/g, "").toUpperCase().slice(0, max);

export function companyLegal(settings: unknown): CompanyLegal {
  const l = record(record(settings).legal);
  return { ico: code(l.ico, 20), dic: code(l.dic, 20), register: words(l.register), iban: code(l.iban, 34), bic: code(l.bic, 11) };
}
export function clientTaxIds(value: unknown): ClientTaxIds {
  const l = record(value);
  return { ico: code(l.ico, 20), dic: code(l.dic, 20), ic_dph: code(l.ic_dph, 20) };
}

/** Countries whose invoices carry these numbers here. */
export const usesCompanyNumbers = (country: string | null | undefined) => country === "SK";

/** ICO is 8 digits, its last a check digit. */
export function icoValid(ico: string): boolean {
  if (!/^\d{8}$/.test(ico)) return false;
  const sum = [...ico.slice(0, 7)].reduce((n, d, i) => n + Number(d) * (8 - i), 0);
  return (11 - (sum % 11)) % 10 === Number(ico[7]);
}
export const dicValid = (dic: string) => /^\d{10}$/.test(dic);
/** IC DPH is "SK" and a number of 10 digits that 11 divides. */
export const icDphValid = (vat: string) => /^SK\d{10}$/.test(vat) && Number(vat.slice(2)) % 11 === 0;
/** An IBAN whose check digits agree (ISO 13616). */
export function ibanValid(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) || (iban.startsWith("SK") && iban.length !== 24)) return false;
  let left = 0;
  for (const ch of iban.slice(4) + iban.slice(0, 4)) left = Number(`${left}${/\d/.test(ch) ? ch : ch.charCodeAt(0) - 55}`) % 97;
  return left === 1;
}
export const ibanText = (iban: string) => iban.replace(/(.{4})(?=.)/g, "$1 ");

/** The variable symbol a payment quotes: the invoice's number, up to 10 digits. */
export const variableSymbol = (number: number | string | null | undefined) => String(number ?? "").replace(/\D/g, "").slice(-10);

/** The business's numbers as its letterhead prints them, a line each. */
export function companyNumberLines(legal: CompanyLegal, vat: string | null | undefined, t: Translate): string[] {
  const ids = [legal.ico && t("Company ID {number}", { number: legal.ico }), legal.dic && t("Tax ID {number}", { number: legal.dic })].filter(Boolean).join(" · ");
  if (!ids && !vat) return [];
  return [ids, vat?.trim() ? t("VAT ID {number}", { number: vat.trim() }) : t("Not registered for VAT"), legal.register].filter((l): l is string => Boolean(l));
}
/** The client's, under their name. */
export const clientNumberLines = (ids: ClientTaxIds, t: Translate): string[] =>
  [[ids.ico && t("Company ID {number}", { number: ids.ico }), ids.dic && t("Tax ID {number}", { number: ids.dic })].filter(Boolean).join(" · "), ids.ic_dph && t("VAT ID {number}", { number: ids.ic_dph })].filter((l): l is string => Boolean(l));

// ---------------------------------------------------------------------------------------------
// The e-invoice: UBL 2.1, Peppol BIS Billing 3.0
// ---------------------------------------------------------------------------------------------

export interface EInvoiceParty {
  name: string;
  address: { line1?: string | null; line2?: string | null; city?: string | null; postal_code?: string | null; country?: string | null };
  ico: string;
  dic: string;
  vat: string;
  email?: string | null;
}
export interface EInvoiceInput {
  number: number | string;
  issuedOn: string;
  suppliedOn: string | null;
  dueOn: string | null;
  currency: string;
  /** The order or contract the client quotes; the invoice's own number without one (Peppol asks for a reference). */
  reference?: string | null;
  note?: string | null;
  seller: EInvoiceParty;
  buyer: EInvoiceParty;
  iban: string;
  bic?: string | null;
  reverseCharge: boolean;
  /** A fraction: 0.23. */
  taxRate: number;
  lines: ReadonlyArray<{ name: string; description?: string | null; quantity: Amount; unit?: string | null; unit_price: Amount; taxable?: boolean }>;
  /** Discount and credits, taken off before tax. */
  discount: number;
  subtotal: number;
  tax: number;
  total: number;
  paid: number;
  retainage?: number;
}

/** What's missing or can't be said in an e-invoice, each as a line for the office. Empty: it can be made. */
export function eInvoiceProblems(i: EInvoiceInput, t: Translate): string[] {
  const out: string[] = [];
  const need = (ok: unknown, text: string) => void (ok || out.push(text));
  need(icDphValid(i.seller.vat), t("Your VAT ID isn't filled in or isn't right. It's in Settings → Company."));
  need(dicValid(i.seller.dic), t("Your tax ID (10 digits) isn't filled in. It's in Settings → Company."));
  need(i.seller.address.line1 && i.seller.address.city && i.seller.address.postal_code, t("Your address needs a street, a town and a postal code. It's in Settings → Company."));
  need(ibanValid(i.iban), t("Your IBAN isn't filled in or isn't right. It's in Settings → Company."));
  need(dicValid(i.buyer.dic), t("The client's tax ID (10 digits) isn't filled in. It's under Edit client."));
  need(!i.buyer.vat || icDphValid(i.buyer.vat), t("The client's VAT ID isn't right. It's SK and 10 digits, under Edit client."));
  need(!i.reverseCharge || i.buyer.vat, t("With reverse charge, the client needs a VAT ID. It's under Edit client."));
  need(i.buyer.address.line1 && i.buyer.address.city && i.buyer.address.postal_code, t("The client's billing address needs a street, a town and a postal code. It's under Edit client."));
  need(i.lines.length, t("The invoice has no lines."));
  need(i.reverseCharge || (i.taxRate > 0 && i.lines.every((l) => l.taxable !== false)), t("Every line needs VAT for an e-invoice. Ask your accountant about an invoice with lines free of VAT."));
  need(!(Number(i.retainage) > 0), t("An invoice that holds back retainage can't be made into an e-invoice here."));
  need(i.total > 0, t("An e-invoice's total has to be more than zero."));
  return out;
}

const UNITS: Array<[RegExp, string]> = [
  [/^(m2|m²|sq m)$/, "MTK"], [/^(m3|m³|cu m)$/, "MTQ"], [/^(m|bm|meter|metre|metrov)$/, "MTR"], [/^km$/, "KMT"], [/^(h|hr|hrs|hour|hours|hod\.?|hodina|hodín)$/, "HUR"], [/^(day|days|deň|dni|dní)$/, "DAY"],
  [/^kg$/, "KGM"], [/^(t|ton|tons|tona)$/, "TNE"], [/^(l|liter|litre)$/, "LTR"], [/^(ft|feet|foot)$/, "FOT"], [/^(sq ft|sqft)$/, "FTK"], [/^(ks|ea|each|kus|pc|pcs)$/, "H87"],
];
/** The UN/ECE code for a unit as the price list writes it; "one" (C62) for anything else. */
export const unitCode = (unit: string | null | undefined) => UNITS.find(([re]) => re.test((unit ?? "").trim().toLowerCase()))?.[1] ?? "C62";

// eslint-disable-next-line no-control-regex
const x = (s: unknown) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cents = (n: number) => (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);

export function eInvoiceXml(i: EInvoiceInput): string {
  const cur = x(i.currency);
  const money = (tag: string, n: number) => `<cbc:${tag} currencyID="${cur}">${cents(n)}</cbc:${tag}>`;
  const percent = i.reverseCharge ? 0 : Math.round(i.taxRate * 10_000) / 100;
  const category = (tag: string, reason = false) =>
    `<cac:${tag}><cbc:ID>${i.reverseCharge ? "AE" : "S"}</cbc:ID><cbc:Percent>${percent}</cbc:Percent>${reason && i.reverseCharge ? "<cbc:TaxExemptionReasonCode>VATEX-EU-AE</cbc:TaxExemptionReasonCode><cbc:TaxExemptionReason>Prenesenie daňovej povinnosti</cbc:TaxExemptionReason>" : ""}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:${tag}>`;
  const party = (role: string, p: EInvoiceParty) =>
    `<cac:${role}><cac:Party><cbc:EndpointID schemeID="0245">${x(p.dic)}</cbc:EndpointID><cac:PartyName><cbc:Name>${x(p.name)}</cbc:Name></cac:PartyName>` +
    `<cac:PostalAddress><cbc:StreetName>${x(p.address.line1)}</cbc:StreetName>${p.address.line2 ? `<cbc:AdditionalStreetName>${x(p.address.line2)}</cbc:AdditionalStreetName>` : ""}<cbc:CityName>${x(p.address.city)}</cbc:CityName><cbc:PostalZone>${x(p.address.postal_code)}</cbc:PostalZone><cac:Country><cbc:IdentificationCode>${x(p.address.country || "SK")}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>` +
    (p.vat ? `<cac:PartyTaxScheme><cbc:CompanyID>${x(p.vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : "") +
    `<cac:PartyLegalEntity><cbc:RegistrationName>${x(p.name)}</cbc:RegistrationName>${p.ico ? `<cbc:CompanyID>${x(p.ico)}</cbc:CompanyID>` : ""}</cac:PartyLegalEntity>` +
    `${p.email ? `<cac:Contact><cbc:ElectronicMail>${x(p.email)}</cbc:ElectronicMail></cac:Contact>` : ""}</cac:Party></cac:${role}>`;
  // A price can't be below zero, so a line that takes money off counts its quantity down instead.
  const lines = i.lines.map((l) => {
    const price = Number(l.unit_price);
    const quantity = Number(l.quantity) * (price < 0 ? -1 : 1);
    return { ...l, price: Math.abs(price), quantity, total: (Math.sign(quantity) * Math.round(Math.abs(quantity * price) * 100 + 1e-6)) / 100 };
  });
  const net = i.subtotal - i.discount;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">` +
    `<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID><cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>` +
    `<cbc:ID>${x(i.number)}</cbc:ID><cbc:IssueDate>${x(i.issuedOn)}</cbc:IssueDate>${i.dueOn ? `<cbc:DueDate>${x(i.dueOn)}</cbc:DueDate>` : ""}<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>` +
    `${i.note?.trim() ? `<cbc:Note>${x(i.note.trim())}</cbc:Note>` : ""}<cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode><cbc:BuyerReference>${x(i.reference?.trim() || i.number)}</cbc:BuyerReference>` +
    party("AccountingSupplierParty", i.seller) +
    party("AccountingCustomerParty", i.buyer) +
    `<cac:Delivery><cbc:ActualDeliveryDate>${x(i.suppliedOn ?? i.issuedOn)}</cbc:ActualDeliveryDate></cac:Delivery>` +
    `<cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cbc:PaymentID>${x(variableSymbol(i.number))}</cbc:PaymentID><cac:PayeeFinancialAccount><cbc:ID>${x(i.iban)}</cbc:ID>${i.bic ? `<cac:FinancialInstitutionBranch><cbc:ID>${x(i.bic)}</cbc:ID></cac:FinancialInstitutionBranch>` : ""}</cac:PayeeFinancialAccount></cac:PaymentMeans>` +
    (i.discount > 0 ? `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReasonCode>95</cbc:AllowanceChargeReasonCode><cbc:AllowanceChargeReason>Zľava</cbc:AllowanceChargeReason>${money("Amount", i.discount)}${category("TaxCategory")}</cac:AllowanceCharge>` : "") +
    `<cac:TaxTotal>${money("TaxAmount", i.tax)}<cac:TaxSubtotal>${money("TaxableAmount", net)}${money("TaxAmount", i.tax)}${category("TaxCategory", true)}</cac:TaxSubtotal></cac:TaxTotal>` +
    `<cac:LegalMonetaryTotal>${money("LineExtensionAmount", i.subtotal)}${money("TaxExclusiveAmount", net)}${money("TaxInclusiveAmount", i.total)}${i.discount > 0 ? money("AllowanceTotalAmount", i.discount) : ""}${i.paid ? money("PrepaidAmount", i.paid) : ""}${money("PayableAmount", i.total - i.paid)}</cac:LegalMonetaryTotal>` +
    lines
      .map((l, n) => `<cac:InvoiceLine><cbc:ID>${n + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="${unitCode(l.unit)}">${l.quantity}</cbc:InvoicedQuantity>${money("LineExtensionAmount", l.total)}<cac:Item>${l.description?.trim() ? `<cbc:Description>${x(l.description.trim())}</cbc:Description>` : ""}<cbc:Name>${x(l.name)}</cbc:Name>${category("ClassifiedTaxCategory")}</cac:Item><cac:Price><cbc:PriceAmount currencyID="${cur}">${l.price}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`)
      .join("") +
    `</Invoice>\n`
  );
}
