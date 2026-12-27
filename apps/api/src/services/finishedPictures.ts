/**
 * "How it could look": a photo of the client's place, with the quoted work pictured in it by the
 * company's own OpenAI key. For the office first: the client sees one only once the office shows it
 * to them, beside the photo it was made from and marked as an illustration (never as a photo of
 * finished work). The picture is also kept with the quote's files.
 */
import { msg } from "@crewtavo/core/i18n";
import type { Env } from "../env";
import { editPictureWithKey, OpenAiProblem, PICTURE_MODELS } from "../integrations/openai";
import { loadSecret } from "../integrations/tokens";
import { dbError, HttpError, must } from "../lib/http";
import { reportError } from "../lib/monitoring";
import { storedFile } from "../lib/storedFile";
import { adminClient, type Db } from "../lib/supabase";
import { thumbnail } from "../lib/thumbnail";

const PHOTO = /^image\/(jpeg|png|webp)$/;
const PHOTO_PX = 1536;

/** What the picture service is asked: the quoted work, put into the photo, and nothing else changed. */
export function finishedPrompt(work: ReadonlyArray<{ name: string; description: string | null }>, note: string | null): string {
  const lines = work.slice(0, 12).map((l) => `- ${[l.name, l.description].filter(Boolean).join(": ").replace(/\s+/g, " ").slice(0, 300)}`);
  return [
    "Edit this photo of a customer's property to show how it would look once the following work is finished:",
    ...lines,
    ...(note ? [`Details from the business: ${note}`] : []),
    "Show only that work, at a realistic size and in the place it belongs. Match the photo's perspective, light and shadows. " +
      "Keep the buildings, ground, plants, sky and framing exactly as they are otherwise. Add no people, cars, text, logos or watermarks. It should look like a plain, realistic photo.",
  ].join("\n");
}

const WHY: Partial<Record<OpenAiProblem["kind"], string>> = {
  declined: msg("The AI declined to change that photo. Try another photo, or word the details differently."),
  timeout: msg("Making the picture took too long. Try again in a minute."),
};

export async function makeFinishedPicture(env: Env, db: Db, companyId: string, userId: string, quoteId: string, fileId: string, note: string | null) {
  const admin = adminClient(env);
  // Read as the person, so only a quote and a photo they can see.
  const [quote, file] = await Promise.all([
    db.from("quotes").select("id, title, property_id, option_id, lines:quote_line_items!quote_line_items_company_id_quote_id_fkey(name, description, option_id, selected, sort)").eq("company_id", companyId).eq("id", quoteId).maybeSingle().then((r) => must(r, "Quote not found.")),
    db.from("plan_files").select("id, path, content_type").eq("company_id", companyId).eq("id", fileId).is("deleted_at", null).maybeSingle().then((r) => must(r, "That photo isn't there anymore.")),
  ]);
  if (!PHOTO.test(file.content_type ?? "")) throw new HttpError(400, msg("Pick a photo (JPEG, PNG or WebP)."));
  const key = (await loadSecret(env, admin, companyId, "chatgpt").catch(() => null))?.api_key;
  if (!key) throw new HttpError(501, msg("This needs your own OpenAI key. An admin can add it on the Apps page, under ChatGPT."));
  const lines = [...quote.lines].filter((l) => l.selected && (!l.option_id || l.option_id === quote.option_id)).sort((a, b) => a.sort - b.sort);
  if (!lines.length && !note) throw new HttpError(400, msg("Add the work to the quote first, or describe it."));
  const bytes = await storedFile(admin, file.path, 25_000_000);
  if (!bytes) throw new HttpError(404, msg("That photo couldn't be read."));
  const photo = await thumbnail(bytes, file.content_type!, PHOTO_PX);

  let made: Uint8Array<ArrayBuffer> | null = null;
  for (const model of PICTURE_MODELS) {
    try {
      made = await editPictureWithKey(env, key, { body: new Blob([photo.body], { type: photo.type }), fileName: `photo.${photo.type.split("/")[1]}` }, { model, prompt: finishedPrompt(lines.length ? lines : [{ name: quote.title, description: null }], note), size: "auto", timeoutMs: 170_000 });
      break;
    } catch (error) {
      if (!(error instanceof OpenAiProblem)) throw error;
      if (error.kind === "model") continue;
      if (error.status !== 401) reportError(error, { feature: "finished_picture", company: companyId });
      throw new HttpError(502, WHY[error.kind] ?? msg("OpenAI couldn't make the picture. Check the key and its credit on the Apps page, then try again."));
    }
  }
  if (!made) throw new HttpError(502, msg("Your OpenAI key can't use its picture models yet. OpenAI may ask you to verify your organization first, in its settings."));

  const path = `${companyId}/plans/${crypto.randomUUID()}.jpg`;
  const files = admin.storage.from("files");
  const up = await files.upload(path, made, { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new HttpError(502, `Couldn't save the picture: ${up.error.message}`);
  // With the quote's files too, for the office only: crews work from the plans, not from this.
  const kept = await admin.from("plan_files").insert({
    company_id: companyId, quote_id: quoteId, property_id: quote.property_id, title: "How it could look (AI picture)", path, file_name: "how-it-could-look.jpg", content_type: "image/jpeg", size_bytes: made.byteLength, crew_visible: false, created_by: userId,
  });
  const row = kept.error ? kept : await admin.from("finished_pictures").insert({ company_id: companyId, quote_id: quoteId, before_path: file.path, after_path: path, note, created_by: userId }).select("id").single();
  if (row.error) {
    if (kept.error) await files.remove([path]);
    throw dbError(row.error);
  }
  return { id: (row.data as unknown as { id: string }).id };
}

/** What the client's page shows: the newest picture the office shows them. */
export async function shownPicture(admin: Db, companyId: string, quoteId: string): Promise<{ id: string } | null> {
  const { data } = await admin.from("finished_pictures").select("id").eq("company_id", companyId).eq("quote_id", quoteId).eq("show_client", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data;
}

/** Its photo or picture, small enough for a page. Only while it's shown to the client (`shown`). */
export async function pictureFile(admin: Db, companyId: string, quoteId: string, id: string, side: "before" | "after", shown: boolean) {
  let rows = admin.from("finished_pictures").select("before_path, after_path").eq("company_id", companyId).eq("quote_id", quoteId).eq("id", id);
  if (shown) rows = rows.eq("show_client", true);
  const { data } = await rows.maybeSingle();
  const bytes = data && (await storedFile(admin, side === "before" ? data.before_path : data.after_path, 25_000_000));
  if (!bytes) return null;
  const type = bytes[0] === 0x89 ? "image/png" : bytes[0] === 0x52 ? "image/webp" : "image/jpeg";
  return thumbnail(bytes, type, 1400);
}
