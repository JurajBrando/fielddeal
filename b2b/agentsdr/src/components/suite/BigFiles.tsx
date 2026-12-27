"use client";

import { useEffect, useState } from "react";
import { RiAddLine, RiCloseLine, RiDatabase2Line } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import type { DeskSettings } from "./deskTypes";
import { Field, KeyField, Problem, desk, link, number, plural, words } from "./deskUi";
import { openResults } from "./results";

type Table = { name: string; columns: string[] };
type Filter = { column: string; how: "has" | "is" | "filled"; value: string };
type Rows = { columns: string[]; rows: string[][]; more: boolean };

/** `preset` is the dataset this app was set up with, as owner/name/file. */
export function BigFiles({ dataset: preset }: { dataset: string }) {
  const [from, setFrom] = useState<"dataset" | "path">(preset ? "dataset" : "path");
  const [dataset, setDataset] = useState(preset.split("/").slice(0, 2).join("/"));
  const [file, setFile] = useState(preset.split("/").slice(2).join("/"));
  const [path, setPath] = useState("");
  const [here, setHere] = useState<{ roots: string[]; hf_token: boolean } | null>(null);
  const [tables, setTables] = useState<Table[]>([]);
  const [opened, setOpened] = useState<object>({});
  const [table, setTable] = useState("");
  const [filters, setFilters] = useState<Filter[]>([]);
  const [most, setMost] = useState(1000);
  const [found, setFound] = useState<Rows | null>(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const load = () => desk<{ roots: string[]; hf_token: boolean }>("files.here").then(setHere, (error) => setProblem(words(error)));
  useEffect(() => { void load(); }, []);
  const columns = tables.find((one) => one.name === table)?.columns ?? [];

  const act = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setProblem("");
    try {
      await work();
    } catch (error) {
      setProblem(words(error));
    }
    setBusy("");
  };
  const open = (event: React.FormEvent) => {
    event.preventDefault();
    const where = from === "path" ? { path } : { dataset, file };
    void act("Opening the file…", async () => {
      setTables([]);
      setFound(null);
      const answer = await desk<{ tables: Table[] }>("files.look", where);
      setOpened(where);
      setTables(answer.tables);
      choose(answer.tables[0]);
    });
  };
  const choose = (one: Table) => {
    setTable(one.name);
    setFound(null);
    const column = (pattern: RegExp) => one.columns.find((name) => pattern.test(name));
    const country = column(/country|krajina/i);
    const email = column(/e-?mail/i);
    setFilters([...(country ? [{ column: country, how: "has" as const, value: "" }] : []), ...(email ? [{ column: email, how: "filled" as const, value: "" }] : [])]);
  };
  const search = (limit: number) => desk<Rows>("files.search", { ...opened, table, filters: filters.filter((filter) => filter.column), limit });
  const change = (at: number, to: Partial<Filter>) => setFilters(filters.map((filter, index) => (index === at ? { ...filter, ...to } : filter)));

  return (
    <div className="space-y-5">
      <Frame>
        <FrameHeader title="Search a big contact file" description="Files of many gigabytes, without uploading or loading them whole: DuckDB, Parquet, CSV, JSON or SQLite." />
        <FramePanel>
          <form onSubmit={open}>
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-paragraph-sm text-text-strong-950"><legend className="sr-only">Where the file is</legend>
              <label className="flex items-center gap-2"><input type="radio" checked={from === "dataset"} onChange={() => setFrom("dataset")} className="size-4 accent-primary-base" />On Hugging Face</label>
              <label className="flex items-center gap-2"><input type="radio" checked={from === "path"} onChange={() => setFrom("path")} className="size-4 accent-primary-base" />On this app&apos;s computer</label>
            </fieldset>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {from === "dataset" ? (
                <>
                  <Field label="Dataset"><input value={dataset} required placeholder="owner/name" onChange={(event) => setDataset(event.target.value)} spellCheck={false} className={fieldClass} /></Field>
                  <Field label="File in it"><input value={file} required placeholder="contacts.duckdb" onChange={(event) => setFile(event.target.value)} spellCheck={false} className={fieldClass} /></Field>
                </>
              ) : <Field className="sm:col-span-2" label="The file's full address" hint={here && (here.roots.length ? `It can be anywhere in ${here.roots.join(", ")}` : "This server wasn't given a folder to read from.")}><input value={path} onChange={(event) => setPath(event.target.value)} spellCheck={false} placeholder="C:\Users\you\Desktop\leads.duckdb" className={fieldClass} /></Field>}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3"><Button.Root type="submit" size="medium" disabled={Boolean(busy)}><Button.Icon as={RiDatabase2Line} />Open</Button.Root><p role="status" className="text-paragraph-sm text-text-sub-600">{busy}</p></div>
          </form>
          <Problem text={problem} />
          {from === "dataset" && here && <div className="mt-5 border-t border-stroke-soft-200 pt-4"><KeyField name="hf_token" label="Hugging Face token" has={here.hf_token} onSaved={load} hint={<>A private or restricted dataset needs one. Make a “read” token at <a href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer" className={link}>huggingface.co/settings/tokens</a>.</>} /></div>}

          {tables.length > 0 && (
            <form className="mt-5 border-t border-stroke-soft-200 pt-4" onSubmit={(event) => { event.preventDefault(); void act("Searching. A big file can take a few minutes…", async () => setFound(await search(100))); }}>
              {tables.length > 1 && <Field label="Table" className="mb-4 max-w-sm"><select value={table} onChange={(event) => choose(tables.find((one) => one.name === event.target.value)!)} className={fieldClass}>{tables.map((one) => <option key={one.name}>{one.name}</option>)}</select></Field>}
              <p className="text-label-sm text-text-strong-950">Keep rows where</p>
              <div className="mt-2 space-y-2">
                {filters.map((filter, at) => (
                  <div key={at} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.4fr)_auto] items-center gap-2">
                    <select aria-label="Column" value={filter.column} onChange={(event) => change(at, { column: event.target.value })} className={fieldClass}>{columns.map((name) => <option key={name}>{name}</option>)}</select>
                    <select aria-label="How" value={filter.how} onChange={(event) => change(at, { how: event.target.value as Filter["how"] })} className={fieldClass}><option value="has">contains</option><option value="is">is exactly</option><option value="filled">isn&apos;t empty</option></select>
                    {filter.how === "filled" ? <span /> : <input aria-label="Value" value={filter.value} onChange={(event) => change(at, { value: event.target.value })} placeholder={filter.how === "has" ? "slovak, czech (any of them)" : ""} className={fieldClass} />}
                    <Button.Root type="button" size="xsmall" variant="neutral" mode="ghost" aria-label="Remove this rule" onClick={() => setFilters(filters.filter((_, index) => index !== at))}><Button.Icon as={RiCloseLine} /></Button.Root>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3"><Button.Root type="button" size="xsmall" variant="neutral" mode="stroke" onClick={() => setFilters([...filters, { column: columns[0], how: "has", value: "" }])}><Button.Icon as={RiAddLine} />Add a rule</Button.Root><Button.Root type="submit" size="small" disabled={Boolean(busy)}>Search</Button.Root></div>
            </form>
          )}
          {found && (
            <div className="mt-5 border-t border-stroke-soft-200 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-label-sm text-text-strong-950">{found.rows.length === 0 ? "Nothing matched" : found.more ? "The first 100 matches" : plural(found.rows.length, "match", "matches")}</p>
                {found.rows.length > 0 && <><select aria-label="How many to take" value={most} onChange={(event) => setMost(Number(event.target.value))} className={`${fieldClass} w-auto`}>{[100, 1000, 5000, 20000].map((n) => <option key={n} value={n}>Take {number(n)}</option>)}</select><Button.Root type="button" size="small" disabled={Boolean(busy)} onClick={() => act("Fetching the rows…", async () => { const all = await search(most); openResults(`${table}.csv`, all.columns, all.rows); })}>Save results</Button.Root></>}
              </div>
              {found.rows.length > 0 && <div className="mt-3 max-h-96 overflow-auto rounded-lg ring-1 ring-inset ring-stroke-soft-200"><table className="w-full text-left text-paragraph-xs"><thead className="sticky top-0 bg-bg-weak-50 text-text-sub-600"><tr>{found.columns.map((name) => <th key={name} className="whitespace-nowrap px-2.5 py-2 font-medium">{name}</th>)}</tr></thead><tbody className="divide-y divide-stroke-soft-200">{found.rows.map((row, at) => <tr key={at}>{row.map((value, index) => <td key={index} title={value} className="max-w-56 truncate px-2.5 py-1.5 text-text-strong-950">{value}</td>)}</tr>)}</tbody></table></div>}
            </div>
          )}
        </FramePanel>
        <FrameFooter>Only use contacts you may lawfully write to. For people in the EU that means a reason under GDPR, and stopping when they ask.</FrameFooter>
      </Frame>
      <Manyreach />
    </div>
  );
}

function Manyreach() {
  const [has, setHas] = useState(false);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const load = () => desk<DeskSettings>("settings.get").then((settings) => setHas(settings.keys.manyreach), () => undefined);
  useEffect(() => { void load(); }, []);
  const act = async (work: () => Promise<void>) => {
    setProblem("");
    try {
      await work();
    } catch (error) {
      setProblem(words(error));
    }
    setBusy("");
  };
  const prospects = () => act(async () => {
    const all: Array<Record<string, string>> = [];
    for (let page = 1, more = true; more && page <= 50; page += 1) {
      setBusy(`Reading prospects, ${number(all.length)} so far…`);
      const answer = await desk<{ rows: Array<Record<string, string>>; more: boolean }>("manyreach.prospects", { page });
      all.push(...answer.rows);
      more = answer.more;
    }
    if (!all.length) return setProblem("There are no prospects in that account.");
    const columns = ["email", "full_name", "job_title", "company", "domain", "phone", "country"];
    openResults("manyreach prospects.csv", columns, all.map((row) => [row.email, `${row.first_name} ${row.last_name}`.trim(), row.title, row.company, row.domain, row.phone, row.country]));
  });
  const senders = () => act(async () => {
    setBusy("Reading senders…");
    const { rows } = await desk<{ rows: Array<Record<string, string>> }>("manyreach.senders");
    if (!rows.length) return setProblem("There are no senders in that account.");
    openResults("manyreach mailboxes.csv", ["email", "password", "from_name", "smtp_host", "smtp_port", "imap_host", "imap_port", "daily_limit"], rows.map((row) => [row.email, "", row.name, row.smtp_host, row.smtp_port, row.imap_host, row.imap_port, row.daily_limit]));
  });
  return (
    <Frame>
      <FrameHeader title="Manyreach" description="Bring over the prospects and mailboxes you have there." />
      <FramePanel>
        <KeyField name="manyreach" label="API key" has={has} onSaved={load} hint="From Manyreach, under Settings > API." />
        <div className="mt-4 flex flex-wrap items-center gap-2"><Button.Root size="small" variant="neutral" mode="stroke" disabled={!has || Boolean(busy)} onClick={prospects}>Get prospects</Button.Root><Button.Root size="small" variant="neutral" mode="stroke" disabled={!has || Boolean(busy)} onClick={senders}>Get mailboxes</Button.Root><p role="status" className="text-paragraph-sm text-text-sub-600">{busy}</p></div>
        <Problem text={problem} />
      </FramePanel>
      <FrameFooter>Manyreach never gives passwords out. Save the mailboxes as a CSV, fill in the password column, then import it under Settings &gt; Email accounts.</FrameFooter>
    </Frame>
  );
}
