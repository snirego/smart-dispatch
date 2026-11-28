import { HttpError, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { narrowWindow } from "@/lib/dayplan";
import { companyWindows, promisedWindow, replanDay } from "@/lib/engine";
import { addDays, nowInTz, weekday } from "@/lib/time";
import { loadNotices, saveNotice } from "@/lib/workspace";

const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

/**
 * Everyone booked on a day, with the short arrival range to text them, worked out from
 * each technician's final route for that day.
 */
export const GET = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const q = new URL(req.url).searchParams.get("day");
  const now = nowInTz(ws.tz);
  const workDays = ws.prefs?.workDays ?? [1, 2, 3, 4, 5];
  let day = addDays(now.day, 1);
  for (let i = 0; i < 7 && !workDays.includes(weekday(day)); i++) day = addDays(day, 1);
  if (isDay(q)) day = q;

  const [snap, sent] = await Promise.all([snapshot(ws, { from: day, to: day, fresh: true }), loadNotices(ws.id, day)]);
  const wins = companyWindows(snap.prefs);
  const len = snap.prefs.notifyLen;
  const techs = [];
  for (const t of snap.techs) {
    const mine = snap.jobs.filter((j) => j.techId === t.id && j.day === day && j.status !== "canceled").map((j) => ({ ...j, window: j.window ?? promisedWindow(j, wins) }));
    if (!mine.length) continue;
    const plan = t.base ? replanDay(t, mine.filter((j) => j.place), wins, snap.locked.get(`${t.id}|${day}`)) : null;
    const arrive = new Map<string, number>();
    plan?.route.forEach((s) => { if (s.kind === "job" && s.id && s.arrive != null) arrive.set(s.id, s.arrive); });
    const order = [...mine].sort((a, b) => (arrive.get(a.id) ?? a.start) - (arrive.get(b.id) ?? b.start));
    techs.push({
      id: t.id, name: t.name, color: t.color, phone: t.phone ?? null,
      stops: order.map((j) => {
        const at = arrive.get(j.id) ?? j.start;
        const promised = j.window ?? null;
        const narrow = narrowWindow(at, promised, len);
        const s = sent.get(j.id);
        return {
          jobId: j.id, customer: j.customer, phone: j.phone ?? null, label: j.place?.label ?? "",
          promised, narrow, late: !!promised && at > promised[1] + 0.5,
          sent: s ? { start: s.start, end: s.end, at: s.sentAt } : null,
        };
      }),
    });
  }
  return json({ day, today: now.day, company: ws.company, text: snap.prefs.notifyText, len, workDays: snap.prefs.workDays, techs });
});

/** Mark a customer as texted (with the range we sent), or undo it. */
export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ day?: string; jobId?: string; window?: [number, number] | null }>(req);
  if (!isDay(b.day) || typeof b.jobId !== "string" || !b.jobId) throw new HttpError(400, "Something is missing. Please reload the page.");
  const w = b.window;
  const ok = Array.isArray(w) && w.length === 2 && w.every((x) => Number.isFinite(x) && x >= 0 && x <= 1440) && w[1] > w[0];
  await saveNotice(ws.id, b.jobId.slice(0, 120), b.day, ok ? [Math.round(w![0]), Math.round(w![1])] : null);
  return json({ ok: true });
});
