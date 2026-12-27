/**
 * The instant quote page (/price/<business>): pick what you'd like, draw it on the map or type the
 * size, add extras, and see what it would come to. Asking for it opens the estimate in the Client
 * Hub, where the client says yes and picks a time. No account needed. Set up in Settings → Instant
 * quotes.
 */
import { lineLengthM, polygonAreaM2 } from "@crewtavo/core/geo";
import { HEIGHT_MAX_M, instantMeasure, instantPrice, instantQuantity, instantUnit, type InstantItem, type InstantPick } from "@crewtavo/core/instantQuote";
import { useMutation, useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Button, cx } from "@/components/ui/Button";
import { DecimalInput } from "@/components/ui/DecimalInput";
import { Field, FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PrivacyLink } from "@/components/ui/PrivacyLink";
import { Skeleton } from "@/components/ui/Skeleton";
import { clientAddressLabels } from "@crewtavo/core/countries";
import { textDisclosure } from "@crewtavo/core/marketing";
import { formatMoney, formatNumber, setCountry, setCurrency } from "@/lib/format";
import { T, t } from "@/lib/i18n";
import { publicFetch, useTurnstile } from "@/lib/publicApi";
import { documentColor } from "@crewtavo/core/documents";
import { Broken, ClientHeader, ClientPage, ClientSkeleton, Done, kit as k } from "../public/ClientKit";
import type { Place, Point } from "./DrawMap";
import styles from "./instant.module.css";

const DrawMap = lazy(() => import("./DrawMap").then((m) => ({ default: m.DrawMap })));

interface Page {
  title: string;
  intro: string;
  items: InstantItem[];
  room_pct: number;
  round: number;
  least: number;
  tax_rate: number;
  center: { lat: number; lng: number } | null;
  esri_key: string | null;
  company: { name: string; phone: string | null; country: string | null; currency: string | null; logo: string | null; color: string | null; texts: boolean; privacy_url: string | null };
}
interface Answer { number: number | null; low: number; high: number; link: string | null; sent: "email" | "sms" | null }

const number = (text: string) => Number(text.replace(",", "."));
const unitWords = (unit: string) => (instantUnit(unit).measure === "count" ? "" : unit);

export function InstantQuotePage() {
  const { company: slug = "" } = useParams();
  const [params] = useSearchParams();
  const embedded = params.get("embed") === "1";
  const path = `/public/instant/${slug}`;
  const page = useQuery({ queryKey: ["instant", slug], queryFn: () => publicFetch<Page>(path), retry: false });
  const p = page.data;
  useEffect(() => {
    if (p) document.title = `${p.title || t("Get a price")} · ${p.company.name}`;
  }, [p]);
  if (p) {
    setCurrency(p.company.currency);
    setCountry(p.company);
  }
  return (
    <ClientPage color={p?.company.color} embedded={embedded}>
      {p && !embedded && <ClientHeader name={p.company.name} logo={p.company.logo} sub={t("Instant price")} phone={p.company.phone} />}
      <main className={cx(k.body, styles.wide)}>
        {page.isPending ? <ClientSkeleton header={false} lines={4} /> : p ? <Price page={p} path={path} /> : <Broken title={t("This page isn't open")}>{(page.error as Error).message}</Broken>}
      </main>
    </ClientPage>
  );
}

