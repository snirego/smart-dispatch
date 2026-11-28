import { driveMin, miles } from "./geo";
import { addDays, daysBetween, fmtWindow, weekday } from "./time";
import { bestLoop } from "./dayplan";
import { companyWindows, type Win } from "./windows";
import { DEFAULT_PREFS, type Job, type LatLng, type Place, type Prefs, type SlotOption, type Stop, type Tech } from "./types";

/** A stop the tech must visit, with the arrival window the customer was promised. */
type Visit = {
  id: string;
  label: string;
  customer?: string;
  pt: LatLng;
  ws: number;
  we: number;
  dur: number;
  isNew?: boolean;
  /** The window the customer was promised (shown to the office). */
  pw?: [number, number];
  /** Currently planned arrival (for existing jobs). */
  planned?: number;
  /** Arrival under today's plan (may be later than planned if the CRM day already runs late). */
  cur?: number;
};

type Plan = { order: Visit[]; arrive: number[]; drive: number; late: number; cost: number };

/**
 * Existing customers may be reached a few minutes after their window ends when that is the
 * only way to fit a new job well. It costs score and the office is told who would be late.
 */
const GRACE = 10;
const LATE_COST = 4; // one minute late is "worth" four minutes of driving
const lateOf = (v: Visit, a: number) => (v.isNew || !v.pw ? 0 : Math.max(0, a - v.pw[1]));

/** Minutes the technician sits waiting between jobs (not before the first one: they just leave later). */
/**
 * Dead time: waiting between jobs that is too short to fit another call into. A long gap is
 * not wasted (the office can still book someone there), so it only counts a little.
 */
function idleOf(base: LatLng, plan: Plan, fillable = 120): number {
  let idle = 0;
  for (let i = 1; i < plan.order.length; i++) {
    const prev = plan.order[i - 1];
    const ready = plan.arrive[i - 1] + prev.dur + driveMin(prev.pt, plan.order[i].pt);
    const gap = Math.max(0, plan.arrive[i] - ready);
    idle += gap >= fillable ? 15 : gap;
  }
  return idle;
}

export const WINDOW_LEN = 120;
export { companyWindows, type Win };
const SEARCH_BUDGET = 25000;

/**
 * The window a customer was promised for an existing job. Smart Dispatch bookings
 * store it; for CRM jobs we assume the standard 2-hour block that contains the start time.
 */
export function promisedWindow(job: Job, windows: Win[]): [number, number] {
  if (job.window) return job.window;
  const w = windows.find(([a, b]) => job.start >= a && job.start < b);
  return w ? [w[0], w[1]] : [job.start, job.start + WINDOW_LEN];
}

function toVisit(job: Job, windows: Win[]): Visit | null {
  if (!job.place) return null;
  const [ws, we] = promisedWindow(job, windows);
  return { id: job.id, label: job.place.label, customer: job.customer, pt: job.place, ws, we: we + GRACE, pw: [ws, we], dur: Math.max(15, job.end - job.start), planned: job.start };
}

/** Simulate a fixed visiting order. Returns null if any arrival misses its window. */
function simulate(base: LatLng, order: Visit[], dayStart: number, dayEnd: number): Plan | null {
  let t = dayStart, at: LatLng = base, drive = 0, late = 0;
  const arrive: number[] = [];
  for (const v of order) {
    const d = driveMin(at, v.pt);
    drive += d;
    const a = Math.max(v.planned ?? v.ws, t + d);
    if (a > v.we) return null;
    late += lateOf(v, a);
    arrive.push(a);
    t = a + v.dur;
    at = v.pt;
  }
  if (order.some((v) => v.isNew) && t > dayEnd + 30) return null;
  drive += driveMin(at, base);
  return { order, arrive, drive, late, cost: drive + LATE_COST * late };
}

/**
 * Best visiting order for a day under arrival windows (branch and bound).
 * Windows usually force a near time-ordered sequence, so the search stays small;
 * a node budget keeps the worst case bounded and falls back to `seed`.
 */
