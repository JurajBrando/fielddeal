import "server-only";

/**
 * Added for the suite this runs in: mailboxes signed in to with Google or Microsoft, over their own SMTP and IMAP, where a
 * password isn't taken. It needs an app registered with them once (its id and secret), kept encrypted per organization.
 */
import { createHash } from "node:crypto";
import { suiteSetting } from "@/lib/suite/settings";
import type { SmtpSettings } from "./smtpSettings";

export type MailProvider = "google" | "microsoft";
export type MailApp = { clientId: string; clientSecret: string };
export const mailAppKey = (provider: MailProvider) => `mail_app_${provider}`;
export const isMailProvider = (value: unknown): value is MailProvider => value === "google" || value === "microsoft";

// Another address only in tests.
const test = process.env.MAIL_SIGN_IN_TEST_URL;
export const PROVIDERS: Record<MailProvider, { name: string; authorize: string; token: string; scope: string; extra: Record<string, string>; servers: Pick<SmtpSettings, "smtpHost" | "smtpPort" | "smtpSecurity" | "imapHost" | "imapPort" | "imapSecurity"> }> = {
  google: {
    name: "Google", authorize: test ? `${test}/authorize` : "https://accounts.google.com/o/oauth2/v2/auth", token: test ? `${test}/token` : "https://oauth2.googleapis.com/token",
    scope: "openid email profile https://mail.google.com/", extra: { access_type: "offline", prompt: "select_account consent" },
    servers: { smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecurity: "ssl", imapHost: "imap.gmail.com", imapPort: 993, imapSecurity: "ssl" },
  },
  microsoft: {
    name: "Microsoft", authorize: test ? `${test}/authorize` : "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: test ? `${test}/token` : "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "openid email profile offline_access https://outlook.office.com/SMTP.Send https://outlook.office.com/IMAP.AccessAsUser.All", extra: { prompt: "select_account" },
    servers: { smtpHost: "smtp.office365.com", smtpPort: 587, smtpSecurity: "starttls", imapHost: "outlook.office365.com", imapPort: 993, imapSecurity: "ssl" },
  },
};
if (test) for (const provider of Object.values(PROVIDERS)) provider.servers = { smtpHost: process.env.MAIL_SIGN_IN_TEST_HOST!, smtpPort: 465, smtpSecurity: "ssl", imapHost: null, imapPort: 993, imapSecurity: "ssl" };

export const mailApp = (provider: MailProvider) => suiteSetting<MailApp>(mailAppKey(provider));

type Tokens = { access_token: string; refresh_token?: string; expires_in?: number; id_token?: string };

export async function askTokens(provider: MailProvider, given: Record<string, string>): Promise<Tokens> {
  const { name, token } = PROVIDERS[provider];
  const app = await mailApp(provider);
  if (!app) throw new Error(`The ${name} app for signing in was removed. Add it under Settings > Email accounts.`);
  const response = await fetch(token, { method: "POST", body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, ...given }), signal: AbortSignal.timeout(20_000), redirect: "error" }).catch(() => {
    throw new Error(`${name} didn't answer. Try again in a minute.`);
  });
  const answer = (await response.json().catch(() => ({}))) as Tokens & { error?: string; error_description?: string };
  if (response.ok && answer.access_token) return answer;
  if (answer.error === "invalid_grant") throw new Error(`The sign-in to ${name} has ended. Sign in to this mailbox again.`);
  throw new Error(`${name} refused the sign-in (${(answer.error_description ?? answer.error ?? `status ${response.status}`).split(/[\r\n]/)[0].slice(0, 200)}).`);
}

const passes = new Map<string, { token: string; until: number }>();

/** A pass for the mail servers from a kept sign-in; `renewed` stores the new sign-in where the provider replaces it each time. */
export async function freshToken(signIn: NonNullable<SmtpSettings["signIn"]>, renewed: (signIn: NonNullable<SmtpSettings["signIn"]>) => Promise<void>): Promise<string> {
  const key = createHash("sha256").update(signIn.refreshToken).digest("hex");
  const held = passes.get(key);
  if (held && held.until > Date.now()) return held.token;
  const answer = await askTokens(signIn.provider, { grant_type: "refresh_token", refresh_token: signIn.refreshToken });
  const pass = { token: answer.access_token, until: Date.now() + Math.max(60, (answer.expires_in ?? 3600) - 300) * 1000 };
  passes.set(key, pass);
  if (answer.refresh_token && answer.refresh_token !== signIn.refreshToken) {
    passes.set(createHash("sha256").update(answer.refresh_token).digest("hex"), pass);
    await renewed({ ...signIn, refreshToken: answer.refresh_token });
  }
  return pass.token;
}

/** Who signed in, from the token that came straight from the provider. Microsoft names the mailbox in preferred_username. */
export function whoSignedIn(idToken: string | undefined): { email: string; name: string | null } | null {
  try {
    const claims = JSON.parse(Buffer.from(idToken!.split(".")[1], "base64url").toString("utf8")) as { email?: string; preferred_username?: string; name?: string };
    const email = [claims.email, claims.preferred_username].find((value) => value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))?.toLowerCase();
    return email ? { email, name: claims.name?.trim() || null } : null;
  } catch {
    return null;
  }
}
