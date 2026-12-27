/**
 * Settings → Instant quotes:
 *   settings.instant_quote   the page where visitors draw the work and see a price (/price/<slug>)
 *   settings.quote_times     a time picked right after saying yes to a quote
 *   settings.financing       the lender a quote offers paying over time with
 * Read with core instantQuote.ts and fieldTools.ts by this page, the public pages and the API.
 */
import { financingReady, financingSettings, quoteTimesSettings, webLink } from "@crewtavo/core/fieldTools";
import { INSTANT_ITEMS_MAX, instantQuoteSettings, instantUnit, type InstantItemSetting } from "@crewtavo/core/instantQuote";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button, useJustDone } from "@/components/ui/Button";
import { DecimalInput } from "@/components/ui/DecimalInput";
import { Field, FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { NumberInput } from "@/components/ui/NumberInput";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { SectionSkeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { supabase, unwrap } from "@/lib/api";
import { loadSettings, mergeSettings } from "@/lib/companySettings";
import { currencySymbol, formatMoney } from "@/lib/format";
import { T, t } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { CodeRow } from "../apps/PanelKit";
import { Suffix, SwitchRow } from "./SettingsKit";
import styles from "./InstantSettings.module.css";

type Settings = Record<string, unknown>;
interface Service { id: string; name: string; unit: string; unit_price: number }
const num = (text: string) => Number(text.replace(",", ".")) || 0;

export function InstantSettings() {
  const { company } = useSession();
  const data = useQuery({
    queryKey: ["company", company.id, "instant"],
    queryFn: async () => {
      const [settings, row, services, crews] = await Promise.all([
        loadSettings(company.id),
        supabase().from("companies").select("slug").eq("id", company.id).single(),
        supabase().from("services").select("id, name, unit, unit_price").eq("company_id", company.id).eq("active", true).order("sort").order("name").limit(1000),
        supabase().from("crews").select("id, name").eq("company_id", company.id).order("name"),
      ]);
      return { settings, slug: unwrap(row).slug as string, services: unwrap(services) as Service[], crews: unwrap(crews) as Array<{ id: string; name: string }> };
    },
  });
  if (data.isPending) return <SectionSkeleton rows={8} />;
  if (data.error) return <ErrorState error={data.error} onRetry={() => data.refetch()} />;
  return (
    <div className="settings-body">
      <PagePart {...data.data} />
      <TimesPart settings={data.data.settings} crews={data.data.crews} />
      <FinancingPart settings={data.data.settings} />
    </div>
  );
}

/** Saves one part of the settings, and says so on its button. */
function useSavePart() {
  const session = useSession();
  const queryClient = useQueryClient();
  const save = useMutation({
    meta: { inline: true },
    mutationFn: (part: Settings) => mergeSettings(session.company.id, part),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["company", session.company.id] });
      void session.refresh();
    },
  });
  return { save, saved: useJustDone(save) };
}

function Part({ title, save, saved, onSave, children }: { title: string; save: { isPending: boolean; error: unknown }; saved: boolean; onSave: () => void; children: ReactNode }) {
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); onSave(); }}>
      <Section level={3} title={title}>
        <div className={styles.part}>
          {children}
          <FormError error={save.error} />
          <div><Button type="submit" size="sm" loading={save.isPending} done={saved}>{t("Save")}</Button></div>
        </div>
      </Section>
    </form>
  );
}

