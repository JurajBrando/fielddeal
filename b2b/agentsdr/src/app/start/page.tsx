import Link from "next/link";
import { sql } from "drizzle-orm";
import { RiCheckboxCircleFill, RiCircleLine } from "@remixicon/react";
import { Frame, FrameHeader, FramePanel } from "@/components/analytics/kit/Frame";
import { PageContainer, PageHeader } from "@/components/page/PageHeader";
import { requirePageOrgContext } from "@/lib/auth/context";
import { listAiConnections } from "@/lib/ai/connections";
import { db } from "@/lib/db";
import { listPlatformStatus } from "@/lib/platform/credentials";
import type { PlatformKey } from "@/lib/platform/catalog";
import { finderConfigured, finderState } from "@/lib/suite/finder";
import { runInOrganization } from "@/lib/tenancy/scope";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up" };

type Step = { title: string; gives: string; href: string; done: boolean; needs?: string };

/** Added for the suite this runs in (not part of the original AgentSDR): every connection it can use, what each one switches on, and which are made. */
async function steps(organizationId: string, admin: boolean): Promise<Array<{ title: string; description: string; items: Step[] }>> {
  const count = async (query: ReturnType<typeof sql>) => Number(((await db.execute(query)) as unknown as { n: string | number }[])[0]?.n ?? 0);
  const [platforms, ai, mailboxes, enrichment, knowledge, calendars, fathom, keys, assistants, members, finder] = await Promise.all([
    listPlatformStatus(),
    listAiConnections(),
    count(sql`select count(*) as n from outreach_mailboxes where organization_id = ${organizationId}`),
    count(sql`select count(*) as n from grid_providers where organization_id = ${organizationId} and enabled and config ? 'integrationKey'`),
    count(sql`select count(*) as n from crm_knowledge_documents where organization_id = ${organizationId} and active`),
    count(sql`select count(*) as n from member_connections where organization_id = ${organizationId} and provider = 'google_calendar' and status = 'active'`),
    count(sql`select count(*) as n from member_connections where organization_id = ${organizationId} and provider = 'fathom' and status = 'active'`),
    count(sql`select count(*) as n from api_keys where organization_id = ${organizationId} and revoked_at is null`),
    count(sql`select count(*) as n from oauth_consents c join members m on m.user_id = c.user_id where m.organization_id = ${organizationId}`),
    count(sql`select count(*) as n from members where organization_id = ${organizationId}`),
    admin && finderConfigured() ? finderState().catch(() => null) : null,
  ]);
  const on = (key: PlatformKey) => platforms.some((p) => p.key === key && p.connected);
  return [
    {
      title: "Start here",
      description: "With these it writes and answers email by itself, and waits for your approval.",
      items: [
        { title: "AI provider", gives: "Reads every reply, sorts it, drafts the answer, and fills AI columns in Tables.", needs: "An OpenRouter key", href: "/settings/ai", done: ai.some((c) => c.enabled) },
        { title: "Knowledge", gives: "What you sell, prices and common questions, so the drafts say the right things.", href: "/settings/knowledge", done: knowledge > 0 },
        { title: "Mailboxes", gives: "The addresses campaigns go out from and replies come back to. Add any mailbox by its password, or a whole sheet of them, each with its own daily limit.", href: "/settings/email-accounts", done: mailboxes > 0 },
        { title: "Google Workspace", gives: "Only if you'd rather connect Gmail through Google than by an app password.", href: "/settings/email-connection", done: on("google") },
      ],
    },
    {
      title: "Finding people",
      description: "Where new leads come from.",
      items: [
        ...(finderConfigured() ? [{ title: "Finder", gives: "Describe your customer and get people who fit, with the reason for each.", needs: "An AI key and BetterContact", href: "/find", done: Boolean(finder?.config.has_llm_api_key && finder.config.has_bettercontact_api_key) }] : []),
        { title: "Open data", gives: "Businesses from Overture Maps, OpenStreetMap and Common Crawl, and the emails on their websites. Nothing to connect.", href: "/find?tab=overture", done: true },
        { title: "Daily leads", gives: "New companies every morning: hiring, advertising, just starting. Turn on what to look for.", href: "/daily?tab=jobs", done: false },
        { title: "Data providers", gives: "Emails, phones and company details in Tables, from Apollo, Hunter, Lusha and 14 more.", needs: "A key from any of them", href: "/tables", done: enrichment > 0 },
      ],
    },
    {
      title: "More channels",
      description: "The same lead, followed everywhere they answer.",
      items: [
        { title: "Website contact", gives: "Writes through the contact form on a company's own site, once you approve each message.", href: "/website-contact", done: false },
        { title: "LinkedIn and WhatsApp messages", gives: "Invitations, messages and replies in the same queue. LinkedIn search too.", needs: "A paid Unipile account", href: "/settings/linkedin-connection", done: on("unipile") },
        { title: "WhatsApp calls", gives: "Call from a lead, with the recording and transcript kept on it.", needs: "Cloudflare R2 and the Chrome extension", href: "/settings/whatsapp-connection", done: on("r2") },
        { title: "AI on the phone", gives: "An AI agent that makes the WhatsApp call from your own Chrome. A trial feature.", needs: "GEMINI_API_KEY on the server, or ElevenLabs", href: "/calling/campaigns", done: Boolean(process.env.GEMINI_API_KEY) || on("elevenlabs") },
      ],
    },
    {
      title: "Meetings",
      description: "Bookings and what was said in them, on the lead.",
      items: [
        { title: "Google Calendar", gives: "Meetings with leads show up on their record.", href: "/settings/meetings", done: calendars > 0 },
        { title: "Cal.com", gives: "A booking moves the lead to the right stage by itself.", href: "/settings/whatsapp-connection", done: on("calcom") },
        { title: "Fathom", gives: "Recordings, summaries and action items from your calls.", href: "/settings/meetings", done: fathom > 0 },
      ],
    },
    {
      title: "Your team and other apps",
      description: "Work it from elsewhere.",
      items: [
        { title: "Claude or ChatGPT", gives: "Work the reply queue from a chat: read, draft, send, move deals.", href: "/settings/ai-assistants", done: assistants > 0 },
        { title: "API keys", gives: "Another app can add leads to a campaign, or stop one.", href: "/settings/api-keys", done: keys > 0 },
        { title: "Teammates", gives: "Everyone with their own leads and mailboxes.", href: "/settings/members", done: members > 1 },
        { title: "AI traces and prompts", gives: "See every AI call and edit the prompts without a developer.", needs: "Langfuse", href: "/settings/ai", done: on("langfuse") },
      ],
    },
  ];
}

