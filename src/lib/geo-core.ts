import type { LatLng } from "./types";

export function miles(a: LatLng, b: LatLng): number {
  const R = 3958.8, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Drive-time estimate in minutes. Roads are ~1.3x the straight line; short trips are slow
 * (local streets, ~25 mph), long trips approach highway speed (~55 mph).
 */
export function driveMin(a: LatLng, b: LatLng): number {
  const d = miles(a, b);
  if (d < 0.05) return 0;
  const road = d * 1.3;
  const mph = 25 + 30 * (1 - Math.exp(-road / 18));
  return 3 + (road / mph) * 60;
}

