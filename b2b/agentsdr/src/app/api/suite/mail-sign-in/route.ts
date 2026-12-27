import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { PROVIDERS, isMailProvider, mailApp, mailAppKey } from "@/lib/outreach/mailSignIn";
import { refuse, requireAdmin, suiteRoute } from "@/lib/suite/api";
import { saveSuiteSetting } from "@/lib/suite/settings";

export const dynamic = "force-dynamic";
const back = () => `${(process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "")}/api/suite/mail-sign-in/callback`;

// GET — which apps are set up, and the address to give Google and Microsoft. GET ?provider=google goes to its sign-in.
export async function GET(req: NextRequest) {
  return suiteRoute(req, "mail-sign-in", async (ctx) => {
    requireAdmin(ctx);
    const provider = req.nextUrl.searchParams.get("provider");
    if (!provider) return NextResponse.json({ callback: back(), google: Boolean(await mailApp("google")), microsoft: Boolean(await mailApp("microsoft")) });
    if (!isMailProvider(provider)) return refuse("Unknown provider");
    const app = await mailApp(provider);
    if (!app) return refuse("Add the app's id and secret first.", 409);
    const state = `${provider}.${randomBytes(24).toString("base64url")}`;
    const { authorize, scope, extra } = PROVIDERS[provider];
    const answer = NextResponse.redirect(`${authorize}?${new URLSearchParams({ client_id: app.clientId, redirect_uri: back(), response_type: "code", scope, state, ...extra })}`);
    answer.cookies.set("mail_sign_in", state, { httpOnly: true, sameSite: "lax", secure: back().startsWith("https:"), path: "/api/suite/mail-sign-in", maxAge: 900 });
    return answer;
  });
}

// POST { provider, clientId, clientSecret } — keeps the app; an empty id removes it.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { provider?: unknown; clientId?: unknown; clientSecret?: unknown } | null;
  return suiteRoute(req, "mail-sign-in", async (ctx) => {
    requireAdmin(ctx);
    if (!isMailProvider(body?.provider)) return refuse("Unknown provider");
    const clientId = typeof body.clientId === "string" ? body.clientId.trim().slice(0, 300) : "";
    const clientSecret = typeof body.clientSecret === "string" ? body.clientSecret.trim().slice(0, 500) : "";
    if (clientId && !clientSecret) return refuse("Add its secret too.");
    await saveSuiteSetting(mailAppKey(body.provider), clientId ? { clientId, clientSecret } : null);
    return NextResponse.json({ ok: true });
  });
}
