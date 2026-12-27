import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { TOOL_GROUPS, type ToolCard } from "@/components/suite/toolGroups";
import { cn } from "@/utils/cn";

export const metadata = { title: "Tools" };

const MORE: Record<string, ToolCard[]> = {
  check: [{ id: "live", href: "/toolbox/live-email-check", title: "Check emails with their mail server", text: "Finds dead mailboxes in a list, and can check every address before its first campaign email." }],
  costs: [{ id: "roi", href: "/toolbox/roi", title: "Software ROI", text: "37 calculators: what a tool would save or earn, against what it costs." }],
  find: [{ id: "find", href: "/find?tab=overture", title: "Maps, Common Crawl, domains and technology", text: "The big lead searches have their own tabs under Find people." }, { id: "data", href: "/toolbox/data", title: "Open datasets", text: "18 public lists of companies, places, domains and contracts, with where to get each." }],
  marketing: [{ id: "report", href: "/toolbox/website-report", title: "Website report", text: "One website checked for SEO, speed, technology, email setup and lookalike domains, as a report to print." }],
};

export default async function ToolboxPage({ searchParams }: { searchParams: Promise<{ group?: string | string[] }> }) {
  const { group } = await searchParams;
  const current = TOOL_GROUPS.find((one) => one.key === group) ?? TOOL_GROUPS[0];
  return (
    <PageContainer>
      <PageHeader title="Tools" description="They run in your browser, free and without a key. Files you open stay on your computer." />
      <nav aria-label="Kinds of tools" className="mt-5 flex gap-5 overflow-x-auto border-b border-stroke-soft-200">
        {TOOL_GROUPS.map(({ key, title }) => <Link key={key} href={`/toolbox?group=${key}`} aria-current={key === current.key ? "page" : undefined} className={cn("shrink-0 border-b-2 px-0.5 pb-2.5 text-label-sm outline-none transition focus-visible:ring-2 focus-visible:ring-primary-base", key === current.key ? "border-primary-base text-text-strong-950" : "border-transparent text-text-sub-600 hover:text-text-strong-950")}>{title}</Link>)}
      </nav>
      <ul className="mt-6 divide-y divide-stroke-soft-200 rounded-2xl bg-bg-white-0 ring-1 ring-inset ring-stroke-soft-200">
        {[...(current.key === "find" ? [] : (MORE[current.key] ?? [])), ...current.tools, ...(current.key === "find" ? MORE.find : [])].map((tool) => (
          <li key={tool.id}>
            <Link href={tool.href} className="block px-5 py-4 outline-none transition first:rounded-t-2xl hover:bg-bg-weak-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-base">
              <span className="block text-label-sm text-text-strong-950">{tool.title}</span>
              <span className="mt-0.5 block text-paragraph-sm text-text-sub-600">{tool.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </PageContainer>
  );
}
