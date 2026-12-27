/**
 * Searches Common Crawl for companies, straight from its public files in the browser: no server of ours, no key.
 *
 * Its URL index is sorted by address turned around ("sk,firma)/kontakt"), cut into compressed blocks of 3,000 lines, and
 * cluster.idx lists each block's first line. So a country's sites are one stretch of the list: a few small reads find
 * where it starts, and then each block is read in order. All of a site's pages stand together, so for each site the index
 * says which page is its contact page, and that one page is read out of the archive. The site itself is never visited.
 */
import { getDomain } from "tldts";
import { CONTACT_PAGE, companyIn, decodePage, pageContacts } from "@/lib/suite/pageContacts";

const FILES = "https://data.commoncrawl.org/";
const LINES = 3000;

export type CrawlRow = { domain: string; company: string; title: string; email: string; otherEmails: string; phone: string; page: string; seen: string };
export type CrawlQuery = { index: string; ending: string; starts: string; words: string[]; need: "email" | "phone" | "either" | "none"; want: number };
export type CrawlProgress = { blocks: number; pagesListed: number; sites: number; read: number };
/** Where a search stopped, to go on from. */
export type CrawlPlace = { offset: number; end: number; upper: string; lower: string };

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});

async function bytes(path: string, start: number, end: number, signal: AbortSignal): Promise<{ data: Uint8Array; size: number }> {
  let status = 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    signal.throwIfAborted();
    if (attempt) await sleep(700 * 2 ** attempt, signal); // it answers 403 or 503 when asked too fast
    try {
      const response = await fetch(FILES + path, { headers: { Range: `bytes=${start}-${end}` }, signal });
      status = response.status;
      if (status === 206) return { data: new Uint8Array(await response.arrayBuffer()), size: Number(response.headers.get("content-range")?.split("/")[1]) || 0 };
      if (status === 404 || status === 416) break;
    } catch (error) {
      signal.throwIfAborted();
      if (attempt === 4) throw error;
    }
  }
  throw new Error(status === 404 ? "Common Crawl doesn't have that file any more. Choose another crawl." : "Common Crawl is busy. Wait a minute and try again.");
}

