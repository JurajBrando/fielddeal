import { NextRequest, NextResponse } from "next/server";
import { refuse, suiteRoute } from "@/lib/suite/api";
import { domainOf } from "@/lib/suite/leadRows";
import { siteContacts } from "@/lib/suite/website";

export const dynamic = "force-dynamic";

// POST { domains: [...] } — up to 5: the emails and phones on each company's own site.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { domains?: unknown } | null;
  return suiteRoute(req, "website", async () => {
    const domains = Array.isArray(body?.domains) ? body.domains.map((domain) => domainOf(String(domain))).filter((domain): domain is string => Boolean(domain)) : [];
    if (!domains.length || domains.length > 5) return refuse("Send 1 to 5 websites");
    return NextResponse.json({ results: await Promise.all(domains.map(siteContacts)) });
  });
}
