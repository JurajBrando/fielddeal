/**
 * The invoice as a structured e-invoice file (Peppol BIS Billing 3.0, core legal.ts): downloaded, to
 * send through the business's certified delivery service. What's missing is listed instead, so a
 * file the network would turn away is never made.
 */
import { businessCountry } from "@crewtavo/core/countries";
import { clientTaxIds, companyLegal, eInvoiceProblems, eInvoiceXml, type EInvoiceInput } from "@crewtavo/core/legal";
import type { Tables } from "@crewtavo/core/database";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { downloadBlob } from "@/lib/csv";
import { moneyCurrency } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useSession } from "@/lib/session";

type Address = { line1?: string | null; line2?: string | null; city?: string | null; postal_code?: string | null; country?: string | null };

type Invoice = Tables<"invoices"> & {
  client: { display_name: string; email: string | null; billing_address: unknown; tax_ids: unknown } | null;
  job: { po_number: string | null; property: unknown } | null;
  lines: Array<{ name: string; description: string | null; quantity: number; unit: string | null; unit_price: number; taxable: boolean }>;
};

export function eInvoiceInput(inv: Invoice, company: { name: string; address?: unknown; email?: string | null; settings: unknown; country?: string | null }): EInvoiceInput {
  const legal = companyLegal(company.settings);
  const ids = clientTaxIds(inv.client?.tax_ids);
  const billing = (inv.client?.billing_address ?? {}) as Address;
  const country = businessCountry(company as Parameters<typeof businessCountry>[0]);
  const vat = String((company.settings as { tax_number?: string | null } | null)?.tax_number ?? "").replace(/\s/g, "").toUpperCase();
  return {
    number: inv.number ?? "",
    issuedOn: inv.issued_on,
    suppliedOn: inv.supplied_on,
    dueOn: inv.due_on ?? inv.issued_on,
    currency: moneyCurrency(),
    reference: inv.job?.po_number,
    note: inv.subject,
    seller: { name: company.name, address: { ...((company.address ?? {}) as Address), country }, ico: legal.ico, dic: legal.dic, vat, email: company.email },
    buyer: { name: inv.client?.display_name ?? "", address: { ...((billing.line1 ? billing : inv.job?.property ?? {}) as Address), country }, ico: ids.ico, dic: ids.dic, vat: ids.ic_dph, email: inv.client?.email },
    iban: legal.iban,
    bic: legal.bic,
    reverseCharge: inv.reverse_charge,
    taxRate: Number(inv.tax_rate),
    lines: inv.lines,
    discount: Number(inv.discount_amount) + Number(inv.credit_amount),
    subtotal: Number(inv.subtotal),
    tax: Number(inv.tax_amount),
    total: Number(inv.total),
    paid: Number(inv.amount_paid),
    retainage: Number(inv.retainage_amount),
  };
}

export function EInvoiceButton({ invoice }: { invoice: Invoice }) {
  const { company } = useSession();
  const [problems, setProblems] = useState<string[] | null>(null);
  const make = () => {
    const input = eInvoiceInput(invoice, company);
    const found = eInvoiceProblems(input, t);
    setProblems(found.length ? found : null);
    if (!found.length) downloadBlob(`faktura-${invoice.number}.xml`, new Blob([eInvoiceXml(input)], { type: "application/xml" })); // i18n-ignore
  };
  return (
    <div>
      <Button size="sm" onClick={make}>{t("Download e-invoice (XML)")}</Button>
      {problems ? (
        <div role="alert" className="small" style={{ marginTop: 8 }}>
          {t("Before it can be an e-invoice:")}
          <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      ) : (
        <p className="muted small" style={{ margin: "6px 0 0" }}>{t("For businesses registered for VAT. Send it through your certified e-invoice delivery service.")}</p>
      )}
    </div>
  );
}