function bestOrder(base: LatLng, visits: Visit[], dayStart: number, dayEnd: number, seed: Plan | null): Plan | null {
  let best = seed;
  let nodes = 0;
  const n = visits.length;
  const used = new Array(n).fill(false);
  const order: Visit[] = [];
  const arr: number[] = [];
  const sorted = [...visits].sort((a, b) => a.ws - b.ws || a.we - b.we);

  const go = (t: number, at: LatLng, drive: number, late: number) => {
    if (++nodes > SEARCH_BUDGET) return;
    if (best && drive + LATE_COST * late >= best.cost) return;
    if (order.length === n) {
      const total = drive + driveMin(at, base);
      const cost = total + LATE_COST * late;
      if ((t <= dayEnd + 30 || !order.some((v) => v.isNew)) && (!best || cost < best.cost - 0.01)) best = { order: [...order], arrive: [...arr], drive: total, late, cost };
      return;
    }
    // Prune: some remaining visit already can't be reached in time.
    for (let i = 0; i < n; i++) if (!used[i] && t > sorted[i].we) return;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const v = sorted[i];
      const d = driveMin(at, v.pt);
      // Existing customers never move earlier than planned; the new one takes the window start.
      const a = Math.max(v.planned ?? v.ws, t + d);
      if (a > v.we) continue;
      used[i] = true; order.push(v); arr.push(a);
      go(a + v.dur, v.pt, drive + d, late + lateOf(v, a));
      used[i] = false; order.pop(); arr.pop();
    }
  };
  go(dayStart, base, 0, 0);
  return best;
}

/**
 * Today's plan exactly as scheduled. If the CRM data already runs late somewhere
 * (overlapping jobs), we widen that job's window to what is already happening so the
 * day stays plannable, and never make it any later.
 */
function currentPlan(base: LatLng, visits: Visit[], dayStart: number, dayEnd: number, keepOrder = false): Plan {
  const order = keepOrder ? [...visits] : [...visits].sort((a, b) => (a.planned ?? a.ws) - (b.planned ?? b.ws));
  let t = dayStart, at: LatLng = base, drive = 0, late = 0;
  const arrive: number[] = [];
  for (const v of order) {
    const d = driveMin(at, v.pt);
    drive += d;
    const a = Math.max(v.planned ?? v.ws, t + d);
    if (a > v.we) v.we = a;
    late += lateOf(v, a);
    v.cur = a;
    arrive.push(a);
    t = a + v.dur;
    at = v.pt;
  }
  if (order.length) drive += driveMin(at, base);
  return { order, arrive, drive, late, cost: drive + LATE_COST * late };
}

function stops(tech: Tech, plan: Plan): Stop[] {
  const b = tech.base!;
  const out: Stop[] = [{ kind: "base", label: b.label, lat: b.lat, lng: b.lng, leave: tech.dayStart }];
  plan.order.forEach((v, i) => out.push({ kind: v.isNew ? "new" : "job", id: v.id, label: v.label, customer: v.customer, lat: v.pt.lat, lng: v.pt.lng, arrive: Math.round(plan.arrive[i]), leave: Math.round(plan.arrive[i] + v.dur), window: v.pw }));
  const last = plan.order.length - 1;
  const back = last >= 0 ? plan.arrive[last] + plan.order[last].dur + driveMin(plan.order[last].pt, b) : undefined;
  out.push({ kind: "base", label: b.label, lat: b.lat, lng: b.lng, arrive: back != null ? Math.round(back) : undefined });
  return out;
}

export type TimeChange = { jobId: string; customer: string; label: string; from: number; to: number };

export type Option = SlotOption & { changes: TimeChange[]; warnings: string[] };

