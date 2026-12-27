/** Where every tool hands its rows over: the results window (ResultsDialog) listens, and offers a file, Leads or a table. */
export type Results = { name: string; columns: string[]; rows: string[][] };
export const RESULTS_EVENT = "suite:results";
/** Websites passed on to the Websites tab, to have their contacts read. */
export const SITES_KEY = "suite:sites";

const quote = (value: string) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

export function saveCsv({ name, columns, rows }: Results): void {
  // Excel reads UTF-8 only with this mark in front.
  const file = new Blob(["\uFEFF", [columns, ...rows].map((row) => row.map((value) => quote(value ?? "")).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function openResults(name: string, columns: string[], rows: string[][]): void {
  // Nobody listening (a page without the window): the file, as before.
  if (window.dispatchEvent(new CustomEvent<Results>(RESULTS_EVENT, { detail: { name, columns, rows }, cancelable: true }))) saveCsv({ name, columns, rows });
}
