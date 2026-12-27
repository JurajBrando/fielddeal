/**
 * The business's own phone line (settings.phone_line, core fieldTools.ts), on its Twilio number:
 *
 *   A call in    rings the phones the business listed, all at once. Whoever picks up presses 1 to
 *                take it, so someone's own voicemail never does. Nobody takes it: the caller leaves a
 *                voicemail, which is written out with the company's OpenAI key when it has one.
 *   A call out   rings the person's own phone first, then the client, who sees the business's number.
 *
 * Every call is filed on the client's timeline the way Quo's are (services/quo.ts fileCall), or
 * under Unknown numbers. Conversations are never recorded, only voicemails the caller leaves.
 */
import { phoneLineSettings, type PhoneLineSettings } from "@crewtavo/core/fieldTools";
import { isLocale } from "@crewtavo/core/i18n";
import type { Env } from "../env";
import { loadSecret } from "../integrations/tokens";
import { OpenAiProblem, TRANSCRIBE_MODELS, transcribeWithKey } from "../integrations/openai";
import { reportError } from "../lib/monitoring";
import type { Db } from "../lib/supabase";
import { fetchRecording, type TwilioAccount } from "../lib/twilio";
import { tellOffice } from "./inboundTexts";
import { callDetails, changeFiledCall, fileCall } from "./quo";

const xml = (text: string) => text.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** What callers and the team hear, in the business's language. Twilio reads them out. */
const WORDS = {
  en: { tag: "en-GB", greeting: (name: string) => `You've reached ${name}. We can't take your call right now. Please leave your name, your number and what you need after the tone.`, thanks: "Thank you. Goodbye.", take: "A call for the business. Press 1 to take it.", none: "Goodbye." },
  es: { tag: "es-ES", greeting: (name: string) => `Ha llamado a ${name}. Ahora no podemos atenderle. Deje su nombre, su número y lo que necesita después de la señal.`, thanks: "Gracias. Adiós.", take: "Una llamada para el negocio. Pulse 1 para atenderla.", none: "Adiós." },
  sk: { tag: "sk-SK", greeting: (name: string) => `Dovolali ste sa do firmy ${name}. Teraz nemôžeme prijať váš hovor. Po zaznení tónu nechajte svoje meno, číslo a čo potrebujete.`, thanks: "Ďakujeme. Dopočutia.", take: "Hovor pre firmu. Prijmete ho stlačením jednotky.", none: "Dopočutia." },
} as const;

export interface LineCompany {
  id: string;
  name: string;
  country: string | null;
  settings: unknown;
}

/** The business's own language: its setting, else its country's where one is spoken here. */
function wordsFor(company: LineCompany) {
  const set = (company.settings as { locale?: unknown } | null)?.locale;
  if (isLocale(set)) return WORDS[set];
  return company.country === "SK" ? WORDS.sk : company.country === "ES" ? WORDS.es : company.country === "US" ? { ...WORDS.en, tag: "en-US" } : WORDS.en;
}

export async function lineCompany(admin: Db, companyId: string): Promise<{ company: LineCompany; line: PhoneLineSettings } | null> {
  const { data } = await admin.from("companies").select("id, name, country, settings").eq("id", companyId).maybeSingle();
  return data ? { company: data, line: phoneLineSettings(data.settings) } : null;
}

const doc = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
const say = (words: { tag: string }, text: string) => `<Say language="${words.tag}">${xml(text)}</Say>`;

/** Asks for a voicemail. `path`: where this company's call reports go. */
function voicemail(company: LineCompany, line: PhoneLineSettings, path: string): string {
  const w = wordsFor(company);
  return `${say(w, line.greeting || w.greeting(company.name))}<Record maxLength="180" timeout="5" playBeep="true" trim="trim-silence" action="${xml(`${path}/done`)}" recordingStatusCallback="${xml(`${path}/recording`)}"/>${say(w, w.none)}`;
}

/** A call in: rings the business's phones, else straight to voicemail. */
export function answerTwiml(company: LineCompany, line: PhoneLineSettings, path: string): string {
  if (!line.on || !line.ring.length) return doc(voicemail(company, line, path));
  const phones = line.ring.map((n) => `<Number url="${xml(`${path}/screen`)}">${xml(n)}</Number>`).join("");
  return doc(`<Dial timeout="${line.ring_seconds}" action="${xml(`${path}/after`)}">${phones}</Dial>`);
}

