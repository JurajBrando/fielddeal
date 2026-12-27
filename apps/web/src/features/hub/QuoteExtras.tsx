/**
 * What a quote's page in the Client Hub can add to the quote itself:
 *   PickATime       after they've said yes, the free times to book the work, or a visit to measure
 *   FinishedPicture the office's picture of how it could look, beside the photo it was made from
 *   Financing       the lender the business offers paying over time with, in the lender's own words
 */
import { slotLabel, type OpenSlot } from "@crewtavo/core/slots";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { companyCountry, formatDate } from "@/lib/format";
import { getLocale, T, t } from "@/lib/i18n";
import { publicFetch } from "@/lib/publicApi";
import type { Booking } from "../booking/BookingFormPage";
import styles from "./quoteExtras.module.css";

// The booking form's own picker, with it: only a quote waiting for a time loads it.
const TimePicker = lazy(() => import("../booking/BookingFormPage").then((m) => ({ default: m.TimePicker })));

interface Times { kind: "job" | "measure"; booked: { starts_at: string | null; date: string | null } | null; booking: Booking }

export function PickATime({ token, company, phone, preview }: { token: string; company: string; phone: string | null; preview?: boolean }) {
  const queryClient = useQueryClient();
  const key = ["hub", token, "times"];
  const path = `/hub/${token}/times`;
  const view = useQuery({ queryKey: key, enabled: !preview, retry: false, queryFn: async () => (await publicFetch<{ times: Times | null }>(path)).times });
  const [picked, setPicked] = useState<OpenSlot | null>(null);
  const [none, setNone] = useState(false);
  const [refreshed, setRefreshed] = useState(0);
  const book = useMutation({
    meta: { inline: true },
    mutationFn: (slot: OpenSlot) => publicFetch<{ starts_at: string; emailed: boolean; texted: boolean; calendar: string }>(path, { starts_at: slot.starts_at }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["hub", token] }),
    // Taken meanwhile: fresh times.
    onError: () => { setPicked(null); setRefreshed((n) => n + 1); void queryClient.invalidateQueries({ queryKey: key }); },
  });
  const v = view.data;
  if (!v) return null;
  const words = (slot: { date: string | null; starts_at: string | null }) => slotLabel({ date: slot.date ?? slot.starts_at!.slice(0, 10), starts_at: slot.starts_at }, v.booking.timezone, v.booking.window_min, companyCountry(), getLocale());
  if (v.booked) {
    return (
      <section className={styles.card} role={book.isSuccess ? "status" : undefined}>
        <h2 className={styles.title}><Icon name="calendar" size={18} />{v.kind === "measure" ? t("We're coming to measure") : t("You're booked")}</h2>
        <p className={styles.when}>{v.booked.starts_at ? words(v.booked) : formatDate(v.booked.date)}</p>
        <p className={styles.note}>
          {book.data?.emailed ? t("We've emailed you the details.") : book.data?.texted ? t("We've texted you the details.") : phone ? t("Need to change it? Call us at {phone}.", { phone }) : t("Need to change it? Get in touch with us.")}
        </p>
        {book.data && <a className="hub-link hub-link-start" href={`data:text/calendar;charset=utf-8,${encodeURIComponent(book.data.calendar)}`} download="booking.ics">{t("Add to your calendar")}</a>}
      </section>
    );
  }
  return (
    <section className={`${styles.card} no-print`}>
      <h2 className={styles.title}><Icon name="calendar" size={18} />{v.kind === "measure" ? t("Pick a time for us to measure") : t("Pick a time for the work to start")}</h2>
      <Suspense fallback={<Skeleton height={180} radius={14} />}>
        <TimePicker path={path} booking={v.booking} company={company} priced postalCode="" postalWord="" picked={picked} onPick={setPicked} onNoneOpen={setNone} invalid={false} refreshed={refreshed} />
      </Suspense>
      <FormError error={book.error} />
      {!none && <button type="button" className="hub-btn" disabled={!picked || book.isPending} onClick={() => picked && book.mutate(picked)}>{book.isPending ? t("Booking…") : t("Book this time")}</button>}
    </section>
  );
}

export function FinishedPicture({ token, id }: { token: string; id: string }) {
  const [at, setAt] = useState(50);
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  const src = (side: "before" | "after") => `/api/hub/${token}/finished/${id}/${side}`;
  return (
    <section className={styles.card}>
      <h2 className={styles.title}><Icon name="sparkle" size={18} />{t("How it could look")}</h2>
      <div className={styles.compare} style={{ ["--at" as string]: `${at}%` }}>
        <img src={src("after")} alt={t("AI picture of your place with the work done")} onError={() => setBroken(true)} />
        <img className={styles.before} src={src("before")} alt={t("Your place now")} onError={() => setBroken(true)} />
        <span className={styles.tagLeft}>{t("Now")}</span>
        <span className={styles.tagRight}>{t("AI picture")}</span>
        <input type="range" min={0} max={100} value={at} aria-label={t("Slide between now and how it could look")} onChange={(e) => setAt(Number(e.target.value))} />
      </div>
      <p className={styles.note}>{t("An AI illustration made from your photo, not a photo of finished work. Sizes, colors and details may differ: the estimate says what's included.")}</p>
    </section>
  );
}

export function Financing({ offer }: { offer: { lender: string; link: string; terms: string } }) {
  return (
    <section className={`${styles.card} no-print`}>
      <h2 className={styles.title}><Icon name="card" size={18} />{t("Pay over time")}</h2>
      <p className={styles.text}><T text="You can apply with <lender>{name}</lender>. They decide, and any agreement is between you and them." lender={(s) => <strong>{s}</strong>} name={offer.lender} /></p>
      <p className={styles.terms}>{offer.terms}</p>
      <a className="hub-btn hub-btn-ghost" href={offer.link} target="_blank" rel="noreferrer noopener">{t("See their terms and apply")}<Icon name="external" size={16} /></a>
    </section>
  );
}
