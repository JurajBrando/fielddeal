/** What an SMTP/IMAP mailbox needs, and reading it from a form or a provider's sheet. Pure, so it's tested on its own. */
export type MailSecurity = "ssl" | "starttls" | "none";

export type SmtpSettings = {
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: MailSecurity;
  smtpUser: string;
  smtpPass: string;
  imapHost: string | null;
  imapPort: number;
  imapSecurity: MailSecurity;
  imapUser: string;
  imapPass: string;
  /** Signed in with Google or Microsoft instead of a password (mailSignIn.ts). */
  signIn?: { provider: "google" | "microsoft"; refreshToken: string };
  /** Only while it's used, never stored: the hour-long pass the sign-in gives, or why it gave none. */
  accessToken?: string;
  signInError?: string;
};

export type MailboxRow = {
  email: string;
  name: string | null;
  dailyLimit: number | null;
  signature: string | null;
  password: string;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecurity: MailSecurity | null;
  smtpUser: string | null;
  imapHost: string | null;
  imapPort: number | null;
  imapUser: string | null;
  imapPass: string | null;
};

const SMTP_PORTS = new Set([25, 465, 587, 2465, 2525, 2587]);
const IMAP_PORTS = new Set([143, 993, 1143]);
const HOST = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9-]*[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i;

/** "SSL/TLS" in a provider's sheet means TLS from the start on 465, but STARTTLS on 587. */
export function securityOf(value: unknown, port: number): MailSecurity {
  const text = String(value ?? "").trim().toLowerCase();
  if (["none", "plain", "no", "off"].includes(text)) return "none";
  if (/starttls/.test(text)) return "starttls";
  if (["ssl", "ssl/tls", "ssl-tls", "tls", "smtps"].includes(text)) return [587, 2587, 25, 143].includes(port) ? "starttls" : "ssl";
  return [465, 2465, 993].includes(port) ? "ssl" : "starttls";
}

const NAMES: Record<keyof MailboxRow, string[]> = {
  email: ["email", "e-mail", "emailaddress", "address", "from_email", "mailbox", "sender"],
  name: ["from_name", "name", "displayname", "sender_name", "meno"],
  dailyLimit: ["daily_limit", "dailylimit", "limit", "daily", "max_per_day", "message_per_day", "daily_sending_limit"],
  signature: ["signature", "podpis"],
  password: ["password", "smtp_pass", "smtp_password", "pass", "app_password", "heslo"],
  smtpHost: ["smtp_host", "smtphost", "smtp_server", "smtp", "outgoing_server"],
  smtpPort: ["smtp_port", "smtpport"],
  smtpSecurity: ["smtp_security", "security", "smtp_encryption", "encryption"],
  smtpUser: ["smtp_user", "smtp_username", "username", "user", "login"],
  imapHost: ["imap_host", "imaphost", "imap_server", "imap", "incoming_server"],
  imapPort: ["imap_port", "imapport"],
  imapUser: ["imap_user", "imap_username"],
  imapPass: ["imap_pass", "imap_password"],
};
const key = (name: string) => name.trim().toLowerCase().replace(/[\s-]+/g, "_");
const squash = (name: string) => key(name).replace(/_/g, "");
const LOOKUP = new Map(Object.entries(NAMES).flatMap(([field, names]) => names.map((name) => [squash(name), field as keyof MailboxRow] as const)));

const isEmail = (value: string) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(value);

/** Rows of a sheet, by its header names. `problems` has the lines left out and why; a password is never in it. */
export function mailboxRows(table: string[][]): { rows: MailboxRow[]; problems: Array<{ line: number; problem: string }> } {
  const [header = [], ...lines] = table;
  const at = new Map<keyof MailboxRow, number>();
  header.forEach((name, index) => {
    const field = LOOKUP.get(squash(name.replace(/^\uFEFF/, "")));
    if (field && !at.has(field)) at.set(field, index);
  });
  if (!at.has("email")) throw new Error("There is no email column. Name the columns email, password, smtp_host, smtp_port, imap_host, imap_port.");
  if (!at.has("password")) throw new Error("There is no password column.");
  const first = header.findIndex((name) => squash(name) === "firstname");
  const last = header.findIndex((name) => squash(name) === "lastname");
  const rows: MailboxRow[] = [];
  const problems: Array<{ line: number; problem: string }> = [];
  const seen = new Set<string>();
  lines.forEach((cells, index) => {
    const line = index + 2;
    const text = (field: keyof MailboxRow) => (at.has(field) ? (cells[at.get(field)!] ?? "").trim() : "") || null;
    const number = (field: keyof MailboxRow) => {
      const value = Number(text(field));
      return Number.isInteger(value) && value > 0 ? value : null;
    };
    if (!cells.some((cell) => cell?.trim())) return;
    const email = (text("email") ?? "").toLowerCase();
    if (!isEmail(email)) return problems.push({ line, problem: `not an email address: ${email || "empty"}` });
    if (seen.has(email)) return problems.push({ line, problem: `${email} is in the file twice` });
    seen.add(email);
    // A password is taken as it is, spaces inside included; only the cell's edges are trimmed.
    const password = text("password");
    if (!password) return problems.push({ line, problem: `${email} has no password` });
    const port = number("smtpPort");
    rows.push({
      email,
      name: text("name") ?? ([first, last].map((i) => (i >= 0 ? (cells[i] ?? "").trim() : "")).filter(Boolean).join(" ") || null),
      dailyLimit: number("dailyLimit"),
      signature: text("signature"),
      password,
      smtpHost: text("smtpHost"),
      smtpPort: port,
      smtpSecurity: text("smtpSecurity") ? securityOf(text("smtpSecurity"), port ?? 465) : null,
      smtpUser: text("smtpUser"),
      imapHost: text("imapHost"),
      imapPort: number("imapPort"),
      imapUser: text("imapUser"),
      imapPass: text("imapPass"),
    });
  });
  return { rows, problems };
}

/** The servers to use: what was given, with the gaps filled from `found` (the provider's own published settings). */
export function settingsFor(row: MailboxRow, found: Partial<SmtpSettings> | null): SmtpSettings {
  const smtpHost = (row.smtpHost ?? found?.smtpHost ?? "").toLowerCase();
  const smtpPort = row.smtpPort ?? (row.smtpHost && row.smtpHost !== found?.smtpHost ? 465 : (found?.smtpPort ?? 465));
  const imapHost = (row.imapHost ?? found?.imapHost ?? "").toLowerCase() || null;
  const imapPort = row.imapPort ?? (row.imapHost && row.imapHost !== found?.imapHost ? 993 : (found?.imapPort ?? 993));
  if (!smtpHost) throw new Error("Its SMTP server couldn't be found. Fill in the server name.");
  if (!HOST.test(smtpHost) || (imapHost && !HOST.test(imapHost))) throw new Error("That isn't a server name.");
  if (!SMTP_PORTS.has(smtpPort)) throw new Error(`SMTP port ${smtpPort} isn't one mail servers use (465 or 587).`);
  if (imapHost && !IMAP_PORTS.has(imapPort)) throw new Error(`IMAP port ${imapPort} isn't one mail servers use (993 or 143).`);
  const smtpUser = row.smtpUser ?? row.email;
  return {
    smtpHost, smtpPort,
    smtpSecurity: row.smtpSecurity ?? securityOf(null, smtpPort),
    smtpUser, smtpPass: row.password,
    imapHost, imapPort,
    imapSecurity: securityOf(null, imapPort),
    imapUser: row.imapUser ?? smtpUser, imapPass: row.imapPass ?? row.password,
  };
}
