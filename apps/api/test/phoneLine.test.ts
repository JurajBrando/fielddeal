import { describe, expect, it } from "vitest";
import { afterTwiml, answerTwiml, bridgeTwiml, screenTwiml, takeTwiml } from "../src/services/phoneLine";
import { timesKind } from "../src/services/quoteTimes";
import { draftPrompt, validateDraft } from "../src/services/quoteDrafts";
import { quoteTimesSettings } from "@crewtavo/core/fieldTools";

const company = { id: "c", name: "Ploty & Brány <s.r.o.>", country: "SK", settings: {} };
const line = { on: true, ring: ["+421905111222"], ring_seconds: 20, greeting: "" };

describe("the phone line", () => {
  it("rings the team, and puts a call through only when someone presses 1", () => {
    expect(answerTwiml(company, line, "https://x/v")).toContain('<Dial timeout="20" action="https://x/v/after"><Number url="https://x/v/screen">+421905111222</Number></Dial>');
    expect(screenTwiml(company, "https://x/v")).toContain('<Say language="sk-SK">');
    expect(takeTwiml("1")).not.toContain("Hangup");
    expect(takeTwiml("2")).toContain("<Hangup/>");
    expect(takeTwiml(undefined)).toContain("<Hangup/>");
  });
  it("asks for a voicemail when nobody takes it, with the business's name escaped", () => {
    const words = afterTwiml(company, line, "https://x/v", false);
    expect(words).toContain("<Record");
    expect(words).toContain("Ploty &#38; Brány &#60;s.r.o.&#62;");
    expect(afterTwiml(company, line, "https://x/v", true)).not.toContain("<Record");
    expect(answerTwiml(company, { ...line, on: false }, "https://x/v")).toContain("<Record");
  });
  it("never records a conversation", () => expect(bridgeTwiml("+421232123456", "+421905777888", null)).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="+421232123456"><Number>+421905777888</Number></Dial></Response>'));
});

describe("a time after a quote", () => {
  const s = quoteTimesSettings({ quote_times: { on: true } });
  const q = { status: "approved", change_order_for: null, recurrence_rule: null, range_low: null, range_accepted_at: null, priced_on_site_at: null, exact_sent_at: null };
  it("is offered for the job once signed and its deposit is paid", () => {
    expect(timesKind(q, s, 0)).toBe("job");
    expect(timesKind(q, s, 100)).toBeNull();
    expect(timesKind(q, { ...s, after_deposit: false }, 100)).toBe("job");
    expect(timesKind({ ...q, status: "sent" }, s, 0)).toBeNull();
    expect(timesKind({ ...q, change_order_for: "j" }, s, 0)).toBeNull();
    expect(timesKind({ ...q, recurrence_rule: "FREQ=WEEKLY" }, s, 0)).toBeNull();
    expect(timesKind(q, { ...s, on: false }, 0)).toBeNull();
  });
  it("is offered for measuring once a range is accepted", () => {
    const range = { ...q, status: "sent", range_low: 100 };
    expect(timesKind(range, s, 0)).toBeNull();
    expect(timesKind({ ...range, range_accepted_at: "2026-12-27" }, s, 0)).toBe("measure");
    expect(timesKind({ ...range, range_accepted_at: "2026-12-27", exact_sent_at: "2026-12-28" }, s, 0)).toBeNull();
  });
});

it("a quantity judged from a photo is flagged to check, at the price list's own price", () => {
  const items = [{ id: "a", name: "Fence", description: null, category: null, unit: "m", unit_price: 50, taxable: true }];
  expect(validateDraft({ lines: [{ id: "a", quantity: 12, estimated: true, unit_price: 1 }] }, items).lines[0]).toMatchObject({ quantity: 12, check: true, unit_price: 50 });
  const ask = { company: "X", request: { title: "t", details: null, source: "web_form", form: null }, answers: [], property: null, photos: [], items };
  expect(draftPrompt({ ...ask, pictures: 2 }).system).toContain("2 photos of the place are attached");
  expect(draftPrompt(ask).system).not.toContain("attached");
});