export async function gunzip(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

export async function crawls(): Promise<Array<{ id: string; name: string }>> {
  const response = await fetch("https://index.commoncrawl.org/collinfo.json");
  if (!response.ok) throw new Error("Common Crawl's list of crawls didn't load. Try again in a minute.");
  return ((await response.json()) as Array<{ id: string; name: string }>).slice(0, 12).map(({ id, name }) => ({ id, name: name.replace(/ Index$/, "") }));
}

const text = new TextDecoder();
const idx = (index: string) => `cc-index/collections/${index}/indexes/`;

/** The stretch of cluster.idx that holds addresses from `lower` up to `upper`. */
export async function findPlace(index: string, lower: string, upper: string, signal: AbortSignal): Promise<CrawlPlace> {
  const file = `${idx(index)}cluster.idx`;
  const { size } = await bytes(file, 0, 0, signal);
  const lineAt = async (offset: number) => {
    const chunk = text.decode((await bytes(file, offset, Math.min(size, offset + 6000) - 1, signal)).data);
    const from = offset === 0 ? 0 : chunk.indexOf("\n") + 1;
    return chunk.slice(from, chunk.indexOf("\n", from));
  };
  const before = async (key: string) => {
    let low = 0;
    let high = size;
    while (high - low > 1500) {
      const middle = Math.floor((low + high) / 2);
      const line = await lineAt(middle);
      if (line && line < key) low = middle;
      else high = middle;
    }
    return low;
  };
  const [start, end] = await Promise.all([before(lower), before(upper)]);
  // A little early: the block before the first match can end with the first of them.
  return { offset: Math.max(0, start - 1500), end: Math.min(size, end + 3000), lower, upper };
}

type Block = { file: string; offset: number; length: number };

/** The blocks from `place` on, in order; moves `place` along as they're handed out. */
async function* blocks(index: string, place: CrawlPlace, signal: AbortSignal): AsyncGenerator<Block> {
  const file = `${idx(index)}cluster.idx`;
  let held: Block | null = null; // the last block that starts before `lower`: it may run into it
  while (place.offset < place.end) {
    const { data } = await bytes(file, place.offset, Math.min(place.end, place.offset + 64 * 1024) - 1, signal);
    const chunk = text.decode(data);
    const from = place.offset === 0 ? 0 : chunk.indexOf("\n") + 1;
    const to = chunk.lastIndexOf("\n");
    if (to <= from) return;
    let at = place.offset + from;
    for (const line of chunk.slice(from, to).split("\n")) {
      const [key, name, offset, length] = line.split("\t");
      at += line.length + 1;
      const block = { file: idx(index) + name, offset: Number(offset), length: Number(length) };
      if (key < place.lower) {
        held = block;
        continue;
      }
      if (held) {
        const first = held;
        held = null;
        place.offset = at - line.length - 2; // going on from here starts at this line, not at that block again
        yield first;
      }
      if (key > place.upper) {
        place.offset = place.end;
        return;
      }
      place.offset = at - 1; // the newline before the next line
      yield block;
    }
    place.offset = at - 1;
    if (to === chunk.length - 1 && place.offset + 2 >= place.end) break;
  }
  if (held) yield held;
  place.offset = place.end;
}

type Page = { url: string; filename: string; offset: string; length: string; timestamp: string };
type Site = { host: string; domain: string; matched: boolean; contact: Page | null; home: Page | null };

function pageOf(line: string): Page | null {
  const at = line.indexOf("{");
  try {
    const { url, filename, offset, length } = JSON.parse(line.slice(at)) as Page;
    return { url, filename, offset, length, timestamp: line.slice(0, at).trim().split(" ").pop() ?? "" };
  } catch {
    return null;
  }
}

/** Reads one archived page: a gzipped record of its own inside a big file. */
async function readPage(page: Page, domain: string, signal: AbortSignal): Promise<CrawlRow | null> {
  const start = Number(page.offset);
  const { data } = await bytes(page.filename, start, start + Number(page.length) - 1, signal);
  const record = await gunzip(data);
  const ascii = new TextDecoder("latin1").decode(record.subarray(0, 20_000));
  const headers = ascii.indexOf("\r\n\r\n");
  const body = ascii.indexOf("\r\n\r\n", headers + 4);
  if (headers < 0 || body < 0) return null;
  const type = /content-type:([^\r]*)/i.exec(ascii.slice(headers, body))?.[1] ?? "";
  const found = pageContacts(decodePage(record.subarray(body + 4, body + 4 + 1_500_000), type), domain);
  return { domain, company: companyIn(found.title, domain), title: found.title, email: found.emails[0] ?? "", otherEmails: found.emails.slice(1).join("; "), phone: found.phones[0] ?? "", page: page.url, seen: page.timestamp.replace(/^(\d{4})(\d\d)(\d\d).*/, "$1-$2-$3") };
}

export const enough = (row: CrawlRow, need: CrawlQuery["need"]) => need === "none" || (need === "email" ? Boolean(row.email) : need === "phone" ? Boolean(row.phone) : Boolean(row.email || row.phone));

/** The index's order for what was asked: "sk" and "brany" are "sk,brany". */
export function rangeOf(ending: string, starts: string): { lower: string; upper: string } {
  const tail = ending.toLowerCase().replace(/^[.*]+/, "").split(".").filter(Boolean).reverse().join(",");
  const lower = `${tail},${starts.toLowerCase().replace(/[^a-z0-9-]/g, "")}`;
  return { lower, upper: `${lower}~` };
}

export async function searchCrawl(query: CrawlQuery, from: CrawlPlace | null, on: { row: (row: CrawlRow) => void; progress: (progress: CrawlProgress) => void; place: (place: CrawlPlace) => void }, signal: AbortSignal): Promise<{ place: CrawlPlace; done: boolean }> {
  const { lower, upper } = rangeOf(query.ending, query.starts);
  const place = from ?? (await findPlace(query.index, lower, upper, signal));
  const words = query.words.map((word) => word.toLowerCase());
  const progress: CrawlProgress = { blocks: 0, pagesListed: 0, sites: 0, read: 0 };
  let found = 0;
  let site: Site | null = null;
  const reading = new Set<Promise<void>>();

  const finish = async (last: Site | null) => {
    if (!last) return;
    progress.sites += 1;
    const page = last.matched ? (last.contact ?? last.home) : null;
    if (!page) return;
    while (reading.size >= 6) await Promise.race(reading);
    const job = readPage(page, last.domain, signal).then((row) => {
      progress.read += 1;
      if (row && enough(row, query.need)) {
        found += 1;
        on.row(row);
      }
      on.progress({ ...progress });
    }, () => signal.throwIfAborted()).catch(() => undefined).finally(() => reading.delete(job));
    reading.add(job);
  };

  const queue: Array<{ lines: Promise<string[]>; resume: number }> = [];
  const list = blocks(query.index, place, signal);
  let more = true;
  let resume = place.offset;
  const fill = async () => {
    while (more && queue.length < 4) {
      const next = await list.next();
      if (next.done) more = false;
      else {
        const { file, offset, length } = next.value;
        const lines = bytes(file, offset, offset + length - 1, signal).then(({ data }) => gunzip(data)).then((data) => text.decode(data).split("\n"));
        lines.catch(() => undefined);
        queue.push({ lines, resume: place.offset });
      }
    }
  };

  for (await fill(); queue.length && found < query.want; await fill()) {
    signal.throwIfAborted();
    const block = queue.shift()!;
    for (const line of await block.lines) {
      if (line < lower || line > upper) continue;
      const host = line.slice(0, line.search(/[):]/));
      if (!site || site.host !== host) {
        const domain: string = getDomain(host.split(",").reverse().join(".")) ?? "";
        if (!domain) continue;
        if (!site || site.domain !== domain) {
          await finish(site);
          site = { host, domain, matched: !words.length || words.some((word) => domain.includes(word)), contact: null, home: null };
        }
        site.host = host;
      }
      if (!line.includes('"status": "200"') || !line.includes('"mime-detected": "text/html"') || line.includes("/robotstxt/")) continue;
      const path = line.slice(host.length + 1, line.indexOf(" "));
      if (!site.matched && words.some((word) => path.includes(word))) site.matched = true;
      if (CONTACT_PAGE.test(path)) {
        const page = !site.contact || path.length < new URL(site.contact.url).pathname.length ? pageOf(line) : null;
        if (page && (!site.contact || /kontakt|contact/i.test(path) || !/kontakt|contact/i.test(site.contact.url))) site.contact = page;
      } else if (path === "/" || !site.home) site.home = pageOf(line) ?? site.home;
    }
    progress.blocks += 1;
    progress.pagesListed = progress.blocks * LINES;
    resume = block.resume;
    on.progress({ ...progress });
    on.place({ ...place, offset: resume });
  }
  await finish(site);
  await Promise.all(reading);
  signal.throwIfAborted();
  return { place: { ...place, offset: resume }, done: !more && !queue.length };
}
