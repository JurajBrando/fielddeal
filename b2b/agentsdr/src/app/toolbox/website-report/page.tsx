import { BackLink } from "@/components/crm/CrmLayout";
import { PageContainer } from "@/components/page/PageHeader";
import { WebsiteReportPanel } from "@/components/suite/ToolPanel";

export const metadata = { title: "Website report" };

export default function WebsiteReportPage() {
  return <PageContainer><BackLink href="/toolbox?group=marketing">Measure marketing</BackLink><div className="mt-4 min-w-0"><WebsiteReportPanel /></div></PageContainer>;
}
