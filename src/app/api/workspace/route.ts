import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { geocode } from "@/lib/geo";
import { isValidTz } from "@/lib/time";
import { DEFAULT_NOTIFY_TEXT, DEFAULT_PREFS, type Place, type Prefs } from "@/lib/types";
import { addTech, updateTech, updateWorkspace } from "@/lib/workspace";

export const GET = handle(async () => {
  const ws = await requireWorkspace();
  const snap = await snapshot(ws);
  return json({
    crm: { kind: snap.adapter.kind, label: snap.adapter.label, managesTechs: snap.adapter.managesTechs, canSetStatus: snap.adapter.canSetStatus },
    isDemo: ws.isDemo, hasAccount: !!ws.accountId, company: ws.company, tz: ws.tz, prefs: snap.prefs, today: snap.today,
    techs: snap.techs.map((t) => ({ id: t.id, name: t.name, color: t.color, base: t.baseGuessed ? null : t.base, guessed: !!t.baseGuessed, active: t.active, phone: t.phone ?? "" })),
  });
});

const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };

async function placeFor(input: string): Promise<Place | null> {
  const q = clean(input, 200);
  if (!q) return null;
  const p = await geocode(q);
  if (!p) throw new HttpError(400, `We couldn't find "${q}". Try a zip code.`);
  return { lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5), label: p.label, zip: p.zip, precision: p.precision };
}

type TechPatch = { name?: string; baseInput?: string; active?: boolean; removed?: boolean; phone?: string };

export const PUT = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const body = await readJson<{ prefs?: Partial<Prefs>; tz?: string; company?: string; addTechs?: TechPatch[]; techs?: Record<string, TechPatch> }>(req);

  if (body.prefs) {
    const p = { ...DEFAULT_PREFS, ...ws.prefs, ...body.prefs };
    const dayStart = num(p.dayStart, 0, 1380, DEFAULT_PREFS.dayStart);
    const workDays = Array.isArray(p.workDays) ? [...new Set(p.workDays.map(Number).filter((d) => d >= 0 && d <= 6))].sort() : DEFAULT_PREFS.workDays;
    if (!workDays.length) throw new HttpError(400, "Pick at least one working day.");
    await updateWorkspace(ws.id, { prefs: {
      legLimit: num(p.legLimit, 0, 500, DEFAULT_PREFS.legLimit),
      legUnit: (["min", "mi", "km"] as const).includes(p.legUnit) ? p.legUnit : "min",
      jobsPerDay: num(p.jobsPerDay, 0, 30, DEFAULT_PREFS.jobsPerDay),
      dayDriveLimit: num(p.dayDriveLimit, 0, 900, DEFAULT_PREFS.dayDriveLimit),
      radius: num(p.radius, 0, 1000, DEFAULT_PREFS.radius),
      distUnit: p.distUnit === "km" ? "km" : "mi",
      windowLen: [60, 120, 180, 240].includes(Number(p.windowLen)) ? Number(p.windowLen) : 120,
      windows: cleanWindows(p.windows),
      duration: num(p.duration, 15, 600, DEFAULT_PREFS.duration),
      horizonDays: num(p.horizonDays, 1, 60, DEFAULT_PREFS.horizonDays),
      subBelow: num(p.subBelow, 0, 95, DEFAULT_PREFS.subBelow),
      priority: (["balanced", "soonest", "least-driving"] as const).includes(p.priority) ? p.priority : "balanced",
      dayStart,
      dayEnd: Math.max(dayStart + 60, num(p.dayEnd, 60, 1440, DEFAULT_PREFS.dayEnd)),
      workDays,
      notifyLen: [30, 60, 90, 120].includes(Number(p.notifyLen)) ? Number(p.notifyLen) : 60,
      notifyText: typeof p.notifyText === "string" && p.notifyText.trim() ? p.notifyText.trim().slice(0, 600) : DEFAULT_NOTIFY_TEXT,
    } });
  }
  if (body.tz) { if (!isValidTz(body.tz)) throw new HttpError(400, "That time zone isn't valid."); await updateWorkspace(ws.id, { tz: body.tz }); }
  if (body.company !== undefined && clean(body.company, 80)) await updateWorkspace(ws.id, { company: clean(body.company, 80) });

  const managesTechs = ws.crm === "native";
  for (const t of (body.addTechs ?? []).slice(0, 50)) {
    if (!managesTechs) throw new HttpError(400, "Add technicians in your CRM. They'll show up here automatically.");
    const name = clean(t.name, 60);
    if (!name) throw new HttpError(400, "Every technician needs a name.");
    await addTech(ws.id, { name, base: t.baseInput ? await placeFor(t.baseInput) : null, phone: clean(t.phone, 40) || null });
  }
  for (const [id, t] of Object.entries(body.techs ?? {}).slice(0, 100)) {
    const patch: Parameters<typeof updateTech>[2] = {};
    if (typeof t.active === "boolean") patch.active = t.active;
    if (t.baseInput !== undefined) patch.base = await placeFor(t.baseInput);
    if (t.phone !== undefined) patch.phone = clean(t.phone, 40) || null;
    if (managesTechs && t.name !== undefined && clean(t.name, 60)) patch.name = clean(t.name, 60);
    if (managesTechs && typeof t.removed === "boolean") patch.removed = t.removed;
    await updateTech(ws.id, id, patch);
  }
  return json({ ok: true });
});

function cleanWindows(v: unknown): [number, number][] {
  if (!Array.isArray(v)) return [];
  const out: [number, number][] = [];
  for (const w of v.slice(0, 24)) {
    if (!Array.isArray(w)) continue;
    const a = Math.round(Number(w[0])), b = Math.round(Number(w[1]));
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b <= 1440 && b - a >= 30) out.push([a, b]);
  }
  out.sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < out.length; i++) if (out[i][0] < out[i - 1][1]) throw new HttpError(400, "Two arrival windows overlap. Fix the times and save again.");
  return out;
}
