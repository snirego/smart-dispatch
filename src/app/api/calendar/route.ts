import { handle, json, requireWorkspace } from "@/lib/api";
import { snapshot } from "@/lib/data";
import { companyWindows, promisedWindow, replanDay } from "@/lib/engine";
import { addDays, nowInTz, weekStart, weekday } from "@/lib/time";

export const GET = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const q = new URL(req.url).searchParams.get("week");
  // Default to the week of the next working day (on a Saturday, that's next week).
  let start = nowInTz(ws.tz).day;
  const workDays = (ws.prefs?.workDays ?? [1, 2, 3, 4, 5]);
  for (let i = 0; i < 7 && !workDays.includes(weekday(start)); i++) start = addDays(start, 1);
  const monday = weekStart(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : start);
  const sunday = addDays(monday, 6);
  const snap = await snapshot(ws, { from: monday, to: sunday });
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d, i) => snap.prefs.workDays.includes((i + 1) % 7) || snap.jobs.some((j) => j.day === d));

  const routes: Record<string, { drive: number; before: number; stops: number; order: string[]; arrive: Record<string, number>; locked: boolean }> = {};
  for (const t of snap.techs) for (const d of days) {
    const mine = snap.jobs.filter((j) => j.techId === t.id && j.day === d && j.place);
    if (!mine.length) continue;
    const r = replanDay(t, mine, companyWindows(snap.prefs), snap.locked.get(`${t.id}|${d}`));
    if (!r) continue;
    const order: string[] = [], arrive: Record<string, number> = {};
    r.route.forEach((s) => { if (s.kind === "job") { const j = mine.find((m) => m.customer === s.customer && m.place?.label === s.label && !order.includes(m.id)); if (j) { order.push(j.id); arrive[j.id] = s.arrive!; } } });
    routes[`${t.id}|${d}`] = { drive: r.after, before: r.before, stops: mine.length, order, arrive, locked: snap.locked.has(`${t.id}|${d}`) };
  }
  const wins = companyWindows(snap.prefs);
  const jobs = snap.jobs.map((j) => (j.window ? j : { ...j, window: promisedWindow(j, wins) }));
  return json({ week: monday, today: snap.today, days, techs: snap.techs, jobs, routes, prefs: snap.prefs });
});
