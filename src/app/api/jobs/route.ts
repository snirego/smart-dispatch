import { HttpError, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { addDays, nowInTz } from "@/lib/time";

/** Jobs list for the Jobs page: a date range from whichever CRM the workspace uses. */
export const GET = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const u = new URL(req.url);
  const today = nowInTz(ws.tz).day;
  const ok = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
  const from = ok(u.searchParams.get("from")) ?? addDays(today, -30);
  const to = ok(u.searchParams.get("to")) ?? addDays(today, 60);
  const snap = await snapshot(ws, { from, to });
  return json({
    today, from, to, crm: snap.adapter.label, canSetStatus: snap.adapter.canSetStatus,
    techs: snap.techs.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    jobs: snap.jobs,
  });
});

export const PATCH = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ id?: string; status?: string }>(req);
  if (!b.id || !["scheduled", "done", "canceled"].includes(b.status ?? "")) throw new HttpError(400, "Unknown change.");
  const { getAdapter } = await import("@/lib/adapters");
  const adapter = getAdapter(ws);
  if (!adapter.setStatus) throw new HttpError(400, `Change the job's status in ${adapter.label}.`);
  await adapter.setStatus(b.id, b.status as "scheduled" | "done" | "canceled");
  return json({ ok: true });
});
