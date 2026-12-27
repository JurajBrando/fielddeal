import "server-only";

/** Sending over SMTP and reading over IMAP for the mailboxes in smtpAccounts.ts, with the same results gmail.ts gives. */
import { resolveMx } from "node:dns/promises";
import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import type { EmailAddress } from "@/lib/email/recipients";
import type { InboundMessage, MailboxConnectionTest, SendEmailParams, SendEmailResult, SentMessage } from "./gmail";
import { EmailSendError } from "./sendErrors";
import type { SmtpSettings } from "./smtpSettings";

const TIMEOUT = 20_000;
/** Messages read in one go; the rest come with the next round. */
const BATCH = 100;

function transport(s: SmtpSettings) {
  return nodemailer.createTransport({
    host: s.smtpHost,
    port: s.smtpPort,
    secure: s.smtpSecurity === "ssl",
    requireTLS: s.smtpSecurity === "starttls",
    ignoreTLS: s.smtpSecurity === "none",
    auth: s.signIn ? { type: "OAuth2" as const, user: s.smtpUser, accessToken: s.accessToken } : { user: s.smtpUser, pass: s.smtpPass },
    connectionTimeout: TIMEOUT,
    greetingTimeout: TIMEOUT,
    socketTimeout: 60_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

function imap(s: SmtpSettings) {
  const client = new ImapFlow({
    host: s.imapHost!,
    port: s.imapPort,
    secure: s.imapSecurity === "ssl",
    ...(s.imapSecurity === "none" ? { tls: { rejectUnauthorized: false } } : { doSTARTTLS: s.imapSecurity === "starttls" ? true : undefined }),
    auth: s.signIn ? { user: s.imapUser, accessToken: s.accessToken } : { user: s.imapUser, pass: s.imapPass },
    logger: false,
    connectionTimeout: TIMEOUT,
    greetingTimeout: TIMEOUT,
    socketTimeout: 60_000,
  });
  client.on("error", () => undefined); // a dropped connection also rejects the call in progress, which reports it
  return client;
}

type MailError = Error & { code?: string; responseCode?: number; response?: string; authenticationFailed?: boolean; responseText?: string };

/** The server's own words, with what they usually mean first. */
function explain(error: unknown, what: "SMTP" | "IMAP"): string {
  const e = error as MailError;
  const said = (e.responseText || e.response || e.message || String(error)).slice(0, 300);
  if (e.code === "EAUTH" || e.authenticationFailed) return `The ${what} server refused the user name or password (${said}). Some providers want an app password instead of the usual one.`;
  if (e.code === "EDNS" || /ENOTFOUND|EAI_AGAIN/.test(said)) return `The ${what} server's name wasn't found (${said}).`;
  if (/ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|timeout/i.test(`${e.code} ${said}`)) return `The ${what} server didn't answer (${said}). Check its name and port.`;
  return `${what}: ${said}`;
}

export async function testSmtpMailbox(emailAddress: string, s: SmtpSettings): Promise<MailboxConnectionTest> {
  if (s.signInError) return { ok: false, error: s.signInError };
  const smtp = transport(s);
  try {
    await smtp.verify();
  } catch (error) {
    return { ok: false, error: explain(error, "SMTP") };
  } finally {
    smtp.close();
  }
  if (!s.imapHost) return { ok: true, profileEmail: emailAddress, historyId: null };
  try {
    return { ok: true, profileEmail: emailAddress, historyId: await inbox(s, async (client) => cursorNow(client)) };
  } catch (error) {
    return { ok: false, error: `Sending works, but replies can't be read. ${explain(error, "IMAP")}` };
  }
}

const cleanName = (name: string) => name.replace(/[\r\n"\\]/g, "");

/** What a refusal means, in the terms sendErrors.ts reads: the phase it happened in and an HTTP-like status. */
function sendError(error: unknown): EmailSendError {
  const e = error as MailError;
  const text = explain(error, "SMTP");
  const as = (phase: "auth" | "send", status?: number, message = text) => new EmailSendError(phase, Object.assign(new Error(message), status ? { status } : {}, e.code ? { code: e.code } : {}));
  if (e.code === "EAUTH") return as("auth", 401);
  const answer = e.responseCode ?? Number(/^(\d{3})[ -]/.exec(e.response ?? "")?.[1] ?? 0);
  if (answer) {
    // The server answered, so it decided: an error answer means it didn't take the message.
    if (/limit|quota|too many|rate|exceed/i.test(e.response ?? "")) return as("send", 429, /day|daily|24/i.test(e.response ?? "") ? `daily limit: ${text}` : `rate limit: ${text}`);
    if ([530, 534, 535].includes(answer) || /not (allowed|permitted|authorized) to send|sender address rejected/i.test(e.response ?? "")) return as("send", 401);
    if (answer < 500) return as("send", 429, `rate limit: ${text}`); // "try later"
    return as("send", 400);
  }
  // Never got as far as handing the message over.
  if (["ECONNECTION", "EDNS", "ETLS"].includes(e.code ?? "") || /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|Greeting never received|Connection timeout/i.test(e.message ?? "")) return as("auth");
  return as("send");
}

export async function sendSmtp(params: SendEmailParams, s: SmtpSettings, build: (params: SendEmailParams) => Promise<Buffer>): Promise<SendEmailResult> {
  if (s.signInError) throw new EmailSendError("auth", Object.assign(new Error(s.signInError), { status: 401 }));
  let raw: Buffer;
  try {
    // Without Bcc: those people are only in the envelope, or everyone would see them.
    raw = await build({ ...params, bcc: undefined, fromName: params.fromName ? cleanName(params.fromName) : params.fromName });
  } catch (error) {
    throw new EmailSendError("prepare", error);
  }
  const messageId = /^message-id:\s*(<[^>\s]+>)/im.exec(raw.toString("latin1").split(/\r?\n\r?\n/, 1)[0])?.[1] ?? null;
  const smtp = transport(s);
  try {
    const sent = await smtp.sendMail({ envelope: { from: params.from, to: [...params.to, ...(params.cc ?? []), ...(params.bcc ?? [])] }, raw });
    if (sent.rejected.length && params.to.every((to) => sent.rejected.some((r) => String(r).toLowerCase() === to.toLowerCase()))) {
      throw Object.assign(new Error("The server refused the recipient"), { responseCode: 550, response: "550 recipient refused" });
    }
  } catch (error) {
    throw sendError(error);
  } finally {
    smtp.close();
  }
  // A conversation is known by its first message's id, the same one threadOf() finds in a reply.
  return { id: messageId, messageId, threadId: params.threadId ?? params.references?.[0] ?? params.inReplyTo ?? messageId };
}

async function inbox<T>(s: SmtpSettings, work: (client: ImapFlow) => Promise<T>): Promise<T> {
  if (s.signInError) throw new Error(s.signInError);
  const client = imap(s);
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      return await work(client);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/** Where reading goes on from: the folder's validity number and the last message seen. */
function cursorNow(client: ImapFlow): string {
  const box = client.mailbox;
  if (!box) throw new Error("The inbox didn't open");
  return `imap:${box.uidValidity}:${Math.max(0, box.uidNext - 1)}`;
}

const addresses = (field: AddressObject | AddressObject[] | undefined): EmailAddress[] =>
  [field ?? []].flat().flatMap((group) => group.value).flatMap((a) => a.group ?? [a]).filter((a) => a.address).map((a) => ({ email: a.address!.toLowerCase(), name: a.name || null }) as EmailAddress);

function bodyOf(mail: ParsedMail): string | null {
  const labels = mail.attachments.filter((a) => a.filename && a.contentDisposition !== "inline" && !a.related).slice(0, 5).map((a) => `[Attachment: ${a.filename!.replace(/\s+/g, " ")}]`);
  // A bounce names who it's about in its machine-readable part, which isn't always in the text.
  const report = mail.attachments.find((a) => a.contentType === "message/delivery-status");
  const text = [mail.text?.trim() || (mail.html ? mail.html : ""), report ? report.content.toString("utf8").slice(0, 4000) : "", ...labels].filter(Boolean).join("\n\n");
  return text || null;
}

const references = (mail: ParsedMail) => [mail.references ?? []].flat();
const threadOf = (mail: ParsedMail) => references(mail)[0] ?? mail.inReplyTo ?? mail.messageId ?? null;

export async function fetchImapMessages(emailAddress: string, cursor: string, s: SmtpSettings): Promise<{ messages: InboundMessage[]; newHistoryId: string | null }> {
  const [, validity, last] = /^imap:(\d+):(\d+)$/.exec(cursor) ?? [];
  // Not one of ours (the mailbox was on Google before), or the server renumbered the folder: start again from now.
  const stale = Object.assign(new Error("The inbox was renumbered"), { code: 404 });
  if (!validity) throw stale;
  return inbox(s, async (client) => {
    const now = cursorNow(client);
    if (!now.startsWith(`imap:${validity}:`)) throw stale;
    const uids = ((await client.search({ uid: `${Number(last) + 1}:*` }, { uid: true })) || []).filter((uid) => uid > Number(last)).sort((a, b) => a - b).slice(0, BATCH);
    const messages: InboundMessage[] = [];
    if (uids.length) {
      for await (const item of client.fetch(uids, { uid: true, source: { maxLength: 5_000_000 }, internalDate: true }, { uid: true })) {
        if (!item.source) continue;
        const mail = await simpleParser(item.source, { skipImageLinks: true, skipTextLinks: true });
        const [from] = addresses(mail.from);
        const to = addresses(mail.to);
        const cc = addresses(mail.cc);
        messages.push({
          gmailMessageId: `imap:${emailAddress}:${validity}:${item.uid}`,
          threadId: threadOf(mail),
          fromEmail: from?.email ?? null,
          fromName: from?.name ?? null,
          toEmail: to[0]?.email ?? null,
          to, cc,
          replyTo: addresses(mail.replyTo),
          ccEmails: cc.map((a) => a.email),
          subject: mail.subject ?? null,
          bodyText: bodyOf(mail),
          messageId: mail.messageId ?? null,
          inReplyTo: mail.inReplyTo ?? null,
          internalDate: item.internalDate ? new Date(item.internalDate) : null,
        });
      }
    }
    messages.sort((a, b) => Number(a.gmailMessageId.split(":").pop()) - Number(b.gmailMessageId.split(":").pop()));
    return { messages, newHistoryId: uids.length === BATCH ? `imap:${validity}:${uids.at(-1)}` : now };
  });
}

/**
 * Looks for a send that ended without an answer in the Sent folder. Not every server keeps a copy there, so not finding it
 * proves nothing: that's an error, and the email is then never sent a second time (sendReconcile.ts).
 */
export async function findSentSmtp(search: { to: string; sendId: string; after: Date }, s: SmtpSettings, header: string): Promise<SentMessage> {
  if (s.signInError) throw new Error(s.signInError);
  if (!s.imapHost) throw new Error("this mailbox can't be read, so whether it went out isn't known");
  const client = imap(s);
  await client.connect();
  try {
    const sent = (await client.list()).find((box) => box.specialUse === "\\Sent");
    if (sent) {
      const lock = await client.getMailboxLock(sent.path, { readOnly: true });
      try {
        const [uid] = (await client.search({ header: { [header]: search.sendId } }, { uid: true })) || [];
        const found = uid ? await client.fetchOne(String(uid), { envelope: true, internalDate: true }, { uid: true }) : false;
        if (found) {
          const id = found.envelope?.messageId ?? null;
          return { id: id ?? String(uid), messageId: id, threadId: found.envelope?.inReplyTo ?? id, sentAt: found.internalDate ? new Date(found.internalDate) : null };
        }
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
  throw new Error("the mail server doesn't show whether it went out");
}

/** Providers whose servers don't follow their customers' domains, by where the domain's mail goes. */
const BY_MX: Array<[RegExp, Partial<SmtpSettings>]> = [
  [/(google|googlemail)\.com$/, { smtpHost: "smtp.gmail.com", smtpPort: 465, imapHost: "imap.gmail.com" }],
  [/(outlook|hotmail)\.com$/, { smtpHost: "smtp.office365.com", smtpPort: 587, imapHost: "outlook.office365.com" }],
  [/seznam\.cz$/, { smtpHost: "smtp.seznam.cz", smtpPort: 465, imapHost: "imap.seznam.cz" }],
  [/websupport\.(sk|cz|eu)$/, { smtpHost: "smtp.m1.websupport.sk", smtpPort: 465, imapHost: "imap.m1.websupport.sk" }],
  [/wedos\.(net|com|cz)$/, { smtpHost: "wes1-smtp.wedos.net", smtpPort: 465, imapHost: "wes1-imap.wedos.net" }],
  [/forpsi\.com$/, { smtpHost: "smtp.forpsi.com", smtpPort: 465, imapHost: "imap.forpsi.com" }],
  [/zoho\.eu$/, { smtpHost: "smtp.zoho.eu", smtpPort: 465, imapHost: "imap.zoho.eu" }],
  [/zoho\.com$/, { smtpHost: "smtp.zoho.com", smtpPort: 465, imapHost: "imap.zoho.com" }],
  [/hostinger\.com$/, { smtpHost: "smtp.hostinger.com", smtpPort: 465, imapHost: "imap.hostinger.com" }],
  [/privateemail\.com$/, { smtpHost: "mail.privateemail.com", smtpPort: 465, imapHost: "mail.privateemail.com" }],
  [/ovh\.net$/, { smtpHost: "ssl0.ovh.net", smtpPort: 465, imapHost: "ssl0.ovh.net" }],
];

/** Finds a provider's servers from an address: Thunderbird's public list first, then where the domain's mail goes. A guess either way, tested before it's used. */
export async function findServers(emailAddress: string): Promise<Partial<SmtpSettings> | null> {
  const domain = emailAddress.split("@")[1];
  try {
    const answer = await fetch(`https://autoconfig.thunderbird.net/v1.1/${encodeURIComponent(domain)}`, { signal: AbortSignal.timeout(6_000), redirect: "error" });
    if (answer.ok) {
      const xml = (await answer.text()).slice(0, 50_000);
      const server = (tag: string, type: string) => new RegExp(`<${tag}[^>]*type="${type}"[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1] ?? "";
      const value = (part: string, tag: string) => new RegExp(`<${tag}>\\s*([^<\\s]+)\\s*</${tag}>`).exec(part)?.[1] ?? null;
      const out = server("outgoingServer", "smtp");
      const back = server("incomingServer", "imap");
      if (value(out, "hostname")) return { smtpHost: value(out, "hostname")!, smtpPort: Number(value(out, "port")) || 465, imapHost: value(back, "hostname"), imapPort: Number(value(back, "port")) || 993 };
    }
  } catch {
    // not listed, or not reachable
  }
  const mx = (await resolveMx(domain).catch(() => [])).sort((a, b) => a.priority - b.priority).map((record) => record.exchange.toLowerCase());
  const known = BY_MX.find(([pattern]) => mx.some((host) => pattern.test(host)))?.[1];
  if (known) return { imapPort: 993, ...known };
  return mx.length ? { smtpHost: `mail.${domain}`, smtpPort: 465, imapHost: `mail.${domain}`, imapPort: 993 } : null;
}
