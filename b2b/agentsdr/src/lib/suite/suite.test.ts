import { describe, expect, test } from "bun:test";
import { rangeOf } from "@/components/suite/commonCrawl";
import { osmRows, overpassQuery, tagsFor } from "@/components/suite/openStreetMap";
import { TOOL_GROUPS, TOOL_IDS } from "@/components/suite/toolGroups";
import { domainOf, leadRows } from "./leadRows";
import { companyIn, contactLinks, decodePage, pageContacts } from "./pageContacts";
import { oldEncoding, robotsAllow } from "./website";

describe("contacts on a page", () => {
  const page = `<title>Kontakt | Brány Žilina s.r.o.</title><a href="tel:+421 905 123 456">x</a> Tel.: 041/123 45 67 <a href="mailto:info@brany-zilina.sk">m</a> jan [at] brany-zilina [dot] sk noreply@brany-zilina.sk logo@2x.png IČO: 12345678 a@gmail.com`;
  const found = pageContacts(page, "brany-zilina.sk");
  test("emails: the company's shared one first, no junk", () => expect(found.emails).toEqual(["info@brany-zilina.sk", "jan@brany-zilina.sk", "a@gmail.com"]));
  test("phones, and not the company number", () => expect(found.phones).toEqual(["+421905123456", "0411234567"]));
  test("the company's name", () => expect(companyIn(found.title, "brany-zilina.sk")).toBe("Brány Žilina s.r.o."));
  test("own contact pages only, best first", () => expect(contactLinks(new URL("https://x.sk/"), `<a href="/o-nas">O nás</a><a href="/kontakt">Kontakt</a><a href="https://fb.com/kontakt">f</a><a href="/cennik">Cenník</a>`).map((u) => u.pathname)).toEqual(["/kontakt", "/o-nas"]));
  test("old Slovak encoding", () => expect(decodePage(new Uint8Array([0x9e, 0xe1]), "text/html; charset=windows-1250", oldEncoding)).toBe("žá"));
});

describe("rows of any tool", () => {
  test("Overture's columns", () => {
    const [lead] = leadRows(["id", "name", "category", "phone", "website", "email"], [["1", "Firma Vzor", "gates", "+421905000000", "https://www.firma-vzor.sk/x", ""]]);
    expect(lead).toMatchObject({ company: "Firma Vzor", domain: "firma-vzor.sk", phone: "+421905000000", email: null, details: { category: "gates" } });
  });
  test("a shared mailbox or page isn't the company's domain; a row with nothing is left out", () => {
    expect(leadRows(["email", "website"], [["Jan@Azet.sk", "https://facebook.com/x"], ["", ""]])).toMatchObject([{ email: "jan@azet.sk", domain: null }]);
    expect(domainOf("not a site")).toBeNull();
  });
});

test("robots.txt: the longest rule for everyone wins", () => {
  const rules = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /a\nAllow: /a/b\n";
  expect([robotsAllow(rules, "/"), robotsAllow(rules, "/a/x"), robotsAllow(rules, "/a/b"), robotsAllow("User-agent: *\nDisallow: /", "/")]).toEqual([true, false, true, false]);
});

test("the crawl's order", () => expect(rangeOf(".co.uk", "Gates")).toEqual({ lower: "uk,co,gates", upper: "uk,co,gates~" }));

describe("OpenStreetMap", () => {
  test("trades in Slovak, and a word in the name for the rest", () => {
    expect(tagsFor("strechári")).toEqual(["craft=roofer"]);
    expect(tagsFor('zoo"];')).toContain("name~zoo");
  });
  test("a query inside a town's outline", () => expect(overpassQuery(["craft=roofer"], { type: "relation", id: 5, box: [] }, 10)).toContain('area(3600000005)->.a;(nwr["craft"="roofer"][name](area.a););'));
  test("one place mapped twice is one row", () => expect(osmRows([1, 2].map((id) => ({ type: "node", id, tags: { name: "A", "contact:phone": "1;2" } })))).toMatchObject([{ name: "A", phone: "1" }]));
});

test("no tool whose data may not be used commercially", () => expect(TOOL_IDS).not.toContain("tool-contract-wins"));

test("every tool is in a group or has its own tab", () => {
  const listed = new Set([...TOOL_GROUPS.flatMap((g) => g.tools.map((t) => t.id)), "tool-overture-leads", "tool-domains", "tool-tech-filter"]);
  expect(TOOL_IDS.filter((id) => !listed.has(id))).toEqual([]);
});
