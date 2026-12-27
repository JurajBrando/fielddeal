"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { RiAddLine, RiCheckLine, RiCloseLine, RiFileUploadLine, RiLoader4Line, RiMailAddLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import * as Modal from "@/components/alignui/modal";
import { fieldClass } from "@/components/crm/CrmLayout";
import { Callout } from "@/components/settings/SettingsKit";
import { mailboxRows, type MailboxRow } from "@/lib/outreach/smtpSettings";

type Result = { email: string | null; ok: boolean; error: string | null };

async function connect(mailboxes: Partial<MailboxRow>[]): Promise<Result[]> {
  try {
    const response = await fetch("/api/suite/mailboxes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mailboxes }) });
    const data = await response.json();
    return data.results ?? mailboxes.map((m) => ({ email: m.email ?? null, ok: false, error: data.error ?? "It couldn't be added" }));
  } catch {
    return mailboxes.map((m) => ({ email: m.email ?? null, ok: false, error: "The server didn't answer. Try again." }));
  }
}

/** The two ways to add mailboxes on their own mail servers: one by one, or a whole sheet. */
export function SmtpMailboxButtons() {
  const [open, setOpen] = useState<"one" | "many" | null>(null);
  return (
    <>
      <Button.Root variant="neutral" mode="stroke" size="small" onClick={() => setOpen("many")}><Button.Icon as={RiFileUploadLine} />Import mailboxes</Button.Root>
      <Button.Root variant="primary" mode="filled" size="small" onClick={() => setOpen("one")}><Button.Icon as={RiAddLine} />Add SMTP mailbox</Button.Root>
      {open === "one" && <OneMailbox onClose={() => setOpen(null)} />}
      {open === "many" && <ManyMailboxes onClose={() => setOpen(null)} />}
    </>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block text-label-sm text-text-strong-950">{label}<span className="mt-1.5 block">{children}</span>{hint && <span className="mt-1 block text-paragraph-xs text-text-sub-600">{hint}</span>}</label>;
}

function OneMailbox({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || null;
    setBusy(true);
    setError(null);
    const [result] = await connect([{
      email: text("email") ?? "", password: String(form.get("password") ?? ""), name: text("name"), dailyLimit: Number(text("dailyLimit")) || null, signature: text("signature"),
      smtpHost: text("smtpHost"), smtpPort: Number(text("smtpPort")) || null, smtpUser: text("smtpUser"), imapHost: text("imapHost"), imapPort: Number(text("imapPort")) || null,
    }]);
    setBusy(false);
    router.refresh();
    if (result.ok) setAdded(result.email);
    else setError(result.error);
  }

  return (
    <Modal.Root open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <Modal.Content size="max-w-lg" hideClose={busy}>
        <Modal.Header icon={RiMailAddLine}>
          <Modal.Title>Add a mailbox</Modal.Title>
          <Modal.Description>Any mailbox with SMTP and IMAP. Both are tested, and replies and bounces are read every two minutes.</Modal.Description>
        </Modal.Header>
        {added ? (
          <>
            <Modal.Body><p role="status" className="flex items-center gap-2 py-4 text-paragraph-sm text-text-strong-950"><RiCheckLine className="size-5 text-success-base" aria-hidden="true" />{added} is ready to send.</p></Modal.Body>
            <Modal.Footer><Button.Root size="small" onClick={onClose}>Done</Button.Root></Modal.Footer>
          </>
        ) : (
          <form onSubmit={submit} className="flex min-h-0 flex-col">
            <Modal.Body className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Email address"><input name="email" type="email" required autoFocus className={fieldClass} placeholder="obchod@firma.sk" /></Field>
                <Field label="Password" hint="Gmail, Seznam and others want an app password."><input name="password" type="password" required autoComplete="off" className={fieldClass} /></Field>
                <Field label="Name people see"><input name="name" className={fieldClass} placeholder="Ján from your company" /></Field>
                <Field label="Emails a day"><input name="dailyLimit" type="number" min={1} max={500} className={fieldClass} placeholder="30" /></Field>
              </div>
              <details>
                <summary className="cursor-pointer text-label-sm text-text-strong-950">Servers</summary>
                <p className="mt-1 text-paragraph-xs text-text-sub-600">Leave these empty to have them found from the address.</p>
                <div className="mt-3 grid grid-cols-[1fr_96px] gap-3">
                  <Field label="SMTP server"><input name="smtpHost" className={fieldClass} placeholder="smtp.firma.sk" /></Field>
                  <Field label="Port"><input name="smtpPort" inputMode="numeric" className={fieldClass} placeholder="465" /></Field>
                  <Field label="IMAP server"><input name="imapHost" className={fieldClass} placeholder="imap.firma.sk" /></Field>
                  <Field label="Port"><input name="imapPort" inputMode="numeric" className={fieldClass} placeholder="993" /></Field>
                </div>
                <div className="mt-3"><Field label="User name" hint="Only if it isn't the email address."><input name="smtpUser" autoComplete="off" className={fieldClass} /></Field></div>
              </details>
              <Field label="Signature"><textarea name="signature" rows={3} className={fieldClass} /></Field>
              {error && <Callout tone="error" title="It didn't connect">{error}</Callout>}
            </Modal.Body>
            <Modal.Footer>
              <Button.Root type="button" variant="neutral" mode="stroke" size="small" onClick={onClose} disabled={busy}>Cancel</Button.Root>
              <Button.Root type="submit" size="small" disabled={busy}>{busy && <Button.Icon as={RiLoader4Line} className="animate-spin" />}{busy ? "Testing…" : error ? "Try again" : "Connect and test"}</Button.Root>
            </Modal.Footer>
          </form>
        )}
      </Modal.Content>
    </Modal.Root>
  );
}

/** Sheets from Slovak and Czech Excel are often not UTF-8. */
async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1250").decode(bytes);
  }
}

