/** Finds a company's contacts in the HTML of its page. Rules from Lead Studio's crawler. Pure: used on archived pages in the browser and live ones on the server. */
const EMAIL = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,24}\b/gi;
const NOT_A_CONTACT = /no-?reply|donotreply|postmaster|abuse@|webmaster@|dmarc|@(?:[a-z0-9-]+\.)*example\.|sentry|wixpress|@\dx|\.(?:png|jpe?g|gif|webp|svg|css|js)$|^(?:name|your|email|user|meno|vas)[a-z.]*@/i;
const ROLE = new Set(["info", "contact", "kontakt", "office", "sales", "hello", "obchod", "predaj", "firma", "mail", "recepcia", "sekretariat", "podatelna"]);
export const CONTACT_PAGE = /kontakt|contact|impressum|imprint|o-?nas\b|about(?:-us)?\b|uber-uns|kapcsolat|contatt|contacto/i;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", commat: "@", period: ".", ndash: "–", mdash: "—", laquo: "«", raquo: "»" };
export const unescapeHtml = (text: string) =>
  text.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : (ENTITIES[String(name ?? "").toLowerCase()] ?? all);
  });
const flat = (html: string) => unescapeHtml(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Cloudflare hides addresses from robots like this; the page itself shows them to anyone. */
function cloudflare(hex: string): string {
  const bytes = hex.match(/../g)?.map((pair) => parseInt(pair, 16)) ?? [];
  return bytes.slice(1).map((byte) => String.fromCharCode(byte ^ bytes[0])).join("");
}

export type PageContacts = { emails: string[]; phones: string[]; title: string; description: string };

export function pageContacts(html: string, domain: string): PageContacts {
  const body = html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  const text = unescapeHtml(body).replace(/\s*[[({]\s*(?:at|zavin[aá][cč]|@)\s*[\])}]\s*/gi, "@").replace(/\s*[[({]\s*(?:dot|bodka|\.)\s*[\])}]\s*/gi, ".").replace(/%40/g, "@");
  const hidden = [...html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)].map((match) => cloudflare(match[1]));
  const emails = [...new Set([...(text.match(EMAIL) ?? []), ...hidden].map((email) => email.toLowerCase().replace(/\.$/, "")))].filter((email) => email.length < 100 && !email.includes("..") && !NOT_A_CONTACT.test(email));
  // The company's own addresses first, its shared ones before people's.
  const rank = (email: string) => {
    const [local, host] = email.split("@");
    return (host === domain || host.endsWith(`.${domain}`) ? 0 : 10) + (ROLE.has(local) ? 0 : 1);
  };
  const plain = flat(body);
  const phones = [...new Set([
    ...[...html.matchAll(/href=["']tel:([^"']+)/gi)].map((match) => decodeURIComponentSafe(match[1])),
    ...(plain.match(/(?:\+|\b00)\d{1,3}[\s./()-]*\d(?:[\s./()-]*\d){6,11}/g) ?? []),
    ...[...plain.matchAll(/(?:tel|telef[oó]n|mobil|phone|call)[.:\s]*(\(?0\d[\d\s/().-]{6,16}\d)/gi)].map((match) => match[1]),
  ].map((phone) => phone.replace(/[^\d+]/g, "").replace(/^00/, "+")))].filter((phone) => /^\+?\d{8,15}$/.test(phone));
  return {
    emails: emails.sort((a, b) => rank(a) - rank(b)).slice(0, 5),
    phones: phones.slice(0, 3),
    title: flat(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").slice(0, 160),
    description: flat((/<meta[^>]+name=["']description["'][^>]*>/i.exec(html)?.[0].match(/content=(?:"([^"]*)"|'([^']*)')/i) ?? []).slice(1).find(Boolean) ?? "").slice(0, 300),
  };
}

const letters = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
/** The company's name out of "Kontakt | Firma Vzor s.r.o.": the part that reads like its domain. */
export function companyIn(title: string, domain: string): string {
  const label = letters(domain.split(".")[0]);
  return title.split(/\s*[|–—·•«»:@]\s*|\s+-\s+/).map((part) => part.trim()).find((part) => {
    const own = letters(part);
    return own.length > 2 && part.length < 70 && (own.includes(label) || label.includes(own));
  }) ?? "";
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The site's own pages that look like they hold contacts, best first. */
export function contactLinks(base: URL, html: string, limit = 3): URL[] {
  const site = base.hostname.replace(/^www\./, "");
  const found = new Map<string, { url: URL; score: number }>();
  for (const [, href, label] of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)[^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: URL;
    try {
      url = new URL(unescapeHtml(href), base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || url.hostname.replace(/^www\./, "") !== site || /\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?)$/i.test(url.pathname)) continue;
    const score = (/kontakt|contact/i.test(url.pathname) ? 5 : 0) + (CONTACT_PAGE.test(url.pathname) ? 3 : 0) + (CONTACT_PAGE.test(flat(label)) ? 2 : 0) - (url.search ? 2 : 0);
    url.hash = "";
    if (score > 0 && url.pathname !== base.pathname && !found.has(url.href)) found.set(url.href, { url, score });
  }
  return [...found.values()].sort((a, b) => b.score - a.score || a.url.href.length - b.url.href.length).slice(0, limit).map((link) => link.url);
}

/** Text of a page in the encoding it says it's in: older Slovak and Czech sites are often Windows-1250. `other` reads the encodings the runtime doesn't know (Bun's leave that one out). */
export function decodePage(bytes: Uint8Array, contentType = "", other?: (bytes: Uint8Array, name: string) => string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 3000));
  const name = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /charset=["']?([\w-]+)/i.exec(head)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(name).decode(bytes);
  } catch {
    return other ? other(bytes, name) : new TextDecoder().decode(bytes);
  }
}
