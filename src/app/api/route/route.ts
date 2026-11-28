import { HttpError, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { checkOrder, type PlanStop } from "@/lib/dayplan";
import { companyWindows, promisedWindow, replanDay } from "@/lib/engine";
import { addDays } from "@/lib/time";
import { noteCustomerUpdate, saveDayPlan } from "@/lib/workspace";

const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

async function load(techId: string, day: string, fresh = false) {
  const ws = await requireWorkspace();
  const snap = await snapshot(ws, { from: addDays(day, -1), to: addDays(day, 1), fresh });
  const tech = snap.techs.find((t) => t.id === techId) ?? snap.techs.find((t) => t.active) ?? snap.techs[0];
  if (!tech) throw new HttpError(409, "Add your technicians first (Settings).");
  const wins = companyWindows(snap.prefs);
  const jobs = snap.jobs
    .filter((j) => j.techId === tech.id && j.day === day && j.place && j.status !== "canceled")
    .map((j) => ({ ...j, window: j.window ?? promisedWindow(j, wins) }));
  return { ws, snap, tech, wins, jobs };
}

/** One technician's day, in the order it is planned now. */
export const GET = handle(async (req: Request) => {
  const u = new URL(req.url).searchParams;
  const day = u.get("day");
  if (!isDay(day)) throw new HttpError(400, "Pick a day.");
  const { snap, tech, wins, jobs } = await load(u.get("tech") ?? "", day);
  const key = `${tech.id}|${day}`;
  const locked = snap.locked.get(key);
  const plan = tech.base ? replanDay(tech, jobs, wins, locked) : null;
  const order = plan ? plan.route.filter((s) => s.kind === "job").map((s) => s.id!) : jobs.map((j) => j.id);
  for (const j of jobs) if (!order.includes(j.id)) order.push(j.id);
  return json({
    day, today: snap.today, dayStart: snap.prefs.dayStart, dayEnd: snap.prefs.dayEnd, windows: wins, locked: !!locked,
    tech: { id: tech.id, name: tech.name, color: tech.color, base: tech.base },
    techs: snap.techs.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, color: t.color })),
    jobs: order.map((id) => jobs.find((j) => j.id === id)!).map((j) => ({
      id: j.id, customer: j.customer, label: j.place!.label, lat: j.place!.lat, lng: j.place!.lng,
      window: j.window, dur: Math.max(15, j.end - j.start), start: j.start, phone: j.phone ?? null, type: j.type, status: j.status ?? "scheduled",
    })),
  });
});

/**
 * Save a day: the office's order (locked, so new bookings slot in without reshuffling it)
 * or Smart Dispatch's suggestion (unlocked). Arrival times and changed windows go to the CRM.
 */
export const POST = handle(async (req: Request) => {
  const b = await readJson<{ techId?: string; day?: string; order?: string[]; windows?: Record<string, [number, number]>; lock?: boolean }>(req);
  if (!isDay(b.day) || !b.techId || !Array.isArray(b.order)) throw new HttpError(400, "Something is missing. Please reload the page.");
  const { ws, snap, tech, jobs } = await load(b.techId, b.day, true);
  if (tech.id !== b.techId) throw new HttpError(404, "That technician isn't available anymore.");
  if (!tech.base) throw new HttpError(409, `Set where ${tech.name.split(" ")[0]} starts the day first (Settings).`);
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const order = b.order.filter((id) => byId.has(id));
  for (const j of jobs) if (!order.includes(j.id)) order.push(j.id);

  const windowOf = (id: string): [number, number] => {
    const w = b.windows?.[id];
    if (Array.isArray(w) && w.length === 2 && Number.isFinite(w[0]) && Number.isFinite(w[1]) && w[1] > w[0] && w[0] >= 0 && w[1] <= 1440) return [Math.round(w[0]), Math.round(w[1])];
    return byId.get(id)!.window!;
  };
  const stops: PlanStop[] = order.map((id) => { const j = byId.get(id)!; return { id, pt: j.place!, window: windowOf(id), dur: Math.max(15, j.end - j.start) }; });
  const check = checkOrder(tech.base, snap.prefs.dayStart, stops);

  let changed = 0;
  const warnings: string[] = [];
  for (let i = 0; i < stops.length; i++) {
    const j = byId.get(stops[i].id)!;
    const start = Math.round(check.stops[i].arrive / 5) * 5;
    const w = stops[i].window;
    const winChanged = !j.window || j.window[0] !== w[0] || j.window[1] !== w[1];
    if (Math.abs(start - j.start) < 5 && !winChanged) continue;
    const r = await snap.adapter.moveJob(j.id, { techExtId: tech.extId, techName: tech.name, prevTechExtId: tech.extId, prevTechName: tech.name, day: b.day, start, end: start + (j.end - j.start), window: w });
    warnings.push(...r.warnings);
    if (winChanged && j.window) await noteCustomerUpdate(ws.id, { jobId: j.id, customer: j.customer, phone: j.phone, techName: tech.name, old: { day: b.day, start: j.window[0], end: j.window[1] }, now: { day: b.day, start: w[0], end: w[1] } });
    changed++;
  }
  await saveDayPlan(ws.id, tech.id, b.day, b.lock === false ? null : order);
  return json({ ok: true, changed, warnings, late: check.lateCount });
});
