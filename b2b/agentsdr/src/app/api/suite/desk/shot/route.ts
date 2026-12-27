import { NextRequest } from "next/server";
import { refuse, requireAdmin, suiteRoute } from "@/lib/suite/api";
import { askDesk } from "@/lib/suite/desk";

export const dynamic = "force-dynamic";

// GET ?domain= — the picture taken of a site when it was read.
export const GET = (req: NextRequest) => suiteRoute(req, "desk/shot", async (ctx) => {
  requireAdmin(ctx);
  const answer = await askDesk<{ png: string }>("contact.shot", { domain: req.nextUrl.searchParams.get("domain") ?? "" });
  if (!answer.ok) return refuse(answer.error ?? "There's no picture of it.", 404);
  return new Response(Buffer.from(answer.png, "base64"), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600", "Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff" } });
});
