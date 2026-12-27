import { NextRequest, NextResponse } from "next/server";
import { FINDER_ACTIONS, type FinderAction } from "@/components/suite/types";
import { AuthContextError, authContextErrorResponse, withOrgContext, type OrgContext } from "@/lib/auth/context";
import { upsertManualPerson } from "@/lib/leads/manualImport";
import { askFinder, finderConfigured, finderState } from "@/lib/suite/finder";

export const dynamic = "force-dynamic";

/** It holds paid keys and spends on them, so it's for the people who run the organization. */
function requireAdmin(ctx: OrgContext) {
  if (!ctx.roles.some((role) => role === "owner" || role === "admin")) throw new AuthContextError("Only owners and admins can use the finder", 403, "FORBIDDEN");
}

async function answer(req: NextRequest, work: () => Promise<Response>): Promise<Response> {
  try {
    return await withOrgContext(req, async (ctx) => {
      requireAdmin(ctx);
      if (!finderConfigured()) return NextResponse.json({ error: "The finder isn't set up on this server." }, { status: 404 });
      return work();
    });
  } catch (error) {
    const auth = authContextErrorResponse(error);
    if (auth) return auth;
    console.error("[suite/finder]", error);
    return NextResponse.json({ error: "The finder didn't answer. Try again in a moment." }, { status: 502 });
  }
}

export const GET = (req: NextRequest) => answer(req, async () => NextResponse.json(await finderState()));

// POST { action, … } — what finder.py takes, plus "add": the people found go into Leads.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  return answer(req, async () => {
    if (!body || typeof body !== "object") return NextResponse.json({ error: "JSON body is required" }, { status: 400 });
    const { action, ...given } = body;
    if (action === "add") return addToLeads();
    if (!FINDER_ACTIONS.includes(action as FinderAction)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    const result = await askFinder<{ ok: boolean; error?: string }>(action as FinderAction, given);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  });
}

async function addToLeads() {
  const { leads } = await finderState();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const lead of leads) {
    try {
      const result = await upsertManualPerson({
        email: lead.email,
        linkedinUrl: lead.linkedin_url,
        fullName: lead.full_name,
        firstName: lead.first_name,
        lastName: lead.last_name,
        title: lead.title,
        companyName: lead.company,
        companyDomain: lead.website,
        notes: lead.reason ? `Why they fit: ${lead.reason}` : null,
      });
      if (result.created) created += 1;
      else updated += 1;
    } catch {
      skipped += 1; // nobody to write to: no email and no LinkedIn profile, or neither readable
    }
  }
  return NextResponse.json({ ok: true, created, updated, skipped });
}
