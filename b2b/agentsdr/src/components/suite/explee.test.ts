import { describe, expect, test } from "bun:test";
import { domainsIn, expleeSearch } from "./explee";

describe("Explee search", () => {
  test("opens the search for the domain and keeps the partner's tags", () => {
    expect(expleeSearch("https://explee.com/?utm_source=A+B&utm_medium=affiliate&ref=me1", "firma-vzor.sk")).toBe("https://explee.com/auto-gtm/company/firma-vzor.sk/explore?utm_source=A+B&utm_medium=affiliate&ref=me1");
  });
  test("reads domains out of whatever was pasted", () => {
    expect(domainsIn("https://www.Firma-Vzor.sk/kontakt?x=1, info@firma.cz\nexample.co.uk; firma-vzor.sk")).toEqual(["firma-vzor.sk", "firma.cz", "example.co.uk"]);
    expect(domainsIn("čučoriedka.sk")[0]).toStartWith("xn--");
    expect(domainsIn("just words javascript:alert(1) 10.0.0.1 a..b")).toEqual([]);
  });
});
