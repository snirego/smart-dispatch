"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { bestPlan, checkOrder, type DriveFn, type PlanStop, type StopCheck } from "@/lib/dayplan";
import { driveMin as estDrive } from "@/lib/geo-core";
import type { LatLng } from "@/lib/types";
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

/** Minutes past a window we still treat as on time (same as booking). */
const GRACE = 10;
const ptKey = (p: LatLng) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

/** Real road driving times between all stops, from the free OSRM router. Null if it's down. */
async function roadTimes(points: LatLng[]): Promise<DriveFn | null> {
  if (points.length < 2 || points.length > 60) return null;
  try {
    const coords = points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
    const res = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?annotations=duration`, { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    const m = data?.durations as (number | null)[][] | undefined;
    if (!m || m.length !== points.length) return null;
    const idx = new Map(points.map((p, i) => [ptKey(p), i]));
    // A couple of minutes on top of pure road time for parking and walking to the door.
    return (a, b) => {
      const i = idx.get(ptKey(a)), j = idx.get(ptKey(b));
      const v = i != null && j != null ? m[i][j] : null;
      if (i === j) return 0;
      return v == null ? estDrive(a, b) : 2 + v / 60;
    };
  } catch { return null; }
}

export default function DayPlanner({ techId, day }: { techId: string; day: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [wins, setWins] = useState<Record<string, [number, number]>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [road, setRoad] = useState<DriveFn | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const d = await api<Data>(`/api/route?tech=${encodeURIComponent(techId)}&day=${day}`);
      setData(d); setOrder(d.jobs.map((j) => j.id)); setWins({});
      if (d.tech.base) roadTimes([d.tech.base, ...d.jobs.map((j) => ({ lat: j.lat, lng: j.lng }))]).then((f) => setRoad(() => f));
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
  const drive: DriveFn = road ?? estDrive;
  const check = useMemo(() => (base && data ? checkOrder(base, data.dayStart, stops, drive) : null), [base, data, stops, drive]);
  const savedStops: PlanStop[] = useMemo(() => (data?.jobs ?? []).map((j) => ({ id: j.id, pt: { lat: j.lat, lng: j.lng }, window: j.window, dur: j.dur })), [data]);
  const saved = useMemo(() => (base && data ? checkOrder(base, data.dayStart, savedStops, drive) : null), [base, data, savedStops, drive]);
  const lateCount = check ? check.stops.filter((c) => c.late > GRACE).length : 0;
  // Could the day be a clean loop if a few customers moved to another window? Worked out
  // for the day as saved, and offered once, up front.
  const better = useMemo(() => {
    if (!base || !data || savedStops.length < 3) return null;
    const keep = bestPlan(base, data.dayStart, savedStops, data.windows, drive);
    const move = bestPlan(base, data.dayStart, savedStops, data.windows, drive, { changeCost: 5 });
    if (!move.changes || keep.cost - move.cost < 8) return null;
    return { ...move, saves: Math.round(keep.drive - move.drive), uncross: keep.crossings > move.crossings };
  }, [base, data, savedStops, drive]);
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
    const now = checkOrder(base, data.dayStart, stops, drive);
    const r = bestPlan(base, data.dayStart, stops, data.windows, drive);
    if (r.order.join() === order.join()) { setToast("This is already the best order for these windows."); return; }
    setOrder(r.order);
    const saves = Math.round(now.drive - r.drive);
    setToast(r.lateMin < now.lateMin - 0.5 ? "Done. Fewer customers will be late." : saves > 0 ? `Done. This saves about ${saves} min of driving.` : "Done. The route no longer doubles back.");
  };

  const applyMoves = (r: { order: string[]; windows: Record<string, [number, number]> }, saves: number) => {
    setOrder(r.order); setWins(r.windows);
    const n = Object.keys(r.windows).length;
    setToast(`${saves > 0 ? `Saves about ${saves} min of driving. ` : ""}${n ? `${n} customer${n > 1 ? "s" : ""} get a new window (in orange). Call them, then save.` : ""}`);
  };
  const rethink = () => {
    if (!base || !data) return;
    const orig = new Map(data.jobs.map((j) => [j.id, j.window]));
    const from = stops.map((s) => ({ ...s, window: orig.get(s.id)! }));
    const now = checkOrder(base, data.dayStart, stops, drive);
    const r = bestPlan(base, data.dayStart, from, data.windows, drive, { changeCost: 5 });
    const keep = bestPlan(base, data.dayStart, from, data.windows, drive);
    if (!r.changes || keep.cost - r.cost < 3) { setToast("Moving customers to other windows wouldn't make this day better."); return; }
    applyMoves(r, Math.round(now.drive - r.drive));
  };

  const save = async (lock: boolean) => {
    if (!data) return;
    if (lateCount > 0 && !(await confirmDialog({ title: `${lateCount} customer${lateCount > 1 ? "s" : ""} would be late`, text: "Save this order anyway? You may want to call them first.", ok: "Save anyway" }))) return;
    setBusy(true);
    try {
      const r = await api<{ changed: number; warnings: string[] }>("/api/route", { body: { techId: data.tech.id, day: data.day, order, windows: wins, lock } });
      const told = Object.keys(wins).length;
      setToast(told ? `Saved. ${told} customer${told > 1 ? "s" : ""} to tell about the new window (see Texts).` : r.changed ? `Saved. ${r.changed} appointment time${r.changed > 1 ? "s" : ""} updated.` : "Saved.");
      await load(); router.refresh();
    } catch (e) { setToast((e as Error).message); } finally { setBusy(false); }
  };

  const removeJob = async (j: PJob) => {
    if (!(await confirmDialog({ title: `Remove ${j.customer}'s appointment?`, text: "The rest of the day is re-planned. This can't be undone here.", ok: "Remove", danger: true }))) return;
    setBusy(true);
    try { await api("/api/jobs", { method: "PATCH", body: { id: j.id, status: "canceled" } }); setToast(`${j.customer}'s appointment was removed.`); await load(); router.refresh(); }
    catch (e) { setToast((e as Error).message); } finally { setBusy(false); }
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
          {better && !dirty && (
            <div className="planner-better" role="status">
              <div>
                <b>{t.name.split(" ")[0]} could drive one clean loop{better.saves > 0 ? ` and save about ${better.saves} min` : ""}.</b>
                <span>Move {Object.keys(better.windows).length === 1 ? "one customer" : `${Object.keys(better.windows).length} customers`} to another window: {Object.entries(better.windows).map(([id, w]) => `${byId.get(id)?.customer} to ${fmtWindow(w[0], w[1])}`).join(", ")}.</span>
              </div>
              <Button size="sm" onClick={() => applyMoves(better, better.saves)}>Show me</Button>
            </div>
          )}
          {check && lateCount > 0 && <p className="planner-warn" role="status">{lateCount} customer{lateCount > 1 ? "s" : ""} would be late for their window. Drag stops, change a window, or press <b>Suggest best order</b>.</p>}

          {base && (
            <ol className="plan-stops">
              <li className="plan-base"><span className="dot base">⌂</span><span>Starts at {base.label}</span><span className="t">Leaves {fmtTime(data.dayStart)}</span></li>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={order} strategy={verticalListSortingStrategy}>
                  {stops.map((s, i) => (
                    <StopRow key={s.id} job={byId.get(s.id)!} n={i + 1} day={data.day} onRemove={removeJob} win={s.window} c={check!.stops[i]} options={winOptions(s.window)}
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
            <Button variant="secondary" onClick={rethink} disabled={stops.length < 2 || busy} title="Shortest route, moving customers to other windows if needed">Best route (new windows)</Button>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginLeft: "auto" }}>
              {dirty && <Button variant="ghost" onClick={() => { setOrder(data.jobs.map((j) => j.id)); setWins({}); }} disabled={busy}>Undo changes</Button>}
              <Button onClick={() => save(true)} loading={busy} disabled={!dirty}>Save route</Button>
            </div>
          </div>
          {data.locked && !dirty && (
            <p className="muted small" style={{ padding: "0 18px 16px" }}>
              You arranged this day by hand. <button className="link small" onClick={async () => { if (await confirmDialog({ title: "Let Smart Dispatch plan this day?", text: "It will put the stops in the best order and keep re-planning the day as new jobs come in.", ok: "Yes, plan it" })) { const next = base ? bestPlan(base, data.dayStart, stops, data.windows, drive).order : order; setOrder(next); setBusy(true); try { await api("/api/route", { body: { techId: t.id, day: data.day, order: next, windows: wins, lock: false } }); setToast("Smart Dispatch is planning this day again."); await load(); } finally { setBusy(false); } } }}>Let Smart Dispatch plan it again</button>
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

function StopRow({ job, n, day, onRemove, win, c, options, onWindow, changed }: { job: PJob; n: number; day: string; onRemove: (j: PJob) => void; win: [number, number]; c: StopCheck; options: { value: string; label: string }[]; onWindow: (v: string) => void; changed: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: job.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const late = c.late > GRACE;
  const bitLate = !late && c.late > 0.5;
  return (
    <li ref={setNodeRef} style={style} className={`plan-stop${isDragging ? " dragging" : ""}${late ? " late" : ""}`}>
      <button type="button" className="grip" aria-label={`Move ${job.customer}. Use arrow keys after pressing space.`} {...attributes} {...listeners}>
        <svg width="12" height="18" viewBox="0 0 12 18" aria-hidden><g fill="currentColor"><circle cx="3" cy="3" r="1.6" /><circle cx="9" cy="3" r="1.6" /><circle cx="3" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="3" cy="15" r="1.6" /><circle cx="9" cy="15" r="1.6" /></g></svg>
      </button>
      <span className="dot">{n}</span>
      <span className="stop-name">
        <b>{job.customer}</b> · {job.label.split(",")[0]}
        {late ? <small className="late-note">About {Math.round(c.late)} min after their window · <Link className="link" href={`/dispatch?move=${encodeURIComponent(job.id)}&q=${encodeURIComponent(job.label)}&d=${job.dur}&c=${encodeURIComponent(job.customer)}`}>Reschedule</Link></small>
          : bitLate ? <small className="late-note soft">A few minutes after their window (OK)</small>
          : <small className="eta">Arrives about {fmtTime(c.arrive)}, done by {fmtTime(c.leave)}{c.wait >= 20 ? ` · waits ${Math.round(c.wait)} min for the window` : ""}</small>}
      </span>
      <span className={`win-select${changed ? " changed" : ""}`}>
        <Select size="sm" aria-label={`${job.customer}'s window`} value={`${win[0]}-${win[1]}`} options={options} onChange={onWindow} />
      </span>
      <button type="button" className="stop-x" onClick={() => onRemove(job)} aria-label={`Remove ${job.customer}'s appointment`} title="Remove appointment">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
    </li>
  );
}
