/**
 * The business's phone line, on its Twilio app page (services/phoneLine.ts): calls to the number ring
 * the team's phones, and a caller nobody reaches leaves a voicemail that lands in Messages.
 */
import { PHONE_LINE_RINGS_MAX, type PhoneLineSettings } from "@crewtavo/core/fieldTools";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button, useJustDone } from "@/components/ui/Button";
import { Field, FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { NumberInput } from "@/components/ui/NumberInput";
import { Section } from "@/components/ui/Section";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { Suffix, SwitchRow } from "../settings/SettingsKit";
import { kit } from "./PanelKit";

export interface LineState extends PhoneLineSettings { number: string | null; reachable: boolean; webhook_url: string; webhook_set: boolean }

export function PhoneLine({ texts }: { texts: boolean }) {
  const line = useQuery({ queryKey: ["phone-line"], queryFn: () => api.get<LineState>("/phone-line") });
  return line.data ? <LineForm key={String(line.data.on)} state={line.data} texts={texts} /> : null;
}

function LineForm({ state, texts }: { state: LineState; texts: boolean }) {
  const queryClient = useQueryClient();
  const [f, setF] = useState({ on: state.on, ring: [...state.ring, ""].slice(0, PHONE_LINE_RINGS_MAX), ring_seconds: state.ring_seconds, greeting: state.greeting });
  const save = useMutation({
    meta: { inline: true },
    mutationFn: () => api.put<LineState>("/phone-line", { ...f, ring: f.ring.map((n) => n.trim()).filter(Boolean) }),
    onSuccess: (next) => queryClient.setQueryData(["phone-line"], next),
  });
  const saved = useJustDone(save);
  const ring = (i: number, value: string) => {
    const next = f.ring.map((n, j) => (j === i ? value : n));
    setF({ ...f, ring: value && i === next.length - 1 && next.length < PHONE_LINE_RINGS_MAX ? [...next, ""] : next });
  };
  return (
    <Section className={kit.panel} title={t("Calls and voicemail")}>
      {!texts && <div className="callout callout-info"><Icon name="info" size={16} /><div className="grow">{t("This number takes calls but can't text, as most numbers in Slovakia can't. Calls work as set below.")}</div></div>}
      <p className={kit.note}>{t("Calls to your Twilio number ring your team's phones. When nobody takes one, the caller leaves a voicemail. Every call shows on the client's timeline and in Messages. Conversations aren't recorded.")}</p>
      {!state.reachable && (
        <div className="callout callout-warning" role="note"><Icon name="alert" size={16} /><div className="grow">{t("Twilio can only send calls to a public https address, and this runs on your own computer. You can call clients from Messages now, and turn on incoming calls once it's on the web.")}</div></div>
      )}
      <form className="stack-sm" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
        <SwitchRow label={t("Take calls on this number")} checked={f.on} disabled={!state.reachable && !f.on} onChange={(on) => setF({ ...f, on })} />
        <Field label={t("Phones that ring")} hint={t("All at once. Whoever picks up presses 1 to take the call, so nobody's own voicemail does.")}>
          <div className="stack-sm">{f.ring.map((n, i) => <input key={i} className="input" type="tel" value={n} maxLength={40} aria-label={t("Phone {number}", { number: i + 1 })} onChange={(e) => ring(i, e.target.value)} />)}</div>
        </Field>
        <Field label={t("Ring for")}><Suffix unit={t("sec")}><NumberInput className="input" min={5} max={60} value={f.ring_seconds} onChange={(e) => setF({ ...f, ring_seconds: Number(e.target.value) })} /></Suffix></Field>
        <Field label={t("What callers hear before the tone")} optional hint={t("Read out in your business's language. Say that the message is recorded and kept.")}>
          <textarea className="textarea" rows={3} value={f.greeting} maxLength={500} onChange={(e) => setF({ ...f, greeting: e.target.value })} />
        </Field>
        <p className={kit.note}>{t("With your OpenAI key added (Apps → ChatGPT), voicemails are also written out in words.")}</p>
        <FormError error={save.error} />
        <div><Button type="submit" loading={save.isPending} done={saved}>{t("Save")}</Button></div>
      </form>
    </Section>
  );
}
