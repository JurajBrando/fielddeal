import "server-only";

/**
 * Added for the suite this runs in (not part of the original AgentSDR): mailboxes that send over SMTP and are read over
 * IMAP, beside the Google Workspace ones. A mailbox is one of these when it has a row here; everything else about it (its
 * limits, hours, health, campaigns) is the ordinary outreach_mailboxes row. smtp.ts talks to the servers.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { decryptIntegrationCredentials, encryptIntegrationCredentials } from "@/lib/integrations/credentials";
import { isPlatformConnected } from "@/lib/platform/credentials";
import { currentOrganizationId } from "@/lib/tenancy/scope";
import { freshToken } from "./mailSignIn";
import type { SmtpSettings } from "./smtpSettings";

let ready: Promise<unknown> | null = null;
/** The table is made the first time it's needed, so an existing database needs no step of its own. */
export function ensureSmtpTable(): Promise<unknown> {
  ready ??= makeTable().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

async function makeTable() {
  const [there] = (await db.execute(sql`select to_regclass('suite_smtp_accounts') is not null as yes`)) as unknown as Array<{ yes: boolean }>;
  if (there?.yes) return;
  await db.execute(sql`
    create table if not exists suite_smtp_accounts (
      organization_id uuid not null references organizations(id) on delete cascade,
      email_address text not null unique,
      secret text not null,
      has_imap boolean not null default false,
      updated_at timestamptz not null default now(),
      primary key (organization_id, email_address)
    )`);
}

type Row = { organization_id: string; email_address: string; secret: string; has_imap: boolean };
const rowsOf = (result: unknown) => result as Row[];

/** This address's servers and passwords in the organization in scope, or null for a Google Workspace mailbox. */
export async function smtpAccount(emailAddress: string): Promise<SmtpSettings | null> {
  const settings = await storedAccount(emailAddress);
  if (!settings?.signIn) return settings;
  try {
    return { ...settings, accessToken: await freshToken(settings.signIn, (signIn) => saveSmtpAccount(emailAddress, { ...settings, signIn })) };
  } catch (error) {
    return { ...settings, signInError: error instanceof Error ? error.message : String(error) };
  }
}

async function storedAccount(emailAddress: string): Promise<SmtpSettings | null> {
  await ensureSmtpTable();
  const [row] = rowsOf(await db.execute(sql`select * from suite_smtp_accounts where organization_id = ${currentOrganizationId()} and email_address = ${emailAddress.toLowerCase()}`));
  return row ? (JSON.parse(decryptIntegrationCredentials(row.secret).settings) as SmtpSettings) : null;
}

export async function saveSmtpAccount(emailAddress: string, settings: SmtpSettings): Promise<void> {
  await ensureSmtpTable();
  const secret = encryptIntegrationCredentials({ settings: JSON.stringify(settings) });
  // An address belongs to one organization, as outreach_mailboxes has it: another's row is never overwritten.
  const saved = rowsOf(await db.execute(sql`
    insert into suite_smtp_accounts (organization_id, email_address, secret, has_imap)
    values (${currentOrganizationId()}, ${emailAddress.toLowerCase()}, ${secret}, ${Boolean(settings.imapHost)})
    on conflict (email_address) do update set secret = excluded.secret, has_imap = excluded.has_imap, updated_at = now()
      where suite_smtp_accounts.organization_id = excluded.organization_id
    returning email_address`));
  if (!saved.length) throw new Error(`${emailAddress} is already connected to another organization`);
}

export async function forgetSmtpAccount(emailAddress: string): Promise<void> {
  await ensureSmtpTable();
  await db.execute(sql`delete from suite_smtp_accounts where organization_id = ${currentOrganizationId()} and email_address = ${emailAddress.toLowerCase()}`);
}

/** The organization's SMTP addresses, for the mailbox list. */
export async function smtpAddresses(): Promise<Array<{ email: string; imap: boolean }>> {
  await ensureSmtpTable();
  return rowsOf(await db.execute(sql`select email_address, has_imap from suite_smtp_accounts where organization_id = ${currentOrganizationId()}`)).map((row) => ({ email: row.email_address, imap: row.has_imap }));
}

/** Every organization's mailboxes to read over IMAP (smtpInbox.ts); each is then read inside its own organization. */
export async function imapMailboxes(): Promise<Array<{ organizationId: string; mailboxId: string }>> {
  await ensureSmtpTable();
  const rows = (await db.execute(sql`
    select m.organization_id, m.id from suite_smtp_accounts s
    join outreach_mailboxes m on m.organization_id = s.organization_id and m.email_address = s.email_address
    where s.has_imap and m.status in ('connected', 'disabled') and m.last_history_id is not null`)) as unknown as Array<{ organization_id: string; id: string }>;
  return rows.map((row) => ({ organizationId: row.organization_id, mailboxId: row.id }));
}

/** Whether this address can send now: by its own server, or through Google Workspace. */
export async function mailboxProviderReady(emailAddress: string): Promise<boolean> {
  return Boolean(await storedAccount(emailAddress)) || (await isPlatformConnected("google"));
}

/** Whether the organization in scope can send email at all. */
export async function emailAvailable(): Promise<boolean> {
  return (await isPlatformConnected("google")) || (await smtpAddresses()).length > 0;
}
