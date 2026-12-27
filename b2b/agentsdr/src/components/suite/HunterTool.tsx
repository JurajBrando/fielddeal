"use client";

import { useEffect, useState } from "react";
import { RiMailLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import type { DeskSettings } from "./deskTypes";
import { Field, KeyField, Problem, desk, link, words } from "./deskUi";
import { openResults } from "./results";

type Found = { found: { organization: string; emails: Array<{ email: string; first_name: string; last_name: string; position: string; confidence: number }> } };

/** The people Hunter knows at a company, on the person's own key. */
export function HunterTool() {
  const [has, setHas] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const load = () => desk<DeskSettings>("settings.get").then((settings) => setHas(settings.keys.hunter_key), () => undefined);
  useEffect(() => { void load(); }, []);
  const domains = [...new Set(typed.split(/[\s,;]+/).filter(Boolean))].slice(0, 100);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem("");
    const rows: string[][] = [];
    try {
      for (const [at, domain] of domains.entries()) {
        setBusy(`Asking about ${domain} (${at + 1} of ${domains.length})…`);
        const { found } = await desk<Found>("hunter.domain", { domains: [domain] });
        rows.push(...found.emails.map((one) => [`${one.first_name} ${one.last_name}`.trim(), one.position, one.email, found.organization, domain, `${one.confidence}%`]));
      }
      if (!rows.length) setProblem("Hunter knows nobody at these companies.");
    } catch (error) {
      setProblem(words(error));
    }
    // What was found before a problem is kept: it was paid for.
    if (rows.length) openResults("hunter.csv", ["full_name", "job_title", "email", "company", "domain", "certainty"], rows);
    setBusy("");
  };
  return (
    <Frame>
      <FrameHeader title="Find people with Hunter" description="Names, jobs and emails Hunter has for a company. Each website uses one of your Hunter searches." />
      <FramePanel className="space-y-4">
        <KeyField name="hunter_key" label="Hunter key" has={has} onSaved={load} hint={<>From <a href="https://hunter.io/api-keys" target="_blank" rel="noreferrer" className={link}>hunter.io/api-keys</a>.</>} />
        <form onSubmit={submit}>
          <Field label="Websites" hint="Up to 100, one on each line"><textarea rows={3} value={typed} onChange={(event) => setTyped(event.target.value)} spellCheck={false} placeholder="firma.sk" className={fieldClass} /></Field>
          <div className="mt-3 flex flex-wrap items-center gap-3"><Button.Root type="submit" size="small" disabled={!has || !domains.length || Boolean(busy)}><Button.Icon as={RiMailLine} />Find people</Button.Root><p role="status" className="text-paragraph-sm text-text-sub-600">{busy}</p></div>
          <Problem text={problem} />
        </form>
      </FramePanel>
    </Frame>
  );
}
