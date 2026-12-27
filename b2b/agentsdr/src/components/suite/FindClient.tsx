"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RiDownloadLine, RiExternalLinkLine, RiSearchEyeLine, RiSearchLine, RiStopCircleLine, RiUserAddLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { ErrorState, fieldClass } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { cn } from "@/utils/cn";
import { FIND_TABS, type FindTab } from "./findTabs";
import { domainsIn, expleeSearch } from "./explee";
import { BigFiles } from "./BigFiles";
import { BuyingSignals } from "./BuyingSignals";
import { HunterTool } from "./HunterTool";
import { CommonCrawlTool, StreetMapTool, WebsitesTool } from "./LeadTools";
import { ResultsDialog } from "./ResultsDialog";
import { ToolPanel } from "./ToolPanel";
import type { FinderState, FoundPerson } from "./types";

type Partner = { url: string; name: string } | null;

async function call(body?: object): Promise<Record<string, unknown> & { error?: string }> {
  try {
    const response = await fetch("/api/suite/finder", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    return await response.json();
  } catch {
    return { error: "The server didn't answer. Try again." };
  }
}

const site = (value: string | null | undefined) => (value && /^https?:\/\//i.test(value) ? value : value && /^[\w.-]+\.\w+$/.test(value) ? `https://${value}` : null);
const personName = (p: FoundPerson) => `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.full_name || "No name";

/** Find people: every way to do the same job, as tabs. Finder and Explee work out who to look for; the rest search open data. */
export function FindClient({ available, admin, partner, tab, dataset }: { dataset: string; available: boolean; admin: boolean; partner: Partner; tab: FindTab }) {
  const side = tab === "finder" || tab === "explee";
  return (
    <PageContainer>
      <PageHeader title="Find people" description="Every way to find new customers. Whatever you find can go into Leads, a table or a file." />
      <nav aria-label="Ways to find people" className="mt-5 flex flex-wrap gap-x-5 gap-y-1 border-b border-stroke-soft-200">
        {FIND_TABS.filter(([key]) => key !== "explee" || partner).map(([key, label]) => (
          <Link key={key} href={`/find?tab=${key}`} aria-current={tab === key ? "page" : undefined} className={cn("shrink-0 border-b-2 px-0.5 pb-2.5 text-label-sm outline-none transition focus-visible:ring-2 focus-visible:ring-primary-base", tab === key ? "border-primary-base text-text-strong-950" : "border-transparent text-text-sub-600 hover:text-text-strong-950")}>{label}</Link>
        ))}
      </nav>
      {side ? (
        <div className="mt-6 grid grid-cols-1 items-start gap-4 lg:grid-cols-12 lg:gap-5">
          <div className="min-w-0 lg:col-span-8">
            {tab === "explee" && partner ? <Explee partner={partner} /> : available && admin ? <Finder /> : <Frame><FramePanel><p className="text-paragraph-sm text-text-sub-600">{available ? "Only owners and admins can use the finder: it spends on paid accounts." : "The finder isn't set up on this server."}</p></FramePanel></Frame>}
          </div>
          <aside className="min-w-0 lg:col-span-4"><OtherWays /></aside>
        </div>
      ) : (
        <div className="mt-6 min-w-0">
          {(tab === "signals" || tab === "files") && !(available && admin) ? <p className="text-paragraph-sm text-text-sub-600">{available ? "Only owners and admins can use this." : "The lead desk isn't set up on this server."}</p> : tab === "signals" ? <BuyingSignals /> : tab === "files" ? <BigFiles dataset={dataset} /> : tab === "crawl" ? <CommonCrawlTool /> : tab === "osm" ? <StreetMapTool /> : tab === "websites" ? <div className="space-y-5"><WebsitesTool />{available && admin && <HunterTool />}</div> : <ToolPanel id={tab === "overture" ? "tool-overture-leads" : tab === "domains" ? "tool-domains" : "tool-tech-filter"} />}
        </div>
      )}
      <ResultsDialog />
    </PageContainer>
  );
}

/** A search bar that opens Explee with the search for the domain already running. */
function Explee({ partner }: { partner: NonNullable<Partner> }) {
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const domains = domainsIn(typed);
  return (
    <Frame>
      <FrameHeader title="Search with Explee" description="Type a company's website, usually your own. Explee studies what it sells, works out who buys it, and finds those people." />
      <FramePanel>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!domains.length) return setProblem("Type a website, such as firma-vzor.sk.");
            window.open(expleeSearch(partner.url, domains[0]), "_blank", "noopener");
          }}
        >
          <label htmlFor="explee-domain" className={text}>Website</label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <input id="explee-domain" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(event) => { setTyped(event.target.value); setProblem(""); }} placeholder="Write the domains here" aria-invalid={Boolean(problem) || undefined} aria-describedby="explee-help" className={`${fieldClass} h-10`} />
            <Button.Root type="submit" size="medium" className="shrink-0"><Button.Icon as={RiSearchLine} />Search in Explee</Button.Root>
          </div>
          <p id="explee-help" role={problem ? "alert" : undefined} className={cn("mt-2 text-paragraph-xs", problem ? "text-error-base" : "text-text-sub-600")}>{problem || "Opens Explee in a new tab with the search already running."}</p>
        </form>
        {domains.length > 1 && (
          <div className="mt-4 border-t border-stroke-soft-200 pt-4">
            <p className="text-paragraph-sm text-text-sub-600">Explee searches one website at a time. Open each one:</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {domains.map((domain) => (
                <li key={domain}><Button.Root asChild variant="neutral" mode="stroke" size="xsmall"><a href={expleeSearch(partner.url, domain)} target="_blank" rel="sponsored noopener">{domain}<RiExternalLinkLine className="size-4" aria-label="opens in a new tab" /></a></Button.Root></li>
              ))}
            </ul>
          </div>
        )}
      </FramePanel>
      <FrameFooter>Explee has its own account and prices. This is a partner link: {partner.name} may earn a commission if you sign up. It costs you nothing extra.</FrameFooter>
    </Frame>
  );
}

function OtherWays() {
  const ways = [
    { href: "/linkedin/search", title: "LinkedIn search", text: "Search with your own LinkedIn account, and add people to a campaign." },
    { href: "/tables", title: "Tables", text: "Start from a list of companies and fill in people, emails and phones from 17 data providers." },
    { href: "/toolbox?group=find", title: "More lead sources", text: "Companies that are hiring, just registered, just raised money or won US federal work." },
    { href: "/daily", title: "Daily leads", text: "The same kind of news, collected for you every morning." },
    { href: "/leads", title: "Import a list", text: "Bring people in from a CSV or Excel file." },
  ];
  return (
    <Frame>
      <FrameHeader title="Other ways to find people" />
      <FramePanel>
        <ul className="divide-y divide-stroke-soft-200">
          {ways.map((way) => (
            <li key={way.href} className="py-3 first:pt-0 last:pb-0">
              <Link href={way.href} className="text-label-sm text-text-strong-950 underline-offset-2 hover:underline">{way.title}</Link>
              <p className="mt-0.5 text-paragraph-sm text-text-sub-600">{way.text}</p>
            </li>
          ))}
        </ul>
      </FramePanel>
    </Frame>
  );
}

const text = "block text-label-sm text-text-strong-950";
const hint = "mt-1 block text-paragraph-xs text-text-sub-600";

function Finder() {
  const [data, setData] = useState<FinderState | null>(null);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    const got = (await call()) as unknown as FinderState & { error?: string };
    if (!got.config) return setProblem(got.error || "The finder didn't answer. Try again in a moment.");
    setData(got);
    if (got.state.error) setProblem(got.state.error);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // While it works, look again every two seconds.
  useEffect(() => {
    if (!data?.state.running) return;
    const timer = setTimeout(load, 2000);
    return () => clearTimeout(timer);
  }, [data, load]);

  const act = async (body: object): Promise<Record<string, unknown> | null> => {
    setWorking(true);
    setProblem("");
    setNote("");
    const result = await call(body);
    setWorking(false);
    await load();
    if (result.error) {
      setProblem(result.error);
      return null;
    }
    return result;
  };

  if (!data) return problem ? <ErrorState message={problem} onRetry={() => { setProblem(""); void load(); }} /> : <div role="status" aria-label="Loading" className="h-64 animate-pulse rounded-2xl bg-bg-weak-50" />;

  const { config, state, leads } = data;
  const installing = state.running && state.what === "install";
  const finding = state.running && state.what === "find";
  const ready = config.has_llm_api_key && config.has_bettercontact_api_key && Boolean(config.ai_model && config.product_docs && config.campaign_target);

  return (
    <div className="space-y-4">
      {problem && <ErrorState message={problem} />}
      {!data.installed && (
        <Frame>
          <FrameHeader title="Install the finder" description="A separate download of about 1 GB. Needed once." actions={<Button.Root size="small" disabled={state.running || working} onClick={() => act({ action: "install" })}><Button.Icon as={RiDownloadLine} />{installing ? "Installing…" : "Download and install"}</Button.Root>} />
        </Frame>
      )}

      <Frame>
        <FrameHeader title="What you sell, and to whom" />
        <FramePanel>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              if (await act({ action: "save", ...Object.fromEntries(new FormData(form)) })) {
                setNote("Saved.");
                for (const input of form.querySelectorAll<HTMLInputElement>("input[type=password]")) input.value = "";
              }
            }}
          >
            <label className={text}>What you sell<textarea name="product_docs" rows={4} defaultValue={config.product_docs} className={`${fieldClass} mt-1.5`} placeholder="Made-to-measure steel gates and fences, delivered and installed. What they cost, what makes them better, who already has them." /></label>
            <label className={text}>Who you&apos;re looking for<textarea name="campaign_target" rows={3} defaultValue={config.campaign_target} className={`${fieldClass} mt-1.5`} placeholder="Owners and purchasing managers of construction companies and property developers in Slovakia" /></label>
            <details open={!(config.has_llm_api_key && config.has_bettercontact_api_key)}>
              <summary className="cursor-pointer text-label-sm text-text-strong-950">Accounts it needs</summary>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className={text}>AI model<input name="ai_model" autoComplete="off" defaultValue={config.ai_model} className={`${fieldClass} mt-1.5`} placeholder="provider:model" /><span className={hint}>The provider&apos;s name, a colon and the model&apos;s name, such as openai:… or anthropic:…</span></label>
                <label className={text}>AI key<input name="llm_api_key" type="password" autoComplete="off" className={`${fieldClass} mt-1.5`} placeholder={config.has_llm_api_key ? "Saved. Type to replace it" : ""} /><span className={hint}>From that provider, who bills you for what it uses.</span></label>
                <label className={text}>BetterContact key<input name="bettercontact_api_key" type="password" autoComplete="off" className={`${fieldClass} mt-1.5`} placeholder={config.has_bettercontact_api_key ? "Saved. Type to replace it" : ""} /><span className={hint}>Where the people come from. Each email address costs one credit there.</span></label>
                <label className={text}>Most people from one company<input name="max_per_company" inputMode="numeric" autoComplete="off" defaultValue={config.max_per_company} className={`${fieldClass} mt-1.5`} placeholder="No limit" /></label>
                <label className={`${text} sm:col-span-2`}>AI address<input name="llm_api_base" autoComplete="off" defaultValue={config.llm_api_base} className={`${fieldClass} mt-1.5`} placeholder="Only for a provider of your own" /></label>
              </div>
            </details>
            <div className="flex items-center gap-3"><Button.Root type="submit" size="small" variant="neutral" mode="stroke" disabled={working}>Save</Button.Root><span role="status" className="text-paragraph-sm text-text-sub-600">{note}</span></div>
          </form>
        </FramePanel>
      </Frame>

      <Frame>
        <FrameHeader title="Search" description={ready ? undefined : "Fill in and save the part above first."} />
        <FramePanel>
          <form
            className="flex flex-wrap items-end gap-x-5 gap-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void act({ action: "run", count: Number(form.get("count")), emails: form.get("emails") === "on" });
            }}
          >
            <label className={text}>How many people<input name="count" type="number" min={1} max={100} defaultValue={10} required className={`${fieldClass} mt-1.5 !w-32`} /></label>
            <label className="flex h-9 items-center gap-2 text-paragraph-sm text-text-strong-950"><input name="emails" type="checkbox" className="size-4" />With email addresses (one credit each)</label>
            <Button.Root type="submit" size="small" disabled={!ready || !data.installed || state.running || working}><Button.Icon as={RiSearchEyeLine} />{finding ? "Finding…" : "Find people"}</Button.Root>
            {finding && <Button.Root type="button" size="small" variant="neutral" mode="stroke" onClick={() => act({ action: "stop" })}><Button.Icon as={RiStopCircleLine} />Stop</Button.Root>}
          </form>
          {state.log.length > 0 && <details className="mt-4"><summary className="cursor-pointer text-paragraph-sm text-text-sub-600">What it&apos;s doing</summary><pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap rounded-lg bg-bg-weak-50 p-3 text-paragraph-xs text-text-sub-600">{state.log.join("\n")}</pre></details>}
        </FramePanel>
      </Frame>

      {leads.length > 0 && (
        <Frame>
          <FrameHeader
            title={leads.length === 1 ? "1 person found" : `${leads.length} people found`}
            actions={
              <Button.Root size="small" disabled={working || state.running} onClick={async () => {
                const done = await act({ action: "add" });
                if (done) setNote(`${done.created} added to Leads${done.updated ? `, ${done.updated} already there and updated` : ""}${done.skipped ? `, ${done.skipped} left out with neither an email nor LinkedIn` : ""}.`);
              }}><Button.Icon as={RiUserAddLine} />Add to Leads</Button.Root>
            }
          />
          <FramePanel>
            {note && note !== "Saved." && <p role="status" className="mb-3 text-paragraph-sm text-text-strong-950">{note} <Link href="/leads" className="font-medium text-primary-base underline-offset-2 hover:underline">Open Leads</Link></p>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-paragraph-sm">
                <thead className="text-label-xs text-text-sub-600"><tr>{["Person", "Company", "Email", "Why they fit"].map((h) => <th key={h} className="pb-2 pr-4 font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-stroke-soft-200 align-top text-text-strong-950">
                  {[...leads].reverse().map((p, i) => (
                    <tr key={String(p.lead_id ?? p.linkedin_url ?? i)}>
                      <td className="py-2.5 pr-4">{site(p.linkedin_url) ? <a href={site(p.linkedin_url)!} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">{personName(p)}</a> : personName(p)}<span className="block text-paragraph-xs text-text-sub-600">{p.title}</span></td>
                      <td className="py-2.5 pr-4">{site(p.website) ? <a href={site(p.website)!} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">{p.company || p.website}</a> : p.company}</td>
                      <td className="py-2.5 pr-4">{p.email || <span className="text-text-sub-600">Not bought</span>}</td>
                      <td className="py-2.5 text-text-sub-600">{p.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </FramePanel>
        </Frame>
      )}
    </div>
  );
}