export type FindInput = {
  techs: Tech[];
  jobs: Job[];
  place: Place;
  durationMin: number;
  today: string;
  nowMin: number;
  horizonDays?: number;
  excludeJobId?: string;
  onlyTechId?: string;
  onlyDay?: string;
  limit?: number;
  prefs?: Prefs;
  /** Customer is only home between these times (minutes from midnight). */
  avail?: Win | null;
  /** Days the office arranged by hand ("techId|day"): add the new stop without reordering the others. */
  locked?: Map<string, string[]>;
};

/**
 * Windows to try for a new booking. With customer availability (e.g. "not before 12, gone by 3"),
 * each window is cut down to the part the customer is home, and the job must be finished by then.
 * Returns [promised start, promised end, latest arrival].
 */
export function windowsFor(windows: Win[], durationMin: number, avail?: Win | null): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const [ws, we] of windows) {
    if (!avail) { out.push([ws, we, we]); continue; }
    const s = Math.max(ws, avail[0]), e = Math.min(we, avail[1]);
    const latest = Math.min(e, avail[1] - durationMin);
    if (e > s && latest >= s) out.push([s, e, latest]);
  }
  return out;
}

const KM = 1.609344;
const WEIGHTS = {
  balanced: { drive: 0.55, day: 1.6 },
  soonest: { drive: 0.35, day: 4 },
  "least-driving": { drive: 0.8, day: 0.6 },
} as const;

/**
 * Soft preferences: each one only lowers the score, in proportion to how far over the
 * preference an option goes. Returns the penalty and plain-English notes for the office.
 */
function softPenalty(p: Prefs, tech: Tech, plan: Plan, place: Place, jobsAfter: number, beforeDrive: number, techName: string) {
  let pen = 0;
  const notes: string[] = [];
  const unit = p.distUnit;
  const dist = (mi: number) => (unit === "km" ? mi * KM : mi);
  const k = plan.order.findIndex((v) => v.isNew);
  // 1) Drive between appointments (only job-to-job legs next to the new stop).
  const legs = [plan.order[k - 1], plan.order[k + 1]].filter((v): v is Visit => !!v && !v.isNew).map((v) => ({ min: driveMin(v.pt, place), mi: miles(v.pt, place) }));
  if (legs.length && p.legLimit > 0) {
    const worst = legs.reduce((a, b) => (b.min > a.min ? b : a));
    const val = p.legUnit === "min" ? worst.min : p.legUnit === "km" ? worst.mi * KM : worst.mi;
    if (val > p.legLimit) {
      const over = (val - p.legLimit) / p.legLimit;
      pen += Math.min(35, 40 * over);
      notes.push(`${Math.round(val)} ${p.legUnit} from the next job (you prefer up to ${p.legLimit})`);
    }
  }
  // 2) Jobs per day.
  if (p.jobsPerDay > 0 && jobsAfter > p.jobsPerDay) {
    pen += 10 * (jobsAfter - p.jobsPerDay);
    notes.push(`${techName}'s ${ordinal(jobsAfter)} job that day (you prefer up to ${p.jobsPerDay})`);
  }
  // 3) Driving per day: only the part this booking pushes over the preference counts.
  if (p.dayDriveLimit > 0 && plan.drive > p.dayDriveLimit) {
    const over = plan.drive - Math.max(p.dayDriveLimit, beforeDrive);
    if (over > 0) {
      pen += Math.min(35, 0.4 * over);
      notes.push(`${Math.round(plan.drive / 6) / 10}h of driving that day (you prefer up to ${Math.round(p.dayDriveLimit / 6) / 10}h)`);
    }
  }
  // 4) Distance from where the technician starts.
  if (p.radius > 0 && tech.base) {
    const d = dist(miles(tech.base, place));
    if (d > p.radius) {
      pen += Math.min(30, 30 * ((d - p.radius) / p.radius));
      notes.push(`${Math.round(d)} ${unit} from ${techName}'s start point (you prefer up to ${p.radius})`);
    }
  }
  return { pen, notes };
}

