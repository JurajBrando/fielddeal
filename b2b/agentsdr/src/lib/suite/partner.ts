import "server-only";

/** The suite owner's Explee link (EXPLEE_URL) and the name the disclosure gives (PARTNER_NAME). */
export function partnerLink(): { url: string; name: string } | null {
  const url = process.env.EXPLEE_URL?.trim();
  return url && /^https:\/\//.test(url) ? { url, name: process.env.PARTNER_NAME?.trim() || "The provider of this app" } : null;
}
