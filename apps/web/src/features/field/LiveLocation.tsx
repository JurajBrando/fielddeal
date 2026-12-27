/**
 * Sharing where you are with the office while you're on the clock (Settings → Maps → Live crew
 * map). On My day only, for someone whose hours the business keeps:
 *
 *   - Nothing is read until they've read what it does and said OK (worker_notices "live_location").
 *   - Only while their clock is running, not on a break, and only while this app is open on screen.
 *   - They can pause it here any time; the office then sees "Not shared".
 *   - The database keeps one place a person, never a history, and forgets it when the clock stops
 *     (share_location, 20261228000100_instant_quotes_calls_and_map.sql).
 */
import { LIVE_PLACE_EVERY_MS, LIVE_PLACE_MINUTES, liveMapOn } from "@crewtavo/core/fieldTools";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { supabase, unwrap } from "@/lib/api";
import { t } from "@/lib/i18n";
import { keepsTime, useSession } from "@/lib/session";
import { useRunningTimer } from "./fieldData";

const PAUSED = "crewtavo-live-map-paused:";

export function LiveLocation() {
  const session = useSession();
  const on = liveMapOn(session.company.settings) && keepsTime(session);
  return on ? <Sharing /> : null;
}

function Sharing() {
  const session = useSession();
  const { company, userId } = session;
  const queryClient = useQueryClient();
  const timer = useRunningTimer(company.id, userId, true);
  const key = ["worker-notice", company.id, userId, "live_location"];
  const told = useQuery({
    queryKey: key,
    queryFn: async () => Boolean(unwrap(await supabase().from("worker_notices").select("acknowledged_at").eq("company_id", company.id).eq("user_id", userId).eq("notice", "live_location").maybeSingle())),
  });
  const pausedKey = `${PAUSED}${company.id}:${userId}`;
  const [paused, setPaused] = useState(() => {
    try { return localStorage.getItem(pausedKey) === "1"; } catch { return false; }
  });
  const [denied, setDenied] = useState(false);
  const working = Boolean(timer.data) && timer.data?.category !== "break";
  const sharing = Boolean(told.data) && !paused && working;

  const agree = useMutation({
    meta: { inline: true },
    mutationFn: async () => unwrap(await supabase().rpc("acknowledge_worker_notices", { p_company: company.id, p_notices: ["live_location"] })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const pause = (next: boolean) => {
    setPaused(next);
    try { localStorage.setItem(pausedKey, next ? "1" : "0"); } catch { /* For as long as the page is open, then. */ }
    // (The request only goes once something waits on it.)
    if (next) supabase().from("crew_locations").delete().eq("company_id", company.id).eq("user_id", userId).then(() => undefined, () => undefined);
  };

  useEffect(() => {
    if (!sharing || !navigator.geolocation) return;
    let stopped = false;
    const share = () => {
      if (document.visibilityState !== "visible") return;
      navigator.geolocation.getCurrentPosition(
        (p) => {
          setDenied(false);
          if (stopped) return;
          // With no signal it's missed, and the next one goes a minute later.
          supabase().rpc("share_location", { p_company: company.id, p_lat: p.coords.latitude, p_lng: p.coords.longitude, p_accuracy: Math.round(p.coords.accuracy) }).then(() => undefined, () => undefined);
        },
        (error) => setDenied(error.code === error.PERMISSION_DENIED),
        { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
      );
    };
    share();
    const timerId = setInterval(share, LIVE_PLACE_EVERY_MS);
    document.addEventListener("visibilitychange", share);
    return () => {
      stopped = true;
      clearInterval(timerId);
      document.removeEventListener("visibilitychange", share);
    };
  }, [sharing, company.id]);

  if (told.isPending || told.error) return null;
  if (!told.data) {
    return (
      <section className="callout callout-info" aria-label={t("Live crew map")}>
        <Icon name="map" size={16} />
        <div className="grow">
          <div>{t("{company} uses a live crew map", { company: company.name })}</div>
          <p className="small">{t("While you're clocked in and have this app open, the office sees where you are. Not on breaks, not after you clock out, and not while the app is closed. Only your latest place is kept, for {minutes} minutes at most, never a history. You can pause it here any time.", { minutes: LIVE_PLACE_MINUTES })}</p>
          <FormError error={agree.error} />
          <div className="row wrap" style={{ gap: 8 }}>
            <Button size="sm" variant="primary" loading={agree.isPending} onClick={() => { pause(false); agree.mutate(); }}>{t("OK, share it while I work")}</Button>
            <Button size="sm" loading={agree.isPending} onClick={() => { pause(true); agree.mutate(); }}>{t("Not now")}</Button>
          </div>
        </div>
      </section>
    );
  }
  if (!working) return null;
  return (
    <div className="callout" role="status">
      <Icon name={sharing && !denied ? "map" : "pause"} size={16} />
      <div className="grow small">{denied ? t("This phone doesn't let the app see where it is, so the office doesn't either.") : sharing ? t("The office can see where you are while you're clocked in.") : t("You've paused sharing where you are.")}</div>
      <Button size="sm" variant="ghost" onClick={() => pause(!paused)}>{paused ? t("Share again") : t("Pause")}</Button>
    </div>
  );
}