function PagePart({ settings, slug, services }: { settings: Settings; slug: string; services: Service[] }) {
  const { save, saved } = useSavePart();
  const [f, setF] = useState(() => {
    const s = instantQuoteSettings(settings);
    // An item taken off the price list since is left out, and goes with the next save.
    return { ...s, items: s.items.filter((i) => services.some((x) => x.id === i.service_id)), least: s.least ? String(s.least) : "" };
  });
  const [problem, setProblem] = useState<Error | null>(null);
  const url = `${location.origin}/price/${slug}`;
  const change = (id: string, patch: Partial<InstantItemSetting>) => setF({ ...f, items: f.items.map((i) => (i.service_id === id ? { ...i, ...patch } : i)) });
  const left = services.filter((s) => s.unit_price > 0 && !f.items.some((i) => i.service_id === s.id));
  const esri = Boolean((settings.maps as { esri_key?: string } | undefined)?.esri_key);
  const submit = () => {
    const mains = f.items.filter((i) => !i.extra);
    if (f.on && !mains.length) return setProblem(new Error(t("Add at least one thing visitors can pick first.")));
    setProblem(null);
    save.mutate({ instant_quote: { ...f, least: num(f.least), items: f.items } });
  };
  return (
    <Part title={t("Instant quote page")} save={{ ...save, error: problem ?? save.error }} saved={saved} onSave={submit}>
      <SwitchRow
        label={t("Let visitors price a job themselves")}
        hint={t("They draw it on a map or type the size, and see a price range from your price list. Asking for it makes the client, a request and an estimate here, and they can say yes and pick a time right away.")}
        checked={f.on}
        onChange={(on) => setF({ ...f, on })}
      />
      {instantQuoteSettings(settings).on && (
        <div className="stack-sm">
          <CodeRow value={url} name="Instant quote page address" done={t("Address copied")} />
          <CodeRow value={`<iframe src="${url}?embed=1" title="${t("Get a price")}" style="width:100%;height:1400px;border:0"></iframe>`} name="Code to put it on your website" done={t("Code copied")} />
          <p className="set-note"><a href={url} target="_blank" rel="noreferrer">{t("Open the page")} <Icon name="external" size={12} /></a></p>
        </div>
      )}
      <Field label={t("Heading")} optional><input className="input" value={f.title} maxLength={120} placeholder={t("Get a price in a minute")} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <Field label={t("A line under it")} optional><input className="input" value={f.intro} maxLength={500} placeholder={t("Pick what you'd like, draw it on the map, and see what it would cost.")} onChange={(e) => setF({ ...f, intro: e.target.value })} /></Field>

      <div className="field">
        <span className="field-label">{t("What visitors can price")}</span>
        {f.items.length > 0 && (
          <ul className={styles.items}>
            {f.items.map((i) => {
              const s = services.find((x) => x.id === i.service_id)!;
              const { measure } = instantUnit(s.unit);
              return (
                <li key={i.service_id}>
                  <span><strong>{s.name}</strong><small>{t("{price} per {unit}", { price: formatMoney(s.unit_price), unit: s.unit })} · {measure === "area" && i.height ? t("drawn as a line, times its height") : measure === "area" ? t("drawn as an area") : measure === "line" ? t("drawn as a line") : t("counted")}</small></span>
                  <Select className="select" aria-label={t("How {name} is offered", { name: s.name })} value={i.extra ? "extra" : i.height ? "upright" : "main"} onChange={(e) => change(i.service_id, { extra: e.target.value === "extra", height: e.target.value === "upright" ? (i.height ?? 1.5) : undefined })}>
                    <option value="main">{t("Picked first")}</option>
                    {measure === "area" && <option value="upright">{t("Picked first, upright (a fence)")}</option>}
                    <option value="extra">{t("An extra with it")}</option>
                  </Select>
                  {i.height && !i.extra ? <Suffix unit={t("m high")}><NumberInput className="input" min={0.2} max={6} step={0.1} value={i.height} aria-label={t("Usual height of {name}, in metres", { name: s.name })} onChange={(e) => change(i.service_id, { height: Number(e.target.value) })} /></Suffix> : null}
                  <button type="button" className="icon-btn" aria-label={t("Take off {name}", { name: s.name })} onClick={() => setF({ ...f, items: f.items.filter((x) => x.service_id !== i.service_id) })}><Icon name="x" size={16} /></button>
                </li>
              );
            })}
          </ul>
        )}
        {left.length > 0 && f.items.length < INSTANT_ITEMS_MAX && (
          <Select className="select" aria-label={t("Add from your price list")} value="" onChange={(e) => e.target.value && setF({ ...f, items: [...f.items, { service_id: e.target.value, extra: f.items.some((i) => !i.extra) && instantUnit(services.find((s) => s.id === e.target.value)!.unit).measure === "count" }] })}>
            <option value="">{t("Add from your price list…")}</option>
            {left.map((s) => <option key={s.id} value={s.id}>{s.name} ({formatMoney(s.unit_price)} / {s.unit})</option>)}
          </Select>
        )}
        <span className="hint"><T text="Prices and units come from your <link>price list</link>, so a change there shows here at once. Something priced by the metre is drawn as a line, by the square metre as an area, and anything else is counted." link={(s) => <Link to="/settings?tab=prices">{s}</Link>} /></span>
      </div>
      <div className="set-grid">
        <Field label={t("Room on top of the price")} hint={t("The range goes from the price to this much more.")}><Suffix unit="%"><NumberInput className="input" min={0} max={100} value={f.room_pct} onChange={(e) => setF({ ...f, room_pct: Number(e.target.value) })} /></Suffix></Field>
        <Field label={t("Round the range to")}><Suffix unit={currencySymbol()}><NumberInput className="input" min={1} max={1000} value={f.round} onChange={(e) => setF({ ...f, round: Number(e.target.value) })} /></Suffix></Field>
        <Field label={t("The least a job costs, before tax")} optional><Suffix unit={currencySymbol()}><DecimalInput className="input" value={f.least} placeholder="0" onChange={(e) => setF({ ...f, least: e.target.value })} /></Suffix></Field>
      </div>
      <SwitchRow
        label={t("Show your Esri aerial photo on the page")}
        hint={esri ? t("Uses your own Esri key, which visitors' browsers then receive. Limit the key to your web address in Esri's settings. Where a country gives its aerial photos free, they show without this.") : t("Add an Esri key under Maps first. Where a country gives its aerial photos free, they show without it.")}
        checked={f.aerial && esri}
        disabled={!esri}
        onChange={(aerial) => setF({ ...f, aerial })}
      />
    </Part>
  );
}

