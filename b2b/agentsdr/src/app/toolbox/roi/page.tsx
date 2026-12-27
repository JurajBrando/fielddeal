import Link from "next/link";
import { BackLink } from "@/components/crm/CrmLayout";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { CATEGORIES } from "@/tools/lib/calculators";

export const metadata = { title: "Software ROI" };

export default function RoiPage() {
  return (
    <PageContainer>
      <BackLink href="/toolbox?group=costs">Plan costs</BackLink>
      <div className="mt-3"><PageHeader title="Software ROI" description="What a tool would save or earn a business each month, against what it costs. Put in their numbers together on a call." /></div>
      {CATEGORIES.map((category) => (
        <section key={category.label} className="mt-7">
          <h2 className="text-label-md text-text-strong-950">{category.label}</h2>
          <ul className="mt-3 grid grid-cols-1 gap-x-6 rounded-2xl bg-bg-white-0 px-5 py-2 ring-1 ring-inset ring-stroke-soft-200 sm:grid-cols-2">
            {category.calcs.map((calc) => <li key={calc.id} className="py-2.5"><Link href={`/toolbox/roi/${calc.id}`} className="text-label-sm text-text-strong-950 underline-offset-2 hover:underline">{calc.name}</Link><p className="mt-0.5 text-paragraph-sm text-text-sub-600">{calc.blurb}</p></li>)}
          </ul>
        </section>
      ))}
    </PageContainer>
  );
}
