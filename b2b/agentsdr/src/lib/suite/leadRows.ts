/** Reads people and companies out of any tool's columns. Pure, so the window can say how many there are before anything is saved. */
export type LeadRow = { email: string | null; linkedinUrl: string | null; fullName: string | null; title: string | null; company: string | null; domain: string | null; phone: string | null; details: Record<string, string> };

const FIELDS: Array<[Exclude<keyof LeadRow, "details">, RegExp]> = [
  ["email", /^(e-?mails?|work email|email address|contact email)$/],
  ["linkedinUrl", /^(linkedin|linkedin url|person linkedin url|linkedin profile)$/],
  ["fullName", /^(full name|person|contact|contact name|person name)$/],
  ["title", /^(job title|position|role|title)$/],
  ["company", /^(company|company name|business|name|organi[sz]ation|contractor|legal name|recipient)$/],
  ["domain", /^(website|websites|domain|host|site|url|company website|company domain|contractor domain)$/],
  ["phone", /^(phones?|telephone|phone number|mobile|tel)$/],
];
/** Pages on somebody else's site: not the company's own domain. */
const SHARED_SITES = /(^|\.)(facebook|instagram|linkedin|twitter|x|tiktok|youtube|google|goo|wixsite|business|linktr|booking|tripadvisor|foursquare|wa|bit)\.(com|gl|site|ee|me|ly)$/i;
const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|aol|gmx|proton|protonmail|azet|centrum|zoznam|post|pobox|atlas|seznam|email|volny|tiscali|stonline|t-online|web|orangemail|mail|chello|inmail|szm|pobox)\.[a-z.]{2,6}$/i;

export function domainOf(value: string | null | undefined): string | null {
  const host = (value ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:\s,;|]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/.test(host) && !SHARED_SITES.test(host) ? host : null;
}

export function leadRows(columns: string[], rows: string[][]): LeadRow[] {
  const names = columns.map((column) => column.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/^e mail/, "email"));
  const at = new Map<string, number>();
  for (const [field, pattern] of FIELDS) {
    // Several columns can fit; the pattern's own order says which is meant.
    const options = pattern.source.replace(/^\^\(|\)\$$/g, "").split("|");
    const best = names.map((name, index) => ({ index, rank: pattern.test(name) ? options.findIndex((option) => new RegExp(`^${option}$`).test(name)) : -1 })).filter((c) => c.rank >= 0).sort((a, b) => a.rank - b.rank)[0];
    if (best) at.set(field, best.index);
  }
  const used = new Set(at.values());
  const found: LeadRow[] = [];
  for (const row of rows) {
    const value = (field: string) => (at.has(field) ? (row[at.get(field)!] ?? "").trim() || null : null);
    const email = value("email")?.match(/[^\s@,;|<>"']+@[^\s@,;|<>"']+\.[a-z]{2,}/i)?.[0].toLowerCase() ?? null;
    const linkedinUrl = /linkedin\.com\/in\//i.test(value("linkedinUrl") ?? "") ? value("linkedinUrl") : null;
    const mailDomain = email?.split("@")[1] ?? "";
    const domain = domainOf(value("domain")) ?? (mailDomain && !FREE_MAIL.test(mailDomain) ? domainOf(mailDomain) : null);
    if (!email && !linkedinUrl && !domain) continue;
    const details: Record<string, string> = {};
    columns.forEach((column, index) => {
      const text = (row[index] ?? "").trim();
      if (text && !used.has(index)) details[column] = text.slice(0, 500);
    });
    found.push({ email, linkedinUrl, fullName: value("fullName"), title: value("title"), company: value("company")?.slice(0, 200) ?? null, domain, phone: value("phone")?.split(/[;,|]/)[0].trim() || null, details });
  }
  return found;
}
