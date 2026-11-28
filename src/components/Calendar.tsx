"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, fmtDay, fmtDuration, fmtTime, fmtWindow } from "@/lib/time";
import type { Job, Tech } from "@/lib/types";
import { api, initials } from "./client";
import { alertDialog, confirmDialog } from "./ui/confirm";

type RouteInfo = { drive: number; before: number; stops: number; order: string[]; arrive: Record<string, number>; locked?: boolean };
type Data = { week: string; today: string; days: string[]; techs: Tech[]; jobs: Job[]; routes: Record<string, RouteInfo>; prefs: { windowLen: number; dayDriveLimit: number; jobsPerDay: number } };

export default function Calendar({ canSetStatus }: { canSetStatus: boolean }) {
  const [week, setWeek] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Job | null>(null);

  const load = useCallback(async (w: string | null) => {
    setLoading(true); setErr(null);
    try {
      const d = await api<Data>(`/api/calendar${w ? `?week=${w}` : ""}`);
      setData(d); setWeek(d.week);
    } catch (e) { setErr((e as Error).message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(null); }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const techs = data?.techs ?? [];
  const techById = useMemo(() => new Map(techs.map((t) => [t.id, t])), [techs]);
  const unassigned = data?.jobs.filter((j) => !j.techId || !techById.has(j.techId)) ?? [];
  const total = data?.jobs.length ?? 0;

  return (
    <>
      <div className="cal-top">
        <div>
          <h1>Calendar</h1>
          <p className="muted small">{data ? `${total} appointment${total === 1 ? "" : "s"} this week · each technician gets a new route every day, shown in driving order` : " "}</p>
        </div>
        <div className="weeknav" aria-label="Change week">
          <button onClick={() => week && load(addDays(week, -7))} aria-label="Previous week">‹ Prev</button>
          <span>{week ? `${fmtDay(week)} - ${fmtDay(addDays(week, 6))}` : ""}</span>
          <button onClick={() => load(null)}>This week</button>
          <button onClick={() => week && load(addDays(week, 7))} aria-label="Next week">Next ›</button>
        </div>
      </div>

      {err && <p className="err" role="alert">{err}</p>}

      {data && (
        <div className="legend" role="group" aria-label="Show technicians">
          {techs.map((t) => (
            <button key={t.id} aria-pressed={!hidden.has(t.id)} style={{ ["--tc" as string]: t.color }} onClick={() => setHidden((h) => { const n = new Set(h); n.has(t.id) ? n.delete(t.id) : n.add(t.id); return n; })}>
              <i />{t.name}
            </button>
          ))}
        </div>
      )}

      <div className="card board" aria-busy={loading}>
        {!data && loading && <div className="empty"><span className="spin" />Loading the week</div>}
        {data && (
          <div className="grid" style={{ gridTemplateColumns: `200px repeat(${data.days.length}, minmax(140px, 1fr))` }}>
            <div className="gh">Technician</div>
            {data.days.map((d) => <div key={d} className={`gh${d === data.today ? " today" : ""}`}>{fmtDay(d).split(",")[0]}<small>{fmtDay(d).split(", ")[1]}{d === data.today ? " · Today" : ""}</small></div>)}
            {techs.filter((t) => !hidden.has(t.id)).map((t) => {
              const weekJobs = data.jobs.filter((j) => j.techId === t.id);
              const weekDrive = data.days.reduce((s, d) => s + (data.routes[`${t.id}|${d}`]?.drive ?? 0), 0);
              return (
                <Row key={t.id} t={t} data={data} weekJobs={weekJobs} weekDrive={weekDrive} onOpen={setOpen} />
              );
            })}
          </div>
        )}
        {data && !techs.length && <div className="empty">No technicians yet. <Link href="/settings">Open Settings</Link></div>}
      </div>

      {unassigned.length > 0 && (
        <div className="card" style={{ padding: 18, marginTop: 16, display: "grid", gap: 10 }}>
          <b>Not assigned to a technician ({unassigned.length})</b>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {unassigned.map((j) => <button key={j.id} className="jb" style={{ ["--tc" as string]: "#8A9894", width: "auto" }} onClick={() => setOpen(j)}><b>{fmtDay(j.day)} {fmtTime(j.start)}</b><span>{j.customer} · {j.place?.label ?? "No address"}</span></button>)}
          </div>
        </div>
      )}

      {open && <Drawer job={open} tech={open.techId ? techById.get(open.techId) : undefined} data={data!} onClose={() => setOpen(null)} canSetStatus={canSetStatus} onChanged={() => { setOpen(null); load(week); }} />}
    </>
  );
}

function Row({ t, data, weekJobs, weekDrive, onOpen }: { t: Tech; data: Data; weekJobs: Job[]; weekDrive: number; onOpen: (j: Job) => void }) {
  return (
    <>
      <div className="lane" style={{ ["--tc" as string]: t.color }}>
        <span className="av sm">{initials(t.name)}</span>
        <div style={{ minWidth: 0 }}>
          <b>{t.name}</b>
          <small>{weekJobs.length} jobs · {fmtDuration(weekDrive)} driving</small>
          {!t.base && <small style={{ display: "block", color: "var(--warm)" }}>No start point set</small>}
        </div>
      </div>
      {data.days.map((d) => {
        const r = data.routes[`${t.id}|${d}`];
        const jobs = weekJobs.filter((j) => j.day === d);
        const order = r?.order ?? [];
        jobs.sort((a, b) => {
          const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.start - b.start;
        });
        const over = r && data.prefs.dayDriveLimit && r.drive > data.prefs.dayDriveLimit;
        return (
          <div key={d} className={`cell${d === data.today ? " today" : ""}`} style={{ ["--tc" as string]: t.color }}>
            {r && (
              <div className="drive">
                <span style={over ? { color: "var(--warm)" } : undefined}>{fmtDuration(r.drive)} driving</span>
                <Link href={`/route?tech=${encodeURIComponent(t.id)}&day=${d}`} title="Change the order of stops or a customer's window">{r.locked ? "Your order · Edit" : "Edit route"}</Link>
              </div>
            )}
            {jobs.map((j) => (
              <button key={j.id} className={`jb${j.source === "smart-dispatch" ? " mine" : ""}${j.status === "done" ? " done" : ""}`} onClick={() => onOpen(j)} title={`Arrives about ${fmtTime(r?.arrive[j.id] ?? j.start)}`}>
                <b>{j.window ? fmtWindow(j.window[0], j.window[1]) : fmtTime(j.start)}</b>
                <small className="eta">about {fmtTime(r?.arrive[j.id] ?? j.start)}</small>
                <span>{j.customer}</span>
                <span className="muted">{j.place?.label.split(",")[0] ?? "No address"}</span>
              </button>
            ))}
          </div>
        );
      })}
    </>
  );
}

function Drawer({ job, tech, data, onClose, canSetStatus, onChanged }: { job: Job; tech?: Tech; data: Data; onClose: () => void; canSetStatus: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const setStatus = async (status: "done" | "canceled" | "scheduled", confirmText?: string) => {
    if (confirmText && !(await confirmDialog({ title: confirmText, ok: "Cancel appointment", cancel: "Keep it", danger: true }))) return;
    setBusy(true);
    try { await api("/api/jobs", { method: "PATCH", body: { id: job.id, status } }); onChanged(); } catch (e) { alertDialog((e as Error).message); setBusy(false); }
  };
  const r = tech ? data.routes[`${tech.id}|${job.day}`] : undefined;
  const arrive = r?.arrive[job.id];
  const past = job.day < data.today;
  const q = job.place?.zip || job.place?.label || "";
  const moveHref = `/dispatch?move=${encodeURIComponent(job.id)}&q=${encodeURIComponent(q)}&d=${job.end - job.start}&c=${encodeURIComponent(job.customer)}`;
  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Appointment for ${job.customer}`} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 10 }}>
          <h2>{job.customer}</h2>
          <button className="btn ghost" onClick={onClose} aria-label="Close" style={{ padding: "6px 12px" }} autoFocus>✕</button>
        </div>
        <dl className="kv">
          <dt>When</dt><dd>{fmtDay(job.day, true)}, {job.window ? fmtWindow(job.window[0], job.window[1]) : fmtTime(job.start)}</dd>
          {arrive != null && <><dt>Arrives about</dt><dd>{fmtTime(arrive)}</dd></>}
          <dt>Technician</dt><dd>{tech?.name ?? "Not assigned"}</dd>
          <dt>Where</dt><dd>{job.place?.label ?? "No address"}</dd>
          <dt>Job</dt><dd>{job.type} · {fmtDuration(job.end - job.start)}</dd>
          {job.phone && <><dt>Phone</dt><dd><a href={`tel:${job.phone}`}>{job.phone}</a></dd></>}
          {job.status === "done" && <><dt>Status</dt><dd>Done</dd></>}
          {job.notes && <><dt>Notes</dt><dd style={{ whiteSpace: "pre-wrap" }}>{job.notes}</dd></>}
        </dl>
        {!past && job.place && <Link className="btn big block" href={moveHref}>Move appointment</Link>}
        {tech && <Link className="btn ghost block" href={`/route?tech=${encodeURIComponent(tech.id)}&day=${job.day}`}>Plan {tech.name.split(" ")[0]}&apos;s day</Link>}
        {past && <p className="muted small">This appointment is in the past.</p>}
        <p className="muted small">Moving finds the best new time for this customer and re-plans both days' routes.</p>
        {canSetStatus && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {job.status !== "done" ? <button className="btn ghost" disabled={busy} onClick={() => setStatus("done")}>Mark done</button> : <button className="btn ghost" disabled={busy} onClick={() => setStatus("scheduled")}>Not done yet</button>}
            {!past && <button className="btn ghost" disabled={busy} style={{ color: "var(--bad)" }} onClick={() => setStatus("canceled", `Cancel ${job.customer}'s appointment? The route for that day will be re-planned.`)}>Cancel appointment</button>}
          </div>
        )}
      </aside>
    </div>
  );
}
