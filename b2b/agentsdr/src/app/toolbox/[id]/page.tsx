import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { ToolPanel } from "@/components/suite/ToolPanel";
import { TOOL_IDS, groupOf } from "@/components/suite/toolGroups";
import { toolLabel } from "@/tools/lib/labels";
import { getTool } from "@/tools/lib/tools";

type Props = { params: Promise<{ id: string }> };
const find = async ({ params }: Props) => {
  const { id } = await params;
  return TOOL_IDS.includes(id) ? getTool(id) : undefined;
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const tool = await find(props);
  return { title: tool ? toolLabel(tool) : "Tools" };
}

export default async function ToolPage(props: Props) {
  const tool = await find(props);
  if (!tool) notFound();
  const group = groupOf(tool.id);
  return (
    <PageContainer>
      <BackLink href={`/toolbox${group ? `?group=${group.key}` : ""}`}>{group?.title ?? "Tools"}</BackLink>
      <div className="mt-3"><PageHeader title={toolLabel(tool)} /></div>
      <div className="mt-6 min-w-0"><ToolPanel id={tool.id} /></div>
    </PageContainer>
  );
}
