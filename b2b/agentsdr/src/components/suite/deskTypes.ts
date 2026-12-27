/** What the browser may ask the lead desk (finder/desk/desk.py). */
export const DESK_ACTIONS = [
  "settings.get", "settings.set",
  "contact.add", "contact.list", "contact.save", "contact.approve", "contact.unapprove", "contact.skip", "contact.done", "contact.again", "contact.rewrite", "contact.run",
  "signals.add", "signals.list", "signals.clear",
  "offers.list", "offers.save", "offers.delete", "offers.partner", "radar.start", "radar.state", "radar.card",
  "jobs.list", "jobs.save", "jobs.run", "feed.list", "pages.add", "pages.remove",
  "brands.list", "brands.add", "brands.remove", "brands.sweep",
  "emails.check", "hunter.domain", "manyreach.prospects", "manyreach.senders",
  "files.here", "files.look", "files.search",
] as const;
export type DeskAction = (typeof DESK_ACTIONS)[number];

export type Run = { running: boolean; note?: string; done?: number; total?: number; error?: string };
export type ContactState = "ready" | "waiting" | "sent" | "manual" | "other";
export type ContactOptions = { daily: number; from_hour: number; to_hour: number; weekends: boolean; open_with_fault: boolean; offer: Partial<Record<"sk" | "cs" | "en" | "de", string>>; link: string; partner: boolean };
export type ContactSite = { domain: string; company: string; status: string; url: string; form_url: string; lang: string; finding: string; subject: string; message: string; note: string; shot: number; sent_ts: number; findings: Array<{ key: string; label: string; severity: string; evidence: string }> };
export type ContactList = { rows: ContactSite[]; counts: Record<string, number>; left: number; open: boolean; options: ContactOptions; missing: string; run: Run };
export type DeskSettings = { sender: { sender_name: string; company_name: string; contact_email: string; phone: string }; contact: ContactOptions; keys: Record<"hunter_key" | "serper_key" | "manyreach" | "hf_token", boolean> };
export type SignalRow = { domain: string; company: string; state: "waiting" | "read" | "closed"; verdict?: string; score?: number; offer?: string; signals?: string[]; why_not?: string; tools?: string[]; email?: string };
export type Offer = { id: number; name: string; category: string; description: string; affiliate_url: string; keywords: string; commission: string; active: number; has_card: boolean };
export type MatchRow = { domain: string; name: string; email: string; country: string; industry: string; rank: number; why: string; blockers: string[]; pass: boolean; tools: string[] };
export type Radar = { offer: Pick<Offer, "id" | "name" | "description" | "affiliate_url" | "keywords">; card: Partial<Record<"industries" | "countries" | "keywords" | "must_have" | "disqualify", string[]>>; run: Run; companies: number; match?: { ts: number; status: string; note: string; funnel: Record<string, number>; dropped: Record<string, number>; rows: MatchRow[] } };
export type Job = { key: string; name: string; description: string; schedule: string; enabled: boolean; params: Record<string, unknown>; next: number; last: { ts: number; status: string; summary: Record<string, unknown>; log: string } | null; run: Run };
export type WatchedPage = { url: string; category: string; company: string; checked_ts: number; changed_ts: number; error: string };
export type Finding = { id: number; ts: number; kind: string; domain: string; company: string; title: string; url: string; detail: string; offer: string; fit: number; matched: string[] };
export type Feed = { rows: Finding[]; total: number; counts: Record<string, number>; labels: Record<string, string> };
export type Brand = { id: number; name: string; domain: string; last_scan_ts: number; live: number; nrd: number; listed: number };
