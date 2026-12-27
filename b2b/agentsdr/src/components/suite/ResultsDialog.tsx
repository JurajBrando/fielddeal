"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { RiDownloadLine, RiTable2, RiUserAddLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import * as Modal from "@/components/alignui/modal";
import { leadRows } from "@/lib/suite/leadRows";
import { EMAILS_TO_CHECK, SITES_FOR_CONTACT, SITES_FOR_SIGNALS } from "./deskUi";
import { RESULTS_EVENT, SITES_KEY, saveCsv, type Results } from "./results";

const MOST_IN_TABLE = 50_000; // Tables' own limit
const number = (value: number) => value.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

async function post<T>(path: string, body: object): Promise<T> {
  const response = await fetch(`/api/suite/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "The server didn't answer. Try again.");
  return data;
}

/** Listens for any tool's rows, and asks where they should go. */
export function ResultsDialog() {
  const [results, setResults] = useState<Results | null>(null);
  useEffect(() => {
    const take = (event: Event) => {
      event.preventDefault();
      setResults((event as CustomEvent<Results>).detail);
    };
    window.addEventListener(RESULTS_EVENT, take);
    return () => window.removeEventListener(RESULTS_EVENT, take);
  }, []);
  return results && <ResultsWindow results={results} onClose={() => setResults(null)} />;
}

function ResultsWindow({ results, onClose }: { results: Results; onClose: () => void }) {
  const router = useRouter();
  const { columns, rows } = results;
  const leads = useMemo(() => leadRows(columns, rows), [columns, rows]);
  const people = leads.filter((lead) => lead.email || lead.linkedinUrl).length;
  const sites = useMemo(() => [...new Set(leads.filter((lead) => !lead.email && lead.domain).map((lead) => lead.domain!))], [leads]);
  const emails = useMemo(() => leads.flatMap((lead) => lead.email ?? []), [leads]);
  const everySite = useMemo(() => [...new Map(leads.filter((lead) => lead.domain).map((lead) => [lead.domain!, `${lead.domain}${lead.company ? `\t${lead.company.replace(/[\t\n,;]/g, " ")}` : ""}`])).values()], [leads]);
  /** Passes a list on to another page. */
  const send = (key: string, lines: string[], to: string) => {
    try {
      sessionStorage.setItem(key, lines.join("\n"));
    } catch { /* the list just isn't carried over */ }
    onClose();
    router.push(to);
  };
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const name = results.name.replace(/(-\d{10,})?\.csv$/i, "").replace(/[-_]+/g, " ").trim() || "Results";

  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Try again.");
    }
    setBusy("");
  };

  const addToLeads = () => run(async () => {
    const total = { people: 0, known: 0, companies: 0, skipped: 0 };
    for (let from = 0; from < rows.length; from += 200) {
      setBusy(`Adding ${number(from)} of ${number(rows.length)}…`);
      const added = await post<typeof total>("leads", { source: name, columns, rows: rows.slice(from, from + 200) });
      for (const key of Object.keys(total) as Array<keyof typeof total>) total[key] += added[key];
    }
    setDone([
      total.people && `${plural(total.people, "new person", "new people")}`,
      total.known && `${plural(total.known, "person", "people")} you already had`,
      total.companies && `${plural(total.companies, "company", "companies")} without an email`,
    ].filter(Boolean).join(", ") + (total.skipped ? `. ${plural(total.skipped, "row")} had no email or website.` : "."));
  });

  const openAsTable = () => run(async () => {
    const all = rows.slice(0, MOST_IN_TABLE);
    let made: { tableId?: string; workbookId?: string } = {};
    let workbook = "";
    for (let from = 0; from < all.length; from += 2000) {
      setBusy(`Copying ${number(from)} of ${number(all.length)}…`);
      made = await post<typeof made>("table", { name, tableId: made.tableId, columns, rows: all.slice(from, from + 2000) });
      workbook ||= made.workbookId ?? "";
    }
    router.push(`/tables/${workbook}`);
  });

  return (
    <Modal.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Modal.Content className="max-w-[640px]">
        <Modal.Header>
          <Modal.Title>{plural(rows.length, "result")}</Modal.Title>
          <Modal.Description>{people || sites.length ? [people && `${number(people)} with an email or LinkedIn profile`, sites.length && `${number(sites.length)} with only a website`].filter(Boolean).join(", ") : "Choose where they go."}</Modal.Description>
        </Modal.Header>
        <Modal.Body>
          <div className="max-h-64 overflow-auto rounded-lg ring-1 ring-inset ring-stroke-soft-200">
            <table className="w-full text-left text-paragraph-xs">
              <thead className="sticky top-0 bg-bg-weak-50"><tr>{columns.map((column, index) => <th key={index} className="whitespace-nowrap px-2.5 py-2 text-label-xs text-text-sub-600">{column.replace(/_/g, " ")}</th>)}</tr></thead>
              <tbody className="divide-y divide-stroke-soft-200">{rows.slice(0, 20).map((row, at) => <tr key={at}>{columns.map((_, index) => <td key={index} className="max-w-48 truncate px-2.5 py-1.5 text-text-strong-950" title={row[index]}>{row[index]}</td>)}</tr>)}</tbody>
            </table>
          </div>
          {rows.length > 20 && <p className="mt-2 text-paragraph-xs text-text-sub-600">The first 20 are shown.{rows.length > MOST_IN_TABLE ? ` A table takes the first ${number(MOST_IN_TABLE)}.` : ""}</p>}
          <p role="status" className="mt-3 text-paragraph-sm text-text-strong-950 empty:hidden">{busy || (done && <>Added: {done} <a className="text-primary-base underline underline-offset-2" href={people ? "/leads" : "/leads?tab=companies"}>Open Leads</a></>)}</p>
          {(everySite.length > 0 || emails.length > 0) && (
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-paragraph-sm">
              <span className="text-text-sub-600">Next:</span>
              {([sites.length && ["Find their emails", SITES_KEY, sites, "/find?tab=websites"], everySite.length && ["Write through their websites", SITES_FOR_CONTACT, everySite, "/website-contact"], everySite.length && ["Read buying signals", SITES_FOR_SIGNALS, everySite, "/find?tab=signals"], emails.length && ["Check the emails", EMAILS_TO_CHECK, emails, "/toolbox/live-email-check"]].filter(Boolean) as Array<[string, string, string[], string]>).map(([label, key, lines, to]) => <button key={to} type="button" disabled={Boolean(busy)} onClick={() => send(key, lines, to)} className="text-primary-base underline-offset-2 hover:underline focus-visible:underline disabled:opacity-50">{label}</button>)}
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-paragraph-sm text-error-base">{error}</p>}
        </Modal.Body>
        <Modal.Footer className="flex-wrap justify-start gap-2">
          {leads.length > 0 && !done && <Button.Root size="small" disabled={Boolean(busy)} onClick={addToLeads}><Button.Icon as={RiUserAddLine} />Add to Leads</Button.Root>}
          <Button.Root size="small" variant="neutral" mode="stroke" disabled={Boolean(busy)} onClick={openAsTable}><Button.Icon as={RiTable2} />Open as a table</Button.Root>
          <Button.Root size="small" variant="neutral" mode="stroke" disabled={Boolean(busy)} onClick={() => saveCsv(results)}><Button.Icon as={RiDownloadLine} />Download CSV</Button.Root>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}
