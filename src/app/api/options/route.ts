import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { findOptions } from "@/lib/engine";
import { geocode } from "@/lib/geo";
import { parseAvail } from "@/lib/avail";

export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const body = await readJson<{ query?: string; duration?: number; rescheduleJobId?: string; avail?: [number, number] | null }>(req);
  const avail = parseAvail(body.avail);
  const query = clean(body.query, 200);
  if (!query) throw new HttpError(400, "Type the customer's zip code or address.");
  const place = await geocode(query);
  if (!place) throw new HttpError(404, /^\d+$/.test(query) ? "We don't know that zip code. Check the 5 digits." : "We couldn't find that address. Try just the zip code.");

  const snap = await snapshot(ws);
  const duration = Math.min(600, Math.max(15, Math.round(Number(body.duration) || snap.prefs.duration)));
  const moving = body.rescheduleJobId ? snap.jobs.find((j) => j.id === body.rescheduleJobId) : undefined;
  if (body.rescheduleJobId && !moving) throw new HttpError(404, "We couldn't find that appointment anymore. It may have been changed in Workiz.");

  const ready = snap.techs.filter((t) => t.active && t.base);
  if (!ready.length) throw new HttpError(409, snap.techs.length ? "Set where your technicians start their day first (Settings)." : "Add your technicians first (Settings).", { needsSetup: true });

  const input = {
    techs: snap.techs, jobs: snap.jobs, place, durationMin: duration, today: snap.today, nowMin: snap.nowMin,
    prefs: snap.prefs, excludeJobId: moving?.id, limit: 6, locked: snap.locked,
  };
  let options = findOptions({ ...input, avail });
  // Nothing fits the customer's hours: show the closest times anyway so the office can ask.
  let outsideAvail: [number, number] | null = null;
  if (avail && !options.length) {
    options = findOptions(input).map((o) => ({ ...o, outside: true }));
    if (options.length) outsideAvail = avail;
  }
  const best = options[0];
  const sub = !best
    ? { suggested: true, reason: `No technician has room in the next ${snap.prefs.horizonDays} days.` }
    : best.match < snap.prefs.subBelow
      ? { suggested: true, reason: `The best technician fit is only ${best.match}%: ${best.warnings[0] ?? "it's far from everyone's routes"}.` }
      : { suggested: false, reason: best ? `Sent by the office. Best fit was ${best.match}%.` : "" };

  return json({ place, duration, avail: outsideAvail ? null : avail, outsideAvail, subBelow: snap.prefs.subBelow, options, sub, moving: moving ? { id: moving.id, customer: moving.customer, techId: moving.techId, day: moving.day, start: moving.start } : null });
});
