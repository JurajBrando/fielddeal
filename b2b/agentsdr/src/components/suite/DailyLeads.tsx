"use client";

import { useState } from "react";
import Link from "next/link";
import { RiPlayLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { cn } from "@/utils/cn";
import type { DailyTab } from "./contactStates";
import type { Feed, Finding, Job, WatchedPage } from "./deskTypes";
import { Empty, Field, Problem, RunNote, Site, Tabs, day, desk, link, number, plural, useDesk, words } from "./deskUi";
import { openResults } from "./results";

/** What each job is called and says here, in place of Lead Studio's own wording. */
const JOBS: Record<string, { name: string; text: string; risk?: boolean }> = {
  new_domains: { name: "New websites", text: "Domains registered today, by ending and by words in the name. Data: smet.cz, CC BY 4.0." },
  ads_transparency: { name: "Companies buying Google ads", text: "The week's advertisers from Google's ad transparency reports, by words in their name." },
  hiring_signals: { name: "Companies hiring", text: "Today's tech job ads, by words in the job title. Mostly US companies." },
  bankruptcy_watch: { name: "Insolvencies", text: "US filings (SEC) or UK notices (the Gazette). Marks companies you already have." },
  page_changes: { name: "Page changes", text: "Looks at the pages you watch and says what changed: prices, job ads, branches." },
  hot_list: { name: "Hot list", text: "Puts the day's strongest signals with the offer each one suits." },
  phishing_watch: { name: "Phishing sites", text: "New addresses from the public phishing lists. The brand watch looks through them.", risk: true },
  brand_watch: { name: "Brand watch", text: "Checks which lookalikes of your watched brands exist.", risk: true },
  scam_radar: { name: "Fake-shop radar", text: "Compares today's new domains with your watched brands. Data: smet.cz, CC BY 4.0.", risk: true },
  fake_shop_discover: { name: "New certificates", text: "Asks the public certificate list which sites carry your watched brands' names.", risk: true },
  dork_sweep: { name: "Google searches for fake shops", text: "Searches such as “brand official store”. It needs a Serper key.", risk: true },
};
const LABELS: Record<string, string> = { tlds: "Endings", keywords: "Words", limit: "At most", signal_limit: "Shown at most", regions: "Countries (two letters)", min_impressions: "Ads shown at least", titles: "Words in the job title", ignore_companies: "Leave out companies with", days: "Days back", provider: "Source (sec or gazette)", min_liabilities: "Debt of at least", brands: "Brands (empty: the ones you watch)", own: "Your own websites", source: "List of domains (its address)", brands_per_run: "Brands each time", candidates_per_brand: "Names checked for each", min_score: "Lowest score shown" };


export function DailyLeads({ tab }: { tab: DailyTab }) {
  return (
    <PageContainer>
      <PageHeader title="Daily leads" description="Fresh companies each morning from public lists: who's hiring, advertising, just starting or changing." />
      <Tabs label="Daily leads" current={tab} href={(to) => `/daily?tab=${to}`} tabs={[["found", "Found"], ["jobs", "What to look for"], ["pages", "Watched pages"]]} />
      {tab === "jobs" ? <Jobs risk={false} /> : tab === "pages" ? <Pages /> : <Found risk={false} />}
    </PageContainer>
  );
}

export function Found({ risk }: { risk: boolean }) {
  const [kind, setKind] = useState("");
  const [days, setDays] = useState(7);
  const { data, problem } = useDesk<Feed>("feed.list", { risk, kind, days }, () => false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const rows = data?.rows ?? [];
  const taken = picked.size ? rows.filter((row) => picked.has(row.id)) : rows;
  const save = () => openResults(`${risk ? "fake shops" : "daily leads"}.csv`, ["company", "domain", "signal", "detail", "offer", "source", "found"], taken.map((row) => [row.company, row.domain, data!.labels[row.kind] ?? row.kind, row.detail || row.title, row.offer, row.url, day(row.ts)]));
  return (
    <>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <Field label="Show"><select value={kind} onChange={(event) => setKind(event.target.value)} className={fieldClass}><option value="">Everything</option>{Object.entries(data?.counts ?? {}).map(([key, n]) => <option key={key} value={key}>{data!.labels[key]} ({number(n)})</option>)}</select></Field>
        <Field label="From"><select value={days} onChange={(event) => setDays(Number(event.target.value))} className={fieldClass}>{[1, 7, 30, 90].map((n) => <option key={n} value={n}>{n === 1 ? "The last day" : `The last ${n} days`}</option>)}</select></Field>
        {rows.length > 0 && <Button.Root size="small" className="ml-auto" onClick={save}>Save {picked.size || number(rows.length)}</Button.Root>}
      </div>
      <Problem text={problem} />
      {data && (
        <Frame className="mt-4">
          <FramePanel className="p-0 sm:p-0">
            {rows.length === 0 ? <Empty title="Nothing found yet">{risk ? <>Add a brand, then check it, or turn on a daily job below.</> : <>Turn on what to look for under <Link href="/daily?tab=jobs" className={link}>What to look for</Link>. Each job runs every morning, or now if you like.</>}</Empty> : (
              <ul className="divide-y divide-stroke-soft-200">{rows.slice(0, 300).map((row) => <FoundRow key={row.id} row={row} label={data.labels[row.kind]} picked={picked.has(row.id)} onPick={(on) => setPicked((now) => { const next = new Set(now); if (on) next.add(row.id); else next.delete(row.id); return next; })} />)}</ul>
            )}
          </FramePanel>
          {rows.length > 0 && <FrameFooter>{risk ? "A match on the name isn't proof. Look at the site before you report it." : "The ones that suit an active offer come first. Most have no email yet: save them, then find their emails or write through their website."}{data.total > 300 && ` The first 300 of ${number(data.total)} are shown.`}</FrameFooter>}
        </Frame>
      )}
    </>
  );
}

function FoundRow({ row, label, picked, onPick }: { row: Finding; label: string; picked: boolean; onPick: (on: boolean) => void }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3 sm:px-5">
      <input type="checkbox" checked={picked} onChange={(event) => onPick(event.target.checked)} aria-label={`Choose ${row.company || row.domain}`} className="mt-1 size-4 shrink-0 accent-primary-base" />
      <div className="min-w-0 flex-1">
        <p className="text-label-sm text-text-strong-950">{row.company || row.domain}{row.company && row.domain && <span className="ml-2 font-normal"><Site domain={row.domain} /></span>}</p>
        <p className="mt-0.5 whitespace-pre-line break-words text-paragraph-sm text-text-sub-600">{label}{(row.detail || row.title) && row.title !== row.domain && `: ${row.detail || row.title}`}{/^https?:/.test(row.url) && <> <a href={row.url} target="_blank" rel="noreferrer" className={link}>Source</a></>}</p>
      </div>
      <div className="shrink-0 text-right text-paragraph-xs text-text-sub-600"><p>{day(row.ts)}</p>{row.fit > 0 && <p className="mt-0.5 text-text-strong-950" title={`Matched on ${row.matched.join(", ")}`}>Suits {row.offer.split(" - ")[0]}</p>}</div>
    </li>
  );
}

export function Jobs({ risk }: { risk: boolean }) {
  const { data, problem, load, setProblem } = useDesk<{ jobs: Job[] }>("jobs.list", {}, (d) => d.jobs.some((job) => job.run.running));
  const jobs = (data?.jobs ?? []).filter((job) => JOBS[job.key] && Boolean(JOBS[job.key].risk) === risk);
  const [saving, setSaving] = useState(false);
  const act = async (work: () => Promise<unknown>, wait = 0) => {
    setSaving(true);
    try {
      await work();
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      await load();
    } catch (error) {
      setProblem(words(error));
    }
    setSaving(false);
  };
  return (
    <div className="mt-5">
      <Problem text={problem} />
      <ul className="divide-y divide-stroke-soft-200 rounded-2xl bg-bg-white-0 ring-1 ring-inset ring-stroke-soft-200 empty:hidden">
        {jobs.map((job) => {
          const { name, text } = JOBS[job.key];
          const found = job.last?.summary.signals ?? job.last?.summary.changed ?? job.last?.summary.new;
          return (
            <li key={job.key} className="px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <label className="flex min-w-0 flex-1 basis-72 items-start gap-3">
                  <input type="checkbox" checked={job.enabled} onChange={(event) => act(() => desk("jobs.save", { key: job.key, enabled: event.target.checked }))} className="mt-0.5 size-4 shrink-0 accent-primary-base" />
                  <span className="min-w-0"><span className="block text-label-sm text-text-strong-950">{name}</span><span className="mt-0.5 block text-paragraph-sm text-text-sub-600">{text}</span></span>
                </label>
                <Button.Root size="xsmall" variant="neutral" mode="stroke" disabled={saving || job.run.running} onClick={() => act(() => desk("jobs.run", { key: job.key }), 700)}><Button.Icon as={RiPlayLine} />Run now</Button.Root>
              </div>
              <div className="mt-2 pl-7">
                <RunNote run={job.run} idle={<span className={cn(job.last?.status === "error" && "text-error-base")}>{job.last ? (job.last.status === "ok" ? `Last run ${day(job.last.ts)}${typeof found === "number" ? `, ${number(found)} new` : ""}.` : `It didn't finish on ${day(job.last.ts)}.`) : "Not run yet."}{job.enabled && job.next > 0 && <span className="text-text-sub-600"> Next {day(job.next)}.</span>}</span>} />
                {Object.keys(job.params).some((key) => LABELS[key]) && <JobSettings job={job} onSave={(change) => act(() => desk("jobs.save", { key: job.key, ...change }))} />}
              </div>
            </li>
          );
        })}
      </ul>
      {data && !risk && <p className="mt-3 text-paragraph-xs text-text-sub-600">Jobs run while this app is running. On your own computer, one that was missed runs when you next start it.</p>}
    </div>
  );
}

function JobSettings({ job, onSave }: { job: Job; onSave: (change: object) => void }) {
  const [weekly] = job.schedule.split(" ");
  const [time, setTime] = useState(job.schedule.split(" ").pop() ?? "06:00");
  const keys = Object.keys(job.params).filter((key) => LABELS[key]);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((key) => [key, Array.isArray(job.params[key]) ? (job.params[key] as string[]).join(", ") : String(job.params[key] ?? "")])));
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const params = Object.fromEntries(keys.map((key) => [key, Array.isArray(job.params[key]) ? values[key].split(",").map((word) => word.trim()).filter(Boolean) : typeof job.params[key] === "number" ? Number(values[key]) || 0 : values[key].trim()]));
    onSave({ params, schedule: weekly === "weekly" ? `weekly ${job.schedule.split(" ")[1]} ${time}` : `daily ${time}` });
  };
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-paragraph-sm text-text-sub-600">Settings</summary>
      <form onSubmit={submit} className="mt-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={weekly === "weekly" ? "Time, once a week" : "Time each day"}><input type="time" value={time} onChange={(event) => setTime(event.target.value)} required className={fieldClass} /></Field>
          {keys.map((key) => <Field key={key} label={LABELS[key]} hint={Array.isArray(job.params[key]) ? "Separated by commas" : undefined}><input type={typeof job.params[key] === "number" ? "number" : "text"} min={0} step="any" value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} className={fieldClass} /></Field>)}
        </div>
        <Button.Root type="submit" size="xsmall" variant="neutral" mode="stroke" className="mt-3">Save</Button.Root>
      </form>
    </details>
  );
}

