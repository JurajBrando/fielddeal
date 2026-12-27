"use client";

import { useEffect, useState } from "react";
import { RiCheckLine, RiExternalLinkLine, RiFileCopyLine, RiGlobalLine, RiSettings4Line } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import * as Modal from "@/components/alignui/modal";
import { Frame, FrameFooter, FramePanel } from "@/components/analytics/kit/Frame";
import { fieldClass } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { cn } from "@/utils/cn";
import type { ContactList, ContactOptions, ContactSite, ContactState, DeskSettings } from "./deskTypes";
import { Empty, Field, Problem, RunNote, SITES_FOR_CONTACT, Site, Tabs, carried, day, desk, plural, useDesk, words } from "./deskUi";

const LANGUAGES = { sk: "Slovak", cs: "Czech", en: "English", de: "German" } as const;
const ENDED: Record<string, string> = { sent: "Sent", unsure: "Sent, not confirmed", nothing: "Nothing to send to", failed: "Not accepted", skipped: "Skipped" };

export function WebsiteContact({ state }: { state: ContactState }) {
  const { data, problem, load, setProblem } = useDesk<ContactList>("contact.list", { state }, (d) => d.run.running || (state === "waiting" && d.rows.length > 0));
  const [settings, setSettings] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const counts = data?.counts ?? {};
  const rows = data?.rows ?? [];
  const chosen = rows.filter((row) => picked.has(row.domain)).map((row) => row.domain);

  const act = async (action: "contact.approve" | "contact.unapprove" | "contact.skip" | "contact.done" | "contact.again", domains: string[]) => {
    try {
      await desk(action, { domains });
      setPicked(new Set());
      await load();
    } catch (error) {
      setProblem(words(error));
    }
  };

  return (
    <PageContainer>
      <PageHeader title="Website contact" description="Writes to companies through the contact form on their own website. Nothing goes out until you approve it." actions={<Button.Root size="small" variant="neutral" mode="stroke" onClick={() => setSettings(true)}><Button.Icon as={RiSettings4Line} />Message and limits</Button.Root>} />
      {data?.missing && <Frame className="mt-6"><FramePanel className="flex flex-wrap items-center gap-3"><p className="mr-auto text-paragraph-sm text-text-strong-950">{data.missing}</p><Button.Root size="small" onClick={() => setSettings(true)}>Fill it in</Button.Root></FramePanel></Frame>}
      <AddSites onAdded={load} />
      <Tabs label="Messages" current={state} href={(tab) => `/website-contact?show=${tab}`} tabs={[["ready", "To approve", counts.ready], ["waiting", "Waiting to go", counts.approved], ["sent", "Sent", (counts.sent ?? 0) + (counts.unsure ?? 0)], ["manual", "Do yourself", counts.manual], ["other", "Left out", (counts.nothing ?? 0) + (counts.failed ?? 0) + (counts.skipped ?? 0)]]} />
      <div className="mt-4 flex min-h-9 flex-wrap items-center gap-3">
        {data && <div className="mr-auto"><RunNote run={data.run} idle={state === "waiting" && rows.length ? (data.open ? `Up to ${data.left} more today.` : `They go out between ${data.options.from_hour}:00 and ${data.options.to_hour}:00${data.options.weekends ? "" : ", Monday to Friday"}.`) : counts.new ? `${plural(counts.new, "site")} waiting to be read.` : ""} /></div>}
        {state === "ready" && rows.length > 0 && (
          <>
            {chosen.length > 0 && <Button.Root size="small" variant="neutral" mode="stroke" onClick={() => act("contact.skip", chosen)}>Skip {chosen.length}</Button.Root>}
            <Button.Root size="small" onClick={() => act("contact.approve", chosen.length ? chosen : rows.map((row) => row.domain))}><Button.Icon as={RiCheckLine} />Approve {chosen.length || `all ${rows.length}`}</Button.Root>
          </>
        )}
      </div>
      <Problem text={problem} />
      {!data ? !problem && <p role="status" className="py-10 text-center text-paragraph-sm text-text-sub-600">Opening…</p> : rows.length === 0 ? (
        <Empty title={{ ready: "Nothing to approve", waiting: "Nothing is waiting", sent: "Nothing sent yet", manual: "None need you", other: "None were left out" }[state]}>
          {state === "ready" ? "Add websites above. Each one is opened, its form found, and a message drafted for you to read." : state === "manual" ? "Sites with a captcha, or a question only you can answer, come here with the message ready to paste." : null}
        </Empty>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => <Message key={row.domain} row={row} state={state} picked={picked.has(row.domain)} onPick={(on) => setPicked((now) => { const next = new Set(now); if (on) next.add(row.domain); else next.delete(row.domain); return next; })} act={act} reload={load} />)}
        </ul>
      )}
      {settings && <Settings onClose={() => { setSettings(false); void load(); }} />}
    </PageContainer>
  );
}

