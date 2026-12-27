/**
 * The smaller field tools:
 *   GET  /public/instant/:company            the instant quote page (services/instantQuotes.ts)
 *   GET  /public/instant/:company/find       an address on the map, for that page
 *   POST /public/instant/:company            the price asked for: client, request and quote made
 *   GET  /hub/:token/times                   whether a quote they said yes to waits for a time (services/quoteTimes.ts)
 *   GET  /hub/:token/times/openings          a week of open times for it
 *   POST /hub/:token/times                   books one
 *   GET  /hub/:token/finished/:id/:side      the picture of the finished result, and its photo
 *   POST /webhooks/twilio/voice/:company/…   the business's phone line (services/phoneLine.ts)
 *   GET/PUT /phone-line                      its settings; PUT points the Twilio number here
 *   POST /calls                              rings the person, then the client
 *   GET  /calls/:id/voicemail                listens to a voicemail
 *   GET  /map/address                        the address at a spot on the map
 *   POST /messages/suggest                   an AI draft of a reply
 *   POST /quotes/:id/finished-picture        makes the picture
 */
import { ADMINS, OFFICE, SALES } from "@crewtavo/core";
import { readCall } from "@crewtavo/core/calls";
import { PHONE_LINE_RINGS_MAX, phoneLineSettings } from "@crewtavo/core/fieldTools";
import { HEIGHT_MAX_M, INSTANT_ITEMS_MAX, INSTANT_QUANTITY_MAX } from "@crewtavo/core/instantQuote";
import { internationalPhone, phoneE164 } from "@crewtavo/core/phone";
import { privacyUrl } from "@crewtavo/core/privacyPolicy";
import { brandColor } from "@crewtavo/core/social";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { requireCompany, requireUser } from "../lib/auth";
import { kickAutomations, runInBackground } from "../lib/background";
import { appUrl, asJson, dbError, HttpError, isoDate, must, param, readJson, uuid } from "../lib/http";
import { allow } from "../lib/limit";
import { smsReady } from "../lib/notify";
import { adminClient } from "../lib/supabase";
import { companyTwilio, fetchRecording, forgetTwilio, placeCall, setVoiceWebhook, TwilioProblem, type TwilioSettings } from "../lib/twilio";
import { clientIp } from "../lib/visitor";
import { addressAt, geocodeAddress } from "../services/external";
import { countAiAsk } from "../services/ai";
import { makeFinishedPicture, pictureFile } from "../services/finishedPictures";
import { instantPage, sendInstant } from "../services/instantQuotes";
import { logoImage } from "../services/logo";
import { afterTwiml, answerTwiml, bridgeTwiml, doneTwiml, lineCompany, noteCall, noteVoicemail, screenTwiml, takeTwiml, type CallForm } from "../services/phoneLine";
import { bookQuoteTime, hubTimes, quoteOpenings } from "../services/quoteTimes";
import { suggestReply } from "../services/replySuggestion";
import { noteTextConsent } from "../services/textsOff";
import { signedBy } from "./messages";
import { geocodeLater, limitSubmissions, link, verifyTurnstile } from "./public";

export const fieldTools = new Hono<AppEnv>();

const TOO_MANY = "Too many tries. Try again later, or call us.";

// ---------------------------------------------------------------------------------------------
// The instant quote page
// ---------------------------------------------------------------------------------------------

async function instantCompany(c: Context<AppEnv>) {
  const admin = adminClient(c.env);
  const company = must(await admin.from("companies").select("id, name, phone, country, currency, settings").eq("slug", c.req.param("company") ?? "").maybeSingle(), "This page isn't open.");
  return { admin, company };
}

fieldTools.get("/public/instant/:company", async (c) => {
  const { admin, company } = await instantCompany(c);
  const page = await instantPage(admin, company);
  return c.json({
    ...page,
    company: {
      name: company.name, phone: company.phone, country: company.country, currency: company.currency, logo: logoImage("", company.id, company.settings)?.src ?? null, color: brandColor(company.settings),
      texts: await smsReady(c.env, company.id), privacy_url: privacyUrl(company.settings as Record<string, unknown> | null),
    },
  });
});

