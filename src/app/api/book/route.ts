import { randomUUID } from "node:crypto";
import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { findOptions } from "@/lib/engine";
import { saveWorkspace } from "@/lib/session";
import { fmtDay, fmtWindow } from "@/lib/time";
import type { Job, Place } from "@/lib/types";
import * as wz from "@/lib/workiz";

type Body = {
  opId?: string;
  techId?: string; day?: string; windowStart?: number; duration?: number;
  place?: Place; jobType?: string; rescheduleJobId?: string;
  customer?: { name?: string; phone?: string; email?: string; address?: string; notes?: string };
};

// Double-click / retry protection: the same operation id returns the same result.
const done = new Map<string, { at: number; body: unknown }>();

export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<Body>(req);
  const opId = clean(b.opId, 64);
  const prior = opId ? done.get(opId) : undefined;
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

  const same = findOptions({ techs: snap.techs, jobs: snap.jobs, place, durationMin: duration, today: snap.today, nowMin: snap.nowMin, prefs: snap.prefs, excludeJobId: moving?.id, onlyTechId: tech.id, onlyDay: b.day, limit: 50 });
  const opt = same.find((o) => o.windowStart === Number(b.windowStart));
  if (!opt) {
    const fresh = findOptions({ techs: snap.techs, jobs: snap.jobs, place, durationMin: duration, today: snap.today, nowMin: snap.nowMin, prefs: snap.prefs, excludeJobId: moving?.id, limit: 6 });
    throw new HttpError(409, "That time was just taken. Here are the best times now.", { options: fresh });
  }

  const start = opt.windowStart, end = opt.windowStart + duration;
  const window: [number, number] = [opt.windowStart, opt.windowEnd];
  const warnings: string[] = [];
  let jobId: string;

  if (ws.mode === "demo") {
    if (moving) {
      jobId = moving.id;
      ws.demoEdits = { ...ws.demoEdits, [moving.id]: { techId: tech.id, day: opt.day, start, end, window } };
    } else {
      jobId = `sd-${randomUUID().slice(0, 8)}`;
      const job: Job = { id: jobId, techId: tech.id, day: opt.day, start, end, window, place: { lat: +place.lat.toFixed(5), lng: +place.lng.toFixed(5), label: clean(place.label, 60), precision: place.precision }, customer: name, type: clean(b.jobType, 30) || "Job", source: "smart-dispatch" };
      ws.demoBookings = [...(ws.demoBookings ?? []), job];
    }
    await saveWorkspace(ws);
  } else {
    const creds = ws.workiz!;
    const wzTech = snap.wzTechs!.find((t) => t.id === tech.id)!;
    if (moving) {
      jobId = moving.id;
      await wz.updateJobTime(creds, jobId, opt.day, start, end);
      if (moving.techId !== tech.id) {
        await wz.assignTech(creds, jobId, wzTech).catch(() => warnings.push(`Please assign ${tech.name} to this job in Workiz.`));
        const old = snap.wzTechs!.find((t) => t.id === moving.techId);
        if (old) await wz.unassignTech(creds, jobId, old).catch(() => warnings.push(`Please remove ${old.name} from this job in Workiz.`));
      }
    } else {
      const [first, ...rest] = name.split(/\s+/);
      const addr = clean(b.customer?.address, 200) || place.label;
      const m = addr.match(/^(.*?),\s*([^,]+),\s*([A-Za-z]{2})\s*(\d{5})?/);
      jobId = await wz.createJob(creds, {
        firstName: first, lastName: rest.join(" ") || "-", phone, email: clean(b.customer?.email, 120) || undefined,
        address: m ? m[1] : addr, city: m ? m[2] : undefined, state: m ? m[3].toUpperCase() : undefined, zip: m?.[4] ?? place.zip,
        day: opt.day, start, end, jobType: clean(b.jobType, 60) || undefined,
        notes: [clean(b.customer?.notes, 1000), `Arrival window ${fmtWindow(opt.windowStart, opt.windowEnd)}. Booked by Smart Dispatch (${opt.match}% match).`].filter(Boolean).join("\n"),
      });
      await wz.assignTech(creds, jobId, wzTech).catch(() => warnings.push(`The job is in Workiz, but please assign ${tech.name} to it there.`));
    }
    wz.invalidateJobs(creds);
  }

  const result = {
    ok: true, jobId, warnings,
    summary: `${tech.name.split(" ")[0]}, ${fmtDay(opt.day, true)}, ${fmtWindow(opt.windowStart, opt.windowEnd)}`,
    option: opt,
    reordered: opt.changes.length,
  };
  if (opId) { done.set(opId, { at: Date.now(), body: result }); if (done.size > 500) done.delete(done.keys().next().value!); }
  return json(result);
});
