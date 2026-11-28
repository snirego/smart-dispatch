import { driveMin as estDrive } from "./geo-core";
import type { LatLng } from "./types";

/** One stop in a technician's day, as the office arranges it by hand. */
export type PlanStop = { id: string; pt: LatLng; window: [number, number]; dur: number };

export type StopCheck = {
  arrive: number;
  leave: number;
  /** Minutes after the promised window ends (0 = on time). */
  late: number;
  /** Minutes the technician waits outside for the window to open. */
  wait: number;
  driveIn: number;
};

/** Minutes to drive between two points. Defaults to the built-in estimate; the planner passes real road times when it has them. */
export type DriveFn = (a: LatLng, b: LatLng) => number;

export type PlanCheck = { stops: StopCheck[]; drive: number; back: number; lateCount: number; lateMin: number };

/**
 * Drive the day in exactly this order: leave home at the start of the day, never arrive
 * before a customer's window opens, and report who would be late. Runs in the browser
 * too, so dragging a stop updates every time instantly.
 */
export function checkOrder(base: LatLng, dayStart: number, stops: PlanStop[], driveMin: DriveFn = estDrive): PlanCheck {
  let t = dayStart, at = base, drive = 0, lateCount = 0, lateMin = 0;
  const out: StopCheck[] = [];
  for (const s of stops) {
    const d = driveMin(at, s.pt);
    drive += d;
    const ready = t + d;
    const arrive = Math.max(ready, s.window[0]);
    const late = Math.max(0, arrive - s.window[1]);
    if (late > 0.5) { lateCount++; lateMin += late; }
    out.push({ arrive, leave: arrive + s.dur, late, wait: Math.max(0, s.window[0] - ready), driveIn: d });
    t = arrive + s.dur;
    at = s.pt;
  }
  const home = stops.length ? driveMin(at, base) : 0;
  drive += home;
  return { stops: out, drive, back: t + home, lateCount, lateMin };
}

/**
 * Best order for a day: least driving with nobody late, or, if the windows can't all be
 * kept, the fewest minutes late. Exact search for normal days, with a node budget.
 */
export function bestOrder(base: LatLng, dayStart: number, stops: PlanStop[], driveMin: DriveFn = estDrive): string[] {
  const n = stops.length;
  if (n <= 1) return stops.map((s) => s.id);
  const LATE = 6; // a minute late costs as much as six minutes of driving
  const sorted = [...stops].sort((a, b) => a.window[0] - b.window[0] || a.window[1] - b.window[1]);
  const startCheck = checkOrder(base, dayStart, sorted, driveMin);
  let best = { cost: startCheck.drive + LATE * startCheck.lateMin, order: sorted.map((s) => s.id) };
  let nodes = 0;
  const used = new Array(n).fill(false);
  const order: string[] = [];
  const go = (t: number, at: LatLng, drive: number, late: number) => {
    if (++nodes > 60000) return;
    if (drive + LATE * late >= best.cost) return;
    if (order.length === n) {
      const cost = drive + driveMin(at, base) + LATE * late;
      if (cost < best.cost - 0.01) best = { cost, order: [...order] };
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const s = sorted[i];
      const d = driveMin(at, s.pt);
      const a = Math.max(t + d, s.window[0]);
      used[i] = true; order.push(s.id);
      go(a + s.dur, s.pt, drive + d, late + Math.max(0, a - s.window[1]));
      used[i] = false; order.pop();
    }
  };
  go(dayStart, base, 0, 0);
  return best.order;
}

/**
 * The shortest loop through the day if customers' windows could change, plus the window
 * each customer would get. The office calls the customers whose window changes.
 */
export function bestLoop(base: LatLng, dayStart: number, stops: PlanStop[], windows: [number, number][], driveMin: DriveFn = estDrive): { order: string[]; windows: Record<string, [number, number]> } {
  const n = stops.length;
  let best = { cost: Infinity, order: stops.map((s) => s.id) };
  let nodes = 0;
  const used = new Array(n).fill(false);
  const order: string[] = [];
  const go = (at: LatLng, drive: number) => {
    if (++nodes > 50000 || drive >= best.cost) return;
    if (order.length === n) { const c = drive + driveMin(at, base); if (c < best.cost) best = { cost: c, order: [...order] }; return; }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true; order.push(stops[i].id);
      go(stops[i].pt, drive + driveMin(at, stops[i].pt));
      used[i] = false; order.pop();
    }
  };
  go(base, 0);
  const byId = new Map(stops.map((s) => [s.id, s]));
  const sorted = [...windows].sort((a, b) => a[0] - b[0]);
  const assign = (ids: string[]) => {
    const times = checkOrder(base, dayStart, ids.map((id) => ({ ...byId.get(id)!, window: [0, 1440] as [number, number] })), driveMin).stops;
    const out: Record<string, [number, number]> = {};
    let changes = 0;
    ids.forEach((id, i) => {
      const a = times[i].arrive;
      const w = sorted.find((x) => a >= x[0] && a < x[1]) ?? sorted.reduce((p, x) => (Math.abs(x[0] - a) < Math.abs(p[0] - a) ? x : p), sorted[0] ?? [a, a + 120]);
      out[id] = [w[0], w[1]];
      const cur = byId.get(id)!.window;
      if (cur[0] !== w[0] || cur[1] !== w[1]) changes++;
    });
    return { order: ids, windows: out, changes };
  };
  // The loop can be driven either way round: pick the direction that changes fewer customers' windows.
  const fwd = assign(best.order), rev = assign([...best.order].reverse());
  const pick = rev.changes < fwd.changes ? rev : fwd;
  return { order: pick.order, windows: pick.windows };
}

