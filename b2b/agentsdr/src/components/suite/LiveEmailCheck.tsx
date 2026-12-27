"use client";

import { useEffect, useRef, useState } from "react";
import { RiMailCheckLine, RiStopCircleLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FrameFooter, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { cn } from "@/utils/cn";
import { EMAILS_TO_CHECK, Field, Problem, carried, desk, number, plural, words } from "./deskUi";
import { openResults } from "./results";

type Check = { email: string; status: string; detail: string };
const SAYS: Record<string, string> = { valid: "Good", risky: "Careful", catch_all: "Can't tell", unknown: "Can't tell", invalid: "Dead" };

export function LiveEmailCheck({ admin }: { admin: boolean }) {
  const [typed, setTyped] = useState("");
  const [rows, setRows] = useState<Check[]>([]);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const stop = useRef(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser has what a search passed on
  useEffect(() => setTyped((now) => now || carried(EMAILS_TO_CHECK)), []);
  const emails = [...new Set((typed.toLowerCase().match(/[^\s,;<>"']+@[^\s,;<>"']+/g) ?? []))].slice(0, 5000);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    stop.current = false;
    setBusy(true);
    setProblem("");
    setRows([]);
    setTotal(emails.length);
    try {
      for (let from = 0; from < emails.length && !stop.current; from += 25) {
        const { results } = await desk<{ results: Check[] }>("emails.check", { emails: emails.slice(from, from + 25) });
        setRows((now) => [...now, ...results]);
      }
    } catch (error) {
      setProblem(words(error));
    }
    setBusy(false);
  };
  const good = rows.filter((row) => row.status !== "invalid");
  return (
    <div className="space-y-5">
      <CheckFirst admin={admin} />
      <Frame>
        <FrameHeader title="Check a list" description="Asks each address's own mail server whether it takes mail for it. No email is sent." />
        <FramePanel>
          <form onSubmit={submit}>
            <Field label="Emails" hint={emails.length ? plural(emails.length, "address", "addresses") : "One on each line, or a column from a sheet"}><textarea rows={6} value={typed} onChange={(event) => setTyped(event.target.value)} spellCheck={false} className={fieldClass} /></Field>
            <div className="mt-3 flex items-center gap-3">{busy ? <Button.Root type="button" variant="neutral" mode="stroke" onClick={() => { stop.current = true; }}><Button.Icon as={RiStopCircleLine} />Stop</Button.Root> : <Button.Root type="submit" disabled={!emails.length || !admin}><Button.Icon as={RiMailCheckLine} />Check</Button.Root>}<p role="status" className="text-paragraph-sm text-text-sub-600">{total > 0 && `${number(rows.length)} of ${number(total)} checked, ${number(rows.length - good.length)} dead`}</p></div>
          </form>
          <Problem text={problem} />
          {rows.length > 0 && (
            <div className="mt-5 border-t border-stroke-soft-200 pt-4">
              <div className="flex justify-end"><Button.Root size="small" onClick={() => openResults("checked emails.csv", ["email", "result", "why"], good.map((row) => [row.email, SAYS[row.status] ?? row.status, row.detail]))}>Save all but the dead ({number(good.length)})</Button.Root></div>
              <ul className="mt-3 max-h-[28rem] divide-y divide-stroke-soft-200 overflow-auto rounded-lg ring-1 ring-inset ring-stroke-soft-200">{rows.slice(0, 1000).map((row) => <li key={row.email} className="flex flex-wrap gap-x-4 px-3 py-2 text-paragraph-sm"><span className="min-w-0 flex-1 basis-56 truncate text-text-strong-950">{row.email}</span><span className={cn("w-20", row.status === "invalid" ? "text-error-base" : row.status === "valid" ? "text-success-base" : "text-text-sub-600")}>{SAYS[row.status]}</span><span className="basis-72 text-text-sub-600">{row.detail}</span></li>)}</ul>
            </div>
          )}
        </FramePanel>
        <FrameFooter>Many internet providers and hosts block the port this uses (25). Then it can still tell dead domains, but not single mailboxes, and says “Can&apos;t tell” or judges by the domain.</FrameFooter>
      </Frame>
    </div>
  );
}

function CheckFirst({ admin }: { admin: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    fetch("/api/suite/settings").then((response) => response.json()).then((data) => setOn(Boolean(data.checkFirst)), () => undefined);
  }, []);
  const save = async (next: boolean) => {
    setOn(next);
    const response = await fetch("/api/suite/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ checkFirst: next }) }).catch(() => null);
    if (response?.ok) return setProblem("");
    setOn(!next);
    setProblem("It wasn't saved. Try again.");
  };
  return (
    <Frame><FramePanel>
      <label className="flex items-start gap-3"><input type="checkbox" checked={on ?? false} disabled={on === null || !admin} onChange={(event) => void save(event.target.checked)} className="mt-0.5 size-4 accent-primary-base" /><span><span className="block text-label-sm text-text-strong-950">Check every address before its first campaign email</span><span className="mt-0.5 block text-paragraph-sm text-text-sub-600">Dead ones are skipped and put on the do-not-email list, so they never bounce and hurt your mailboxes.</span></span></label>
      <Problem text={problem} />
    </FramePanel></Frame>
  );
}
