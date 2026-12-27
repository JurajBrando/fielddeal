import { ResultsDialog } from "@/components/suite/ResultsDialog";
import { requirePageOrgContext } from "@/lib/auth/context";

/** Added for the suite this runs in (not part of the original AgentSDR): the free tools, working inside it. */
export default async function ToolboxLayout({ children }: { children: React.ReactNode }) {
  await requirePageOrgContext();
  return <>{children}<ResultsDialog /></>;
}
