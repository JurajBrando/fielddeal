/**
 * The map on the instant quote page: a visitor taps along the fence or around the lawn, drags any
 * corner that's off, and sees the size as they go. Streets from OpenFreeMap, with the aerial photo
 * over them where there's a free national one, or the business shows its own (Esri). Loaded on its
 * own, since MapLibre is large.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import { esriImageryTiles, stateImageryAt, stateTileUrl } from "@crewtavo/core/imagery";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap, type Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { t } from "@/lib/i18n";
import styles from "./instant.module.css";

export type Point = [number, number];
export interface Place { lat: number; lng: number; zoom?: number }

/** The national or state photo here, of the business's own country: the boxes they cover overlap at borders, where a neighbour's is blank. */
const photoAt = (lng: number, lat: number, country: string | null) => stateImageryAt(lng, lat).find((s) => (s.state.startsWith("EU-") ? s.state === `EU-${country}` : !country || country === "US"));

const STREETS = "https://tiles.openfreemap.org/styles/liberty";
const SHAPE = "instant-shape";
/** As many corners as a page sends. */
export const MOST_POINTS = 200;

const shapeOf = (kind: "line" | "area", points: Point[]) => ({
  type: "FeatureCollection" as const,
  features: points.length < 2 ? [] : [{ type: "Feature" as const, properties: {}, geometry: kind === "area" && points.length > 2 ? { type: "Polygon" as const, coordinates: [[...points, points[0]!]] } : { type: "LineString" as const, coordinates: points } }],
});

export function DrawMap({ kind, points, onPoints, place, esriKey, country, color }: { kind: "line" | "area" | null; points: Point[]; onPoints: (points: Point[]) => void; place: Place | null; esriKey: string | null; country: string | null; color: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [photo, setPhoto] = useState(true);
  // Whether an aerial photo can show where the map is now.
  const [regional, setRegional] = useState<string | null>(null);
  const live = useRef({ kind, points, onPoints });
  live.current = { kind, points, onPoints };

  useEffect(() => {
    if (!el.current) return;
    let m: MapLibreMap;
    try {
      m = new maplibregl.Map({ container: el.current, style: STREETS, center: place ? [place.lng, place.lat] : [15, 49], zoom: place ? (place.zoom ?? 17) : 4, maxZoom: 21, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, doubleClickZoom: false });
    } catch {
      setFailed(true);
      return;
    }
    map.current = m;
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    const look = () => setRegional(photoAt(m.getCenter().lng, m.getCenter().lat, country)?.state ?? null);
    m.on("load", () => {
      m.addSource(SHAPE, { type: "geojson", data: shapeOf("line", []) });
      m.addLayer({ id: `${SHAPE}-fill`, type: "fill", source: SHAPE, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": color, "fill-opacity": 0.25 } });
      m.addLayer({ id: `${SHAPE}-halo`, type: "line", source: SHAPE, paint: { "line-color": "#fff", "line-width": 7, "line-opacity": 0.9 }, layout: { "line-cap": "round", "line-join": "round" } });
      m.addLayer({ id: `${SHAPE}-line`, type: "line", source: SHAPE, paint: { "line-color": color, "line-width": 4 }, layout: { "line-cap": "round", "line-join": "round" } });
      look();
      setReady(true);
    });
    m.on("moveend", look);
    m.on("click", (e) => {
      const { kind: k, points: p, onPoints: change } = live.current;
      if (k && p.length < MOST_POINTS) change([...p, [e.lngLat.lng, e.lngLat.lat]]);
    });
    return () => {
      m.remove();
      map.current = null;
    };
    // The map is made once; the effects below follow what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (place) map.current?.jumpTo({ center: [place.lng, place.lat], zoom: place.zoom ?? 18 });
  }, [place]);

  // The aerial photo, over the streets and under the drawing.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const r = regional ? photoAt(m.getCenter().lng, m.getCenter().lat, country) : undefined;
    // i18n-ignore: the credit Esri asks for, as it asks for it
    const source = !photo ? null : esriKey ? { tiles: [esriImageryTiles(esriKey)], tileSize: 512, maxzoom: 19, attribution: "Powered by Esri" } : r ? { tiles: [stateTileUrl(r)], tileSize: 256, maxzoom: r.maxZoom, attribution: r.attribution, minzoom: 12 } : null;
    if (m.getLayer("photo")) m.removeLayer("photo");
    if (m.getSource("photo")) m.removeSource("photo");
    if (!source) return;
    m.addSource("photo", { type: "raster", ...source });
    m.addLayer({ id: "photo", type: "raster", source: "photo" }, `${SHAPE}-fill`);
  }, [ready, photo, regional, esriKey, country]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource(SHAPE) as GeoJSONSource).setData(shapeOf(kind ?? "line", points));
    markers.current.forEach((x) => x.remove());
    markers.current = points.map((p, i) => {
      const dot = document.createElement("div");
      dot.className = styles.corner!;
      const marker = new maplibregl.Marker({ element: dot, draggable: true }).setLngLat(p).addTo(m);
      const moved = () => live.current.points.map((q, j): Point => (j === i ? [marker.getLngLat().lng, marker.getLngLat().lat] : q));
      marker.on("drag", () => (m.getSource(SHAPE) as GeoJSONSource).setData(shapeOf(live.current.kind ?? "line", moved())));
      marker.on("dragend", () => live.current.onPoints(moved()));
      dot.addEventListener("click", (e) => e.stopPropagation());
      return marker;
    });
  }, [points, kind, ready]);

  if (failed) return <p className={styles.noMap}>{t("This browser can't show the map. Type the size instead.")}</p>;
  return (
    <div className={styles.map} data-draw={kind ? "" : undefined}>
      <div ref={el} className={styles.canvas} role="region" aria-label={t("Map to draw on")} />
      {(esriKey || regional) && (
        <button type="button" className={styles.layer} aria-pressed={photo} onClick={() => setPhoto(!photo)}><Icon name="layers" size={15} />{photo ? t("Street map") : t("Aerial photo")}</button>
      )}
    </div>
  );
}