function AddSites({ onAdded }: { onAdded: () => void }) {
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser has what a search passed on
  useEffect(() => setTyped((now) => now || carried(SITES_FOR_CONTACT)), []);
  const sites = typed.split(/[\n,;]+/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [domain, company] = line.split("\t");
    return { domain, company: company ?? "" };
  });
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    setNote("");
    try {
      let added = 0, known = 0, left = 0;
      for (let from = 0; from < sites.length; from += 1000) {
        const answer = await desk<{ added: number; known: number; left: number }>("contact.add", { sites: sites.slice(from, from + 1000) });
        added += answer.added;
        known += answer.known;
        left += answer.left ?? 0;
      }
      setNote([`${plural(added, "site")} added.`, known && `${plural(known, "was", "were")} here already.`, left && `${plural(left, "company", "companies")} left out: they asked not to be contacted.`].filter(Boolean).join(" "));
      setTyped("");
      onAdded();
    } catch (error) {
      setProblem(words(error));
    }
    setBusy(false);
  };
  return (
    <Frame className="mt-6">
      <FramePanel>
        <form onSubmit={submit}>
          <Field label="Websites" hint={sites.length > 1 ? plural(sites.length, "website") : "One on each line. Any search under Find people can send its results here."}><textarea rows={3} value={typed} onChange={(event) => setTyped(event.target.value)} spellCheck={false} placeholder={"firma.sk\nexample.com"} className={fieldClass} /></Field>
          <div className="mt-3 flex flex-wrap items-center gap-3"><Button.Root type="submit" size="small" disabled={busy || !sites.length}><Button.Icon as={RiGlobalLine} />{busy ? "Adding…" : "Read and draft"}</Button.Root><p role="status" className="text-paragraph-sm text-text-sub-600">{note}</p></div>
        </form>
        <Problem text={problem} />
      </FramePanel>
      <FrameFooter>One message a site, ever. Sites with a captcha are never forced: they go to “Do yourself”.</FrameFooter>
    </Frame>
  );
}

