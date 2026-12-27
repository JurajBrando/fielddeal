import "server-only";

import { createHmac } from "node:crypto";
import type { FinderAction, FinderState } from "@/components/suite/types";
import { currentOrganizationId } from "@/lib/tenancy/scope";

/**
 * Added for the suite this runs in (not part of the original AgentSDR): the lead finder beside it (OpenOutreach's,
 * finder/finder.py), a small private service. Requests are signed with SUITE_SECRET, and each organization has its own
 * settings and people there.
 */
export function finderConfigured(): boolean {
  return Boolean(process.env.FINDER_URL && (process.env.SUITE_SECRET?.length ?? 0) >= 32);
}

export const askFinder = <T extends { ok: boolean; error?: string }>(what: FinderAction | "state", given: object = {}) => askSigned<T>(what, given, 20_000);

export async function askSigned<T extends { ok: boolean; error?: string }>(what: string, given: object, timeout: number): Promise<T> {
  if (!finderConfigured()) throw new Error("The finder isn't set up on this server.");
  const path = `/${currentOrganizationId()}/${what}`;
  const body = JSON.stringify(given);
  const when = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", process.env.SUITE_SECRET!).update(`finder.${when}.${path}.${body}`).digest("hex");
  const answer = await fetch(process.env.FINDER_URL!.replace(/\/+$/, "") + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Suite-Time": when, "X-Suite-Signature": signature },
    body,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  return (await answer.json()) as T;
}

export const finderState = () => askFinder<FinderState & { ok: boolean; error?: string }>("state");
