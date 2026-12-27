"use client";

import { useEffect, useState } from "react";
import { RiPulseLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { cn } from "@/utils/cn";
import type { Run, SignalRow } from "./deskTypes";
import { Field, Problem, RunNote, SITES_FOR_SIGNALS, Site, carried, desk, plural, useDesk, words } from "./deskUi";
import { openResults } from "./results";

const VERDICTS: Record<string, string> = { hot: "Hot", warm: "Warm", cold: "Cold", disqualified: "No" };

export function BuyingSignals() {
  const { data, problem, load, setProblem } = useDesk<{ rows: SignalRow[]; run: Run }>("signals.list", {}, (d) => d.run.running);
  const [typed, setTyped] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser has what a search passed on
  useEffect(() => setTyped((now) => now || carried(SITES_FOR_SIGNALS)), []);
  const rows = data?.rows ?? [];
  const sites = typed.split(/[\n,;]+/).map((line) => line.trim().split("\t")).filter(([domain]) => domain);
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await new Promise((resolve) => setTimeout(resolve, 600));
      await load();
    } catch (error) {
      setProblem(words(error));
    }
  };
  const save = () => openResults("buying signals.csv", ["company", "domain", "email", "verdict", "score", "signals", "uses", "could_need"], rows.filter((row) => row.state === "read").map((row) => [row.company, row.domain, row.email ?? "", VERDICTS[row.verdict ?? ""] ?? "", String(row.score ?? ""), (row.signals ?? []).join("; "), (row.tools ?? []).join(", "), row.offer ?? ""]));
  return (
    <Frame>
      <FrameHeader title="Read buying signals" description="Looks at each company's website once: ad pixels, the tools it uses, whether it sells, hires or takes bookings. Then says who is worth writing to." />
      <FramePanel>
        <form onSubmit={(event) => { event.preventDefault(); void act(async () => { await desk("signals.add", { domains: sites.map(([domain]) => domain), companies: sites.map(([domain, company]) => ({ domain, company: company ?? "" })) }); setTyped(""); }); }}>
          <Field label="Websites" hint={sites.length > 1 ? `${plural(sites.length, "website")}, up to 2,000` : "One on each line"}><textarea rows={4} value={typed} onChange={(event) => setTyped(event.target.value)} spellCheck={false} placeholder={"firma.sk\nexample.com"} className={fieldClass} /></Field>
          <div className="mt-3 flex flex-wrap items-center gap-3"><Button.Root type="submit" size="medium" disabled={!sites.length}><Button.Icon as={RiPulseLine} />Read them</Button.Root>{data && <RunNote run={data.run} />}</div>
        </form>
        <Problem text={problem} />
        {rows.length > 0 && (
          <div className="mt-5 border-t border-stroke-soft-200 pt-4">
            <div className="flex flex-wrap items-center gap-2"><p className="mr-auto text-label-sm text-text-strong-950">{plural(rows.length, "website")}</p><Button.Root size="small" variant="neutral" mode="ghost" onClick={() => act(() => desk("signals.clear"))}>Clear the list</Button.Root><Button.Root size="small" onClick={save}>Save results</Button.Root></div>
            <div className="mt-3 max-h-[36rem] overflow-auto rounded-lg ring-1 ring-inset ring-stroke-soft-200">
              <table className="w-full min-w-[44rem] text-left text-paragraph-sm">
                <thead className="sticky top-0 bg-bg-weak-50 text-label-xs text-text-sub-600"><tr>{["Company", "Verdict", "What it shows", "Uses", "Email"].map((title) => <th key={title} className="px-3 py-2 font-medium">{title}</th>)}</tr></thead>
                <tbody className="divide-y divide-stroke-soft-200">
                  {rows.slice(0, 500).map((row) => (
                    <tr key={row.domain}>
                      <td className="px-3 py-2 align-top"><span className="block max-w-56 truncate text-text-strong-950">{row.company}</span><Site domain={row.domain} /></td>
                      <td className={cn("px-3 py-2 align-top", row.verdict === "hot" ? "text-text-strong-950" : "text-text-sub-600")}>{row.state === "waiting" ? "Waiting" : row.state === "closed" ? "Didn't open" : `${VERDICTS[row.verdict ?? ""] ?? ""}${row.score ? `, ${row.score}` : ""}`}</td>
                      <td className="max-w-80 px-3 py-2 align-top text-text-sub-600">{row.why_not || (row.signals ?? []).join(". ")}</td>
                      <td className="max-w-48 px-3 py-2 align-top text-text-sub-600">{(row.tools ?? []).join(", ")}</td>
                      <td className="px-3 py-2 align-top">{row.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </FramePanel>
      <FrameFooter>The signs and weights are fixed rules from Lead Studio: 8 points or more is hot, 4 or more is warm. A site is read again after two weeks.</FrameFooter>
    </Frame>
  );
}
