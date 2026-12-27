import { BackLink } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { NotForYou } from "@/components/suite/deskUi";
import { LiveEmailCheck } from "@/components/suite/LiveEmailCheck";
import { deskAccess } from "@/lib/suite/deskPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Check emails" };

export default async function LiveEmailCheckPage() {
  const { available, admin } = await deskAccess();
  return <PageContainer><BackLink href="/toolbox?group=check">Check risk</BackLink><div className="mt-3"><PageHeader title="Check emails with their mail server" /></div><div className="mt-6">{available ? <LiveEmailCheck admin={admin} /> : <NotForYou available={false} />}</div></PageContainer>;
}
