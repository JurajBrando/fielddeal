import { NextRequest, NextResponse } from "next/server";
import { refuse, requireAdmin, suiteRoute } from "@/lib/suite/api";
import { CHECK_FIRST } from "@/lib/suite/liveCheck";
import { saveSuiteSetting, suiteSetting } from "@/lib/suite/settings";

export const dynamic = "force-dynamic";

// Whether an address is checked with its own mail server before its first email.
export const GET = (req: NextRequest) => suiteRoute(req, "settings", async () => NextResponse.json({ checkFirst: (await suiteSetting<boolean>(CHECK_FIRST)) === true }));
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { checkFirst?: unknown } | null;
  return suiteRoute(req, "settings", async (ctx) => {
    requireAdmin(ctx);
    if (typeof body?.checkFirst !== "boolean") return refuse("Send checkFirst");
    await saveSuiteSetting(CHECK_FIRST, body.checkFirst);
    return NextResponse.json({ ok: true });
  });
}