function ordinal(n: number) { return n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`; }

export function findOptions(input: FindInput): Option[] {
  const { techs, place, durationMin, today, nowMin } = input;
  const prefs = input.prefs ?? DEFAULT_PREFS;
  const horizon = input.horizonDays ?? prefs.horizonDays;
  const W = WEIGHTS[prefs.priority] ?? WEIGHTS.balanced;
  const hardCap = Math.max(10, prefs.jobsPerDay * 2);
  const jobs = input.jobs.filter((j) => j.id !== input.excludeJobId);
  const byTechDay = new Map<string, Job[]>();
  for (const j of jobs) {
    if (!j.techId) continue;
    const k = `${j.techId}|${j.day}`;
    (byTechDay.get(k) ?? byTechDay.set(k, []).get(k)!).push(j);
  }

  const wins = companyWindows(prefs);
  const all: Option[] = [];
  for (const tech of techs) {
    if (!tech.active || !tech.base) continue;
    if (input.onlyTechId && tech.id !== input.onlyTechId) continue;
    for (let i = 0; i < horizon; i++) {
      const day = addDays(today, i);
      if (input.onlyDay && day !== input.onlyDay) continue;
      if (!tech.workDays.includes(weekday(day))) continue;
      const dayJobs = byTechDay.get(`${tech.id}|${day}`) ?? [];
      if (dayJobs.length >= hardCap) continue;
      const visits = dayJobs.map((j) => toVisit(j, wins)).filter((v): v is Visit => !!v);
      const lockedOrder = input.locked?.get(`${tech.id}|${day}`);
      if (lockedOrder) visits.sort((x, y) => (lockedOrder.indexOf(x.id) + 1 || 999) - (lockedOrder.indexOf(y.id) + 1 || 999));
      const before = currentPlan(tech.base, visits, tech.dayStart, tech.dayEnd, !!lockedOrder);
      const idleBefore = idleOf(tech.base, before, durationMin + 60);

      let loopWin: [number, number] | null = null;
      if (visits.length >= 2 && visits.length <= 9) {
        const loop = bestLoop(tech.base, tech.dayStart, [...visits.map((v) => ({ id: v.id, pt: v.pt, window: v.pw ?? [v.ws, v.we], dur: v.dur })), { id: "new", pt: place, window: [0, 1440] as [number, number], dur: durationMin }], wins);
        loopWin = loop.windows["new"] ?? null;
      }
      for (const [ws, we, latest] of windowsFor(wins, durationMin, input.avail)) {
        if (day === today && ws < nowMin + 60) continue;
        const nv: Visit = { id: "new", label: place.label, pt: place, ws, we: latest, pw: [ws, we], dur: durationMin, isNew: true };
        // 1) Keep today's order and slot the new stop into the best gap.
        let seed: Plan | null = null;
        const ordered = before.order;
        for (let p = 0; p <= ordered.length; p++) {
          const trial = simulate(tech.base, [...ordered.slice(0, p), nv, ...ordered.slice(p)], tech.dayStart, tech.dayEnd);
          if (trial && (!seed || trial.cost < seed.cost)) seed = trial;
        }
        // 2) Re-plan the whole day: reorder stops if that drives less, keeping every
        //    customer inside the arrival window they were promised.
        const plan = input.locked?.has(`${tech.id}|${day}`) ? seed : bestOrder(tech.base, [...visits, nv], tech.dayStart, tech.dayEnd, seed);
        if (!plan) continue;

        const k = plan.order.findIndex((v) => v.isNew);
        const arrive = Math.round(plan.arrive[k]);
        const added = Math.max(0, plan.drive - before.drive);
        const changes: TimeChange[] = [];
        plan.order.forEach((v, idx) => {
          if (v.isNew || v.planned == null) return;
          const to = Math.round(plan.arrive[idx] / 5) * 5;
          const from = v.cur ?? v.planned;
          if (Math.abs(to - from) >= 15) changes.push({ jobId: v.id, customer: v.customer ?? "", label: v.label, from: Math.round(from), to });
        });
        const daysOut = daysBetween(today, day);
        // Time the technician would sit and wait between jobs because of this booking.
        // Arriving late in the window is fine; leaving a technician idle for hours is not.
        const idle = Math.max(0, idleOf(tech.base, plan, durationMin + 60) - idleBefore);
        const soft = softPenalty(prefs, tech, plan, place, dayJobs.length + 1, before.drive, tech.name.split(" ")[0]);
        // Anyone this booking would make a little late for their promised window.
        const lateNotes: string[] = [];
        plan.order.forEach((v, idx) => {
          const was = v.cur != null ? lateOf(v, v.cur) : 0;
          const now = lateOf(v, plan.arrive[idx]);
          if (now - was >= 1) lateNotes.push(`${v.customer ?? "A customer"} would be about ${Math.round(now)} min after their ${fmtWindow(v.pw![0], v.pw![1])} window`);
        });
        const lateAdded = Math.max(0, plan.late - before.late);
        // If geography alone says this stop belongs earlier in the day, say why it can't go there.
        if (before.order.length) {
          const pts = [tech.base, ...before.order.map((v) => v.pt), tech.base];
          let geo = Infinity;
          for (let p = 1; p < pts.length; p++) geo = Math.min(geo, driveMin(pts[p - 1], place) + driveMin(place, pts[p]) - driveMin(pts[p - 1], pts[p]));
          const extra = added - Math.max(0, geo);
          if (extra >= 15) lateNotes.push(`Fitting it in earlier would save about ${Math.round(extra)} min of driving, but other customers would miss their windows`);
        }
        // While a day is still nearly empty, shape it like a loop: far customers in the middle
        // of the day, close ones near the start or end, so later calls fit in without zigzags.
        // With more stops, aim for the window this customer would have in the shortest loop
        // through the whole day, so the day stays a clean loop instead of a queue of zigzags.
        let shape = 0;
        if (dayJobs.length <= 1 && tech.dayEnd > tech.dayStart) {
          const far = Math.min(1, miles(tech.base, place) / Math.max(20, prefs.radius || 40));
          const f = ((ws + we) / 2 - tech.dayStart) / (tech.dayEnd - tech.dayStart);
          shape = 6 * Math.abs(Math.abs(f - 0.5) - 0.5 * (1 - far));
        } else if (loopWin) {
          const gap = Math.max(0, loopWin[0] - we, ws - loopWin[1]);
          shape = Math.min(10, gap / 20);
        }
        // Coming home after the end of the working day costs a little per minute.
        const lastI = plan.order.length - 1;
        const back = lastI >= 0 ? plan.arrive[lastI] + plan.order[lastI].dur + driveMin(plan.order[lastI].pt, tech.base) : tech.dayStart;
        const overtime = Math.max(0, back - tech.dayEnd);
        let match = 100 - overtime * 0.3 - shape - added * W.drive - daysOut * W.day - Math.min(25, idle * 0.1) - changes.length * 1.5 - soft.pen - lateAdded * 1.5;
        match = Math.round(Math.max(3, Math.min(99, match)));

        all.push({
          techId: tech.id, techName: tech.name, techColor: tech.color, day, windowStart: ws, windowEnd: we, arrive,
          match, addedDriveMin: Math.round(added), dayDriveMin: Math.round(plan.drive), jobsThatDay: dayJobs.length,
          reason: reasonFor(tech, plan, place, added, dayJobs.length),
          route: stops(tech, plan), changes, warnings: [...lateNotes, ...soft.notes],
        });
      }
    }
  }

  all.sort((a, b) => b.match - a.match || a.day.localeCompare(b.day) || a.windowStart - b.windowStart);
  // Don't pad the list with poor fits: keep options within 35 points of the best one.
  const floor = all.length ? Math.max(5, all[0].match - 35) : 0;
  for (let i = all.length - 1; i > 0; i--) if (all[i].match < floor) all.splice(i, 1);
  const limit = input.limit ?? 6;
  const out: Option[] = [];
  const seen = new Set<string>();
  for (const o of all) {
    // Offer variety: at most three windows for the same technician on the same day.
    const key = `${o.techId}|${o.day}`;
    const n = out.filter((x) => `${x.techId}|${x.day}` === key).length;
    if (n >= 3 || seen.has(`${key}|${o.windowStart}`)) continue;
    seen.add(`${key}|${o.windowStart}`);
    out.push(o);
    if (out.length >= limit) break;
  }
  return out;
}

function firstName(n: string) { return n.split(" ")[0]; }

function reasonFor(tech: Tech, plan: Plan, place: Place, added: number, jobsThatDay: number): string {
  const name = firstName(tech.name);
  const k = plan.order.findIndex((v) => v.isNew);
  const neighbors = [plan.order[k - 1], plan.order[k + 1]].filter((v): v is Visit => !!v && !v.isNew);
  const near = neighbors.sort((a, b) => miles(a.pt, place) - miles(b.pt, place))[0];
  const addTxt = added < 1 ? "adds almost no driving" : `adds ${Math.round(added)} min of driving`;
  if (neighbors.length === 2 && near && miles(near.pt, place) > 12) {
    const [a, b] = [plan.order[k - 1], plan.order[k + 1]].map((v) => v.label.split(",")[0]);
    return a === b ? `On ${name}'s way back from ${a} that day. This ${addTxt}.` : `On ${name}'s way from ${a} to ${b} that day. This ${addTxt}.`;
  }
  if (near) {
    const d = miles(near.pt, place);
    const town = near.label.split(",")[0];
    return `${name} is already in ${town}${d < 1 ? "" : ` (${d.toFixed(d < 10 ? 1 : 0)} mi away)`} that day. This ${addTxt}.`;
  }
  if (!jobsThatDay) {
    const d = miles(tech.base!, place);
    return `${name}'s day is open. ${Math.round(driveMin(tech.base!, place))} min from where ${name} starts (${d.toFixed(0)} mi).`;
  }
  return `Fits between ${name}'s other jobs. This ${addTxt}.`;
}

