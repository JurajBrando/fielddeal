/**
 * Older aerial photos of a place (Measure → More): Esri's archive of its World Imagery map, the way
 * it was released back to 2014. Only the releases where the picture of this very spot changed are
 * listed, with a slider between them. To look at only: nothing here is saved, measured on or shown to
 * a client.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl, { type Map as MapLibreMap, type RasterTileSource } from "maplibre-gl";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { dateLocale } from "@/lib/format";
import { t } from "@/lib/i18n";
import styles from "./PastPhotos.module.css";

const RELEASES = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
const TILEMAP = "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap";
const DETAIL = 17;

export interface PastPhoto { release: number; date: string; tiles: string }

/** The release's date, from its name ("World Imagery (Wayback 2023-08-31)"). */
const dateOf = (title: string) => /(\d{4}-\d{2}-\d{2})/.exec(title)?.[1] ?? "";

/** The map tile a point is in, at a zoom. */
export function tileAt(lng: number, lat: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const r = (lat * Math.PI) / 180;
  return { x: Math.floor(((lng + 180) / 360) * n), y: Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n) };
}

/**
 * The releases whose picture of this tile is its own, newest first. Esri answers for a release which
 * one its tile really comes from (`select`), so the archive is walked back from change to change
 * instead of asking about every release.
 */
export async function pastPhotos(lng: number, lat: number, fetcher: typeof fetch = fetch): Promise<PastPhoto[]> {
  const list = await fetcher(RELEASES, { signal: AbortSignal.timeout(20_000) });
  if (!list.ok) throw new Error(t("Esri's photo archive isn't answering. Try again in a minute."));
  const releases = Object.entries((await list.json()) as Record<string, { itemTitle: string; itemURL: string }>)
    .map(([id, r]) => ({ release: Number(id), date: dateOf(r.itemTitle), tiles: r.itemURL.replace("{level}", "{z}").replace("{row}", "{y}").replace("{col}", "{x}") }))
    .filter((r) => r.date)
    .sort((a, b) => b.date.localeCompare(a.date));
  const { x, y } = tileAt(lng, lat, DETAIL);
  const found: PastPhoto[] = [];
  for (let at = 0; at < releases.length; ) {
    const res = await fetcher(`${TILEMAP}/${releases[at]!.release}/${DETAIL}/${y}/${x}`, { signal: AbortSignal.timeout(20_000) });
    const tile = res.ok ? ((await res.json()) as { data?: number[]; select?: number[] }) : null;
    if (!tile?.data?.[0]) break;
    // The release the picture came in with: this one, unless it was carried on from an older one.
    const source = tile.select?.[0] ? releases.findIndex((r) => r.release === tile.select![0]) : at;
    const i = source < at ? at : source;
    found.push(releases[i]!);
    at = i + 1;
  }
  return found;
}

export function PastPhotos({ lng, lat, zoom, onClose }: { lng: number; lat: number; zoom: number; onClose: () => void }) {
  const photos = useQuery({ queryKey: ["past-photos", tileAt(lng, lat, DETAIL)], staleTime: Infinity, retry: 1, queryFn: () => pastPhotos(lng, lat) });
  // Oldest on the left, as a timeline reads.
  const list = [...(photos.data ?? [])].reverse();
  const [at, setAt] = useState<number | null>(null);
  const now = at ?? list.length - 1;
  const shown = list[now];
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const has = Boolean(shown);
  useEffect(() => {
    if (!has || !el.current) return;
    const m = new maplibregl.Map({
      container: el.current,
      // i18n-ignore: the credit, by its name
      style: { version: 8, sources: { photo: { type: "raster", tiles: [list[now]!.tiles], tileSize: 256, maxzoom: 19, attribution: "Esri World Imagery Wayback" } }, layers: [{ id: "photo", type: "raster", source: "photo" }] },
      center: [lng, lat], zoom: Math.max(zoom, 16), maxZoom: 20, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: false },
    });
    map.current = m;
    new maplibregl.Marker().setLngLat([lng, lat]).addTo(m);
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    return () => { m.remove(); map.current = null; };
    // Made once there's a photo; the effect below changes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [has]);
  useEffect(() => {
    if (shown) (map.current?.getSource("photo") as RasterTileSource | undefined)?.setTiles([shown.tiles]);
  }, [shown]);
  const words = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(dateLocale(), { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <Dialog open onClose={onClose} title={t("Older aerial photos")} size="lg">
      {photos.isPending ? (
        <Skeleton height={420} radius={12} />
      ) : photos.error ? (
        <ErrorState error={photos.error} onRetry={() => photos.refetch()} />
      ) : !shown ? (
        <p>{t("There are no older photos of this spot.")}</p>
      ) : (
        <div className="stack-sm">
          <div ref={el} className={styles.map} role="region" aria-label={t("Aerial photo from {date}", { date: words(shown.date) })} />
          <div className={styles.bar}>
            <Button size="sm" icon="chevronLeft" aria-label={t("Older")} disabled={now <= 0} onClick={() => setAt(now - 1)} />
            <input type="range" min={0} max={list.length - 1} value={now} aria-label={t("Which photo")} aria-valuetext={words(shown.date)} onChange={(e) => setAt(Number(e.target.value))} />
            <Button size="sm" icon="chevronRight" aria-label={t("Newer")} disabled={now >= list.length - 1} onClick={() => setAt(now + 1)} />
            <strong aria-live="polite">{words(shown.date)}</strong>
          </div>
          <p className="muted small">{t.plural(list.length, { one: "{count} photo of this spot.", other: "{count} different photos of this spot." })} {t("The date is when Esri put the photo on its map; it was taken some months to a few years before. To look at only: these aren't saved or shown to clients.")}</p>
        </div>
      )}
    </Dialog>
  );
}
