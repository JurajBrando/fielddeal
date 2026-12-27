import BusinessDataTool from '@/tools/components/BusinessDataTool';
import BusinessIntelligence from '@/tools/components/BusinessIntelligence';
import ContractWins from '@/tools/components/ContractWins';
import DomainFinder from '@/tools/components/DomainFinder';
import LandingPageCheck from '@/tools/components/LandingPageCheck';
import LeadMagnetTool from '@/tools/components/LeadMagnetTool';
import OwnerEconomicsTool from '@/tools/components/OwnerEconomicsTool';
import JobPriorityTool from '@/tools/components/JobPriorityTool';
import CrewSizeTool from '@/tools/components/CrewSizeTool';
import ProfitabilityTool from '@/tools/components/ProfitabilityTool';
import SnapshotScorecardTool from '@/tools/components/SnapshotScorecardTool';
import PowerPointBuilder from '@/tools/components/PowerPointBuilder';
import VerticalClipTool from '@/tools/components/VerticalClipTool';
import EmailCheckTool from '@/tools/components/EmailCheckTool';
import ExtractTool from '@/tools/components/ExtractTool';
import HiringPulse from '@/tools/components/HiringPulse';
import LeadCleanTool from '@/tools/components/LeadCleanTool';
import NewCompanies from '@/tools/components/NewCompanies';
import OvertureLeads from '@/tools/components/OvertureLeads';
import TechFilter from '@/tools/components/TechFilter';
import LeadStudioTool from '@/tools/components/LeadStudioTool';
import type { ToolDef } from '@/tools/lib/tools';
export default function ToolView({ tool }: { tool: ToolDef }) {
  return tool.kind === 'business-intelligence' ? (
    <BusinessIntelligence key={tool.id} tool={tool} />
  ) : tool.kind === 'business-data' ? (
    <BusinessDataTool key={tool.id} tool={tool} />
  ) : tool.kind === 'lead-list' ? (
    <LeadCleanTool key={tool.id} tool={tool} />
  ) : tool.kind === 'email-check' ? (
    <EmailCheckTool key={tool.id} tool={tool} />
  ) : tool.kind === 'landing-page-check' ? (
    <LandingPageCheck key={tool.id} />
  ) : tool.id === 'tool-price-stock' || tool.id === 'tool-seo-scorecard' ? (
    <SnapshotScorecardTool key={tool.id} seo={tool.id === 'tool-seo-scorecard'} />
  ) : tool.id === 'tool-vertical-clip' ? (
    <VerticalClipTool key={tool.id} />
  ) : tool.id === 'tool-powerpoint-builder' ? (
    <PowerPointBuilder key={tool.id} />
  ) : tool.id === 'tool-am-i-profitable' ? (
    <ProfitabilityTool key={tool.id} />
  ) : tool.id === 'tool-crew-size' ? (
    <CrewSizeTool key={tool.id} />
  ) : tool.id === 'tool-job-priority' ? (
    <JobPriorityTool key={tool.id} />
  ) : tool.kind === 'owner-economics' ? (
    <OwnerEconomicsTool key={tool.id} tool={tool} />
  ) : tool.kind === 'lead-magnet' ? (
    <LeadMagnetTool key={tool.id} tool={tool} />
  ) : tool.kind === 'domains' ? (
    <DomainFinder key={tool.id} tool={tool} />
  ) : tool.kind === 'tech-filter' ? (
    <TechFilter key={tool.id} tool={tool} />
  ) : tool.kind === 'overture-leads' ? (
    <OvertureLeads key={tool.id} tool={tool} />
  ) : tool.kind === 'hiring' ? (
    <HiringPulse key={tool.id} tool={tool} />
  ) : tool.kind === 'new-companies' ? (
    <NewCompanies key={tool.id} tool={tool} />
  ) : tool.kind === 'contracts' ? (
    <ContractWins key={tool.id} tool={tool} />
  ) : tool.kind === 'outbound-app' ? (
    <LeadStudioTool key={tool.id} />
  ) : (
    <ExtractTool key={tool.id} tool={tool} />
  );
}
