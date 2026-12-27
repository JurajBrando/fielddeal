"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RiGlobalLine, RiMapPinLine, RiSearchLine, RiStopCircleLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { domainOf } from "@/lib/suite/leadRows";
import { crawls, searchCrawl, type CrawlPlace, type CrawlProgress, type CrawlQuery, type CrawlRow } from "./commonCrawl";
import { TRADES, searchOsm, tagsFor, type OsmRow } from "./openStreetMap";
import { SITES_KEY, openResults } from "./results";

const number = (value: number) => value.toLocaleString("en-US");
const stopped = (error: unknown) => error instanceof DOMException && error.name === "AbortError";
const message = (error: unknown) => (error instanceof TypeError ? "The connection failed. Check the internet and try again." : error instanceof Error ? error.message : "Something went wrong. Try again.");

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block min-w-0 text-label-sm text-text-strong-950">{label}<span className="mt-1.5 block">{children}</span>{hint && <span className="mt-1 block text-paragraph-xs text-text-sub-600">{hint}</span>}</label>;
}

/** Rows as they come in, and the button that hands them on. */
function Found({ columns, rows, name, extra }: { columns: Array<[string, string]>; rows: Array<Record<string, string>>; name: string; extra?: ReactNode }) {
  if (!rows.length) return null;
  const file = () => openResults(`${name}.csv`, columns.map(([key]) => key), rows.map((row) => columns.map(([key]) => row[key] ?? "")));
  return (
    <div className="mt-5 border-t border-stroke-soft-200 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-label-sm text-text-strong-950">{number(rows.length)} found</p>
        {extra}
        <Button.Root type="button" size="small" onClick={file}>Save results</Button.Root>
      </div>
      <div className="mt-3 max-h-[32rem] overflow-auto rounded-lg ring-1 ring-inset ring-stroke-soft-200">
        <table className="w-full text-left text-paragraph-sm">
          <thead className="sticky top-0 bg-bg-weak-50"><tr>{columns.map(([key, label]) => <th key={key} className="whitespace-nowrap px-3 py-2 text-label-xs text-text-sub-600">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-stroke-soft-200">
            {rows.slice(0, 300).map((row, at) => <tr key={at}>{columns.map(([key]) => <td key={key} className="max-w-64 truncate px-3 py-2 text-text-strong-950" title={row[key]}>{/^https?:\/\//.test(row[key] ?? "") ? <a href={row[key]} target="_blank" rel="noreferrer" className="text-primary-base underline-offset-2 hover:underline">{row[key].replace(/^https?:\/\/(www\.)?/, "")}</a> : row[key]}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {rows.length > 300 && <p className="mt-2 text-paragraph-xs text-text-sub-600">The first 300 are shown. Saving takes them all.</p>}
    </div>
  );
}

const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="mt-3 text-paragraph-sm text-error-base">{text}</p> : null);

export function CommonCrawlTool() {
  const [list, setList] = useState<Array<{ id: string; name: string }>>([]);
  const [index, setIndex] = useState("");
  const [ending, setEnding] = useState("sk");
  const [starts, setStarts] = useState("");
  const [words, setWords] = useState("");
  const [need, setNeed] = useState<CrawlQuery["need"]>("email");
  const [want, setWant] = useState(100);
  const [rows, setRows] = useState<CrawlRow[]>([]);
  const [progress, setProgress] = useState<CrawlProgress | null>(null);
  const [place, setPlace] = useState<CrawlPlace | null>(null);
  const [asked, setAsked] = useState<CrawlQuery | null>(null);
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(false);
  const [problem, setProblem] = useState("");
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    crawls().then((found) => {
      setList(found);
      setIndex((now) => now || found[0]?.id || "");
    }, (error) => setProblem(message(error)));
    return () => running.current?.abort();
  }, []);

  const search = async (query: CrawlQuery, from: CrawlPlace | null) => {
    running.current?.abort();
    const control = new AbortController();
    running.current = control;
    setBusy(true);
    setEnded(false);
    setProblem("");
    setAsked(query);
    if (!from) {
      setRows([]);
      setPlace(null);
    }
    setProgress(null);
    // Kept as it goes along, so a stopped search can go on from where it was.
    try {
      const result = await searchCrawl(query, from, { row: (row) => setRows((now) => (now.some((one) => one.domain === row.domain) ? now : [...now, row])), progress: setProgress, place: setPlace }, control.signal);
      setPlace(result.place);
      setEnded(result.done);
    } catch (error) {
      if (!stopped(error) && running.current === control) setProblem(message(error));
    }
    if (running.current === control) setBusy(false);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!index) return setProblem("The list of crawls hasn't loaded yet.");
    if (!/^[.*]*[a-z]{2,}(\.[a-z]{2,})?$/i.test(ending.trim())) return setProblem("Write a domain ending, such as sk or co.uk.");
    void search({ index, ending: ending.trim(), starts: starts.trim(), words: words.split(/[\s,;]+/).filter(Boolean), need, want }, null);
  };

  return (
    <Frame>
      <FrameHeader title="Search Common Crawl" description="A free copy of billions of web pages. This lists companies by their domain and reads the emails and phones off their contact pages." />
      <FramePanel>
        <form onSubmit={submit}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Domain ending" hint="sk, cz, de, co.uk"><input value={ending} onChange={(event) => setEnding(event.target.value)} autoCapitalize="none" spellCheck={false} className={fieldClass} /></Field>
            <Field label="Domain starts with (optional)" hint="The quickest way to narrow it: brany finds brany-x.sk"><input value={starts} onChange={(event) => setStarts(event.target.value)} autoCapitalize="none" spellCheck={false} className={fieldClass} /></Field>
            <Field label="Words in the address (optional)" hint="Any of them, in the domain or a page: ploty zamocnictvo"><input value={words} onChange={(event) => setWords(event.target.value)} autoCapitalize="none" spellCheck={false} className={fieldClass} /></Field>
            <Field label="Keep companies with"><select value={need} onChange={(event) => setNeed(event.target.value as CrawlQuery["need"])} className={fieldClass}><option value="email">An email</option><option value="phone">A phone</option><option value="either">An email or a phone</option><option value="none">Anything, even no contact</option></select></Field>
            <Field label="Stop after"><select value={want} onChange={(event) => setWant(Number(event.target.value))} className={fieldClass}>{[50, 100, 250, 500, 1000, 5000].map((n) => <option key={n} value={n}>{number(n)} companies</option>)}</select></Field>
            <Field label="Crawl"><select value={index} onChange={(event) => setIndex(event.target.value)} className={fieldClass}>{list.length ? list.map((crawl) => <option key={crawl.id} value={crawl.id}>{crawl.name}</option>) : <option value="">Loading…</option>}</select></Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {busy ? <Button.Root type="button" variant="neutral" mode="stroke" size="medium" onClick={() => { running.current?.abort(); setBusy(false); }}><Button.Icon as={RiStopCircleLine} />Stop</Button.Root> : <Button.Root type="submit" size="medium"><Button.Icon as={RiSearchLine} />Search</Button.Root>}
            {!busy && asked && place && !ended && <Button.Root type="button" variant="neutral" mode="stroke" size="medium" onClick={() => void search(asked, place)}>Find {number(asked.want)} more</Button.Root>}
          </div>
        </form>
        <p role="status" className="mt-3 text-paragraph-sm text-text-sub-600 empty:hidden">
          {busy && !progress && "Finding where they start in the list…"}
          {progress && `${number(progress.sites)} websites looked at, ${number(progress.read)} contact pages read.`}
          {ended && ` That was the whole list${rows.length ? "." : ": nothing matched. Try fewer words, or keep companies with no contact too."}`}
        </p>
        <Problem text={problem} />
        <Found name={`common-crawl-${ending.trim()}${starts && `-${starts.trim()}`}`} rows={rows} columns={[["domain", "Domain"], ["company", "Company"], ["email", "Email"], ["phone", "Phone"], ["page", "Page"], ["title", "Page title"], ["otherEmails", "Other emails"], ["seen", "Seen on"]]} />
      </FramePanel>
      <FrameFooter>It goes through the list in alphabetical order. The companies&apos; own websites aren&apos;t visited: the pages come from the copy, so a contact can be a few months old.</FrameFooter>
    </Frame>
  );
}

export function StreetMapTool() {
  const [what, setWhat] = useState("");
  const [where, setWhere] = useState("");
  const [limit, setLimit] = useState(500);
  const [contact, setContact] = useState(true);
  const [found, setFound] = useState<{ place: string; rows: OsmRow[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const rows = useMemo(() => found?.rows.filter((row) => !contact || row.phone || row.email || row.website) ?? [], [found, contact]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!tagsFor(what).length || !where.trim()) return setProblem("Write what to look for and where.");
    running.current = new AbortController();
    setBusy(true);
    setProblem("");
    setFound(null);
    try {
      setFound(await searchOsm(what, where.trim(), limit, running.current.signal));
    } catch (error) {
      if (!stopped(error)) setProblem(message(error));
    }
    setBusy(false);
  };

  return (
    <Frame>
      <FrameHeader title="Search OpenStreetMap" description="The free map that people keep up to date by hand. Smaller than Overture, and often better for trades." />
      <FramePanel>
        <form onSubmit={submit} className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="What" hint="A trade from the list, or any word in the name"><input list="osm-trades" value={what} onChange={(event) => setWhat(event.target.value)} placeholder="Roofers" className={fieldClass} /><datalist id="osm-trades">{TRADES.map((trade) => <option key={trade.name} value={trade.name} />)}</datalist></Field>
          <Field label="Where" hint="A country, region or town"><input value={where} onChange={(event) => setWhere(event.target.value)} placeholder="Žilina" className={fieldClass} /></Field>
          <Field label="At most"><select value={limit} onChange={(event) => setLimit(Number(event.target.value))} className={fieldClass}>{[200, 500, 1000, 5000].map((n) => <option key={n} value={n}>{number(n)}</option>)}</select></Field>
          <div className="sm:pt-[1.625rem]">{busy ? <Button.Root type="button" variant="neutral" mode="stroke" size="medium" onClick={() => running.current?.abort()}><Button.Icon as={RiStopCircleLine} />Stop</Button.Root> : <Button.Root type="submit" size="medium"><Button.Icon as={RiMapPinLine} />Search</Button.Root>}</div>
        </form>
        <label className="mt-3 flex items-center gap-2 text-paragraph-sm text-text-sub-600"><input type="checkbox" checked={contact} onChange={(event) => setContact(event.target.checked)} className="size-4 accent-primary-base" />Only with a phone, email or website</label>
        <p role="status" className="mt-3 text-paragraph-sm text-text-sub-600 empty:hidden">{busy ? "Searching. A whole country can take a minute." : found && (found.rows.length ? `${number(found.rows.length)} on the map in ${found.place}, ${number(rows.length)} shown.` : `Nothing like that is on the map in ${found.place}.`)}</p>
        <Problem text={problem} />
        <Found name={`openstreetmap-${what}-${where}`} rows={rows} columns={[["name", "Business"], ["category", "Kind"], ["city", "Town"], ["street", "Street"], ["phone", "Phone"], ["email", "Email"], ["website", "Website"], ["map", "On the map"]]} />
      </FramePanel>
      <FrameFooter>© OpenStreetMap contributors, under the Open Database License.</FrameFooter>
    </Frame>
  );
}

type SiteRow = { domain: string; company: string; email: string; phone: string; otherEmails: string; page: string; note: string };
const MOST_SITES = 2000;

export function WebsitesTool() {
  const [typed, setTyped] = useState("");
  const [rows, setRows] = useState<SiteRow[]>([]);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const running = useRef<AbortController | null>(null);
  useEffect(() => {
    try {
      const carried = sessionStorage.getItem(SITES_KEY);
      sessionStorage.removeItem(SITES_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- what the results window passed on; only the browser has it
      if (carried) setTyped(carried);
    } catch { /* no storage: nothing carried over */ }
    return () => running.current?.abort();
  }, []);
  const domains = useMemo(() => [...new Set(typed.split(/[\s,;]+/).map((word) => domainOf(word.includes("@") ? word.split("@")[1] : word)).filter((domain): domain is string => Boolean(domain)))].slice(0, MOST_SITES), [typed]);
  const withContact = rows.filter((row) => row.email || row.phone);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!domains.length) return setProblem("Paste at least one website, such as firma-vzor.sk.");
    const control = new AbortController();
    running.current = control;
    setBusy(true);
    setProblem("");
    setRows([]);
    setTotal(domains.length);
    const queue = Array.from({ length: Math.ceil(domains.length / 4) }, (_, at) => domains.slice(at * 4, at * 4 + 4));
    const worker = async () => {
      for (let group = queue.shift(); group && !control.signal.aborted; group = queue.shift()) {
        const response = await fetch("/api/suite/website", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ domains: group }), signal: control.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "The server didn't answer. Try again.");
        setRows((now) => [...now, ...(data.results as Array<{ domain: string; company: string; emails: string[]; phones: string[]; page: string; error: string | null }>).map((site) => ({ domain: site.domain, company: site.company, email: site.emails[0] ?? "", phone: site.phones[0] ?? "", otherEmails: site.emails.slice(1).join("; "), page: site.page, note: site.error ?? "" }))]);
      }
    };
    try {
      await Promise.all([worker(), worker()]);
    } catch (error) {
      if (!stopped(error)) setProblem(message(error));
      control.abort();
    }
    setBusy(false);
  };

  return (
    <Frame>
      <FrameHeader title="Find contacts on websites" description="Paste a list of companies' websites. It opens each one's front page and contact pages, and picks out the emails and phones." />
      <FramePanel>
        <form onSubmit={submit}>
          <Field label="Websites" hint={domains.length ? `${number(domains.length)} ${domains.length === 1 ? "website" : "websites"}${domains.length === MOST_SITES ? ", the most in one go" : ""}` : "One on each line, or a column pasted from a sheet"}><textarea value={typed} onChange={(event) => setTyped(event.target.value)} rows={6} spellCheck={false} className={fieldClass} placeholder={"firma-vzor.sk\nexample.com"} /></Field>
          <div className="mt-4">{busy ? <Button.Root type="button" variant="neutral" mode="stroke" size="medium" onClick={() => running.current?.abort()}><Button.Icon as={RiStopCircleLine} />Stop</Button.Root> : <Button.Root type="submit" size="medium"><Button.Icon as={RiGlobalLine} />Find contacts</Button.Root>}</div>
        </form>
        <p role="status" className="mt-3 text-paragraph-sm text-text-sub-600 empty:hidden">{total > 0 && `${number(rows.length)} of ${number(total)} read, ${number(withContact.length)} with a contact.`}</p>
        <Problem text={problem} />
        <Found name="website-contacts" rows={rows} columns={[["domain", "Website"], ["company", "Company"], ["email", "Email"], ["phone", "Phone"], ["otherEmails", "Other emails"], ["page", "Page"], ["note", "Note"]]} />
      </FramePanel>
      <FrameFooter>Sites that ask robots to stay out (robots.txt) are left alone.</FrameFooter>
    </Frame>
  );
}