function ManyMailboxes({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [rows, setRows] = useState<MailboxRow[]>([]);
  const [problems, setProblems] = useState<Array<{ line: number; problem: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const failed = results.filter((r) => !r.ok);

  async function read(text: string) {
    setError(null);
    setResults([]);
    try {
      const { default: Papa } = await import("papaparse");
      const read = mailboxRows(Papa.parse<string[]>(text.trim(), { skipEmptyLines: "greedy" }).data);
      setRows(read.rows);
      setProblems(read.problems);
      if (!read.rows.length) setError("There are no mailboxes to add in it.");
    } catch (problem) {
      setRows([]);
      setProblems([]);
      setError(problem instanceof Error ? problem.message : "It couldn't be read.");
    }
  }

  async function run(list: MailboxRow[], keep: Result[]) {
    setBusy(true);
    setResults(keep);
    let done = keep;
    for (let i = 0; i < list.length; i += 5) {
      done = [...done, ...(await connect(list.slice(i, i + 5)))];
      setResults(done);
    }
    setBusy(false);
    router.refresh();
  }

  return (
    <Modal.Root open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <Modal.Content size="max-w-2xl" hideClose={busy}>
        <Modal.Header icon={RiFileUploadLine}>
          <Modal.Title>Import mailboxes</Modal.Title>
          <Modal.Description>A CSV with a header row. It needs email and password. Everything else is optional: from_name, daily_limit, smtp_host, smtp_port, smtp_security, smtp_user, imap_host, imap_port, signature.</Modal.Description>
        </Modal.Header>
        <Modal.Body className="space-y-4">
          {!results.length && (
            <>
              <input type="file" accept=".csv,.tsv,.txt,text/csv" aria-label="CSV file" className="block w-full text-paragraph-sm text-text-sub-600 file:mr-3 file:rounded-lg file:border-0 file:bg-bg-weak-50 file:px-3 file:py-2 file:text-label-sm file:text-text-strong-950" onChange={async (event) => { const file = event.target.files?.[0]; if (file) await read(await readText(file)); }} />
              <label className="block text-label-sm text-text-strong-950">Or paste it<textarea rows={5} spellCheck={false} className={`${fieldClass} mt-1.5 font-mono`} placeholder={"email,password,from_name,smtp_host,imap_host\nobchod@firma.sk,••••,Ján,,"} onChange={(event) => { if (event.target.value.trim()) void read(event.target.value); }} /></label>
            </>
          )}
          {error && <Callout tone="error" title="It can't be imported">{error}</Callout>}
          {rows.length > 0 && !results.length && (
            <p className="text-paragraph-sm text-text-strong-950">{rows.length === 1 ? "1 mailbox" : `${rows.length} mailboxes`} to add. {rows.filter((r) => !r.smtpHost).length > 0 && `${rows.filter((r) => !r.smtpHost).length} without a server name: it's found from the address.`}</p>
          )}
          {problems.length > 0 && <div className="text-paragraph-sm text-text-sub-600"><p>Left out:</p><ul className="mt-1 max-h-32 list-disc overflow-auto pl-5">{problems.map((p) => <li key={p.line}>Line {p.line}: {p.problem}</li>)}</ul></div>}
          {results.length > 0 && (
            <div>
              <p role="status" className="text-label-sm text-text-strong-950">{results.length} of {rows.length} tested, {results.length - failed.length} connected{failed.length ? `, ${failed.length} not` : ""}</p>
              <ul className="mt-2 max-h-72 divide-y divide-stroke-soft-200 overflow-auto">
                {results.map((r) => (
                  <li key={r.email} className="flex gap-2 py-2 text-paragraph-sm">
                    {r.ok ? <RiCheckLine className="mt-0.5 size-4 shrink-0 text-success-base" aria-label="Connected" /> : <RiCloseLine className="mt-0.5 size-4 shrink-0 text-error-base" aria-label="Not connected" />}
                    <span className="min-w-0"><span className="text-text-strong-950">{r.email}</span>{r.error && <span className="block text-paragraph-xs text-text-sub-600">{r.error}</span>}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button.Root variant="neutral" mode="stroke" size="small" onClick={onClose} disabled={busy}>{results.length && !busy ? "Close" : "Cancel"}</Button.Root>
          {results.length === 0 || busy ? (
            <Button.Root size="small" disabled={!rows.length || busy} onClick={() => run(rows, [])}>{busy && <Button.Icon as={RiLoader4Line} className="animate-spin" />}{busy ? "Testing…" : "Test and add"}</Button.Root>
          ) : failed.length > 0 && (
            <Button.Root size="small" onClick={() => run(rows.filter((row) => failed.some((f) => f.email === row.email)), results.filter((r) => r.ok))}>Try the failed ones again</Button.Root>
          )}
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}