function TimesPart({ settings, crews }: { settings: Settings; crews: Array<{ id: string; name: string }> }) {
  const { save, saved } = useSavePart();
  const [f, setF] = useState(() => quoteTimesSettings(settings));
  const hours = (label: string, key: "job_minutes" | "measure_minutes") => (
    <Field label={label}><Suffix unit={t("min")}><NumberInput className="input" min={15} max={480} step={15} value={f[key]} onChange={(e) => setF({ ...f, [key]: Number(e.target.value) })} /></Suffix></Field>
  );
  return (
    <Part title={t("Booking after a quote")} save={save} saved={saved} onSave={() => save.mutate({ quote_times: { ...f } })}>
      <SwitchRow
        label={t("Clients pick a time once they say yes")}
        hint={t("After signing a quote they choose from your free times, and it becomes a job with its first visit then. After saying yes to a price range they choose when you come to measure. Times are within your working days and hours (Settings → Company), and Monday to Friday until you set them. Put holidays on the schedule to keep them free. Not for change orders or repeating work.")}
        checked={f.on}
        onChange={(on) => setF({ ...f, on })}
      />
      <div className="set-grid">
        {hours(t("Length of the job's first visit"), "job_minutes")}
        {hours(t("Length of a visit to measure"), "measure_minutes")}
        <Field label={t("First day offered")} hint={t("Days from today.")}><Suffix unit={t("days")}><NumberInput className="input" min={0} max={30} value={f.lead_days} onChange={(e) => setF({ ...f, lead_days: Number(e.target.value) })} /></Suffix></Field>
        <Field label={t("Who comes")} hint={t("Only times they're free are offered.")}>
          <Select className="select" value={f.crew_id ?? ""} onChange={(e) => setF({ ...f, crew_id: e.target.value || null })}>
            <option value="">{t("Nobody in particular")}</option>
            {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      </div>
      <SwitchRow label={t("Wait for the deposit")} hint={t("When a quote asks for one, the times for the job show once it's paid.")} checked={f.after_deposit} onChange={(after_deposit) => setF({ ...f, after_deposit })} />
    </Part>
  );
}

function FinancingPart({ settings }: { settings: Settings }) {
  const { save, saved } = useSavePart();
  const [f, setF] = useState(() => financingSettings(settings));
  const [problem, setProblem] = useState<Error | null>(null);
  const submit = () => {
    const next = { ...f, lender: f.lender.trim(), link: f.link.trim(), terms: f.terms.trim() };
    if (next.on && !financingReady(next)) {
      return setProblem(new Error(next.link && !webLink(next.link) ? t("The lender's link has to start with https://.") : t("Add the lender's name, their link and their own wording first.")));
    }
    setProblem(null);
    save.mutate({ financing: next });
  };
  return (
    <Part title={t("Paying over time")} save={{ ...save, error: problem ?? save.error }} saved={saved} onSave={submit}>
      <SwitchRow label={t("Offer a lender on quotes")} hint={t("Clients see it while they're deciding, with a link to the lender's own page to apply. Only for a lender you have an agreement with.")} checked={f.on} onChange={(on) => setF({ ...f, on })} />
      <div className="form-grid">
        <Field label={t("Lender")}><input className="input" value={f.lender} maxLength={120} onChange={(e) => setF({ ...f, lender: e.target.value })} /></Field>
        <Field label={t("Their page to apply on")}><input className="input" type="url" inputMode="url" value={f.link} maxLength={500} placeholder="https://" onChange={(e) => setF({ ...f, link: e.target.value })} /></Field>
        <Field label={t("On quotes from")}><Suffix unit={currencySymbol()}><NumberInput className="input" min={0} value={f.from} onChange={(e) => setF({ ...f, from: Number(e.target.value) })} /></Suffix></Field>
      </div>
      <Field label={t("The lender's own wording")} hint={t("Shown as it is. Ask the lender for its representative example and warnings: consumer credit advertising has required wording, and arranging loans can need a licence. The app works out no monthly payment itself.")}>
        <textarea className="textarea" rows={5} value={f.terms} maxLength={3000} onChange={(e) => setF({ ...f, terms: e.target.value })} />
      </Field>
    </Part>
  );
}
