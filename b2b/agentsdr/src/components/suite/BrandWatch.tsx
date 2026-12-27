"use client";

import { useState } from "react";
import { RiSearchEyeLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import type { BrandTab } from "./contactStates";
import type { Brand, Run } from "./deskTypes";
import { Found, Jobs } from "./DailyLeads";
import { Field, KeyField, Problem, RunNote, Site, Tabs, day, desk, link, useDesk, words } from "./deskUi";


export function BrandWatch({ tab }: { tab: BrandTab }) {
  return (
    <PageContainer>
      <PageHeader title="Brand watch" description="Finds websites that copy a brand: lookalike names, new registrations, phishing lists and fake shops." />
      <Tabs label="Brand watch" current={tab} href={(to) => `/brand-watch?tab=${to}`} tabs={[["brands", "Brands"], ["found", "Found"], ["jobs", "Every day"]]} />
      {tab === "found" ? <Found risk /> : tab === "jobs" ? <Jobs risk /> : <Brands />}
    </PageContainer>
  );
}

function Brands() {
  const { data, problem, load, setProblem } = useDesk<{ brands: Brand[]; run: Run; sweep: Run & { found?: number }; serper: boolean }>("brands.list", {}, (d) => d.run.running || d.sweep.running);
  const [typed, setTyped] = useState("");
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
  const busy = Boolean(saving || data?.run.running || data?.sweep.running);
  return (
    <>
      <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Frame>
          <FrameHeader title="Watch a brand" description="Your own, or a customer's." />
          <FramePanel>
            <form onSubmit={(event) => { event.preventDefault(); void act(async () => { await desk("brands.add", { text: typed }); await desk("jobs.save", { key: "brand_watch", enabled: true }); setTyped(""); }); }}>
              <Field label="Brands" hint="A name and its website on each line"><textarea rows={3} value={typed} onChange={(event) => setTyped(event.target.value)} spellCheck={false} placeholder="Firma Vzor, firma-vzor.sk" className={fieldClass} /></Field>
              <Button.Root type="submit" size="small" className="mt-3" disabled={saving || !typed.trim()}>Watch</Button.Root>
            </form>
            <Problem text={problem} />
          </FramePanel>
        </Frame>
        <Frame>
          <FrameHeader title="Google searches" description="Finds shops that claim to be the brand, such as “brand official store”." />
          <FramePanel>{data && <KeyField name="serper_key" label="Serper key" has={data.serper} onSaved={load} hint={<>From <a href="https://serper.dev" target="_blank" rel="noreferrer" className={link}>serper.dev</a>, a paid service with a free trial. The rest works without it.</>} />}</FramePanel>
        </Frame>
      </div>
      {data && data.brands.length > 0 && (
        <Frame className="mt-5">
          <FrameHeader title="Watched" actions={<Button.Root size="small" variant="neutral" mode="stroke" disabled={busy} onClick={() => act(() => desk("jobs.run", { key: "brand_watch" }), 700)}>Check lookalikes now</Button.Root>} />
          <FramePanel className="p-0 sm:p-0">
            <div className="px-4 pt-3 empty:hidden sm:px-5"><RunNote run={data.run} /><RunNote run={data.sweep} idle={data.sweep.found !== undefined && `The last search found ${data.sweep.found}. ${data.sweep.note ?? ""}`} /></div>
            <ul className="divide-y divide-stroke-soft-200">
              {data.brands.map((brand) => (
                <li key={brand.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1 basis-60"><p className="text-label-sm text-text-strong-950">{brand.name} <span className="ml-1 font-normal"><Site domain={brand.domain} /></span></p><p className="text-paragraph-xs text-text-sub-600">{brand.last_scan_ts ? `${brand.live} ${brand.live === 1 ? "lookalike exists" : "lookalikes exist"}, ${brand.nrd} new, ${brand.listed} on phishing lists. Checked ${day(brand.last_scan_ts)}` : "Not checked yet"}</p></div>
                  <Button.Root size="xsmall" variant="neutral" mode="stroke" disabled={busy} onClick={() => act(() => desk("brands.sweep", { id: brand.id }), 700)}><Button.Icon as={RiSearchEyeLine} />Search for fake shops</Button.Root>
                  <Button.Root size="xsmall" variant="neutral" mode="ghost" onClick={() => act(() => desk("brands.remove", { id: brand.id }))}>Remove</Button.Root>
                </li>
              ))}
            </ul>
          </FramePanel>
        </Frame>
      )}
    </>
  );
}
