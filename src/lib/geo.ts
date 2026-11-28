import zipcodes from "zipcodes";
import type { LatLng, Place } from "./types";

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

export function zipPlace(zip: string): Place | null {
  const z = zipcodes.lookup(zip.slice(0, 5));
  if (!z || !Number.isFinite(z.latitude)) return null;
  return { lat: z.latitude, lng: z.longitude, zip: z.zip, label: `${z.city}, ${z.state} ${z.zip}`, precision: "zip" };
}

const cache = new Map<string, Place | null>();

async function censusGeocode(address: string): Promise<Place | null> {
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(address)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4500), headers: { "User-Agent": "SmartDispatch/1.0" } });
    if (!res.ok) return null;
    const data = await res.json();
    const m = data?.result?.addressMatches?.[0];
    if (!m?.coordinates) return null;
    const zip = m.addressComponents?.zip as string | undefined;
    return { lat: m.coordinates.y, lng: m.coordinates.x, zip, label: tidyAddress(m.matchedAddress ?? address), precision: "address" };
  } catch {
    return null;
  }
}

function tidyAddress(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/, ([A-Za-z]{2}),/, (_, st) => `, ${st.toUpperCase()},`).replace(/, ([A-Za-z]{2}) (\d{5})/, (_, st, z) => `, ${st.toUpperCase()} ${z}`).replace(/, ([A-Za-z]{2}), (\d{5})$/, (_, st, z) => `, ${st.toUpperCase()} ${z}`);
}

/**
 * Turn what the call taker typed (zip, city, or full address) into a point.
 * Zip codes resolve offline. Full addresses use the free US Census geocoder and fall
 * back to the zip code inside the address if that service is slow or down.
 */
export async function geocode(input: string): Promise<Place | null> {
  const q = input.trim().replace(/\s+/g, " ");
  if (!q) return null;
  const key = q.toLowerCase();
  if (cache.has(key)) return cache.get(key)!;

  let place: Place | null = null;
  if (/^\d{5}(-\d{4})?$/.test(q)) {
    place = zipPlace(q);
  } else {
    const hasStreet = /\d+\s+\S+/.test(q.replace(/\b\d{5}(-\d{4})?\b/, ""));
    if (hasStreet) place = await censusGeocode(q);
    if (!place) {
      const zip = q.match(/\b(\d{5})(?:-\d{4})?\b/)?.[1];
      if (zip) {
        const zp = zipPlace(zip);
        if (zp) place = hasStreet ? { ...zp, label: q } : zp;
      }
    }
    if (!place) {
      const m = q.match(/^([A-Za-z .'-]+),?\s+([A-Za-z]{2})$/);
      if (m) {
        const hit = zipcodes.lookupByName(m[1].trim(), m[2].toUpperCase())[0];
        if (hit) place = { lat: hit.latitude, lng: hit.longitude, zip: hit.zip, label: `${hit.city}, ${hit.state}`, precision: "zip" };
      }
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(key, place);
  return place;
}

export function centroid(points: LatLng[]): LatLng | null {
  if (!points.length) return null;
  // Median is robust against one far-away job.
  const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  return { lat: med(points.map((p) => p.lat)), lng: med(points.map((p) => p.lng)) };
}
