/**
 * The business's map (Map): its customers, gathered into circles where there are many, the crew on
 * the clock, doors knocked on, and its zones, on OpenFreeMap's streets. The page around it
 * (MapPage.tsx) says what to show. Loaded only with the page, since MapLibre is large.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import type { ZoneArea } from "@crewtavo/core/dispatch";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import styles from "./map.module.css";

const STREETS = "https://tiles.openfreemap.org/styles/liberty";
const MAP_FONT = "Noto Sans Regular"; // i18n-ignore

export interface Spot { id: string; lat: number; lng: number; color: string; title: string }
export interface CrewSpot extends Spot { initials: string; old: boolean }

const points = (spots: readonly Spot[]) => ({ type: "FeatureCollection" as const, features: spots.map((s) => ({ type: "Feature" as const, properties: { id: s.id, color: s.color, title: s.title }, geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] } })) });

export function BusinessMap({ customers, doors, crew, zones, center, picking, onCustomer, onDoor, onCrew, onSpot, go }: {
  customers: Spot[];
  doors: Spot[];
  crew: CrewSpot[];
  zones: Array<{ name: string; color: string | null; area: ZoneArea | null }>;
  center: { lat: number; lng: number } | null;
  /** The next tap on the map picks a spot (a door). */
  picking: boolean;
  onCustomer: (id: string) => void;
  onDoor: (id: string) => void;
  onCrew: (id: string) => void;
  onSpot: (at: { lat: number; lng: number }) => void;
  /** Somewhere to move to now. */
  go: { lat: number; lng: number; zoom: number } | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const ref = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const live = useRef({ picking, onCustomer, onDoor, onCrew, onSpot });
  live.current = { picking, onCustomer, onDoor, onCrew, onSpot };
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    let m: MapLibreMap;
    try {
      m = new maplibregl.Map({ container: el.current, style: STREETS, center: center ? [center.lng, center.lat] : [15, 49], zoom: center ? 10 : 4, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
    } catch {
      setFailed(true);
      return;
    }
    ref.current = m;
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    m.on("load", () => {
      m.addSource("zones", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "zones-fill", type: "fill", source: "zones", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.14 } });
      m.addLayer({ id: "zones-line", type: "line", source: "zones", paint: { "line-color": ["get", "color"], "line-width": 2 } });
      m.addLayer({ id: "zones-name", type: "symbol", source: "zones", layout: { "text-field": ["get", "name"], "text-size": 13, "text-font": [MAP_FONT] }, paint: { "text-color": "#1f2937", "text-halo-color": "#fff", "text-halo-width": 2 } });
      m.addSource("customers", { type: "geojson", data: points([]), cluster: true, clusterRadius: 46, clusterMaxZoom: 13 });
      m.addLayer({ id: "customers-many", type: "circle", source: "customers", filter: ["has", "point_count"], paint: { "circle-color": "#1d4ed8", "circle-opacity": 0.85, "circle-stroke-color": "#fff", "circle-stroke-width": 2, "circle-radius": ["step", ["get", "point_count"], 15, 10, 20, 50, 27, 200, 35] } });
      m.addLayer({ id: "customers-count", type: "symbol", source: "customers", filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 13, "text-font": [MAP_FONT], "text-allow-overlap": true }, paint: { "text-color": "#fff" } });
      m.addLayer({ id: "customers-one", type: "circle", source: "customers", filter: ["!", ["has", "point_count"]], paint: { "circle-color": ["get", "color"], "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      m.addSource("doors", { type: "geojson", data: points([]) });
      m.addLayer({ id: "doors-one", type: "circle", source: "doors", paint: { "circle-color": ["get", "color"], "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 4, 17, 10], "circle-stroke-color": "#1f2937", "circle-stroke-width": 1.5 } });
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 });
      for (const layer of ["customers-one", "doors-one"]) {
        m.on("mousemove", layer, (e) => {
          const f = e.features?.[0];
          if (!f) return;
          m.getCanvas().style.cursor = "pointer";
          popup.setLngLat((f.geometry as unknown as { coordinates: [number, number] }).coordinates).setText(String(f.properties.title)).addTo(m);
        });
        m.on("mouseleave", layer, () => { m.getCanvas().style.cursor = ""; popup.remove(); });
      }
      m.on("click", (e) => {
        const now = live.current;
        if (now.picking) return now.onSpot({ lat: e.lngLat.lat, lng: e.lngLat.lng });
        const hit = m.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ["doors-one", "customers-one", "customers-many"] })[0];
        if (!hit) return;
        if (hit.layer.id === "customers-many") {
          void (m.getSource("customers") as GeoJSONSource).getClusterExpansionZoom(hit.properties.cluster_id as number).then((zoom) => m.easeTo({ center: (hit.geometry as unknown as { coordinates: [number, number] }).coordinates, zoom }));
        } else if (hit.layer.id === "doors-one") now.onDoor(String(hit.properties.id));
        else now.onCustomer(String(hit.properties.id));
      });
      setReady(true);
    });
    return () => {
      m.remove();
      ref.current = null;
    };
    // The map is made once; the effects below follow what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    (ref.current!.getSource("customers") as GeoJSONSource).setData(points(customers));
    // Opens on the customers there are, once.
    if (!fitted.current && customers.length) {
      fitted.current = true;
      const bounds = new maplibregl.LngLatBounds();
      for (const c of customers) bounds.extend([c.lng, c.lat]);
      ref.current!.fitBounds(bounds, { padding: 60, maxZoom: 13, duration: 0 });
    }
  }, [ready, customers]);
  useEffect(() => {
    if (ready) (ref.current!.getSource("doors") as GeoJSONSource).setData(points(doors));
  }, [ready, doors]);
  useEffect(() => {
    if (!ready) return;
    (ref.current!.getSource("zones") as GeoJSONSource).setData({ type: "FeatureCollection", features: zones.filter((z) => z.area).map((z) => ({ type: "Feature", properties: { name: z.name, color: z.color ?? "#57534e" }, geometry: z.area as never })) });
  }, [ready, zones]);
  useEffect(() => {
    if (!ready) return;
    const made = crew.map((c) => {
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = styles.crewPin!;
      pin.textContent = c.initials;
      pin.title = c.title;
      pin.dataset.old = String(c.old);
      pin.setAttribute("aria-label", c.title);
      pin.style.setProperty("--crew", c.color);
      pin.addEventListener("click", (e) => { e.stopPropagation(); live.current.onCrew(c.id); });
      return new maplibregl.Marker({ element: pin }).setLngLat([c.lng, c.lat]).addTo(ref.current!);
    });
    return () => made.forEach((x) => x.remove());
  }, [ready, crew]);
  useEffect(() => {
    if (go && ready) ref.current!.easeTo({ center: [go.lng, go.lat], zoom: go.zoom });
  }, [go, ready]);

  if (failed) return <p className="muted">{t("This browser can't show the map (WebGL is turned off or not supported). Try an up-to-date Chrome, Edge, Safari or Firefox, or turn on hardware acceleration.")}</p>;
  return <div ref={el} className={styles.canvas} data-picking={picking || undefined} role="region" aria-label={t("Map of your business")} />;
}