function Price({ page, path }: { page: Page; path: string }) {
  const mains = page.items.filter((i) => !i.extra);
  const [mainId, setMainId] = useState(mains[0]!.id);
  const main = mains.find((i) => i.id === mainId) ?? mains[0]!;
  const measure = instantMeasure(main);
  const [points, setPoints] = useState<Point[]>([]);
  // What was typed instead of drawn: metres along, square metres, or how many.
  const [typed, setTyped] = useState("");
  const [height, setHeight] = useState("");
  const [count, setCount] = useState(1);
  const [extras, setExtras] = useState<Record<string, number>>({});
  const [place, setPlace] = useState<Place | null>(page.center ? { ...page.center, zoom: 15 } : null);
  const [found, setFound] = useState(false);
  const [f, setF] = useState({ name: "", email: "", phone: "", line1: "", city: "", postal_code: "", notes: "" });
  const [touched, setTouched] = useState(false);
  const turnstile = useTurnstile(true);
  const words = clientAddressLabels(page.company.country);
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });

  const drawn = measure === "line" ? lineLengthM(points) : measure === "area" && points.length > 2 ? polygonAreaM2([[...points, points[0]!]]) : 0;
  // For a line or area that's typed, what's typed is in the item's own unit, or metres for an upright one.
  const upright = measure === "line" && instantUnit(main.unit).measure === "area";
  const tall = upright ? (number(height) > 0 ? Math.min(number(height), HEIGHT_MAX_M) : (main.height ?? 1)) : undefined;
  const metres = typed && number(typed) > 0 ? (upright ? number(typed) : number(typed) / instantUnit(main.unit).per) : drawn;
  const quantity = measure === "count" ? count : metres > 0 ? instantQuantity(main, metres, tall) : 0;
  const sameUnit = (i: InstantItem) => instantUnit(i.unit).measure !== "count" && instantUnit(i.unit).measure === instantUnit(main.unit).measure;

  const picks = useMemo((): InstantPick[] => {
    if (!(quantity > 0)) return [];
    return [
      { id: main.id, quantity, ...(upright && { length: Math.round(metres * 10) / 10, height: tall }) },
      ...page.items.filter((i) => i.extra && (extras[i.id] ?? 0) > 0).map((i) => ({ id: i.id, quantity: sameUnit(i) ? quantity * (instantUnit(i.unit).per / instantUnit(main.unit).per) : extras[i.id]! })),
    ].map((x) => ({ ...x, quantity: Math.round(x.quantity * 10) / 10 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [main, quantity, extras, page.items, tall, metres]);
  const price = picks.length ? instantPrice(page.items, picks, { room_pct: page.room_pct, round: page.round, least: page.least, taxRate: page.tax_rate }) : null;

  const find = useMutation({
    meta: { inline: true },
    mutationFn: () => publicFetch<{ found: { lat: number; lng: number } | null }>(`${path}/find?q=${encodeURIComponent([f.line1, f.postal_code, f.city].filter(Boolean).join(", "))}`),
    onSuccess: (res) => {
      if (res.found) setPlace({ ...res.found, zoom: 18.5 });
      setFound(Boolean(res.found));
    },
  });
  const send = useMutation({
    meta: { inline: true },
    mutationFn: () =>
      publicFetch<Answer>(path, {
        name: f.name.trim(), email: f.email.trim() || undefined, phone: f.phone.trim() || undefined, notes: f.notes.trim() || undefined,
        address: { line1: f.line1.trim(), city: f.city.trim() || undefined, postal_code: f.postal_code.trim() || undefined },
        // Where they drew it is the best word on where the place is; else the address found.
        place: points.length ? { lng: points[0]![0], lat: points[0]![1] } : found && place ? { lng: place.lng, lat: place.lat } : undefined,
        picks, drawing: !typed && measure !== "count" && points.length > (measure === "area" ? 2 : 1) ? { kind: measure, points } : undefined,
        shown: price ? { low: price.low, high: price.high } : undefined, turnstile_token: turnstile.token || undefined,
      }),
    onError: () => turnstile.reset(),
  });
  const reachable = Boolean(f.email.trim() || f.phone.trim());
  const complete = Boolean(price) && f.name.trim().length > 1 && reachable && f.line1.trim().length > 2;

  if (send.data) {
    const a = send.data;
    return (
      <Done className={k.doneCard} title={t("{low} to {high}", { low: formatMoney(a.low), high: formatMoney(a.high) })}>
        <p className={k.doneText}>{t("That's what it should come to, tax included. We'll come and measure before we set the exact price.")}</p>
        {a.link ? <a className={k.cta} href={a.link} target="_top">{t("See your estimate and pick a time")}<Icon name="arrowRight" size={18} /></a> : <p className={k.doneText}>{t("{company} has your details and will be in touch.", { company: page.company.name })}</p>}
        {a.sent && <p className={k.doneText}>{a.sent === "email" ? t("We've also emailed it to you.") : t("We've also texted it to you.")}</p>}
      </Done>
    );
  }

  const hint =
    measure === "line"
      ? points.length < 2 ? t("Tap along where it goes, corner by corner.") : t("Drag a corner to move it.")
      : points.length < 3 ? t("Tap around the edge, corner by corner.") : t("Drag a corner to move it.");
  const restart = () => { setPoints([]); setTyped(""); };

  return (
    <form
      className={styles.cols}
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setTouched(true);
        if (complete && !send.isPending) send.mutate();
      }}
    >
      <div className={styles.stack}>
        <section className={k.card}>
          <h1 className={k.titleMd}>{page.title || t("Get a price in a minute")}</h1>
          <p className={k.text}>{page.intro || t("Pick what you'd like, draw it on the map, and see what it would cost.")}</p>
        </section>
        <section className={cx(k.card, k.form)}>
          <div className={k.part}>
            <h2 className={k.legend}>{t("What would you like?")}</h2>
            <div className={styles.items}>
              {mains.map((i) => (
                <button key={i.id} type="button" className={styles.item} aria-pressed={i.id === main.id} onClick={() => { if (instantMeasure(i) !== measure) restart(); setMainId(i.id); setHeight(""); }}>
                  <strong>{i.name}</strong>
                  {i.description && <span>{i.description}</span>}
                </button>
              ))}
            </div>
          </div>
          <div className={k.part}>
            <h2 className={k.legend}>{t("Where is it?")}</h2>
            <div className={k.grid2}>
              <Field className={k.full} label={t("Service address")} error={touched && f.line1.trim().length < 3 ? t("Enter the address.") : null}>
                <input className="input" value={f.line1} autoComplete="address-line1" maxLength={200} onChange={(e) => set({ line1: e.target.value })} />
              </Field>
              <Field label={t("City")}><input className="input" value={f.city} autoComplete="address-level2" maxLength={100} onChange={(e) => set({ city: e.target.value })} /></Field>
              <Field label={t(words.postalCode)}><input className="input" value={f.postal_code} autoComplete="postal-code" maxLength={12} onChange={(e) => set({ postal_code: e.target.value })} /></Field>
            </div>
            <div className={styles.tools}>
              <button type="button" className={k.soft} disabled={f.line1.trim().length < 3 || find.isPending} onClick={() => find.mutate()}><Icon name="search" size={16} />{t("Find it on the map")}</button>
              {find.isSuccess && !found && <p className={k.note} role="status">{t("We couldn't find that address. Move the map to it instead.")}</p>}
              {find.error && <p className="field-error" role="alert">{(find.error as Error).message}</p>}
            </div>
          </div>
          {measure !== "count" ? (
            <div className={k.part}>
              <h2 className={k.legend}>{measure === "line" ? t("Draw it on the map") : t("Draw around it on the map")}</h2>
              <Suspense fallback={<Skeleton height={460} radius={16} />}>
                <DrawMap kind={measure} points={points} onPoints={(next) => { setPoints(next); setTyped(""); }} place={place} esriKey={page.esri_key} country={page.company.country} color={documentColor({ color: page.company.color }, null)} />
              </Suspense>
              <div className={styles.tools}>
                <p className={k.note} role="status">{hint}</p>
                <button type="button" className={k.soft} disabled={!points.length} onClick={() => setPoints(points.slice(0, -1))}><Icon name="undo" size={16} />{t("Undo")}</button>
                <button type="button" className={k.soft} disabled={!points.length && !typed} onClick={restart}>{t("Start over")}</button>
              </div>
              <div className={styles.sizes}>
                <Field label={upright ? t("Length (m)") : measure === "line" ? t("Length ({unit})", { unit: main.unit }) : t("Area ({unit})", { unit: main.unit })} hint={t("Or type it, if you know it.")}>
                  <DecimalInput className="input" value={typed || (drawn > 0 ? String(Math.round((upright ? drawn : drawn * instantUnit(main.unit).per) * 10) / 10) : "")} onChange={(e) => setTyped(e.target.value)} />
                </Field>
                {upright && (
                  <Field label={t("Height (m)")}>
                    <DecimalInput className="input" value={height} placeholder={String(main.height ?? 1)} onChange={(e) => setHeight(e.target.value)} />
                  </Field>
                )}
              </div>
            </div>
          ) : (
            <div className={k.part}>
              <h2 className={k.legend}>{t("How many?")}</h2>
              <Stepper value={count} min={1} onChange={setCount} name={main.name} />
            </div>
          )}
          {page.items.some((i) => i.extra) && (
            <div className={k.part}>
              <h2 className={k.legend}>{t("Anything else with it?")}</h2>
              <ul className={styles.extras}>
                {page.items.filter((i) => i.extra).map((i) => (
                  <li key={i.id}>
                    <span>{i.name}{i.description && <small>{i.description}</small>}</span>
                    {sameUnit(i) ? (
                      <button type="button" className={k.choice} aria-pressed={Boolean(extras[i.id])} onClick={() => setExtras({ ...extras, [i.id]: extras[i.id] ? 0 : 1 })}>{extras[i.id] ? <><Icon name="check" size={16} />{t("Added")}</> : t("Add")}</button>
                    ) : (
                      <Stepper value={extras[i.id] ?? 0} min={0} onChange={(n) => setExtras({ ...extras, [i.id]: n })} name={i.name} />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <div className={cx(styles.stack, styles.side)}>
        <section className={cx(k.card, k.form)}>
          <div className={k.part} aria-live="polite">
            <p className={k.kick}>{t("Estimated price")}</p>
            {price ? <p className={styles.range}>{formatMoney(price.low)} – {formatMoney(price.high)}</p> : <p className={styles.range} data-empty="">{measure === "count" ? t("Pick what you'd like.") : t("Draw it or type the size to see the price.")}</p>}
            {price && (
              <ul className={styles.lines}>
                {price.lines.map((l) => <li key={l.service_id}><span>{l.name}</span><span>{formatNumber(l.quantity, 1, 0)} {unitWords(l.unit)}</span></li>)}
              </ul>
            )}
            <p className={k.note}>{t("Tax included. The exact price is set once we've measured.")}</p>
          </div>
          <div className={k.part}>
            <Field label={t("Your name", { context: "client" })} error={touched && f.name.trim().length < 2 ? t("Enter your name.") : null}><input className="input" value={f.name} autoComplete="name" maxLength={120} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label={t("Email")} error={touched && !reachable ? t("Add an email or a phone number, so we can reach you.") : null}><input className="input" type="email" value={f.email} autoComplete="email" maxLength={254} onChange={(e) => set({ email: e.target.value })} /></Field>
            <Field label={t("Phone")} hint={page.company.texts ? textDisclosure(page.company.name) : undefined}><input className="input" type="tel" value={f.phone} autoComplete="tel" maxLength={40} onChange={(e) => set({ phone: e.target.value })} /></Field>
            <Field label={t("Anything we should know?")} optional><textarea className="textarea" rows={2} value={f.notes} maxLength={2000} onChange={(e) => set({ notes: e.target.value })} /></Field>
            <div ref={turnstile.ref} className={k.check} />
            {touched && !price && <span className="field-error" role="alert">{t("Draw it or type the size first.")}</span>}
            <FormError error={send.error} />
            <Button type="submit" className={k.cta} loading={send.isPending}>{t("Get my estimate")}</Button>
            <p className={k.note}>{t("This doesn't commit you to anything.")}{page.company.privacy_url && <> <PrivacyLink url={page.company.privacy_url} /></>}</p>
          </div>
        </section>
        {page.company.phone && <p className={k.note}><T text="Rather talk? Call <phone>{number}</phone>." phone={(s) => <a className={k.link} href={`tel:${page.company.phone}`}>{s}</a>} number={page.company.phone} /></p>}
      </div>
    </form>
  );
}

function Stepper({ value, min, onChange, name }: { value: number; min: number; onChange: (n: number) => void; name: string }) {
  return (
    <span className={styles.stepper}>
      <button type="button" className={k.round} aria-label={t("One less: {name}", { name })} disabled={value <= min} onClick={() => onChange(value - 1)}><Icon name="minus" size={18} /></button>
      <output aria-label={t("How many: {name}", { name })}>{value}</output>
      <button type="button" className={k.round} aria-label={t("One more: {name}", { name })} disabled={value >= 999} onClick={() => onChange(value + 1)}><Icon name="plus" size={18} /></button>
    </span>
  );
}