fieldTools.get("/public/instant/:company/find", async (c) => {
  if (!(await allow(c.env, `instant-find:${clientIp(c)}`, 40, 60 * 60))) throw new HttpError(429, TOO_MANY);
  const q = z.string().trim().min(5).max(200).safeParse(c.req.query("q"));
  if (!q.success) throw new HttpError(400, "Type the street, number and town.");
  const { company } = await instantCompany(c);
  const hit = await geocodeAddress(q.data, { country: company.country, world: true });
  return c.json({ found: hit ? { lat: hit.lat, lng: hit.lng, label: hit.formatted } : null });
});

const lng = z.number().min(-180).max(180);
const lat = z.number().min(-90).max(90);

fieldTools.post("/public/instant/:company", async (c) => {
  const body = await readJson(
    c,
    z.object({
      name: z.string().trim().min(2, "Enter your name.").max(120),
      email: z.email("Enter a full email address.").max(254).optional(),
      phone: z.string().trim().min(7, "Enter a full phone number.").max(40).optional(),
      address: z.object({ line1: z.string().trim().min(3, "Enter the address.").max(200), city: z.string().trim().max(100).optional(), postal_code: z.string().trim().max(12).optional() }),
      place: z.object({ lat, lng }).optional(),
      picks: z.array(z.object({ id: uuid, quantity: z.number().positive().max(INSTANT_QUANTITY_MAX), length: z.number().positive().max(INSTANT_QUANTITY_MAX).optional(), height: z.number().positive().max(HEIGHT_MAX_M).optional() })).min(1).max(INSTANT_ITEMS_MAX),
      drawing: z.object({ kind: z.enum(["line", "area"]), points: z.array(z.tuple([lng, lat])).min(2).max(200) }).refine((d) => d.kind === "line" || d.points.length >= 3).optional(),
      notes: z.string().trim().max(2000).optional(),
      shown: z.object({ low: z.number(), high: z.number() }).optional(),
      turnstile_token: z.string().optional(),
    }),
  );
  if (!body.email && !body.phone) throw new HttpError(400, "Add an email or phone number so we can reach you.");
  await verifyTurnstile(c, body.turnstile_token);
  const { admin, company } = await instantCompany(c);
  await limitSubmissions(c, "form", company.id);
  const made = await sendInstant(c.env, admin, company, body, appUrl(c));
  if (body.phone && (await smsReady(c.env, company.id))) await noteTextConsent(admin, company.id, made.client_id, body.phone, "booking_form");
  if (made.new_property && made.property_id && !body.place) geocodeLater(c, made.property_id, body.address);
  kickAutomations(c, company.id);
  return c.json(made.answer, 201);
});

// ---------------------------------------------------------------------------------------------
// A quote's page in the Client Hub: picking a time, and the picture
// ---------------------------------------------------------------------------------------------

async function timesLink(c: Context<AppEnv>) {
  if (!(await allow(c.env, `hub-slots:${clientIp(c)}`, 120, 60 * 60))) throw new HttpError(429, TOO_MANY);
  return link(c, ["quote"]);
}

fieldTools.get("/hub/:token/times", async (c) => {
  const l = await timesLink(c);
  return c.json({ times: await hubTimes(adminClient(c.env), l.c, l.id) });
});

fieldTools.get("/hub/:token/times/openings", async (c) => {
  const l = await timesLink(c);
  const from = c.req.query("from");
  if (from && !isoDate.safeParse(from).success) throw new HttpError(400, "That isn't a date.");
  return c.json(await quoteOpenings(adminClient(c.env), l.c, l.id, from));
});