/**
 * The short arrival range to text a customer the day before, e.g. 8 - 9 AM inside a promised
 * 8 - 11 AM window. The planned arrival sits a quarter of the way in, on half-hour marks, and
 * the range never leaves the promised window unless the technician is already running late.
 */
export function narrowWindow(arrive: number, promised: [number, number] | null | undefined, len = 60): [number, number] {
  let s = Math.floor((arrive - len / 4) / 30) * 30;
  if (promised && arrive <= promised[1]) {
    const [a, b] = promised;
    if (b - a <= len) return [a, b];
    s = Math.min(Math.max(s, a), b - len);
  }
  return [s, s + len];
}

export type BetterPlan = { order: string[]; windows: Record<string, [number, number]>; drive: number; lateMin: number; changes: number; crossings: number; cost: number };

type Seg = [LatLng, LatLng];
const same = (a: LatLng, b: LatLng) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
/** Do two legs cross on the map (touching at a shared stop doesn't count)? */
function crosses([a, b]: Seg, [c, d]: Seg): boolean {
  if (same(a, c) || same(a, d) || same(b, c) || same(b, d)) return false;
  const o = (p: LatLng, q: LatLng, r: LatLng) => Math.sign((q.lng - p.lng) * (r.lat - p.lat) - (q.lat - p.lat) * (r.lng - p.lng));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
const crossCount = (segs: Seg[], s: Seg) => segs.reduce((n, x) => n + (crosses(x, s) ? 1 : 0), 0);

/**
 * The best day the way a technician sees it: least driving, no doubling back across his own
 * path, nobody late. A route that crosses itself costs `crossCost` minutes per crossing.
 * With `changeCost` set, a customer may also move to the company window the technician really
 * arrives in, at that many minutes per customer (someone has to call them). Returns only the
 * windows that change. Exact search with a node budget; fine for a normal day (up to ~9 stops).
 */
export function bestPlan(base: LatLng, dayStart: number, stops: PlanStop[], windows: [number, number][], driveMin: DriveFn = estDrive, opts: { changeCost?: number; crossCost?: number } = {}): BetterPlan {
  const n = stops.length;
  const LATE = 8, IDLE = 0.15, CROSS = opts.crossCost ?? 8;
  const allowMove = opts.changeCost != null && windows.length > 0;
  const CH = opts.changeCost ?? 0;
  const wins = [...windows].sort((a, b) => a[0] - b[0]);
  const score = (ids: string[]): BetterPlan => {
    const list = ids.map((id) => stops.find((s) => s.id === id)!);
    const c = checkOrder(base, dayStart, list, driveMin);
    const pts = [base, ...list.map((s) => s.pt), base];
    const segs: Seg[] = []; let crossings = 0;
    for (let k = 1; k < pts.length; k++) { const sg: Seg = [pts[k - 1], pts[k]]; crossings += crossCount(segs.slice(0, -1), sg); segs.push(sg); }
    const wait = c.stops.reduce((w, s) => w + s.wait, 0);
    return { order: ids, windows: {}, drive: c.drive, lateMin: c.lateMin, changes: 0, crossings, cost: c.drive + LATE * c.lateMin + IDLE * wait + CROSS * crossings };
  };
  const current = score(stops.map((s) => s.id));
  let best = current;
  const byWin = score(bestOrder(base, dayStart, stops, driveMin));
  if (byWin.cost < best.cost) best = byWin;
  if (n < 2) return best;
  const used = new Array(n).fill(false);
  const order: string[] = [];
  const segs: Seg[] = [];
  const moved: Record<string, [number, number]> = {};
  let nodes = 0;
  const go = (t: number, at: LatLng, drive: number, late: number, changes: number, crossings: number, cost: number) => {
    if (++nodes > 150000 || cost >= best.cost - 0.01) return;
    if (order.length === n) {
      const back = driveMin(at, base);
      const x = crossCount(segs.slice(0, -1), [at, base]);
      const c = cost + back + CROSS * x;
      if (c < best.cost - 0.01) best = { order: [...order], windows: { ...moved }, drive: drive + back, lateMin: late, changes, crossings: crossings + x, cost: c };
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const s = stops[i];
      const d = driveMin(at, s.pt);
      const ready = t + d;
      const sg: Seg = [at, s.pt];
      const x = crossCount(segs.slice(0, -1), sg);
      used[i] = true; order.push(s.id); segs.push(sg);
      const a = Math.max(ready, s.window[0]);
      const l = Math.max(0, a - s.window[1]);
      go(a + s.dur, s.pt, drive + d, late + l, changes, crossings + x, cost + d + LATE * l + IDLE * (a - ready) + CROSS * x);
      if (allowMove) {
        const w = wins.find((v) => ready >= v[0] && ready < v[1]) ?? (ready < wins[0][0] ? wins[0] : null);
        if (w && (w[0] !== s.window[0] || w[1] !== s.window[1])) {
          const a2 = Math.max(ready, w[0]);
          moved[s.id] = [w[0], w[1]];
          go(a2 + s.dur, s.pt, drive + d, late, changes + 1, crossings + x, cost + d + CH + IDLE * (a2 - ready) + CROSS * x);
          delete moved[s.id];
        }
      }
      used[i] = false; order.pop(); segs.pop();
    }
  };
  go(dayStart, base, 0, 0, 0, 0, 0);
  return best;
}
