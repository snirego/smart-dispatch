"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export type MapStop = { kind: "base" | "job" | "new"; lat: number; lng: number; label: string; n?: number };
export type MapRoute = { color: string; stops: MapStop[]; initials: string };

const STYLE = "https://tiles.openfreemap.org/styles/positron";
const roadCache = new Map<string, [number, number][]>();

/** Road geometry from the free OSRM router; straight lines if it is slow or down. */
async function roadLine(stops: MapStop[]): Promise<{ coords: [number, number][]; minutes?: number }> {
  const straight = stops.map((s) => [s.lng, s.lat] as [number, number]);
  if (stops.length < 2) return { coords: straight };
  const key = straight.map((c) => c.map((x) => x.toFixed(4)).join(",")).join(";");
  if (roadCache.has(key)) return { coords: roadCache.get(key)! };
  try {
    const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${key}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(6000) });
    const data = await res.json();
    const coords = data?.routes?.[0]?.geometry?.coordinates as [number, number][] | undefined;
    if (!coords?.length) return { coords: straight };
    roadCache.set(key, coords);
    return { coords, minutes: data.routes[0].duration / 60 };
  } catch {
    return { coords: straight };
  }
}

export default function MapView({ route, others = [], onRoadTime }: { route: MapRoute | null; others?: MapRoute[]; onRoadTime?: (min: number | null) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const lib = useRef<typeof import("maplibre-gl") | null>(null);

  useEffect(() => {
    let cancelled = false;
    import("maplibre-gl").then((ml) => {
      if (cancelled || !el.current) return;
      lib.current = ml;
      try {
        const m = new ml.Map({ container: el.current, style: STYLE, center: [-76.9, 39.0], zoom: 7, attributionControl: { compact: true } });
        m.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
        m.on("load", () => { if (!cancelled) setReady(true); });
        m.on("error", (e) => { if (!m.isStyleLoaded()) console.warn("map", e?.error?.message); });
        map.current = m;
      } catch {
        setFailed(true);
      }
    }).catch(() => setFailed(true));
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, ml = lib.current;
    if (!ready || !m || !ml) return;
    let stale = false;
    markers.current.forEach((k) => k.remove());
    markers.current = [];
    for (const id of ["route", "route-edge"]) if (m.getLayer(id)) m.removeLayer(id);
    if (m.getSource("route")) m.removeSource("route");

    const bounds = new ml.LngLatBounds();
    // Other technicians' stops, faint, for context.
    for (const o of others) for (const s of o.stops) {
      if (s.kind !== "job") continue;
      const d = document.createElement("div");
      d.className = "mk other"; d.style.setProperty("--tc", o.color); d.title = s.label;
      markers.current.push(new ml.Marker({ element: d }).setLngLat([s.lng, s.lat]).addTo(m));
    }
    if (!route) { onRoadTime?.(null); return; }
    const seen = new Set<string>();
    route.stops.forEach((s) => {
      bounds.extend([s.lng, s.lat]);
      const key = `${s.kind}${s.lat},${s.lng}`;
      if (s.kind === "base" && seen.has(key)) return;
      seen.add(key);
      const d = document.createElement("div");
      d.className = `mk ${s.kind}`;
      d.style.setProperty("--tc", route.color);
      d.textContent = s.kind === "base" ? route.initials : s.kind === "new" ? "★" : String(s.n ?? "");
      d.title = s.label;
      const mk = new ml.Marker({ element: d }).setLngLat([s.lng, s.lat]).addTo(m);
      if (s.kind === "new") mk.getElement().style.zIndex = "5";
      markers.current.push(mk);
    });
    if (!bounds.isEmpty()) m.fitBounds(bounds, { padding: 60, maxZoom: 12, duration: 600 });

    roadLine(route.stops).then(({ coords, minutes }) => {
      if (stale || !map.current) return;
      onRoadTime?.(minutes ?? null);
      for (const id of ["route", "route-edge"]) if (m.getLayer(id)) m.removeLayer(id);
      if (m.getSource("route")) m.removeSource("route");
      const data = { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: coords } };
      m.addSource("route", { type: "geojson", data });
      m.addLayer({ id: "route-edge", type: "line", source: "route", paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.9 }, layout: { "line-join": "round", "line-cap": "round" } });
      m.addLayer({ id: "route", type: "line", source: "route", paint: { "line-color": route.color, "line-width": 4.5 }, layout: { "line-join": "round", "line-cap": "round" } });
    });
    return () => { stale = true; };
  }, [ready, route, others, onRoadTime]);

  return (
    <div className="map" ref={el} role="img" aria-label="Map of the technician's route">
      {failed && <div className="fallback">The map couldn't load. The route list below is still correct.</div>}
    </div>
  );
}

export function googleMapsUrl(stops: { lat: number; lng: number }[]): string {
  const pts = stops.map((s) => `${s.lat.toFixed(6)},${s.lng.toFixed(6)}`);
  return `https://www.google.com/maps/dir/${pts.join("/")}`;
}
