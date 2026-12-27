import { BRAND_TABS } from "@/components/suite/contactStates";
import { BrandWatch } from "@/components/suite/BrandWatch";
import { NotForYou } from "@/components/suite/deskUi";
import { ResultsDialog } from "@/components/suite/ResultsDialog";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { deskAccess } from "@/lib/suite/deskPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Brand watch" };

export default async function BrandWatchPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { available, admin } = await deskAccess();
  const { tab } = await searchParams;
  if (!available || !admin) return <PageContainer><PageHeader title="Brand watch" /><NotForYou available={available} /></PageContainer>;
  return <><BrandWatch tab={BRAND_TABS.find((one) => one === tab) ?? "brands"} /><ResultsDialog /></>;
}
