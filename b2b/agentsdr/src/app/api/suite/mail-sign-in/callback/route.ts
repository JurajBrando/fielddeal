import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectSignedInMailbox } from "@/lib/outreach/mailboxes";
import { PROVIDERS, askTokens, isMailProvider, whoSignedIn } from "@/lib/outreach/mailSignIn";
import { requireAdmin, suiteRoute } from "@/lib/suite/api";

export const dynamic = "force-dynamic";
const home = () => (process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");

/** Back from Google or Microsoft: tests the mailbox and adds it, then shows what happened on the mailboxes page. */
export async function GET(req: NextRequest) {
  return suiteRoute(req, "mail-sign-in/callback", async (ctx) => {
    requireAdmin(ctx);
    const done = (note: Record<string, string>) => {
      const answer = NextResponse.redirect(`${home()}/settings/email-accounts?${new URLSearchParams(note)}`);
      answer.cookies.set("mail_sign_in", "", { path: "/api/suite/mail-sign-in", maxAge: 0 });
      return answer;
    };
    const asked = req.nextUrl.searchParams;
    const state = asked.get("state") ?? "";
    const kept = req.cookies.get("mail_sign_in")?.value ?? "";
    const provider = state.split(".")[0];
    if (!kept || state.length !== kept.length || !timingSafeEqual(Buffer.from(state), Buffer.from(kept)) || !isMailProvider(provider)) return done({ sign_in_error: "That sign-in took too long or was started elsewhere. Try again." });
    const code = asked.get("code");
    if (!code) return done({ sign_in_error: asked.get("error") === "access_denied" ? "You didn't allow it, so nothing was added." : (asked.get("error_description") ?? "It didn't work. Try again.").slice(0, 300) });
    try {
      const tokens = await askTokens(provider, { grant_type: "authorization_code", code, redirect_uri: `${home()}/api/suite/mail-sign-in/callback` });
      const who = whoSignedIn(tokens.id_token);
      if (!who) return done({ sign_in_error: `${PROVIDERS[provider].name} didn't say which mailbox it is.` });
      if (!tokens.refresh_token) return done({ sign_in_error: `${PROVIDERS[provider].name} only allowed it for an hour. Remove this app from your ${PROVIDERS[provider].name} account's connected apps, then sign in again.` });
      const result = await connectSignedInMailbox(who.email, { ...PROVIDERS[provider].servers, smtpUser: who.email, smtpPass: "", imapUser: who.email, imapPass: "", signIn: { provider, refreshToken: tokens.refresh_token } }, who.name);
      return done(result.ok ? { signed_in: who.email } : { sign_in_error: `${who.email}: ${result.error}` });
    } catch (error) {
      return done({ sign_in_error: error instanceof Error ? error.message : "It didn't work. Try again." });
    }
  });
}
