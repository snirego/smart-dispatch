import "server-only";
import { getAdapter } from "./adapters";
import type { CrmAdapter } from "./adapters/types";
import { centroid, zipPlace } from "./geo";
import { addDays, nowInTz } from "./time";
import { DEFAULT_PREFS, type Job, type Prefs, type Tech, type Workspace } from "./types";
import { addTech, listTechRows, loadDayPlans } from "./workspace";

export function prefsOf(ws: Workspace): Prefs {
  return { ...DEFAULT_PREFS, ...(ws.prefs ?? {}) };
}

export type SnapTech = Tech & { extId: string; phone?: string | null; baseGuessed?: boolean };

export type Snapshot = {
  adapter: CrmAdapter;
  techs: SnapTech[];
  jobs: Job[];
  prefs: Prefs;
  today: string;
  nowMin: number;
  /** Days arranged by hand: "techId|day" -> job ids in the office's order. */
  locked: Map<string, string[]>;
};

/**
 * Everything the engine needs, from whichever CRM the workspace uses. Job.techId is
 * translated from the CRM's id to our technician id, so the engine never sees CRM ids.
 */
export async function snapshot(ws: Workspace, opts: { from?: string; to?: string; fresh?: boolean } = {}): Promise<Snapshot> {
  const adapter = getAdapter(ws);
  const prefs = prefsOf(ws);
  const now = nowInTz(ws.tz);
  const from = opts.from ?? now.day;
  const to = opts.to ?? addDays(now.day, prefs.horizonDays);

  const [crmTechs, rawJobs, rows, locked] = await Promise.all([
    adapter.listTechs(),
    adapter.listJobs(from, to, { fresh: opts.fresh, tz: ws.tz }),
    listTechRows(ws.id),
    loadDayPlans(ws.id, from, to),
  ]);

  const byExt = new Map(rows.map((r) => [r.ext_id ?? r.id, r]));
  const techs: SnapTech[] = [];
  for (const ct of crmTechs) {
    let row = byExt.get(ct.extId);
    // First time we see a CRM technician: remember them so the office can set a start point.
    if (!row) { row = await addTech(ws.id, { name: ct.name, extId: ct.extId, base: ct.address ? zipPlace(ct.address.match(/\b\d{5}\b/)?.[0] ?? "") : null }); byExt.set(ct.extId, row); }
    if (row.removed) continue;
    let base = row.base, baseGuessed = false;
    if (!base) {
      // Until the office sets one, use the middle of the technician's own jobs.
      const c = centroid(rawJobs.filter((j) => j.techId === ct.extId && j.place).map((j) => j.place!));
      if (c) { base = { ...c, label: "Middle of their jobs", precision: "zip" }; baseGuessed = true; }
    }
    techs.push({
      id: row.id, extId: ct.extId, name: ct.name, color: row.color, base, baseGuessed, active: row.active, phone: row.phone,
      dayStart: prefs.dayStart, dayEnd: prefs.dayEnd, workDays: prefs.workDays,
    });
  }
  const extToId = new Map(techs.map((t) => [t.extId, t.id]));
  const jobs = rawJobs.map((j) => ({ ...j, techId: j.techId ? extToId.get(j.techId) ?? null : null }));
  return { adapter, techs, jobs, prefs, today: now.day, nowMin: now.min, locked };
}
