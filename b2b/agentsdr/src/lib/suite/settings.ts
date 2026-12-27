import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { decryptIntegrationCredentials, encryptIntegrationCredentials } from "@/lib/integrations/credentials";
import { currentOrganizationId } from "@/lib/tenancy/scope";

/** Small settings of the parts added for the suite, encrypted, one row for each in an organization. The table is made when first needed. */
let ready: Promise<unknown> | null = null;
async function makeTables() {
  const [there] = (await db.execute(sql`select to_regclass('suite_email_checks') is not null as yes`)) as unknown as Array<{ yes: boolean }>;
  if (there?.yes) return;
  await db.execute(sql`create table if not exists suite_settings (organization_id uuid not null references organizations(id) on delete cascade, key text not null, secret text not null, updated_at timestamptz not null default now(), primary key (organization_id, key))`);
  await db.execute(sql`create table if not exists suite_email_checks (organization_id uuid not null references organizations(id) on delete cascade, email text not null, status text not null, detail text not null default '', checked_at timestamptz not null default now(), primary key (organization_id, email))`);
}
export function suiteTables(): Promise<unknown> {
  ready ??= makeTables().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

export async function suiteSetting<T>(key: string): Promise<T | null> {
  await suiteTables();
  const [row] = (await db.execute(sql`select secret from suite_settings where organization_id = ${currentOrganizationId()} and key = ${key}`)) as unknown as Array<{ secret: string }>;
  return row ? (JSON.parse(decryptIntegrationCredentials(row.secret).value) as T) : null;
}

export async function saveSuiteSetting(key: string, value: unknown): Promise<void> {
  await suiteTables();
  const secret = encryptIntegrationCredentials({ value: JSON.stringify(value) });
  await db.execute(sql`insert into suite_settings (organization_id, key, secret) values (${currentOrganizationId()}, ${key}, ${secret}) on conflict (organization_id, key) do update set secret = excluded.secret, updated_at = now()`);
}
