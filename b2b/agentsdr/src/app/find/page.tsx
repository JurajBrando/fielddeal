import { FindClient } from "@/components/suite/FindClient";
import { findTab } from "@/components/suite/findTabs";
import { requirePageOrgContext } from "@/lib/auth/context";
import { finderConfigured } from "@/lib/suite/finder";
import { partnerLink } from "@/lib/suite/partner";

export const dynamic = "force-dynamic";
export const metadata = { title: "Find people" };

export default async function FindPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const ctx = await requirePageOrgContext();
  const admin = ctx.roles.some((role) => role === "owner" || role === "admin");
  const partner = partnerLink();
  const { tab } = await searchParams;
  const wanted = findTab(tab, finderConfigured() && admin ? "finder" : "overture");
  return <FindClient tab={wanted === "explee" && !partner ? "finder" : wanted} available={finderConfigured()} admin={admin} partner={partner} dataset={process.env.CONTACT_DATASET?.trim() ?? ""} />;
}
