import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { geocode } from "@/lib/geo";
import { saveWorkspace } from "@/lib/session";
import { isValidTz } from "@/lib/time";
import { DEFAULT_PREFS, type Prefs } from "@/lib/types";

export const GET = handle(async () => {
  const ws = await requireWorkspace();
  const snap = await snapshot(ws);
  return json({
    mode: ws.mode, company: ws.company, tz: ws.tz, prefs: snap.prefs, today: snap.today,
    techs: snap.techs, subLeads: ws.subLeads ?? [], jobCount: snap.jobs.length,
  });
});

const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };

export const PUT = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const body = await readJson<{ prefs?: Partial<Prefs>; tz?: string; company?: string; techs?: Record<string, { baseInput?: string; active?: boolean }> }>(req);
  if (body.prefs) {
    const p = { ...DEFAULT_PREFS, ...ws.prefs, ...body.prefs };
    const dayStart = num(p.dayStart, 0, 1380, DEFAULT_PREFS.dayStart);
    ws.prefs = {
      legLimit: num(p.legLimit, 0, 500, DEFAULT_PREFS.legLimit),
      legUnit: (["min", "mi", "km"] as const).includes(p.legUnit) ? p.legUnit : "min",
      jobsPerDay: num(p.jobsPerDay, 0, 30, DEFAULT_PREFS.jobsPerDay),
      dayDriveLimit: num(p.dayDriveLimit, 0, 900, DEFAULT_PREFS.dayDriveLimit),
      radius: num(p.radius, 0, 1000, DEFAULT_PREFS.radius),
      distUnit: p.distUnit === "km" ? "km" : "mi",
      windowLen: [60, 120, 180, 240].includes(Number(p.windowLen)) ? Number(p.windowLen) : 120,
      duration: num(p.duration, 15, 600, DEFAULT_PREFS.duration),
      horizonDays: num(p.horizonDays, 1, 60, DEFAULT_PREFS.horizonDays),
      subBelow: num(p.subBelow, 0, 95, DEFAULT_PREFS.subBelow),
      priority: (["balanced", "soonest", "least-driving"] as const).includes(p.priority) ? p.priority : "balanced",
      dayStart,
      dayEnd: Math.max(dayStart + 60, num(p.dayEnd, 60, 1440, DEFAULT_PREFS.dayEnd)),
      workDays: Array.isArray(p.workDays) ? [...new Set(p.workDays.map(Number).filter((d) => d >= 0 && d <= 6))].sort() : DEFAULT_PREFS.workDays,
    };
    if (!ws.prefs.workDays!.length) throw new HttpError(400, "Pick at least one working day.");
  }
  if (body.tz) { if (!isValidTz(body.tz)) throw new HttpError(400, "That time zone isn't valid."); ws.tz = body.tz; }
  if (body.company !== undefined) ws.company = clean(body.company, 80) || ws.company;
  if (body.techs) {
    for (const [id, t] of Object.entries(body.techs).slice(0, 60)) {
      const o = (ws.techs[id] ??= {});
      if (typeof t.active === "boolean") o.active = t.active;
      if (t.baseInput !== undefined) {
        const q = clean(t.baseInput, 200);
        if (!q) { delete o.base; continue; }
        const place = await geocode(q);
        if (!place) throw new HttpError(400, `We couldn't find "${q}". Try a zip code.`);
        o.base = place;
      }
    }
  }
  await saveWorkspace(ws);
  return json({ ok: true });
});
