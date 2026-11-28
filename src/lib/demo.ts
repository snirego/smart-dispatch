import zipcodes from "zipcodes";
import { driveMin } from "./geo";
import { addDays, weekday } from "./time";
import type { Job, LatLng, Place, Tech } from "./types";

// Snir's 30 Maryland service points.
const POINTS: [number, string, number, number][] = [
  [1, "Baltimore", 39.300032, -76.610476], [2, "Ocean City", 38.336503, -75.084906], [3, "Frederick", 39.414269, -77.410541],
  [4, "Waldorf", 38.624562, -76.93914], [5, "Cumberland", 39.651739, -78.757948], [6, "Annapolis", 38.972152, -76.505332],
  [7, "Salisbury", 38.375198, -75.586555], [8, "Rockville", 39.084, -77.152758], [9, "Elkton", 39.606779, -75.833271],
  [10, "Oakland", 39.407874, -79.406711], [11, "Cambridge", 38.563175, -76.078829], [12, "Westminster", 39.575379, -76.995814],
  [13, "Lexington Park", 38.266791, -76.45384], [14, "Hagerstown", 39.641763, -77.719993], [15, "Chestertown", 39.209005, -76.066613],
  [16, "Laurel", 39.099275, -76.848306], [17, "Crisfield", 37.975457, -75.854542], [18, "Bel Air", 39.534942, -76.346323],
  [19, "Easton", 38.774283, -76.076331], [20, "Poolesville", 39.145942, -77.416931], [21, "Prince Frederick", 38.540398, -76.5844],
  [22, "Hancock", 39.698978, -78.179732], [23, "Denton", 38.879421, -75.824452], [24, "Columbia", 39.203714, -76.861046],
  [25, "Leonardtown", 38.291238, -76.635794], [26, "Aberdeen", 39.516404, -76.174518], [27, "Accident", 39.625688, -79.319958],
  [28, "Berlin", 38.331533, -75.215434], [29, "Upper Marlboro", 38.815947, -76.749691], [30, "Thurmont", 39.623714, -77.41082],
];

const CUSTOMERS = [
  "Linda Carter", "Mike Russo", "Grace Kim", "Tom Becker", "Rosa Diaz", "Dave Miller", "Karen Lee", "Paul Novak", "Joan Price",
  "Ray Holt", "Nina Patel", "Greg Owens", "Amy Walsh", "Chris Dunn", "Helen Ford", "Sean Park", "Beth Moore", "Victor Hale",
  "Olga Ivanova", "Frank Lucas", "Megan Rhodes", "Tony Marsh", "Ellen Shaw", "Jamal Reed", "Sara Quinn", "Bill Turner",
  "Diane Cole", "Kevin Ortiz", "Laura Hayes", "Pete Wells",
];
const TYPES = ["Chimney sweep", "Inspection", "Repair", "Cap install"];

const TECHS_RAW: [string, string, number, number, string][] = [
  ["Marcus", "Towson", 39.4015, -76.6019, "#3B6FD4"],
  ["Priya", "Ellicott City", 39.2673, -76.7983, "#8B5CF6"],
  ["Luis", "Funkstown", 39.6087, -77.7047, "#D97706"],
  ["Jordan", "Bowie", 38.9426, -76.7302, "#DB2777"],
  ["Sam", "La Plata", 38.5293, -76.9753, "#0E9F6E"],
  ["Ana", "Fruitland", 38.3221, -75.6205, "#0891B2"],
];

function mdPlace(name: string, lat: number, lng: number): Place {
  const zip = zipcodes.lookupByName(name, "MD")[0]?.zip;
  return { lat, lng, zip, label: zip ? `${name}, MD ${zip}` : `${name}, MD`, precision: "address" };
}

export function demoTechs(): Tech[] {
  return TECHS_RAW.map(([name, town, lat, lng, color], i) => ({
    id: `demo-${i + 1}`, name, color, base: mdPlace(town, lat, lng), active: true, dayStart: 480, dayEnd: 1080, workDays: [1, 2, 3, 4, 5],
  }));
}

function nextWorkdays(today: string, n: number): string[] {
  const out: string[] = [];
  let d = today;
  while (out.length < n) { d = addDays(d, 1); const w = weekday(d); if (w >= 1 && w <= 5) out.push(d); }
  return out;
}

/** The demo week: the 30 points spread over the next 5 workdays, assigned the way the engine would. */
export function demoJobs(today: string): Job[] {
  const techs = demoTechs();
  const days = nextWorkdays(today, 5);
  const CAP = 7;
  const load: LatLng[][] = techs.map(() => []);
  const ids: number[][] = techs.map(() => []);
  const left = [...POINTS];
  while (left.length) {
    let best: { k: number; i: number; regret: number } | null = null;
    left.forEach((p, k) => {
      const opts = techs.map((t, i) => ({ i, d: load[i].length < CAP ? driveMin(t.base!, { lat: p[2], lng: p[3] }) : Infinity })).sort((a, b) => a.d - b.d);
      const regret = opts[1].d - opts[0].d;
      if (!best || regret > best.regret) best = { k, i: opts[0].i, regret };
    });
    const b = best!;
    const p = left.splice(b.k, 1)[0];
    load[b.i].push({ lat: p[2], lng: p[3] });
    ids[b.i].push(p[0]);
  }
  const jobs: Job[] = [];
  techs.forEach((t, ti) => {
    // Order by angle around the base so consecutive jobs are near each other,
    // then split into day-sized chunks and give each a realistic, drivable time.
    const mine = ids[ti].map((id) => POINTS[id - 1]).sort((a, b) =>
      Math.atan2(a[2] - t.base!.lat, a[3] - t.base!.lng) - Math.atan2(b[2] - t.base!.lat, b[3] - t.base!.lng));
    const perDay = Math.ceil(mine.length / 4);
    for (let c = 0; c * perDay < mine.length; c++) {
      const chunk = mine.slice(c * perDay, (c + 1) * perDay);
      const day = days[(c + ti) % days.length];
      let t0 = 480 + (ti % 2) * 60, at: LatLng = t.base!;
      chunk.forEach((p) => {
        const pt = { lat: p[2], lng: p[3] };
        const start = Math.ceil((t0 + driveMin(at, pt)) / 30) * 30;
        jobs.push({
          id: `demo-job-${p[0]}`, techId: t.id, day, start, end: start + 90,
          place: mdPlace(p[1], p[2], p[3]), customer: CUSTOMERS[p[0] - 1], type: TYPES[p[0] % TYPES.length], source: "crm",
        });
        t0 = start + 90 + 30;
        at = pt;
      });
    }
  });
  return jobs;
}

export const DEMO_TRY_ZIPS = ["21212", "21401", "21701", "21804", "20650", "21502", "20850", "21601"];