/** Re-plan one technician's day without adding anything (used after a cancel or move). */
export function replanDay(tech: Tech, jobs: Job[], windows: Win[] = [], locked?: string[]): { before: number; after: number; changes: TimeChange[]; route: Stop[] } | null {
  if (!tech.base) return null;
  const visits = jobs.map((j) => toVisit(j, windows)).filter((v): v is Visit => !!v);
  if (locked) visits.sort((x, y) => (locked.indexOf(x.id) + 1 || 999) - (locked.indexOf(y.id) + 1 || 999));
  const before = currentPlan(tech.base, visits, tech.dayStart, tech.dayEnd, !!locked);
  let plan = locked ? before : bestOrder(tech.base, visits, tech.dayStart, tech.dayEnd, before) ?? before;
  // Re-planning on its own never makes anyone later for their window than they already are.
  if (plan.late > before.late + 0.5) plan = before;
  const changes: TimeChange[] = [];
  plan.order.forEach((v, idx) => {
    const to = Math.round(plan.arrive[idx] / 5) * 5;
    const from = v.cur ?? v.planned;
    if (from != null && Math.abs(to - from) >= 15) changes.push({ jobId: v.id, customer: v.customer ?? "", label: v.label, from: Math.round(from), to });
  });
  return { before: Math.round(before.drive), after: Math.round(plan.drive), changes, route: stops(tech, plan) };
}

export function dayRoute(tech: Tech, jobs: Job[], windows: Win[] = []): { drive: number; route: Stop[] } | null {
  if (!tech.base) return null;
  const visits = jobs.map((j) => toVisit(j, windows)).filter((v): v is Visit => !!v);
  const p = currentPlan(tech.base, visits, tech.dayStart, tech.dayEnd);
  return { drive: Math.round(p.drive), route: stops(tech, p) };
}
