import { CONTACT_STATES } from "@/components/suite/contactStates";
import { NotForYou } from "@/components/suite/deskUi";
import { WebsiteContact } from "@/components/suite/WebsiteContact";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { deskAccess } from "@/lib/suite/deskPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Website contact" };

export default async function WebsiteContactPage({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  const { available, admin } = await deskAccess();
  const { show } = await searchParams;
  if (!available || !admin) return <PageContainer><PageHeader title="Website contact" /><NotForYou available={available} /></PageContainer>;
  const state = CONTACT_STATES.find((one) => one === show) ?? "ready";
  return <WebsiteContact key={state} state={state} />;
}
