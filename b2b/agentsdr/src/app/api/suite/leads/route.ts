import { NextRequest, NextResponse } from "next/server";
import { upsertManualPerson } from "@/lib/leads/manualImport";
import { upsertCompany, withLeadTransaction } from "@/lib/leads/records";
import { refuse, suiteRoute, tableOf } from "@/lib/suite/api";
import { leadRows } from "@/lib/suite/leadRows";

export const dynamic = "force-dynamic";

// POST { source, columns, rows } — up to 200 rows: someone to write to goes into People, a website alone into Companies.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { source?: unknown; columns?: unknown; rows?: unknown } | null;
  return suiteRoute(req, "leads", async () => {
    const table = tableOf(body?.columns, body?.rows, 200);
    if (!table) return refuse("Send columns and 1 to 200 rows");
    const source = typeof body?.source === "string" ? body.source.slice(0, 80) : "tool";
    const leads = leadRows(table.columns, table.rows);
    const count = { people: 0, known: 0, companies: 0, skipped: table.rows.length - leads.length };
    const companies = new Set<string>();
    for (const lead of leads) {
      try {
        if (lead.domain) {
          const raw: Record<string, string> = { ...lead.details, source, ...(lead.phone && { phone: lead.phone }) };
          await withLeadTransaction((tx) => upsertCompany(tx, { name: lead.company, domain: lead.domain, raw, source }));
        }
        if (lead.email || lead.linkedinUrl) {
          const { created } = await upsertManualPerson({ email: lead.email, linkedinUrl: lead.linkedinUrl, fullName: lead.fullName, title: lead.title, companyName: lead.company, companyDomain: lead.domain, phone: lead.phone, notes: `Found with ${source}` });
          count[created ? "people" : "known"] += 1;
        } else if (lead.domain && !companies.has(lead.domain)) {
          companies.add(lead.domain);
          count.companies += 1;
        }
      } catch {
        count.skipped += 1; // an address that isn't one
      }
    }
    return NextResponse.json(count);
  });
}