function Message({ row, state, picked, onPick, act, reload }: { row: ContactSite; state: ContactState; picked: boolean; onPick: (on: boolean) => void; act: (action: "contact.approve" | "contact.unapprove" | "contact.skip" | "contact.done" | "contact.again", domains: string[]) => Promise<void>; reload: () => Promise<void> }) {
  const [subject, setSubject] = useState(row.subject);
  const [message, setMessage] = useState(row.message);
  const [shot, setShot] = useState(false);
  const [note, setNote] = useState("");
  const edits = state === "ready" || state === "manual" || state === "waiting";
  const changed = subject !== row.subject || message !== row.message;
  const save = async () => {
    try {
      await desk("contact.save", { domain: row.domain, subject, message });
      setNote("Saved.");
      await reload();
    } catch (error) {
      setNote(words(error));
    }
  };
  const small = { size: "xsmall", variant: "neutral", mode: "stroke" } as const;
  return (
    <li className={cn("rounded-2xl bg-bg-white-0 p-4 ring-1 ring-inset sm:p-5", picked ? "ring-primary-base" : "ring-stroke-soft-200")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {state === "ready" && <input type="checkbox" checked={picked} onChange={(event) => onPick(event.target.checked)} aria-label={`Choose ${row.domain}`} className="size-4 accent-primary-base" />}
        <span className="text-label-sm"><Site domain={row.domain} /></span>
        {row.company && row.company !== row.domain && <span className="text-paragraph-sm text-text-sub-600">{row.company}</span>}
        {row.lang && <span className="text-paragraph-xs text-text-sub-600">{LANGUAGES[row.lang as keyof typeof LANGUAGES] ?? row.lang}</span>}
        <span className="ml-auto text-paragraph-xs text-text-sub-600">{ENDED[row.status]}{row.sent_ts > 0 && ` ${day(row.sent_ts)}`}</span>
      </div>
      {row.note && <p className="mt-1.5 text-paragraph-sm text-text-sub-600">{row.note}</p>}
      {row.message && (edits ? (
        <div className="mt-3 space-y-2">
          <input value={subject} onChange={(event) => setSubject(event.target.value)} aria-label={`Subject for ${row.domain}`} className={fieldClass} />
          <textarea rows={Math.min(16, message.split("\n").length + 1)} value={message} onChange={(event) => setMessage(event.target.value)} aria-label={`Message for ${row.domain}`} className={fieldClass} />
        </div>
      ) : (
        <details className="mt-2"><summary className="cursor-pointer text-paragraph-sm text-text-sub-600">The message</summary><p className="mt-2 whitespace-pre-line text-paragraph-sm text-text-strong-950">{row.message}</p></details>
      ))}
      {shot && <img src={`/api/suite/desk/shot?domain=${encodeURIComponent(row.domain)}`} alt={`${row.domain} as it looked when it was read`} className="mt-3 max-h-[26rem] w-full rounded-lg object-cover object-top ring-1 ring-stroke-soft-200" />}
      {row.findings.length > 0 && edits && <details className="mt-3"><summary className="cursor-pointer text-paragraph-sm text-text-sub-600">{plural(row.findings.length, "thing")} noticed on the site</summary><ul className="mt-2 space-y-1 text-paragraph-sm text-text-sub-600">{row.findings.map((finding) => <li key={finding.key}><span className="text-text-strong-950">{finding.label}.</span> {finding.evidence}</li>)}</ul></details>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {edits && changed && <Button.Root {...small} onClick={save}>Save changes</Button.Root>}
        {state === "ready" && <><Button.Root {...small} disabled={changed} onClick={() => act("contact.approve", [row.domain])}>Approve</Button.Root><Button.Root {...small} onClick={() => act("contact.skip", [row.domain])}>Skip</Button.Root></>}
        {state === "waiting" && <Button.Root {...small} onClick={() => act("contact.unapprove", [row.domain])}>Take it back</Button.Root>}
        {state === "manual" && (
          <>
            {row.message && <Button.Root {...small} onClick={() => navigator.clipboard.writeText(message).then(() => setNote("Copied."), () => setNote("It couldn't be copied. Select the text instead."))}><Button.Icon as={RiFileCopyLine} />Copy message</Button.Root>}
            <Button.Root {...small} asChild><a href={row.form_url} target="_blank" rel="noreferrer">Open the form<RiExternalLinkLine className="size-4" aria-hidden="true" /></a></Button.Root>
            <Button.Root {...small} onClick={() => act("contact.done", [row.domain])}>I sent it</Button.Root>
            <Button.Root {...small} onClick={() => act("contact.skip", [row.domain])}>Skip</Button.Root>
          </>
        )}
        {state === "other" && <Button.Root {...small} onClick={() => act("contact.again", [row.domain])}>Read it again</Button.Root>}
        {row.shot > 0 && <Button.Root {...small} mode="ghost" onClick={() => setShot(!shot)}>{shot ? "Hide the picture" : "See the site"}</Button.Root>}
        <span role="status" className="text-paragraph-xs text-text-sub-600">{note}</span>
      </div>
    </li>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  const [now, setNow] = useState<Pick<DeskSettings, "sender" | "contact"> | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    desk<DeskSettings>("settings.get").then(setNow, (error) => setProblem(words(error)));
  }, []);
  const sender = (key: keyof DeskSettings["sender"]) => ({ value: now?.sender[key] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement>) => setNow((s) => s && { ...s, sender: { ...s.sender, [key]: event.target.value } }), className: fieldClass });
  const set = (change: Partial<ContactOptions>) => setNow((s) => s && { ...s, contact: { ...s.contact, ...change } });
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      await desk("settings.set", now!);
      await desk("contact.rewrite").catch(() => undefined); // what's still missing is said on the page
      onClose();
    } catch (error) {
      setProblem(words(error));
    }
    setBusy(false);
  };
  return (
    <Modal.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Modal.Content size="max-w-2xl">
        <Modal.Header><Modal.Title>Message and limits</Modal.Title><Modal.Description>Every message says who is writing and how to say no to more. Drafts you haven&apos;t edited are written again when you save.</Modal.Description></Modal.Header>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <Modal.Body className="space-y-5">
            {now && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Your name"><input {...sender("sender_name")} autoComplete="name" /></Field>
                  <Field label="Company"><input {...sender("company_name")} autoComplete="organization" /></Field>
                  <Field label="Email for replies"><input {...sender("contact_email")} type="email" autoComplete="email" /></Field>
                  <Field label="Phone (optional)"><input {...sender("phone")} type="tel" autoComplete="tel" /></Field>
                </div>
                <fieldset>
                  <legend className="text-label-sm text-text-strong-950">What you offer</legend>
                  <p className="mt-0.5 text-paragraph-xs text-text-sub-600">One or two sentences, in each language you want to write in. A site in a language you leave empty is left out.</p>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(Object.keys(LANGUAGES) as Array<keyof typeof LANGUAGES>).map((key) => <Field key={key} label={LANGUAGES[key]}><textarea rows={3} maxLength={600} value={now.contact.offer[key] ?? ""} onChange={(event) => set({ offer: { ...now.contact.offer, [key]: event.target.value } })} className={fieldClass} /></Field>)}
                  </div>
                </fieldset>
                <Field label="Link (optional)"><input value={now.contact.link} onChange={(event) => set({ link: event.target.value })} inputMode="url" placeholder="firma-vzor.sk" className={fieldClass} /></Field>
                <label className="flex items-start gap-2 text-paragraph-sm text-text-strong-950"><input type="checkbox" checked={now.contact.partner} onChange={(event) => set({ partner: event.target.checked })} className="mt-0.5 size-4 accent-primary-base" />It&apos;s an affiliate link. The message says so.</label>
                <label className="flex items-start gap-2 text-paragraph-sm text-text-strong-950"><input type="checkbox" checked={now.contact.open_with_fault} onChange={(event) => set({ open_with_fault: event.target.checked })} className="mt-0.5 size-4 accent-primary-base" />Open with something measured on their site, such as a page that doesn&apos;t fit on a phone</label>
                <div className="grid grid-cols-3 gap-4">
                  <Field label="Most a day" hint="Up to 50"><input type="number" min={1} max={50} value={now.contact.daily} onChange={(event) => set({ daily: Number(event.target.value) })} className={fieldClass} /></Field>
                  <Field label="From (hour)"><input type="number" min={0} max={23} value={now.contact.from_hour} onChange={(event) => set({ from_hour: Number(event.target.value) })} className={fieldClass} /></Field>
                  <Field label="To (hour)"><input type="number" min={1} max={24} value={now.contact.to_hour} onChange={(event) => set({ to_hour: Number(event.target.value) })} className={fieldClass} /></Field>
                </div>
                <label className="flex items-center gap-2 text-paragraph-sm text-text-strong-950"><input type="checkbox" checked={now.contact.weekends} onChange={(event) => set({ weekends: event.target.checked })} className="size-4 accent-primary-base" />At weekends too</label>
              </>
            )}
            <Problem text={problem} />
          </Modal.Body>
          <Modal.Footer><Button.Root type="button" size="small" variant="neutral" mode="stroke" onClick={onClose} disabled={busy}>Cancel</Button.Root><Button.Root type="submit" size="small" disabled={busy || !now}>{busy ? "Saving…" : "Save"}</Button.Root></Modal.Footer>
        </form>
      </Modal.Content>
    </Modal.Root>
  );
}