/** Heard by whoever at the business picks up, before they're put through. */
export function screenTwiml(company: LineCompany, path: string): string {
  const w = wordsFor(company);
  return doc(`<Gather numDigits="1" timeout="8" action="${xml(`${path}/take`)}">${say(w, w.take)}</Gather><Hangup/>`);
}
/** They pressed something: 1 puts them through (nothing more to say), anything else doesn't. */
export const takeTwiml = (digits: string | undefined) => doc(digits === "1" ? "" : "<Hangup/>");
export const doneTwiml = (company: LineCompany) => doc(`${say(wordsFor(company), wordsFor(company).thanks)}<Hangup/>`);

/** After ringing the business: someone took it, or it goes to voicemail. */
export function afterTwiml(company: LineCompany, line: PhoneLineSettings, path: string, answered: boolean): string {
  return doc(answered ? "<Hangup/>" : voicemail(company, line, path));
}

/** A call out: once the person picks up, the client is rung from the business's number. */
export const bridgeTwiml = (from: string, to: string, report: string | null) =>
  doc(`<Dial callerId="${xml(from)}"${report ? ` action="${xml(report)}"` : ""}><Number>${xml(to)}</Number></Dial>`);

/** What Twilio's form says about a call. */
export interface CallForm {
  CallSid?: string;
  From?: string;
  To?: string;
  DialCallStatus?: string;
  DialCallDuration?: string;
  RecordingSid?: string;
  RecordingDuration?: string;
}
const seconds = (text: string | undefined) => {
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};
const SID = /^CA[0-9a-f]{32}$/i;

/** Files the call as it ended (or as it goes to voicemail: missed, until one is left). */
export async function noteCall(admin: Db, companyId: string, form: CallForm, direction: "in" | "out", other: string | null | undefined): Promise<void> {
  if (!form.CallSid || !SID.test(form.CallSid)) return;
  // A caller who hides their number: nothing to file it under.
  const known = other && /^\+\d{7,15}$/.test(other) ? other : null;
  const answered = form.DialCallStatus === "completed";
  if (!known && direction === "in" && !answered) return tellOffice(admin, companyId, { title: "Missed call from a hidden number", body: "They called your business number and nobody answered.", link: "/messages" });
  await fileCall(
    admin, companyId,
    { id: form.CallSid, direction, createdAt: new Date().toISOString(), answered, ai: false, seconds: answered ? seconds(form.DialCallDuration) : null, other: known, voicemail: null, summary: null },
    { origin: "twilio", notify: direction === "in" },
  );
}

/** A voicemail is ready: put on its call, with its words when the company has an OpenAI key. */
export async function noteVoicemail(env: Env, admin: Db, account: TwilioAccount, companyId: string, form: CallForm): Promise<void> {
  const recording = form.RecordingSid;
  const length = seconds(form.RecordingDuration);
  if (!form.CallSid || !recording || !length || length < 2) return;
  const add = (words: string | null) =>
    changeFiledCall(admin, companyId, form.CallSid!, (before) => callDetails({ id: form.CallSid!, direction: "in", createdAt: "", answered: false, ai: false, seconds: null, other: null, voicemail: { words, seconds: length }, summary: null, recording }, before));
  // A hidden number's call is filed nowhere: its words still reach the office below.
  const filed = await add(null);
  const words = await voicemailText(env, admin, account, companyId, recording);
  if (words && filed) await add(words);
  const { data: row } = await admin.from("messages").select("client_id, client:clients(display_name)").eq("company_id", companyId).eq("external_id", form.CallSid).limit(1).maybeSingle();
  await tellOffice(admin, companyId, {
    title: `Voicemail from ${(row?.client as { display_name?: string } | null)?.display_name ?? (filed ? "an unknown number" : "a hidden number")}`,
    body: words ? `“${words.slice(0, filed ? 280 : 1500)}”` : filed ? "Listen to it in Messages." : "Listen to it in your Twilio account, under Recordings.",
    link: row?.client_id ? `/messages?client=${row.client_id}` : "/messages",
  });
}

async function voicemailText(env: Env, admin: Db, account: TwilioAccount, companyId: string, recording: string): Promise<string | null> {
  try {
    const key = (await loadSecret(env, admin, companyId, "chatgpt").catch(() => null))?.api_key;
    if (!key) return null;
    const audio = await fetchRecording(env, account, recording);
    if (!audio) return null;
    for (const model of TRANSCRIBE_MODELS) {
      try {
        return (await transcribeWithKey(env, key, { body: audio, fileName: "voicemail.mp3" }, { model, timeoutMs: 60_000 })) || null;
      } catch (error) {
        if (!(error instanceof OpenAiProblem) || error.kind !== "model") throw error;
      }
    }
  } catch (error) {
    // The recording is there to listen to either way.
    reportError(error, { feature: "voicemail", company: companyId });
  }
  return null;
}

