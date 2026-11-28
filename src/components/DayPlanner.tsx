"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { bestLoop, bestOrder, checkOrder, type PlanStop, type StopCheck } from "@/lib/dayplan";
import { addDays, fmtDay, fmtDuration, fmtTime, fmtWindow } from "@/lib/time";
import type { Place } from "@/lib/types";
import { api, initials } from "./client";
import MapView, { googleMapsUrl, type MapRoute } from "./MapView";
import { Button, Select } from "./ui";
import { confirmDialog } from "./ui/confirm";

type PJob = { id: string; customer: string; label: string; lat: number; lng: number; window: [number, number]; dur: number; start: number; phone: string | null; type: string; status: string };
type Data = {
  day: string; today: string; dayStart: number; dayEnd: number; windows: [number, number][]; locked: boolean;
  tech: { id: string; name: string; color: string; base: Place | null };
  techs: { id: string; name: string; color: string }[];
  jobs: PJob[];
};

export default function DayPlanner({ techId, day }: { techId: string; day: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [wins, setWins] = useState<Record<string, [number, number]>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const d = await api<Data>(`/api/route?tech=${encodeURIComponent(techId)}&day=${day}`);
      setData(d); setOrder(d.jobs.map((j) => j.id)); setWins({});
    } catch (e) { setErr((e as Error).message); }
  }, [techId, day]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);

  const byId = useMemo(() => new Map((data?.jobs ?? []).map((j) => [j.id, j])), [data]);
  const stops: PlanStop[] = useMemo(() => order.filter((id) => byId.has(id)).map((id) => {
    const j = byId.get(id)!;
    return { id, pt: { lat: j.lat, lng: j.lng }, window: wins[id] ?? j.window, dur: j.dur };
  }), [order, wins, byId]);
  const base = data?.tech.base ?? null;
  const check = useMemo(() => (base && data ? checkOrder(base, data.dayStart, stops) : null), [base, data, stops]);
  const saved = useMemo(() => (base && data ? checkOrder(base, data.dayStart, data.jobs.map((j) => ({ id: j.id, pt: { lat: j.lat, lng: j.lng }, window: j.window, dur: j.dur }))) : null), [base, data]);
  const dirty = !!data && (order.join() !== data.jobs.map((j) => j.id).join() || Object.keys(wins).length > 0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    setOrder((o) => arrayMove(o, o.indexOf(String(e.active.id)), o.indexOf(String(e.over!.id))));
  };

  const suggest = () => {
    if (!base || !data) return;
    const next = bestOrder(base, data.dayStart, stops);
    const now = checkOrder(base, data.dayStart, stops);
    const after = checkOrder(base, data.dayStart, next.map((id) => stops.find((s) => s.id === id)!));
    if (next.join() === order.join()) { setToast("This is already the best order."); return; }
    setOrder(next);
    const saves = Math.round(now.drive - after.drive);
    setToast(after.lateCount < now.lateCount ? "Done. Fewer customers will be late." : saves > 0 ? `Done. This saves about ${saves} min of driving.` : "Done. Everyone is inside their window.");
  };

  const rethink = () => {
    if (!base || !data) return;
    const orig = new Map(data.jobs.map((j) => [j.id, j.window]));
    const r = bestLoop(base, data.dayStart, stops.map((s) => ({ ...s, window: orig.get(s.id)! })), data.windows);
    const now = checkOrder(base, data.dayStart, stops);
    const next: Record<string, [number, number]> = {};
    for (const [id, w] of Object.entries(r.windows)) { const o = orig.get(id)!; if (o[0] !== w[0] || o[1] !== w[1]) next[id] = w; }
    const after = checkOrder(base, data.dayStart, r.order.map((id) => ({ ...stops.find((s) => s.id === id)!, window: next[id] ?? orig.get(id)! })));
    const saves = Math.round(now.drive - after.drive);
    if (saves < 5) { setToast("The current route is already close to the shortest one."); return; }
    setOrder(r.order); setWins(next);
    const n = Object.keys(next).length;
    setToast(`Saves about ${saves} min of driving. ${n ? `${n} customer${n > 1 ? "s" : ""} get a new window (in orange). Call them, then save.` : ""}`);
  };

  const save = async (lock: boolean) => {
    if (!data) return;
    if (check && check.lateCount > 0 && !(await confirmDialog({ title: `${check.lateCount} customer${check.lateCount > 1 ? "s" : ""} would be late`, text: "Save this order anyway? You may want to call them first.", ok: "Save anyway" }))) return;
    setBusy(true);
    try {
      const r = await api<{ changed: number; warnings: string[] }>("/api/route", { body: { techId: data.tech.id, day: data.day, order, windows: wins, lock } });
      setToast(r.changed ? `Saved. ${r.changed} appointment time${r.changed > 1 ? "s" : ""} updated.` : "Saved.");
      await load();
    } catch (e) { setToast((e as Error).message); } finally { setBusy(false); }
  };

  const go = (t: string, d: string) => router.push(`/route?tech=${encodeURIComponent(t)}&day=${d}`);

  if (err) return <p className="err" role="alert">{err} <Link href="/calendar">Back to the calendar</Link></p>;
  if (!data) return <div className="empty"><span className="spin" />Loading the day</div>;

  const t = data.tech;
  const route: MapRoute | null = base ? {
    color: t.color, initials: initials(t.name),
    stops: [{ kind: "base", lat: base.lat, lng: base.lng, label: base.label }, ...stops.map((s, i) => ({ kind: "job" as const, lat: s.pt.lat, lng: s.pt.lng, label: byId.get(s.id)!.label, n: i + 1 })), { kind: "base", lat: base.lat, lng: base.lng, label: base.label }],
  } : null;
  const winOptions = (cur: [number, number]) => {
    const list = data.windows.some((w) => w[0] === cur[0] && w[1] === cur[1]) ? data.windows : [cur, ...data.windows];
    return list.map((w) => ({ value: `${w[0]}-${w[1]}`, label: fmtWindow(w[0], w[1]) }));
  };
  const driveDiff = check && saved ? Math.round(check.drive - saved.drive) : 0;

  return (
    <div className="planner" style={{ ["--tc" as string]: t.color }}>
      <div className="cal-top">
        <div>
          <Link href="/calendar" className="link small" style={{ color: "var(--muted)" }}>‹ Calendar</Link>
          <h1>Plan the day</h1>
        </div>
        <div className="planner-nav">
          <Select aria-label="Technician" value={t.id} onChange={(v) => go(v, data.day)} options={data.techs.map((x) => ({ value: x.id, label: x.name }))} />
          <div className="weeknav">
            <button onClick={() => go(t.id, addDays(data.day, -1))} aria-label="Previous day">‹</button>
            <span>{fmtDay(data.day, true)}</span>
            <button onClick={() => go(t.id, addDays(data.day, 1))} aria-label="Next day">›</button>
          </div>
        </div>
      </div>

      {!base && <p className="note">Set where {t.name.split(" ")[0]} starts the day to plan a route. <Link href="/settings">Open Settings</Link></p>}

      <div className="planner-grid">
        <div className="card planner-list">
          <div className="planner-sum">
            <div>
              <b>{data.jobs.length ? `${data.jobs.length} stop${data.jobs.length > 1 ? "s" : ""}` : "No jobs this day"}</b>
              {check && data.jobs.length > 0 && (
                <span className="muted small">
                  {fmtDuration(check.drive)} driving{dirty && driveDiff !== 0 ? <em className={driveDiff < 0 ? "good" : "bad"}> ({driveDiff > 0 ? "+" : "−"}{Math.abs(driveDiff)} min)</em> : null} · back about {fmtTime(check.back)}
                </span>
              )}
            </div>
            <span className={`ui-chip ${data.locked ? "ui-chip--accent" : ""}`} title={data.locked ? "New bookings are added to this order without reshuffling it." : "Smart Dispatch re-plans this day when new jobs come in."}>
              {data.locked ? "Your order" : "Planned by Smart Dispatch"}
            </span>
          </div>

          {Object.keys(wins).length > 0 && <p className="planner-note" role="status">{Object.keys(wins).length} customer{Object.keys(wins).length > 1 ? "s" : ""} would get a new window (in orange). Call them before you save.</p>}
          {check && check.lateCount > 0 && <p className="planner-warn" role="status">{check.lateCount} customer{check.lateCount > 1 ? "s" : ""} would be late for their window. Drag stops, change a window, or press <b>Suggest best order</b>.</p>}

          {base && (
            <ol className="plan-stops">
              <li className="plan-base"><span className="dot base">⌂</span><span>Starts at {base.label}</span><span className="t">Leaves {fmtTime(data.dayStart)}</span></li>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={order} strategy={verticalListSortingStrategy}>
                  {stops.map((s, i) => (
                    <StopRow key={s.id} job={byId.get(s.id)!} n={i + 1} win={s.window} c={check!.stops[i]} options={winOptions(s.window)}
                      onWindow={(v) => { const [a, b] = v.split("-").map(Number); const orig = byId.get(s.id)!.window; setWins((w) => { const n = { ...w }; if (orig[0] === a && orig[1] === b) delete n[s.id]; else n[s.id] = [a, b]; return n; }); }}
                      changed={!!wins[s.id]} />
                  ))}
                </SortableContext>
              </DndContext>
              <li className="plan-base"><span className="dot base">⌂</span><span>Back at {base.label}</span><span className="t">about {check ? fmtTime(check.back) : ""}</span></li>
            </ol>
          )}

          <div className="planner-actions">
            <Button variant="secondary" onClick={suggest} disabled={stops.length < 2 || busy} title="Best order without changing anyone's window">Suggest best order</Button>
            <Button variant="secondary" onClick={rethink} disabled={stops.length < 2 || busy} title="Shortest route, moving customers to other windows if needed">Shortest route (new windows)</Button>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginLeft: "auto" }}>
              {dirty && <Button variant="ghost" onClick={() => { setOrder(data.jobs.map((j) => j.id)); setWins({}); }} disabled={busy}>Undo changes</Button>}
              <Button onClick={() => save(true)} loading={busy} disabled={!dirty}>Save route</Button>
            </div>
          </div>
          {data.locked && !dirty && (
            <p className="muted small" style={{ padding: "0 18px 16px" }}>
              You arranged this day by hand. <button className="link small" onClick={async () => { if (await confirmDialog({ title: "Let Smart Dispatch plan this day?", text: "It will put the stops in the best order and keep re-planning the day as new jobs come in.", ok: "Yes, plan it" })) { const next = base ? bestOrder(base, data.dayStart, stops) : order; setOrder(next); setBusy(true); try { await api("/api/route", { body: { techId: t.id, day: data.day, order: next, windows: wins, lock: false } }); setToast("Smart Dispatch is planning this day again."); await load(); } finally { setBusy(false); } } }}>Let Smart Dispatch plan it again</button>
            </p>
          )}
        </div>

        <div className="card mapcard">
          <div className="route-head">
            <div><b>{t.name.split(" ")[0]}&apos;s route</b><div className="muted small">{fmtDay(data.day)} · drag stops on the left to change the order</div></div>
            {route && stops.length > 0 && <a className="btn ghost" href={googleMapsUrl(route.stops)} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>}
          </div>
          <MapView route={route} />
        </div>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function StopRow({ job, n, win, c, options, onWindow, changed }: { job: PJob; n: number; win: [number, number]; c: StopCheck; options: { value: string; label: string }[]; onWindow: (v: string) => void; changed: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: job.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const late = c.late > 0.5;
  return (
    <li ref={setNodeRef} style={style} className={`plan-stop${isDragging ? " dragging" : ""}${late ? " late" : ""}`}>
      <button type="button" className="grip" aria-label={`Move ${job.customer}. Use arrow keys after pressing space.`} {...attributes} {...listeners}>
        <svg width="12" height="18" viewBox="0 0 12 18" aria-hidden><g fill="currentColor"><circle cx="3" cy="3" r="1.6" /><circle cx="9" cy="3" r="1.6" /><circle cx="3" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="3" cy="15" r="1.6" /><circle cx="9" cy="15" r="1.6" /></g></svg>
      </button>
      <span className="dot">{n}</span>
      <span className="stop-name">
        <b>{job.customer}</b> · {job.label.split(",")[0]}
        {late ? <small className="late-note">About {Math.round(c.late)} min after their window</small>
          : <small className="eta">Arrives about {fmtTime(c.arrive)}, done by {fmtTime(c.leave)}{c.wait >= 20 ? ` · waits ${Math.round(c.wait)} min for the window` : ""}</small>}
      </span>
      <span className={`win-select${changed ? " changed" : ""}`}>
        <Select size="sm" aria-label={`${job.customer}'s window`} value={`${win[0]}-${win[1]}`} options={options} onChange={onWindow} />
      </span>
    </li>
  );
}
