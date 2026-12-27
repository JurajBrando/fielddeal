import { DAILY_TABS } from "@/components/suite/contactStates";
import { DailyLeads } from "@/components/suite/DailyLeads";
import { NotForYou } from "@/components/suite/deskUi";
import { ResultsDialog } from "@/components/suite/ResultsDialog";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { deskAccess } from "@/lib/suite/deskPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daily leads" };

export default async function DailyPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { available, admin } = await deskAccess();
  const { tab } = await searchParams;
  if (!available || !admin) return <PageContainer><PageHeader title="Daily leads" /><NotForYou available={available} /></PageContainer>;
  return <><DailyLeads tab={DAILY_TABS.find((one) => one === tab) ?? "found"} /><ResultsDialog /></>;
}
