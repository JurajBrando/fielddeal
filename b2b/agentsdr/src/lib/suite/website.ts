/** Reads a company's own site for its contacts: the front page and up to three contact pages, politely. From Lead Studio's crawler. */
import iconv from "iconv-lite";
import { assertPublicUrl } from "@/lib/grid/runners/http";
import { companyIn, contactLinks, decodePage, pageContacts, type PageContacts } from "./pageContacts";

const AGENT = "Mozilla/5.0 (compatible; FieldDeal contact reader)";
export const oldEncoding = (bytes: Uint8Array, name: string) => (iconv.encodingExists(name) ? iconv.decode(Buffer.from(bytes), name) : new TextDecoder().decode(bytes));
const MOST_BYTES = 2_000_000;

async function load(url: URL, kind: RegExp): Promise<{ url: URL; text: string } | null> {
  let at = url;
  for (let hop = 0; hop < 5; hop += 1) {
    if (!/^https?:$/.test(at.protocol)) return null;
    await assertPublicUrl(at); // every hop: a public page may send us to a private address
    const response = await fetch(at, { redirect: "manual", signal: AbortSignal.timeout(12_000), headers: { "User-Agent": AGENT, Accept: "text/html,text/plain;q=0.8" } });
    const next = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && next) {
      await response.body?.cancel();
      at = new URL(next, at);
      continue;
    }
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !kind.test(type) || !response.body) {
      await response.body?.cancel();
      return null;
    }
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      parts.push(part);
      size += part.length;
      if (size > MOST_BYTES) break;
    }
    return { url: at, text: decodePage(Buffer.concat(parts), type, oldEncoding) };
  }
  return null;
}

/** Paths the site's robots.txt keeps everyone out of; a longer Allow wins, as in the standard. */
export function robotsAllow(robots: string, path: string): boolean {
  let applies = false;
  let naming = false;
  let best = { length: -1, allow: true };
  for (const line of robots.split(/\r?\n/)) {
    const [, field, value] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line) ?? [];
    if (!field) continue;
    const name = field.toLowerCase();
    const rule = value.trim();
    if (name === "user-agent") {
      applies = (naming && applies) || rule === "*";
      naming = true;
      continue;
    }
    naming = false;
    if (!applies || !rule || (name !== "allow" && name !== "disallow")) continue;
    const pattern = new RegExp(`^${rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`);
    if (pattern.test(path) && (rule.length > best.length || (rule.length === best.length && name === "allow"))) best = { length: rule.length, allow: name === "allow" };
  }
  return best.allow;
}

export type SiteContacts = PageContacts & { domain: string; company: string; page: string; error: string | null };

export async function siteContacts(domain: string): Promise<SiteContacts> {
  const result: SiteContacts = { domain, company: "", page: "", emails: [], phones: [], title: "", description: "", error: null };
  try {
    let robots = "";
    let home: Awaited<ReturnType<typeof load>> = null;
    for (const origin of [`https://${domain}`, `https://www.${domain}`, `http://${domain}`]) {
      robots = (await load(new URL(`${origin}/robots.txt`), /text\/plain/i).catch(() => null))?.text ?? "";
      if (!robotsAllow(robots, "/")) return { ...result, error: "Its robots.txt asks not to be read" };
      home = await load(new URL(`${origin}/`), /html/i).catch(() => null);
      if (home) break;
    }
    if (!home) return { ...result, error: "The site didn't open" };
    const first = pageContacts(home.text, domain);
    Object.assign(result, first, { page: home.url.href, company: companyIn(first.title, domain) });
    for (const link of contactLinks(home.url, home.text)) {
      if (result.emails.length && result.phones.length) break;
      if (!robotsAllow(robots, link.pathname + link.search)) continue;
      await new Promise((resolve) => setTimeout(resolve, 400));
      const page = await load(link, /html/i).catch(() => null);
      if (!page) continue;
      const more = pageContacts(page.text, domain);
      if (more.emails.length > result.emails.length) result.page = page.url.href;
      result.emails = [...new Set([...result.emails, ...more.emails])].slice(0, 5);
      result.phones = [...new Set([...result.phones, ...more.phones])].slice(0, 3);
    }
    if (!result.emails.length && !result.phones.length) result.error = "No email or phone on its contact pages";
  } catch {
    result.error = "The site couldn't be read";
  }
  return result;
}
