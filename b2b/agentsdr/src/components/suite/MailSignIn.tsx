"use client";

import { useEffect, useState } from "react";
import { RiLoginCircleLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import * as Modal from "@/components/alignui/modal";
import { fieldClass } from "@/components/crm/CrmLayout";
import { Field, Problem, link } from "./deskUi";

type Provider = "google" | "microsoft";
type Apps = { callback: string } & Record<Provider, boolean>;
const NAMES: Record<Provider, string> = { google: "Google", microsoft: "Microsoft 365" };
const HOW: Record<Provider, { where: string; address: string; steps: string[] }> = {
  google: { where: "Google Cloud Console", address: "https://console.cloud.google.com/apis/credentials", steps: ["Make a project, and under OAuth consent screen choose Internal for your own Workspace, or External and publish it.", "Under Credentials, create an OAuth client ID of the type Web application.", "Add the address below as an authorized redirect URI."] },
  microsoft: { where: "Microsoft Entra admin center", address: "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade", steps: ["Register an app for accounts in any organization, with the address below as a Web redirect URI.", "Under API permissions, add the delegated Exchange permissions SMTP.Send and IMAP.AccessAsUser.All.", "Under Certificates & secrets, make a client secret and copy its value."] },
};

/** Adds a mailbox by signing in with Google or Microsoft, where a password isn't taken. */
export function MailSignIn() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button.Root variant="neutral" mode="stroke" size="small" onClick={() => setOpen(true)}><Button.Icon as={RiLoginCircleLine} />Sign in with Google or Microsoft</Button.Root>
      {open && <SignInWindow onClose={() => setOpen(false)} />}
    </>
  );
}

function SignInWindow({ onClose }: { onClose: () => void }) {
  const [provider, setProvider] = useState<Provider>("google");
  const [apps, setApps] = useState<Apps | null>(null);
  const [change, setChange] = useState(false);
  const [problem, setProblem] = useState("");
  const load = async () => {
    const response = await fetch("/api/suite/mail-sign-in").catch(() => null);
    const data = await response?.json().catch(() => null);
    if (response?.ok) setApps(data);
    else setProblem(data?.error ?? "The server didn't answer. Try again.");
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect -- asks the server once the window opens
  useEffect(() => { void load(); }, []);
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/suite/mail-sign-in", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, clientId: form.get("clientId"), clientSecret: form.get("clientSecret") }) }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok) return setProblem(data?.error ?? "It wasn't saved. Try again.");
    setProblem("");
    setChange(false);
    await load();
  };
  const ready = apps?.[provider] && !change;
  return (
    <Modal.Root open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content size="max-w-lg">
        <Modal.Header icon={RiLoginCircleLine}><Modal.Title>Sign in to a mailbox</Modal.Title><Modal.Description>For mailboxes that don&apos;t take a password. An app password is quicker where your provider still gives one.</Modal.Description></Modal.Header>
        <form onSubmit={submit} key={`${provider}${ready}`} className="flex min-h-0 flex-col">
          <Modal.Body className="space-y-4">
            <div className="flex gap-5 text-paragraph-sm text-text-strong-950">{(Object.keys(NAMES) as Provider[]).map((key) => <label key={key} className="flex items-center gap-2"><input type="radio" name="provider" checked={provider === key} onChange={() => { setProvider(key); setChange(false); setProblem(""); }} className="size-4 accent-primary-base" />{NAMES[key]}</label>)}</div>
            {apps && (ready ? <p className="text-paragraph-sm text-text-sub-600">{NAMES[provider]} opens, you choose the mailbox and allow it to send and read its mail. <button type="button" onClick={() => setChange(true)} className={link}>Change the app&apos;s id</button></p> : (
              <>
                <div className="text-paragraph-sm text-text-sub-600">
                  <p>Once for {NAMES[provider]}, register your own app in the <a href={HOW[provider].address} target="_blank" rel="noreferrer" className={link}>{HOW[provider].where}</a>:</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5">{HOW[provider].steps.map((step) => <li key={step}>{step}</li>)}</ol>
                </div>
                <Field label="Redirect address to give it"><input readOnly value={apps.callback} onFocus={(event) => event.target.select()} className={fieldClass} /></Field>
                <Field label="Client ID"><input name="clientId" required autoComplete="off" spellCheck={false} className={fieldClass} /></Field>
                <Field label="Client secret"><input name="clientSecret" type="password" required autoComplete="off" className={fieldClass} /></Field>
              </>
            ))}
            <Problem text={problem} />
          </Modal.Body>
          <Modal.Footer><Button.Root type="button" size="small" variant="neutral" mode="stroke" onClick={onClose}>Cancel</Button.Root>{ready ? <Button.Root asChild size="small"><a href={`/api/suite/mail-sign-in?provider=${provider}`}>Sign in with {NAMES[provider]}</a></Button.Root> : <Button.Root type="submit" size="small" disabled={!apps}>Save</Button.Root>}</Modal.Footer>
        </form>
      </Modal.Content>
    </Modal.Root>
  );
}
