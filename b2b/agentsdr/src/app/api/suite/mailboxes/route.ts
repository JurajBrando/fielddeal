import { NextRequest, NextResponse } from "next/server";
import { AuthContextError, authContextErrorResponse, withOrgContext } from "@/lib/auth/context";
import { connectSmtpMailbox } from "@/lib/outreach/mailboxes";
import { smtpAddresses } from "@/lib/outreach/smtpAccounts";
import type { MailboxRow } from "@/lib/outreach/smtpSettings";

export const dynamic = "force-dynamic";
/** Each one signs in to two servers; the import page sends a few at a time and shows them as they finish. */
const MAX_AT_ONCE = 5;

const text = (value: unknown, max = 320) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const number = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null);

function rowOf(value: unknown): MailboxRow | null {
  const v = value as Record<string, unknown>;
  const email = text(v?.email)?.toLowerCase();
  if (!email || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(email) || typeof v.password !== "string" || !v.password) return null;
  const security = v.smtpSecurity;
  return {
    email, password: v.password.slice(0, 1000), name: text(v.name, 200), dailyLimit: number(v.dailyLimit), signature: text(v.signature, 20_000),
    smtpHost: text(v.smtpHost), smtpPort: number(v.smtpPort), smtpSecurity: security === "ssl" || security === "starttls" || security === "none" ? security : null, smtpUser: text(v.smtpUser),
    imapHost: text(v.imapHost), imapPort: number(v.imapPort), imapUser: text(v.imapUser), imapPass: typeof v.imapPass === "string" && v.imapPass ? v.imapPass.slice(0, 1000) : null,
  };
}

async function answer(req: NextRequest, work: () => Promise<Response>): Promise<Response> {
  try {
    return await withOrgContext(req, async (ctx) => {
      if (!ctx.roles.some((role) => role === "owner" || role === "admin")) throw new AuthContextError("Only owners and admins can add mailboxes with a password", 403, "FORBIDDEN");
      return work();
    });
  } catch (error) {
    const auth = authContextErrorResponse(error);
    if (auth) return auth;
    throw error;
  }
}

/** Which mailboxes are on their own servers (never their passwords). */
export const GET = (req: NextRequest) => answer(req, async () => NextResponse.json({ mailboxes: await smtpAddresses() }));

// POST { mailboxes: [{ email, password, … }] } — tests and saves up to five.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { mailboxes?: unknown } | null;
  return answer(req, async () => {
    if (!Array.isArray(body?.mailboxes) || !body.mailboxes.length || body.mailboxes.length > MAX_AT_ONCE) return NextResponse.json({ error: `Send 1 to ${MAX_AT_ONCE} mailboxes` }, { status: 400 });
    const results = await Promise.all(body.mailboxes.map(async (value) => {
      const row = rowOf(value);
      if (!row) return { email: text((value as Record<string, unknown>)?.email), ok: false, error: "An email address and a password are needed" };
      const result = await connectSmtpMailbox(row);
      return { email: row.email, ok: result.ok, error: result.ok ? null : result.error };
    }));
    return NextResponse.json({ results });
  });
}
