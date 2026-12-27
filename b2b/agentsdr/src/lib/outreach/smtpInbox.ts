import "server-only";

import { runInOrganization } from "@/lib/tenancy/scope";
import { syncMailboxInbox } from "./gmailSync";
import { imapMailboxes } from "./smtpAccounts";

/** Google tells FieldDeal about new mail; other servers have to be asked. */
const EVERY_MS = Number(process.env.IMAP_POLL_MS ?? 2 * 60_000);
const AT_ONCE = 5;
let started = false;
let running = false;

export async function readImapInboxes(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const queue = await imapMailboxes();
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { organizationId, mailboxId } = next;
        // Why it failed is on the mailbox (syncMailboxInbox); the next round tries again.
        await runInOrganization(organizationId, () => syncMailboxInbox(mailboxId)).catch((error) => console.error(`[outreach/imap] ${mailboxId}: ${error instanceof Error ? error.message : error}`));
      }
    }));
  } catch (error) {
    console.error("[outreach/imap] reading inboxes failed:", error);
  } finally {
    running = false;
  }
}

export function startImapReader() {
  if (started) return;
  started = true;
  console.log(`[outreach/imap] starting — every ${EVERY_MS}ms`);
  setInterval(readImapInboxes, EVERY_MS);
  setTimeout(readImapInboxes, 10_000);
}
