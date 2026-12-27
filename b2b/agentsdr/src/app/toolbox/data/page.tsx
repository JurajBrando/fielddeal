import { BackLink } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { Datasets } from "@/components/suite/Datasets";

export const metadata = { title: "Open datasets" };

export default function DatasetsPage() {
  return <PageContainer><BackLink href="/toolbox?group=find">Find companies</BackLink><div className="mt-3"><PageHeader title="Open datasets" description="Public lists you can search here or download from their publishers." /></div><Datasets /></PageContainer>;
}
