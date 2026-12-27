import AddMailboxButton from "@/components/outreach/AddMailboxButton";
import MailboxesPageClient from "@/components/outreach/MailboxesPageClient";
import { RequiresPlatform } from "@/components/settings/RequiresPlatform";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { MailSignIn } from "@/components/suite/MailSignIn";
import { SmtpMailboxButtons } from "@/components/suite/SmtpMailboxes";
import { requirePageOrgContext } from "@/lib/auth/context";
import { runInOrganization } from "@/lib/tenancy/scope";
import { listMailboxes } from "@/lib/outreach/mailboxes";
import { channelRules } from "@/lib/channels/rules.server";

export const dynamic = "force-dynamic";

export const metadata = { title: "Email accounts" };

async function Mailboxes() {
  const ctx = await requirePageOrgContext();
  const [mailboxes, rules] = await runInOrganization(ctx.organizationId, () => Promise.all([listMailboxes(), channelRules("email")]));
  return <MailboxesPageClient mailboxes={mailboxes} sendGapMinutes={rules.sendGapMinutes} />;
}

export default async function EmailAccountsPage({ searchParams }: { searchParams: Promise<{ signed_in?: string; sign_in_error?: string }> }) {
  const { signed_in, sign_in_error } = await searchParams;
  return (
    <SettingsPage
      title="Email accounts"
      description="The mailboxes outreach campaigns send from."
      actions={
        <div className="flex flex-wrap gap-2">
          <RequiresPlatform platform="google" fallback={null}>
            <AddMailboxButton />
          </RequiresPlatform>
        </div>
      }
    >
      <div className="mb-5 flex flex-wrap gap-2">
        <SmtpMailboxButtons />
        <MailSignIn />
      </div>
      {signed_in && <p role="status" className="mb-4 rounded-xl bg-success-lighter px-4 py-3 text-paragraph-sm text-text-strong-950">{String(signed_in).slice(0, 200)} is connected and ready to send.</p>}
      {sign_in_error && <p role="alert" className="mb-4 rounded-xl bg-error-lighter px-4 py-3 text-paragraph-sm text-error-base">{String(sign_in_error).slice(0, 400)}</p>}
      <Mailboxes />
    </SettingsPage>
  );
}
