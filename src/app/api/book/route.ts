import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { findOptions } from "@/lib/engine";
import { fmtDay, fmtWindow } from "@/lib/time";
import type { Place } from "@/lib/types";
import { parseAvail } from "@/lib/avail";
import { noteCustomerUpdate, saveDayPlan } from "@/lib/workspace";

type Body = {
  opId?: string;
  techId?: string; day?: string; windowStart?: number; duration?: number;
  place?: Place; jobType?: string; rescheduleJobId?: string; avail?: [number, number] | null;
  customer?: { name?: string; phone?: string; email?: string; address?: string; notes?: string };
};

// Double-click / retry protection: the same operation id returns the same result.
const done = new Map<string, { at: number; body: unknown }>();

export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<Body>(req);
  const opId = clean(b.opId, 64);
  const prior = opId ? done.get(`${ws.id}|${opId}`) : undefined;
  if (prior && Date.now() - prior.at < 600000) return json(prior.body);

  const place = b.place;
  if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) throw new HttpError(400, "Search for the customer's address again.");
  const isMove = !!b.rescheduleJobId;
  const name = clean(b.customer?.name, 80);
  const phone = clean(b.customer?.phone, 40);
  if (!isMove && !name) throw new HttpError(400, "Add the customer's name.");
  if (!isMove && phone.replace(/\D/g, "").length < 7) throw new HttpError(400, "Add a phone number so the technician can call ahead.");

  // Re-check against fresh data: someone else may have booked this slot a moment ago.
  const snap = await snapshot(ws, { fresh: true });
  const duration = Math.min(600, Math.max(15, Math.round(Number(b.duration) || snap.prefs.duration)));
  const tech = snap.techs.find((t) => t.id === b.techId);
  if (!tech) throw new HttpError(404, "That technician isn't available anymore.");
  const moving = isMove ? snap.jobs.find((j) => j.id === b.rescheduleJobId) : undefined;
  if (isMove && !moving) throw new HttpError(404, "We couldn't find that appointment anymore.");

  const base = { techs: snap.techs, jobs: snap.jobs, place, durationMin: duration, today: snap.today, nowMin: snap.nowMin, prefs: snap.prefs, excludeJobId: moving?.id, avail: parseAvail(b.avail), locked: snap.locked };
  const opt = findOptions({ ...base, onlyTechId: tech.id, onlyDay: b.day, limit: 50 }).find((o) => o.windowStart === Number(b.windowStart));
  if (!opt) throw new HttpError(409, "That time was just taken. Here are the best times now.", { options: findOptions({ ...base, limit: 6 }) });

  const start = opt.windowStart, end = opt.windowStart + duration;
  const window: [number, number] = [opt.windowStart, opt.windowEnd];
  let jobId: string, warnings: string[];

  if (moving) {
    const prev = snap.techs.find((t) => t.id === moving.techId);
    jobId = moving.id;
    ({ warnings } = await snap.adapter.moveJob(moving.id, { techExtId: tech.extId, techName: tech.name, prevTechExtId: prev?.extId ?? null, prevTechName: prev?.name, day: opt.day, start, end, window }));
    const was = moving.window ?? [moving.start, moving.end];
    await noteCustomerUpdate(ws.id, { jobId: moving.id, customer: moving.customer, phone: moving.phone, techName: tech.name, old: { day: moving.day, start: was[0], end: was[1] }, now: { day: opt.day, start: window[0], end: window[1] } });
  } else {
    ({ id: jobId, warnings } = await snap.adapter.createJob({
      techExtId: tech.extId, techName: tech.name, day: opt.day, start, end, window,
      place: { lat: +place.lat.toFixed(5), lng: +place.lng.toFixed(5), label: clean(place.label, 120), zip: place.zip, precision: place.precision },
      customer: name, phone, email: clean(b.customer?.email, 120) || undefined, address: clean(b.customer?.address, 200) || place.label,
      jobType: clean(b.jobType, 60) || undefined, notes: clean(b.customer?.notes, 1000) || undefined, match: opt.match,
    }));
  }

  // A day the office arranged by hand keeps its order, with the new stop where it was offered.
  const key = `${tech.id}|${opt.day}`;
  if (snap.locked.has(key)) await saveDayPlan(ws.id, tech.id, opt.day, opt.route.filter((s) => s.kind !== "base").map((s) => (s.kind === "new" ? jobId : s.id!)));
  if (moving?.techId) {
    const prevKey = `${moving.techId}|${moving.day}`;
    const prev = snap.locked.get(prevKey);
    if (prev && prevKey !== key) await saveDayPlan(ws.id, moving.techId, moving.day, prev.filter((id) => id !== moving.id));
  }

  const result = {
    ok: true, jobId, warnings, crm: snap.adapter.label,
    summary: `${tech.name.split(" ")[0]}, ${fmtDay(opt.day, true)}, ${fmtWindow(opt.windowStart, opt.windowEnd)}`,
    option: opt, reordered: opt.changes.length,
  };
  if (opId) { done.set(`${ws.id}|${opId}`, { at: Date.now(), body: result }); if (done.size > 500) done.delete(done.keys().next().value!); }
  return json(result);
});
