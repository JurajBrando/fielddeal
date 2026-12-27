import Link from "next/link";
import { RiMailLine } from "@remixicon/react";
import * as Button from "@/components/alignui/button";
import { Frame, FramePanel } from "@/components/analytics/kit/Frame";
import { EmptyState } from "@/components/page/EmptyState";
import { requirePageOrgContext } from "@/lib/auth/context";
import { emailAvailable } from "@/lib/outreach/smtpAccounts";
import { runInOrganization } from "@/lib/tenancy/scope";

/**
 * The Email section (campaigns, the Master Inbox and its notes and tasks)
 * needs somewhere to send from: a mailbox on its own servers, or Google
 * Workspace. Each page supplies its own padding, so only the prompt gets it here.
 */

// Reads the database (is there a mailbox?), so the segment renders per request.
export const dynamic = "force-dynamic";

export default async function OutreachLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePageOrgContext();
  if (await runInOrganization(ctx.organizationId, emailAvailable)) return <>{children}</>;
  return (
    <div className="h-full overflow-auto bg-bg-white-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      <Frame>
        <FramePanel>
          <EmptyState
            icon={RiMailLine}
            title="Add a mailbox to send email"
            description="Any mailbox with SMTP and IMAP works, one by one or a whole list at once. Google Workspace can be connected instead."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button.Root asChild size="small"><Link href="/settings/email-accounts">Add mailboxes</Link></Button.Root>
                <Button.Root asChild size="small" variant="neutral" mode="stroke"><Link href="/settings/email-connection">Connect Google Workspace</Link></Button.Root>
              </div>
            }
          />
        </FramePanel>
      </Frame>
    </div>
  );
}