export default async function StartPage() {
  const ctx = await requirePageOrgContext();
  const admin = ctx.roles.some((role) => role === "owner" || role === "admin");
  const groups = await runInOrganization(ctx.organizationId, () => steps(ctx.organizationId, admin));
  const all = groups.flatMap((g) => g.items);
  return (
    <PageContainer>
      <PageHeader title="Set up" description={`${all.filter((s) => s.done).length} of ${all.length} connected in ${ctx.organizationName}. Each works on its own: connect what you'll use.`} />
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        {groups.map((group) => (
          <Frame key={group.title}>
            <FrameHeader title={group.title} description={group.description} />
            <FramePanel>
              <ul className="divide-y divide-stroke-soft-200">
                {group.items.map((step) => (
                  <li key={step.title} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    {step.done ? <RiCheckboxCircleFill className="mt-0.5 size-5 shrink-0 text-success-base" aria-label="Connected" /> : <RiCircleLine className="mt-0.5 size-5 shrink-0 text-text-soft-400" aria-label="Not connected" />}
                    <div className="min-w-0 flex-1">
                      <Link href={step.href} className="text-label-sm text-text-strong-950 underline-offset-2 hover:underline">{step.title}</Link>
                      <p className="mt-0.5 text-paragraph-sm text-text-sub-600">{step.gives}</p>
                      {!step.done && step.needs && <p className="mt-0.5 text-paragraph-xs text-text-sub-600">Needs: {step.needs}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </FramePanel>
          </Frame>
        ))}
      </div>
    </PageContainer>
  );
}
