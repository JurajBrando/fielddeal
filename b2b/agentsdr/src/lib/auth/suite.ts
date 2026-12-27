import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { members, organizations, users } from "./schema";
import { createInitialAdmin, needsSetup, SetupAlreadyDoneError } from "./setup";

/**
 * Added for the suite this runs in (not part of the original AgentSDR): someone already signed in to the
 * field-service app arrives here signed in. They bring a ticket good for a minute and for one use, signed with the
 * SUITE_SECRET every app of the suite holds. Only its owners and admins get one.
 */
type Ticket = { email: string; name: string; jti: string; exp: number };
const used = new Map<string, number>();

export function readTicket(ticket: string, secret: string | undefined, now = Date.now()): Ticket | null {
  if (!secret || secret.length < 32 || ticket.length > 2000) return null;
  const [body, signature, more] = ticket.split(".");
  if (!body || !signature || more !== undefined) return null;
  const good = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== good.length || !timingSafeEqual(given, good)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>;
    const seconds = now / 1000;
    if (t.aud !== "b2b" || (t.role !== "owner" && t.role !== "admin")) return null;
    if (typeof t.exp !== "number" || t.exp < seconds || t.exp > seconds + 120) return null;
    if (typeof t.jti !== "string" || t.jti.length < 16 || typeof t.email !== "string" || !t.email.includes("@")) return null;
    const email = t.email.trim().toLowerCase();
    return { email, name: (typeof t.name === "string" && t.name.trim().slice(0, 100)) || email, jti: t.jti, exp: t.exp };
  } catch {
    return null;
  }
}

/** True the first time a ticket is seen. This app runs as one process. */
function useOnce(t: Ticket): boolean {
  const now = Date.now() / 1000;
  for (const [jti, exp] of used) if (exp < now) used.delete(jti);
  if (used.has(t.jti)) return false;
  used.set(t.jti, t.exp + 5);
  return true;
}

/** Their account, made the first time: the very first person sets the instance up, the rest join its first organization as admins. */
async function accountFor(t: Ticket): Promise<{ id: string; first?: true }> {
  const find = async () => (await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${t.email}`).limit(1))[0]?.id;
  if (await needsSetup()) {
    try {
      // Nobody knows this password: they come in through the suite, or set one with "Forgot password".
      const password = crypto.randomUUID() + crypto.randomUUID();
      return { id: (await createInitialAdmin({ name: t.name, email: t.email, password, organizationName: process.env.COMPANY_NAME?.trim() || "Workspace", timeZone: process.env.TZ_NAME })).userId, first: true };
    } catch (error) {
      if (!(error instanceof SetupAlreadyDoneError)) throw error;
    }
  }
  let userId = await find();
  if (!userId) [{ id: userId }] = await db.insert(users).values({ name: t.name, email: t.email, emailVerified: true }).returning({ id: users.id });
  const [member] = await db.select({ id: members.id }).from(members).where(eq(members.userId, userId!)).limit(1);
  if (!member) {
    const [first] = await db.select({ id: organizations.id }).from(organizations).orderBy(asc(organizations.createdAt)).limit(1);
    if (first) await db.insert(members).values({ organizationId: first.id, userId: userId!, role: "admin" });
  }
  return { id: userId! };
}

/** The business's own workspace, whose people are the suite's customers, before the sample one. */
async function ownWorkspace(userId: string): Promise<string | null> {
  const mine = await db.select({ id: organizations.id, name: organizations.name }).from(members).innerJoin(organizations, eq(organizations.id, members.organizationId)).where(eq(members.userId, userId)).orderBy(asc(organizations.createdAt));
  return (mine.find((o) => !/sample data/i.test(o.name)) ?? mine[0])?.id ?? null;
}

/** In one database with the app (SUITE_SHARED_DB=1): from the first time an owner comes over, this workspace's people and the app's customers are the same. */
async function joinSuite(organizationId: string | null) {
  if (process.env.SUITE_SHARED_DB !== "1" || !organizationId) return;
  try {
    await db.execute(sql`select suite.join_me(${organizationId}::uuid)`);
  } catch (error) {
    console.error("[suite] not joined to the app's customers yet:", error);
  }
}

/** GET /api/auth/suite/sign-in?ticket=… */
export const suite = () =>
  ({
    id: "suite",
    endpoints: {
      suiteSignIn: createAuthEndpoint("/suite/sign-in", { method: "GET", query: z.object({ ticket: z.string() }) }, async (ctx) => {
        const base = new URL(ctx.context.baseURL).origin;
        const ticket = readTicket(ctx.query.ticket, process.env.SUITE_SECRET);
        if (!ticket || !useOnce(ticket)) throw ctx.redirect(`${base}/sign-in`);
        const account = await accountFor(ticket);
        const user = await ctx.context.internalAdapter.findUserById(account.id);
        if (!user) throw ctx.redirect(`${base}/sign-in`);
        const activeOrganizationId = await ownWorkspace(user.id);
        await joinSuite(activeOrganizationId);
        const session = await ctx.context.internalAdapter.createSession(user.id, false, activeOrganizationId ? { activeOrganizationId } : undefined);
        await setSessionCookie(ctx, { session, user });
        throw ctx.redirect(`${base}${account.first ? "/start" : "/"}`);
      }),
    },
  }) satisfies BetterAuthPlugin;
