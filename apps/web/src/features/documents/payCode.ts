/**
 * The payment QR code Slovak banking apps read (PAY by square): the account, amount, due date and
 * variable symbol. As rows of dots, so the page and the server's PDF draw the same one.
 */
import { ibanValid, variableSymbol } from "@crewtavo/core/legal";
import { CurrencyCode, encode as encodePay, PaymentOptions } from "bysquare/pay";
import { encode as encodeQr } from "uqr";

export function payDots(p: { iban: string; bic?: string; name: string; amount: number; currency: string; number: number | null; dueOn?: string | null }): string[] | null {
  if (!ibanValid(p.iban) || !(p.amount > 0) || p.currency !== "EUR") return null;
  try {
    const text = encodePay({
      payments: [{
        type: PaymentOptions.PaymentOrder, amount: Math.round(p.amount * 100) / 100, currencyCode: CurrencyCode.EUR,
        variableSymbol: variableSymbol(p.number) || undefined, ...(p.dueOn && { paymentDueDate: p.dueOn }),
        beneficiary: { name: p.name.slice(0, 70) }, bankAccounts: [{ iban: p.iban, ...(p.bic && { bic: p.bic }) }],
      }],
    });
    return encodeQr(text, { ecc: "M", border: 2 }).data.map((row) => row.map((on) => (on ? "1" : "0")).join(""));
  } catch {
    return null; // A detail the code can't hold: the account is still printed in words.
  }
}
