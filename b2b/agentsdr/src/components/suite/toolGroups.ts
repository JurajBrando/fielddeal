import { toolLabel } from "@/tools/lib/labels";
import { TOOLS } from "@/tools/lib/tools";

/** The free tools by what they're for. Three have their own tab under Find people. */
const GROUPS: Array<{ key: string; title: string; ids: string }> = [
  { key: "find", title: "Find companies", ids: "hiring new-companies government funding gleif ownership opportunities" },
  { key: "data", title: "Clean data", ids: "lead-list enrichment matching normalize crm business-data conversion invoice site-order freshness" },
  { key: "check", title: "Check risk", ids: "email-check dns brand-lookalikes lookalike-comparison fake-shop-warnings" },
  { key: "costs", title: "Plan costs", ids: "am-i-profitable product-ad-limits job-priority crew-size missed-lead-calculator" },
  { key: "marketing", title: "Measure marketing", ids: "landing-page-check campaign-tagging seo-scorecard price-stock" },
  { key: "create", title: "Create", ids: "vertical-clip powerpoint-builder" },
];
const OWN_TAB: Record<string, string> = { "tool-overture-leads": "/find?tab=overture", "tool-domains": "/find?tab=domains", "tool-tech-filter": "/find?tab=technology" };

const card = (id: string) => {
  const tool = TOOLS.find((one) => one.id === id);
  return tool && { id, href: OWN_TAB[id] ?? `/toolbox/${id}`, title: toolLabel(tool), text: tool.blurb };
};
export type ToolCard = NonNullable<ReturnType<typeof card>>;
export const TOOL_GROUPS = GROUPS.map(({ key, title, ids }) => ({ key, title, tools: ids.split(" ").map((id) => card(`tool-${id}`)).filter((tool): tool is ToolCard => Boolean(tool)) }));
/** Every tool that has a page here. */
export const TOOL_IDS = TOOLS.map((tool) => tool.id).filter((id) => id !== "tool-lead-studio" && id !== "tool-contract-wins");
export const groupOf = (id: string) => TOOL_GROUPS.find((group) => group.tools.some((tool) => tool.id === id));
