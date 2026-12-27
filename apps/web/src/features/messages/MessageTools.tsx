/**
 * Small tools in a conversation (Messages): an AI draft of a reply, a call from the business's
 * number, and a voicemail to listen to.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, FormError } from "@/components/ui/Field";
import { api, ApiError, supabase, unwrap } from "@/lib/api";
import { t } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { toast } from "@/lib/toast";
import type { LineState } from "../apps/PhoneLine";

/** An AI draft of a reply, put in the box to look over. Never sent by itself. */
export function SuggestReply({ clientId, channel, onText }: { clientId: string; channel: "email" | "sms"; onText: (text: string) => void }) {
  const ask = useMutation({
    mutationFn: () => api.post<{ text: string }>("/messages/suggest", { client_id: clientId, channel }),
    onSuccess: (res) => onText(res.text),
  });
  return <Button size="sm" variant="ghost" icon="sparkle" loading={ask.isPending} onClick={() => ask.mutate()}>{t("Suggest a reply")}</Button>;
}

/** Whether the business has a Twilio number to call from. */
export function useLine() {
  return useQuery({ queryKey: ["phone-line"], staleTime: 5 * 60_000, retry: false, queryFn: () => api.get<LineState>("/phone-line") }).data ?? null;
}

const MINE = "crewtavo-call-from";

/** Rings the person's own phone, then the client, who sees the business's number. */
export function CallDialog({ client, onClose }: { client: { id: string; display_name: string }; onClose: () => void }) {
  const session = useSession();
  const [from, setFrom] = useState(() => {
    try { return localStorage.getItem(MINE) ?? ""; } catch { return ""; }
  });
  const profile = useQuery({ queryKey: ["my-phone", session.userId], enabled: !from, queryFn: async () => unwrap(await supabase().from("profiles").select("phone").eq("user_id", session.userId).maybeSingle())?.phone ?? null });
  const shown = from || (profile.data ?? "");
  const call = useMutation({
    meta: { inline: true },
    mutationFn: () => api.post("/calls", { client_id: client.id, from: shown.trim() }),
    onSuccess: () => {
      try { localStorage.setItem(MINE, shown.trim()); } catch { /* Asked again next time. */ }
      toast.success(t("Your phone is ringing. Pick up and we'll call {name}.", { name: client.display_name }));
      onClose();
    },
  });
  return (
    <Dialog open onClose={onClose} title={t("Call {name}", { name: client.display_name })} size="sm">
      <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); call.mutate(); }}>
        <Field label={t("Your phone")} hint={t("It rings first. Once you pick up, we call {name}, who sees your business's number.", { name: client.display_name })}>
          <input className="input" type="tel" value={shown} maxLength={40} autoComplete="tel" onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <FormError error={call.error} />
        <div><Button type="submit" variant="primary" icon="phone" loading={call.isPending}>{t("Call")}</Button></div>
      </form>
    </Dialog>
  );
}

/** A voicemail left on the business's Twilio number. Loaded when it's asked for. */
export function Voicemail({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const load = useMutation({
    mutationFn: async () => {
      const audio = await api.blob(`/calls/${id}/voicemail`);
      if (!audio) throw new ApiError(t("That recording isn't in your Twilio account anymore."), 404);
      return audio;
    },
    onSuccess: (blob) => setSrc(URL.createObjectURL(blob)),
  });
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  // eslint-disable-next-line jsx-a11y/media-has-caption
  return src ? <audio src={src} controls autoPlay style={{ maxWidth: "100%", marginTop: 8 }} /> : <Button size="sm" icon="play" loading={load.isPending} style={{ marginTop: 8 }} onClick={() => load.mutate()}>{t("Listen")}</Button>;
}