function Pages() {
  const { data, problem, load, setProblem } = useDesk<{ pages: WatchedPage[] }>("jobs.list", {}, () => false);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await load();
    } catch (error) {
      setProblem(words(error));
    }
  };
  return (
    <>
      <Frame className="mt-5">
        <FrameHeader title="Watch a page" description="A competitor's price list, a customer's job ads, a chain's branches. What changes shows up under Found." />
        <FramePanel>
          <form onSubmit={(event) => { event.preventDefault(); void act(async () => { const { added } = await desk<{ added: number }>("pages.add", { urls: typed.split(/\s+/).filter(Boolean) }); await desk("jobs.save", { key: "page_changes", enabled: true }); setTyped(""); setNote(`${plural(added, "page")} added. They're looked at every morning.`); }); }}>
            <Field label="Page addresses" hint="One on each line"><textarea rows={3} value={typed} onChange={(event) => setTyped(event.target.value)} spellCheck={false} placeholder="https://firma.sk/cennik" className={fieldClass} /></Field>
            <div className="mt-3 flex items-center gap-3"><Button.Root type="submit" size="small" disabled={!typed.trim()}>Watch</Button.Root><p role="status" className="text-paragraph-sm text-text-sub-600">{note}</p></div>
          </form>
          <Problem text={problem} />
        </FramePanel>
      </Frame>
      {data && data.pages.length > 0 && (
        <ul className="mt-5 divide-y divide-stroke-soft-200 rounded-2xl bg-bg-white-0 ring-1 ring-inset ring-stroke-soft-200">
          {data.pages.map((page) => <li key={page.url} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5"><div className="min-w-0 flex-1 basis-60"><a href={page.url} target="_blank" rel="noreferrer" className={`${link} block truncate text-paragraph-sm`}>{page.url.replace(/^https?:\/\//, "")}</a><p className={cn("text-paragraph-xs", page.error ? "text-error-base" : "text-text-sub-600")}>{page.error ? "It didn't open last time." : page.checked_ts ? `Looked at ${day(page.checked_ts)}${page.changed_ts ? `, last changed ${day(page.changed_ts)}` : ", no change yet"}` : "Not looked at yet"}</p></div><Button.Root size="xsmall" variant="neutral" mode="ghost" onClick={() => act(() => desk("pages.remove", { url: page.url }))}>Stop watching</Button.Root></li>)}
        </ul>
      )}
    </>
  );
}
