/**
 * Explee's own search opens /auto-gtm/company/<domain>/explore, so that address with the partner's tags starts the
 * search for a domain at once, and Explee still records who sent the visitor (checked 27 December 2026).
 */
export function expleeSearch(partnerUrl: string, domain: string): string {
  const url = new URL(partnerUrl);
  url.pathname = `/auto-gtm/company/${encodeURIComponent(domain)}/explore`;
  return url.toString();
}

/** The domains in what someone typed or pasted: addresses, emails, lists. */
export function domainsIn(text: string): string[] {
  const found: string[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    const host = part.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^.*@/, "").replace(/[/?#:].*$/, "").replace(/^www\./, "").replace(/\.$/, "");
    let ascii = "";
    try {
      ascii = host ? new URL(`https://${host}`).hostname : "";
    } catch {
      continue;
    }
    if (/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(ascii) && !found.includes(ascii)) found.push(ascii);
  }
  return found.slice(0, 50);
}
