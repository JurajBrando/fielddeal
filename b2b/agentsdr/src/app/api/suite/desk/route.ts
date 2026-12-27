import { inArray, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { DESK_ACTIONS } from "@/components/suite/deskTypes";
import { db } from "@/lib/db";
import { listCompanies } from "@/lib/leads/records";
import { suppressionList } from "@/lib/outreach/schema";
import { refuse, requireAdmin, suiteRoute } from "@/lib/suite/api";
import { askDesk } from "@/lib/suite/desk";
import { finderConfigured } from "@/lib/suite/finder";
import { domainOf } from "@/lib/suite/leadRows";
import { checkEmails } from "@/lib/suite/liveCheck";
import { inOrg } from "@/lib/tenancy/scope";
import { and } from "drizzle-orm";

export const dynamic = "force-dynamic";
const MOST_COMPANIES = 20_000;

// POST { action, … } — what finder/desk/desk.py takes.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as ({ action?: unknown } & Record<string, unknown>) | null;
  return suiteRoute(req, "desk", async (ctx) => {
    requireAdmin(ctx);
    if (!finderConfigured()) return refuse("The lead desk isn't set up on this server.", 404);
    const { action, ...given } = body ?? {};
    if (typeof action !== "string" || !(DESK_ACTIONS as readonly string[]).includes(action)) return refuse("Unknown action");
    const said: Record<string, unknown> = {};
    if (action === "emails.check") {
      return NextResponse.json({ ok: true, results: await checkEmails(Array.isArray(given.emails) ? given.emails.map(String) : []) });
    }
    if (action === "contact.add") {
      const sites = (Array.isArray(given.sites) ? given.sites : []).flatMap((site: { domain?: unknown; company?: unknown }) => {
        const domain = domainOf(String(site?.domain ?? ""));
        return domain ? [{ domain, company: typeof site.company === "string" ? site.company : "" }] : [];
      });
      // Someone there has already asked not to be written to.
      const left = new Set(await suppressedDomains(sites.map((site) => site.domain)));
      given.sites = sites.filter((site) => !left.has(site.domain));
      said.left = left.size;
      if (left.size && !(given.sites as unknown[]).length) return refuse("Everyone there asked not to be contacted, so none were added.");
    }
    if (action === "radar.start") await sendCompanies();
    const answer = await askDesk(action, given).catch(() => ({ ok: false, error: "The lead desk didn't answer. Try again in a moment." }));
    return NextResponse.json({ ...answer, ...said }, { status: answer.ok ? 200 : 400 });
  });
}

async function suppressedDomains(domains: string[]): Promise<string[]> {
  if (!domains.length) return [];
  const domain = sql<string>`split_part(${suppressionList.email}, '@', 2)`;
  // A bounce says the address is dead, not that the company said no.
  const rows = await db.selectDistinct({ domain }).from(suppressionList).where(and(inOrg(suppressionList), inArray(domain, domains), sql`${suppressionList.reason} <> 'bounced'`));
  return rows.map((row) => row.domain);
}

/** The organization's companies go to the desk, for the match to look through beside what the daily jobs found. */
async function sendCompanies() {
  for (let offset = 0, first = true; offset < MOST_COMPANIES; offset += 200, first = false) {
    const { rows, total } = await listCompanies({ limit: 200, offset, sort: "domain", direction: "asc" });
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    await askDesk("radar.sync", {
      first,
      companies: rows.map(({ company }) => {
        const raw = Object.fromEntries(Object.entries(company.raw ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
        return { domain: company.domain, company: company.name ?? "", description: Object.values(raw).filter((value) => typeof value === "string").join(" · ").slice(0, 1500), industry: text(raw.industry ?? raw.category ?? raw.taxonomy), country: text(raw.country), city: text(raw.city), technologies: text(raw.technologies), company_size: text(raw.company_size ?? raw.employees), email: text(raw.email) };
      }),
    });
    if (offset + 200 >= total) return;
  }
}
