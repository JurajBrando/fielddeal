/**
 * "How it could look" on a quote: pick a photo of the client's place from the quote's files, and the
 * company's OpenAI key pictures the quoted work in it (services/finishedPictures.ts). The client sees
 * a picture on the quote's page only once it's shown to them here, marked as an AI illustration.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, FormError } from "@/components/ui/Field";
import { Section } from "@/components/ui/Section";
import { api, supabase, unwrap } from "@/lib/api";
import { T, t } from "@/lib/i18n";
import { SwitchRow } from "../settings/SettingsKit";
import { usePlanLinks, type PlanFile } from "../plans/plans";
import styles from "./FinishedPictures.module.css";

interface Picture { id: string; before_path: string; after_path: string; show_client: boolean; created_at: string }
const USABLE = /^image\/(jpeg|png|webp)$/;

export function FinishedPictures({ quoteId, propertyId, requestId, editable }: { quoteId: string; propertyId: string | null; requestId: string | null; editable: boolean }) {
  const queryClient = useQueryClient();
  const [making, setMaking] = useState(false);
  const key = ["quote", quoteId, "finished"];
  const list = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await supabase().from("finished_pictures").select("id, before_path, after_path, show_client, created_at").eq("quote_id", quoteId).order("created_at", { ascending: false }).limit(6)) as Picture[],
  });
  const pictures = list.data ?? [];
  const links = usePlanLinks(pictures.flatMap((p) => [{ path: p.before_path, file_name: "before" }, { path: p.after_path, file_name: "after" }]));
  const url = (path: string) => links.data?.open[path];
  const show = useMutation({
    mutationFn: async ({ id, on }: { id: string; on: boolean }) => {
      // The client sees one: showing it hides the others.
      if (on) unwrap(await supabase().from("finished_pictures").update({ show_client: false }).eq("quote_id", quoteId).neq("id", id).select("id"));
      unwrap(await supabase().from("finished_pictures").update({ show_client: on }).eq("id", id).select("id"));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase().from("finished_pictures").delete().eq("id", id).select("id")),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  if (list.isPending || list.error || (!editable && !pictures.length)) return null;
  return (
    <Section title={t("How it could look")} action={editable && <button type="button" onClick={() => setMaking(true)}>{t("Make a picture")}</button>}>
      {pictures.length === 0 && <p className="muted small">{t("Turn a photo of the client's place into a picture of the finished job, to show them with the quote.")}</p>}
      <ul className={styles.list}>
        {pictures.map((p) => (
          <li key={p.id}>
            <div className={styles.pair}>
              {url(p.before_path) && <img src={url(p.before_path)} alt={t("The place now")} loading="lazy" />}
              {url(p.after_path) && <img src={url(p.after_path)} alt={t("AI picture of the finished job")} loading="lazy" />}
            </div>
            <SwitchRow label={t("Show it to the client")} hint={t("On the quote's page, beside the photo, marked as an AI illustration. Look it over first: it can get sizes and details wrong.")} checked={p.show_client} disabled={show.isPending || !editable} onChange={(on) => show.mutate({ id: p.id, on })} />
            {editable && <Button size="sm" variant="ghost" icon="trash" onClick={() => remove.mutate(p.id)}>{t("Remove")}</Button>}
          </li>
        ))}
      </ul>
      {making && <MakeDialog quoteId={quoteId} propertyId={propertyId} requestId={requestId} onClose={() => setMaking(false)} onMade={() => { setMaking(false); void queryClient.invalidateQueries({ queryKey: key }); void queryClient.invalidateQueries({ queryKey: ["plans"] }); }} />}
    </Section>
  );
}

function MakeDialog({ quoteId, propertyId, requestId, onClose, onMade }: { quoteId: string; propertyId: string | null; requestId: string | null; onClose: () => void; onMade: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const files = useQuery({
    queryKey: ["quote", quoteId, "photos"],
    queryFn: async () => {
      const on = [`quote_id.eq.${quoteId}`, ...(requestId ? [`request_id.eq.${requestId}`] : []), ...(propertyId ? [`property_id.eq.${propertyId}`] : [])].join(",");
      const rows = unwrap(await supabase().from("plan_files").select("id, title, path, file_name, content_type").or(on).is("deleted_at", null).is("superseded_at", null).order("created_at", { ascending: false }).limit(60)) as Array<Pick<PlanFile, "id" | "title" | "path" | "file_name" | "content_type">>;
      return rows.filter((f) => USABLE.test(f.content_type ?? "") && f.file_name !== "how-it-could-look.jpg");
    },
  });
  const links = usePlanLinks(files.data ?? []);
  const make = useMutation({
    meta: { inline: true },
    mutationFn: () => api.post(`/quotes/${quoteId}/finished-picture`, { file_id: picked, note: note.trim() || undefined }),
    onSuccess: onMade,
  });
  return (
    <Dialog open onClose={onClose} title={t("Picture the finished job")} size="md">
      <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); make.mutate(); }}>
        <p className="muted small">{t("The photo and the quote's lines go to OpenAI with your own key, which costs a few cents a picture. It takes up to two minutes.")}</p>
        {files.data?.length ? (
          <div className={styles.photos} role="group" aria-label={t("Pick a photo")}>
            {files.data.map((f) => <button key={f.id} type="button" aria-pressed={picked === f.id} aria-label={f.title} onClick={() => setPicked(f.id)}>{links.data?.open[f.path] && <img src={links.data.open[f.path]} alt="" loading="lazy" />}</button>)}
          </div>
        ) : (
          files.isSuccess && <p>{t("Add a photo of the place under Plans and files first.")}</p>
        )}
        <Field label={t("Details to get right")} optional hint={t("Colour, height, which way it opens. The quote's lines are sent already.")}><textarea className="textarea" rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></Field>
        <FormError error={make.error} />
        {make.error && (make.error as { status?: number }).status === 501 && <p className="small"><T text="Open <link>Apps → ChatGPT</link>." link={(s) => <Link to="/apps/chatgpt">{s}</Link>} /></p>}
        <div><Button type="submit" variant="primary" icon="sparkle" disabled={!picked} loading={make.isPending}>{make.isPending ? t("Making the picture…") : t("Make the picture")}</Button></div>
      </form>
    </Dialog>
  );
}
