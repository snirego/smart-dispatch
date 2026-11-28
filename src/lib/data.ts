import "server-only";
import { demoJobs, demoTechs } from "./demo";
import { centroid, zipPlace } from "./geo";
import { addDays, nowInTz } from "./time";
import { DEFAULT_PREFS, type Job, type Prefs, type Tech, type Workspace } from "./types";
import * as wz from "./workiz";

const PALETTE = ["#3B6FD4", "#8B5CF6", "#D97706", "#DB2777", "#0E9F6E", "#0891B2", "#DC2626", "#4F46E5", "#65A30D", "#C026D3", "#0F766E", "#B45309"];

export function prefsOf(ws: Workspace): Prefs {
  return { ...DEFAULT_PREFS, ...(ws.prefs ?? {}) };
}

export function today(ws: Workspace) { return nowInTz(ws.tz); }

export type Snapshot = { techs: Tech[]; jobs: Job[]; prefs: Prefs; today: string; nowMin: number; wzTechs?: wz.WorkizTech[] };

function applyOverrides(ws: Workspace, techs: Tech[], prefs: Prefs): Tech[] {
  return techs.map((t) => {
    const o = ws.techs[t.id] ?? {};
    return {
      ...t,
      base: o.base !== undefined ? o.base : t.base,
      active: o.active ?? t.active,
      dayStart: o.dayStart ?? prefs.dayStart,
      dayEnd: o.dayEnd ?? prefs.dayEnd,
      workDays: prefs.workDays,
    };
  });
}

/** Everything the engine needs for a workspace: technicians, jobs in range, preferences. */
export async function snapshot(ws: Workspace, opts: { from?: string; to?: string; fresh?: boolean } = {}): Promise<Snapshot> {
  const prefs = prefsOf(ws);
  const now = nowInTz(ws.tz);
  const from = opts.from ?? now.day;
  const to = opts.to ?? addDays(now.day, prefs.horizonDays);

  if (ws.mode === "demo") {
    const techs = applyOverrides(ws, demoTechs(), prefs);
    let jobs = demoJobs(now.day).map((j) => (ws.demoEdits?.[j.id] ? { ...j, ...ws.demoEdits[j.id] } : j));
    jobs = jobs.concat((ws.demoBookings ?? []).map((j) => (ws.demoEdits?.[j.id] ? { ...j, ...ws.demoEdits[j.id] } : j)));
    jobs = jobs.filter((j) => j.day >= from && j.day <= to);
    return { techs, jobs, prefs, today: now.day, nowMin: now.min };
  }

  const creds = ws.workiz!;
  const wzTechs = await wz.listTechs(creds);
  const jobs = await wz.listJobs(creds, wzTechs, ws.tz, from, to, opts.fresh);
  const techs: Tech[] = wzTechs.map((t, i) => {
    // Until the office sets a start point, use the middle of the tech's own jobs.
    const mine = jobs.filter((j) => j.techId === t.id && j.place).map((j) => j.place!);
    const c = centroid(mine);
    const fromAddr = t.address ? zipPlace(t.address.match(/\b\d{5}\b/)?.[0] ?? "") : null;
    const base = fromAddr ?? (c ? { ...c, label: "Middle of their jobs", precision: "zip" as const } : null);
    return { id: t.id, name: t.name, color: PALETTE[i % PALETTE.length], base, active: true, dayStart: prefs.dayStart, dayEnd: prefs.dayEnd, workDays: prefs.workDays };
  });
  return { techs: applyOverrides(ws, techs, prefs), jobs, prefs, today: now.day, nowMin: now.min, wzTechs };
}
