import { NotForYou } from "@/components/suite/deskUi";
import { Offers } from "@/components/suite/Offers";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { deskAccess } from "@/lib/suite/deskPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offers" };

export default async function OffersPage() {
  const { available, admin } = await deskAccess();
  return available && admin ? <Offers /> : <PageContainer><PageHeader title="Offers" /><NotForYou available={available} /></PageContainer>;
}
