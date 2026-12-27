import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { b2bEntry, b2bUrl, erpEntry, erpTicket, erpUrl } from "../src/services/erp";

const secret = "a-shared-secret-of-32-characters-or-more";
const env = { ERP_URL: "https://erp.example.com/", SUITE_SECRET: secret, CREWTAVO_SINGLE_COMPANY: "1" } as Env;
const ana = { email: "ana@example.com", name: "Ana", role: "owner" };

describe("the ERP beside the app", () => {
  it("belongs to one business", () => {
    expect(erpUrl(env, "a")).toBe("https://erp.example.com");
    expect(erpUrl({ ...env, CREWTAVO_SINGLE_COMPANY: undefined }, "a")).toBeNull();
    expect(erpUrl({ ...env, CREWTAVO_SINGLE_COMPANY: undefined, ERP_COMPANY_ID: "a" }, "a")).toBe("https://erp.example.com");
    expect(erpUrl({ ...env, ERP_COMPANY_ID: "b", CREWTAVO_SINGLE_COMPANY: "0" }, "a")).toBeNull();
    expect(erpUrl({ ...env, ERP_URL: "javascript:alert(1)" }, "a")).toBeNull();
    expect(erpUrl({} as Env, "a")).toBeNull();
  });
  it("signs a ticket the ERP can check, good for a minute", () => {
    const now = Date.UTC(2026, 11, 27);
    const [body, signature] = erpTicket(secret, ana, now).split(".") as [string, string];
    expect(signature).toBe(createHmac("sha256", secret).update(body).digest("base64url"));
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toMatchObject({ aud: "erp", ...ana, exp: now / 1000 + 60 });
  });
  it("sends owners and admins to the B2B tools with a ticket only those take, and nobody else", () => {
    const b2b = { ...env, B2B_URL: "https://b2b.example.com/" } as Env;
    const url = b2bEntry(b2b, "a", ana)!;
    expect(url).toMatch(/^https:\/\/b2b\.example\.com\/api\/auth\/suite\/sign-in\?ticket=/);
    expect(JSON.parse(Buffer.from(url.split("ticket=")[1]!.split(".")[0]!, "base64url").toString())).toMatchObject({ aud: "b2b", ...ana });
    expect(b2bEntry(b2b, "a", { ...ana, role: "office" })).toBeNull();
    expect(b2bUrl({ ...b2b, SUITE_SECRET: "short" }, "a")).toBeNull();
    expect(b2bUrl(env, "a")).toBeNull();
  });
  it("signs in owners and admins only, and nobody without a proper secret", () => {
    expect(erpEntry(env, "a", ana)).toContain("/suite/sign-in?ticket=");
    expect(erpEntry(env, "a", { ...ana, role: "office" })).toBe("https://erp.example.com/web");
    expect(erpEntry({ ...env, SUITE_SECRET: "short" }, "a", ana)).toBe("https://erp.example.com/web");
  });
});
