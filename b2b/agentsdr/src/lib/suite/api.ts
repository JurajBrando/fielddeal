import { NextRequest, NextResponse } from "next/server";
import { AuthContextError, authContextErrorResponse, withOrgContext, type OrgContext } from "@/lib/auth/context";

/** Signed-in, inside the organization, with a readable answer when something breaks. */
export async function suiteRoute(req: NextRequest, name: string, work: (ctx: OrgContext) => Promise<Response>): Promise<Response> {
  try {
    return await withOrgContext(req, work);
  } catch (error) {
    const auth = authContextErrorResponse(error);
    if (auth) return auth;
    console.error(`[suite/${name}]`, error);
    return NextResponse.json({ error: "Something went wrong on the server. Try again." }, { status: 500 });
  }
}
export const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status });
/** A table of text, or null. */
export function tableOf(columns: unknown, rows: unknown, most: number): { columns: string[]; rows: string[][] } | null {
  if (!Array.isArray(columns) || !Array.isArray(rows) || !columns.length || columns.length > 200 || !rows.length || rows.length > most) return null;
  if (!rows.every(Array.isArray)) return null;
  const text = (value: unknown) => (value === null || value === undefined ? "" : String(value).slice(0, 5000));
  return { columns: columns.map(text), rows: (rows as unknown[][]).map((row) => columns.map((_, index) => text(row[index]))) };
}

/** What spends on keys, sends under the company's name or reads its files is for the people who run it. */
export function requireAdmin(ctx: OrgContext) {
  if (!ctx.roles.some((role) => role === "owner" || role === "admin")) throw new AuthContextError("Only owners and admins can use this", 403, "FORBIDDEN");
}
