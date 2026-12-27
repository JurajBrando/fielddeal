import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { SoftwareRoi } from "@/components/suite/SoftwareRoi";
import { CALCS } from "@/tools/lib/calculators";

type Props = { params: Promise<{ id: string }> };
const find = async ({ params }: Props) => {
  const { id } = await params;
  return CALCS.find((calc) => calc.id === id);
};
export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await find(props))?.name ?? "Software ROI" };
}

export default async function CalculatorPage(props: Props) {
  const calc = await find(props);
  if (!calc) notFound();
  return <PageContainer><BackLink href="/toolbox/roi">Software ROI</BackLink><div className="mt-3"><PageHeader title={`${calc.name}: ${calc.title}`} description={calc.intro} /></div><SoftwareRoi id={calc.id} partner={process.env.PARTNER_NAME?.trim() || "The provider of this app"} /></PageContainer>;
}
