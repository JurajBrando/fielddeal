import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { currentOrganizationId } from "@/lib/tenancy/scope";
import { askDesk } from "./desk";
import { finderConfigured } from "./finder";
import { suiteSetting, suiteTables } from "./settings";

export type EmailCheck = { email: string; status: "valid" | "risky" | "catch_all" | "unknown" | "invalid"; detail: string };
/** A mailbox can be closed or opened later, so an answer is kept for a month. */
const KEPT = "30 days";

/** Asks each address's own mail server whether it takes mail for it, without sending any. Up to 50. */
export async function checkEmails(emails: string[]): Promise<EmailCheck[]> {
  await suiteTables();
  const wanted = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))].slice(0, 50);
  if (!wanted.length) return [];
  const list = sql.join(wanted.map((email) => sql`${email}`), sql`, `);
  const known = (await db.execute(sql`select email, status, detail from suite_email_checks where organization_id = ${currentOrganizationId()} and email in (${list}) and status <> 'unknown' and checked_at > now() - ${KEPT}::interval`)) as unknown as EmailCheck[];
  const left = wanted.filter((email) => !known.some((one) => one.email === email));
  let found: EmailCheck[] = [];
  if (left.length) {
    const answer = await askDesk<{ results: EmailCheck[] }>("emails.check", { emails: left }, 150_000);
    if (!answer.ok) throw new Error(answer.error);
    found = answer.results;
    for (const one of found) {
      await db.execute(sql`insert into suite_email_checks (organization_id, email, status, detail) values (${currentOrganizationId()}, ${one.email}, ${one.status}, ${one.detail}) on conflict (organization_id, email) do update set status = excluded.status, detail = excluded.detail, checked_at = now()`);
    }
  }
  const all = new Map([...known, ...found].map(({ email, status, detail }) => [email, { email, status, detail }]));
  return wanted.flatMap((email) => all.get(email) ?? []);
}

export const CHECK_FIRST = "check_before_sending";

/** Why mail to this address would certainly bounce, or null: also when it's switched off, unclear, or can't be found out now. */
export async function deadAddress(email: string): Promise<string | null> {
  try {
    if (!finderConfigured() || (await suiteSetting<boolean>(CHECK_FIRST)) !== true) return null;
    const [check] = await checkEmails([email]);
    return check?.status === "invalid" ? check.detail : null;
  } catch (error) {
    console.error("[suite/live-check]", error instanceof Error ? error.message : error);
    return null;
  }
}
