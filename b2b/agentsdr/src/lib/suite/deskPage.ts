import "server-only";

import { requirePageOrgContext } from "@/lib/auth/context";
import { finderConfigured } from "./finder";

/** Whether this person may use the lead desk here, for its pages. */
export async function deskAccess(): Promise<{ available: boolean; admin: boolean }> {
  const ctx = await requirePageOrgContext();
  return { available: finderConfigured(), admin: ctx.roles.some((role) => role === "owner" || role === "admin") };
}