fieldTools.post("/hub/:token/times", async (c) => {
  if (!(await allow(c.env, `hub-change:${clientIp(c)}`, 20, 60 * 60))) throw new HttpError(429, TOO_MANY);
  const l = await link(c, ["quote"]);
  if (l.pv) throw new HttpError(400, "This is a preview, so nothing was booked.");
  const body = await readJson(c, z.object({ starts_at: z.iso.datetime({ offset: true }) }));
  const booked = await bookQuoteTime(c.env, adminClient(c.env), l.c, l.id, body.starts_at, appUrl(c));
  kickAutomations(c, l.c);
  return c.json(booked, 201);
});

fieldTools.get("/hub/:token/finished/:id/:side", async (c) => {
  const l = await link(c, ["quote"]);
  const id = uuid.safeParse(c.req.param("id"));
  const side = c.req.param("side");
  const file = id.success && (side === "before" || side === "after") ? await pictureFile(adminClient(c.env), l.c, l.id, id.data, side, !l.pv) : null;
  if (!file) throw new HttpError(404, "Not found.");
  return c.body(file.body, 200, { "Content-Type": file.type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
});

fieldTools.post("/quotes/:id/finished-picture", requireUser, requireCompany(SALES, "sales"), async (c) => {
  const body = await readJson(c, z.object({ file_id: uuid, note: z.string().trim().max(1000).optional() }));
  if (!(await allow(c.env, `finished:${c.var.companyId}`, 40, 60 * 60))) throw new HttpError(429, "That's a lot of pictures in an hour. Wait a while and try again.");
  await countAiAsk(c.env, c.var.companyId, c.var.userId);
  return c.json(await makeFinishedPicture(c.env, c.var.db, c.var.companyId, c.var.userId, param(c, "id"), body.file_id, body.note || null), 201);
});

// ---------------------------------------------------------------------------------------------
// The phone line
// ---------------------------------------------------------------------------------------------

const voicePath = (company: string) => `/api/webhooks/twilio/voice/${company}`;
const reachable = (base: string) => /^https:\/\//.test(base) && !/^https:\/\/(localhost|127\.)/.test(base);
const twiml = (c: Context<AppEnv>, body: string) => c.body(body, 200, { "Content-Type": "text/xml; charset=utf-8" });

/** Twilio's request, signed by the company's own account, and the company's line. */
async function voice(c: Context<AppEnv>, step: string) {
  const id = param(c, "company");
  const form = Object.fromEntries((await c.req.formData()).entries()) as Record<string, string>;
  const account = await companyTwilio(c.env, id).catch(() => null);
  if (!account || !(await signedBy(c, [account], `${voicePath(id)}${step}`, form))) throw new HttpError(403, "Bad signature.");
  const admin = adminClient(c.env);
  const found = await lineCompany(admin, id);
  if (!found) throw new HttpError(404, "Not found.");
  return { id, form: form as Record<string, string> & CallForm, account, admin, ...found, path: `${appUrl(c)}${voicePath(id)}` };
}

fieldTools.post("/webhooks/twilio/voice/:company", async (c) => {
  const v = await voice(c, "");
  // Nobody to ring, so it goes to voicemail at once: filed as missed until one is left.
  if (!v.line.on || !v.line.ring.length) await noteCall(v.admin, v.id, v.form, "in", v.form.From);
  return twiml(c, answerTwiml(v.company, v.line, v.path));
});
fieldTools.post("/webhooks/twilio/voice/:company/screen", async (c) => {
  const v = await voice(c, "/screen");
  return twiml(c, screenTwiml(v.company, v.path));
});
fieldTools.post("/webhooks/twilio/voice/:company/take", async (c) => {
  const v = await voice(c, "/take");
  return twiml(c, takeTwiml(v.form.Digits));
});
fieldTools.post("/webhooks/twilio/voice/:company/after", async (c) => {
  const v = await voice(c, "/after");
  await noteCall(v.admin, v.id, v.form, "in", v.form.From);
  return twiml(c, afterTwiml(v.company, v.line, v.path, v.form.DialCallStatus === "completed"));
});
fieldTools.post("/webhooks/twilio/voice/:company/done", async (c) => {
  const v = await voice(c, "/done");
  return twiml(c, doneTwiml(v.company));
});
fieldTools.post("/webhooks/twilio/voice/:company/recording", async (c) => {
  const v = await voice(c, "/recording");
  runInBackground(c, noteVoicemail(c.env, v.admin, v.account, v.id, v.form));
  return c.body(null, 200);
});
/** A call out ended. Its client's number is in the address, which Twilio signs with the rest. */
fieldTools.post("/webhooks/twilio/voice/:company/out/:to", async (c) => {
  const dialed = c.req.param("to") ?? "";
  const to = phoneE164(`+${dialed}`);
  const v = await voice(c, `/out/${dialed}`);
  await noteCall(v.admin, v.id, v.form, "out", to);
  return twiml(c, takeTwiml("1"));
});

async function lineState(c: Context<AppEnv>) {
  const admin = adminClient(c.env);
  const [{ data: company, error }, { data: row }] = await Promise.all([
    admin.from("companies").select("settings, country").eq("id", c.var.companyId).maybeSingle(),
    admin.from("integrations").select("settings, status").eq("company_id", c.var.companyId).eq("provider", "twilio").maybeSingle(),
  ]);
  if (error) throw dbError(error);
  const number = row && row.status !== "disconnected" ? (row.settings as unknown as TwilioSettings) : null;
  const base = appUrl(c);
  return { ...phoneLineSettings(company?.settings), number: number?.from_number ?? null, reachable: reachable(base) || Boolean(c.env.LOOKALYKE_URL), webhook_url: `${base}${voicePath(c.var.companyId)}`, webhook_set: number?.voice_url === `${base}${voicePath(c.var.companyId)}` };
}

fieldTools.get("/phone-line", requireUser, requireCompany(OFFICE), async (c) => c.json(await lineState(c)));

fieldTools.put("/phone-line", requireUser, requireCompany(ADMINS, "settings"), async (c) => {
  const body = await readJson(c, z.object({ on: z.boolean(), ring: z.array(z.string().trim().max(40)).max(PHONE_LINE_RINGS_MAX), ring_seconds: z.number().int().min(5).max(60), greeting: z.string().trim().max(500) }));
  const admin = adminClient(c.env);
  const { data: company } = await admin.from("companies").select("country").eq("id", c.var.companyId).maybeSingle();
  const ring = body.ring.filter(Boolean).map((n) => {
    const full = phoneE164(internationalPhone(n, company?.country));
    if (!full) throw new HttpError(400, `${n} isn't a full phone number.`);
    return full;
  });
  const account = await companyTwilio(c.env, c.var.companyId);
  if (body.on && !account) throw new HttpError(400, "Connect your Twilio account first.");
  if (account && ring.includes(account.from)) throw new HttpError(400, "The business's own number can't ring itself. List your team's phones.");
  // The number is pointed here before it's saved as on, so "on" always means calls come here.
  if (account) {
    const { data: row } = await admin.from("integrations").select("settings").eq("company_id", c.var.companyId).eq("provider", "twilio").maybeSingle();
    const settings = (row?.settings ?? {}) as unknown as TwilioSettings;
    const url = `${appUrl(c)}${voicePath(c.var.companyId)}`;
    if (body.on && !reachable(appUrl(c)) && !c.env.LOOKALYKE_URL) throw new HttpError(400, "Twilio can only send calls to a public https address, and this runs on your own computer. Turn this on once it's on the web.");
    const next = body.on ? url : settings.voice_url === url ? null : undefined;
    if (next !== undefined && settings.phone_sid && settings.voice_url !== next) {
      try {
        await setVoiceWebhook(c.env, account, settings.phone_sid, next);
      } catch (error) {
        if (error instanceof TwilioProblem) throw new HttpError(400, error.message);
        throw error;
      }
      const saved = await admin.from("integrations").update({ settings: asJson({ ...settings, voice_url: next }) }).eq("company_id", c.var.companyId).eq("provider", "twilio");
      if (saved.error) throw dbError(saved.error);
      forgetTwilio(c.var.companyId);
    }
  }
  const { error } = await admin.rpc("merge_company_settings", { p_company: c.var.companyId, p_settings: asJson({ phone_line: { on: body.on, ring, ring_seconds: body.ring_seconds, greeting: body.greeting } }) });
  if (error) throw dbError(error);
  return c.json(await lineState(c));
});

fieldTools.post("/calls", requireUser, requireCompany(SALES), async (c) => {
  const body = await readJson(c, z.object({ client_id: uuid, from: z.string().trim().min(7, "Enter the phone to ring you on.").max(40) }));
  if (!(await allow(c.env, `calls:${c.var.userId}`, 40, 60 * 60))) throw new HttpError(429, "That's a lot of calls in an hour. Wait a while and try again.");
  const [account, client, company] = await Promise.all([
    companyTwilio(c.env, c.var.companyId),
    c.var.db.from("clients").select("id, phone").eq("company_id", c.var.companyId).eq("id", body.client_id).maybeSingle().then((r) => must(r, "Client not found.")),
    adminClient(c.env).from("companies").select("country").eq("id", c.var.companyId).maybeSingle(),
  ]);
  if (!account) throw new HttpError(400, "Connect your Twilio account first.");
  const mine = phoneE164(internationalPhone(body.from, company.data?.country));
  const to = phoneE164(internationalPhone(client.phone ?? "", company.data?.country));
  if (!mine) throw new HttpError(400, "Enter your own phone number in full.");
  if (!to) throw new HttpError(400, "This client's phone number isn't a full number.");
  const base = appUrl(c);
  const report = reachable(base) || c.env.LOOKALYKE_URL ? `${base}${voicePath(c.var.companyId)}/out/${to.slice(1)}` : null;
  try {
    await placeCall(c.env, account, mine, bridgeTwiml(account.from, to, report));
  } catch (error) {
    if (error instanceof TwilioProblem) throw new HttpError(400, error.message);
    throw error;
  }
  return c.json({ ok: true, ringing: mine, reported: Boolean(report) }, 201);
});

fieldTools.get("/calls/:id/voicemail", requireUser, requireCompany(OFFICE), async (c) => {
  const id = param(c, "id");
  const read = (table: "messages" | "unknown_texts") => c.var.db.from(table).select("call").eq("company_id", c.var.companyId).eq("id", id).maybeSingle();
  const row = (await read("messages")).data ?? (await read("unknown_texts")).data;
  const recording = readCall(row?.call)?.recording;
  const account = recording ? await companyTwilio(c.env, c.var.companyId) : null;
  const audio = recording && account ? await fetchRecording(c.env, account, recording) : null;
  if (!audio) throw new HttpError(404, "That recording isn't in your Twilio account anymore.");
  return c.body(await audio.arrayBuffer(), 200, { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600" });
});

/** The address at a spot on the map, for a door someone taps (Map → Doors). Null when OpenStreetMap has none there. */
fieldTools.get("/map/address", requireUser, requireCompany(SALES), async (c) => {
  const at = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).safeParse(c.req.query());
  if (!at.success) throw new HttpError(400, "That isn't a place on the map.");
  if (!(await allow(c.env, `map-address:${c.var.userId}`, 300, 60 * 60))) throw new HttpError(429, "That's a lot of lookups in an hour. Type the address instead.");
  return c.json({ address: await addressAt(at.data.lat, at.data.lng) });
});

fieldTools.post("/messages/suggest", requireUser, requireCompany(SALES), async (c) => {
  const body = await readJson(c, z.object({ client_id: uuid, channel: z.enum(["email", "sms"]) }));
  return c.json({ text: await suggestReply(c.env, c.var.db, { companyId: c.var.companyId, userId: c.var.userId }, body.client_id, body.channel) });
});
