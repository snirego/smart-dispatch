"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, fmtDay, fmtDuration, fmtTime, fmtWindow } from "@/lib/time";
import type { Job } from "@/lib/types";
import { api } from "./client";
import { alertDialog, confirmDialog } from "./ui/confirm";
import { Button, Input, Segmented, Select } from "./ui";

type Data = { today: string; from: string; to: string; crm: string; canSetStatus: boolean; techs: { id: string; name: string; color: string }[]; jobs: Job[] };
type Range = "upcoming" | "past" | "all";

function csv(jobs: Job[], techName: (id: string | null) => string) {
  const head = ["Date", "Arrival window", "Technician", "Customer", "Phone", "Address", "Job type", "Length (min)", "Status", "Notes"];
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = jobs.map((j) => [j.day, j.window ? fmtWindow(j.window[0], j.window[1]) : fmtTime(j.start), techName(j.techId), j.customer, j.phone, j.place?.label, j.type, j.end - j.start, j.status ?? "scheduled", j.notes]);
  return "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

export default function Jobs() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [range, setRange] = useState<Range>("upcoming");
  const [tech, setTech] = useState("all");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    try { setData(await api<Data>("/api/jobs")); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const remove = async (j: Job) => {
    if (!(await confirmDialog({ title: `Remove ${j.customer}'s appointment?`, text: `${fmtDay(j.day)}${j.window ? `, ${fmtWindow(j.window[0], j.window[1])}` : ""}. The technician's route that day is re-planned.${data?.crm && data.crm !== "Smart Dispatch" ? ` It is marked Canceled in ${data.crm}.` : ""}`, ok: "Remove", danger: true }))) return;
    setData((d) => d && { ...d, jobs: d.jobs.filter((x) => x.id !== j.id) });
    try { await api("/api/jobs", { method: "PATCH", body: { id: j.id, status: "canceled" } }); } catch (e) { alertDialog((e as Error).message); load(); }
  };

  const name = useCallback((id: string | null) => data?.techs.find((t) => t.id === id)?.name ?? "Not assigned", [data]);
  const shown = useMemo(() => {
    if (!data) return [];
    const n = q.trim().toLowerCase();
    return data.jobs
      .filter((j) => (range === "all" ? true : range === "upcoming" ? j.day >= data.today : j.day < data.today))
      .filter((j) => tech === "all" || j.techId === tech)
      .filter((j) => !n || [j.customer, j.phone, j.place?.label, j.type, j.notes].some((v) => v?.toLowerCase().includes(n)))
      .sort((a, b) => (range === "past" ? -1 : 1) * (a.day.localeCompare(b.day) || a.start - b.start));
  }, [data, range, tech, q]);

  if (err) return <p className="err">{err}</p>;
  if (!data) return <div className="empty"><span className="spin" />Loading jobs</div>;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="cal-top">
        <div>
          <h1>Jobs</h1>
          <p className="muted small">{fmtDay(data.from)} to {fmtDay(addDays(data.to, 0))}{data.crm !== "Smart Dispatch" ? ` · from ${data.crm}` : ""}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button variant="secondary" disabled={!shown.length} onClick={() => {
            const url = URL.createObjectURL(new Blob([csv(shown, name)], { type: "text/csv;charset=utf-8" }));
            Object.assign(document.createElement("a"), { href: url, download: `jobs-${data.today}.csv` }).click();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
          }}>Export to Excel</Button>
          <Link className="btn" href="/dispatch">+ Book a job</Link>
        </div>
      </div>
      <div className="jobs-tools">
        <Segmented aria-label="Which jobs" value={range} onChange={setRange} options={[{ value: "upcoming", label: "Upcoming" }, { value: "past", label: "Past" }, { value: "all", label: "All" }]} />
        <Select aria-label="Technician" value={tech} onChange={setTech} style={{ minWidth: 200 }}
          options={[{ value: "all", label: "All technicians" }, ...data.techs.map((t) => ({ value: t.id, label: t.name }))]} />
        <Input type="search" placeholder="Search customer, phone, town" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} aria-label="Search jobs" />
        <span className="muted small" style={{ marginLeft: "auto" }}>{shown.length} job{shown.length === 1 ? "" : "s"}</span>
      </div>
      <div className="card jt-wrap">
        {shown.length === 0 ? <div className="empty">{q ? "No jobs match your search." : "No jobs here yet."} <Link href="/dispatch">Book one</Link></div> : (
          <table className="jt">
            <thead><tr><th>When</th><th>Customer</th><th>Where</th><th>Technician</th><th>Job</th>{data.canSetStatus && <th><span className="sr-only">Remove</span></th>}</tr></thead>
            <tbody>
              {shown.map((j) => {
                const t = data.techs.find((x) => x.id === j.techId);
                return (
                  <tr key={j.id} style={j.status === "done" ? { opacity: 0.6 } : undefined}>
                    <td><b>{fmtDay(j.day)}</b><small>{j.window ? fmtWindow(j.window[0], j.window[1]) : fmtTime(j.start)}</small></td>
                    <td><b>{j.customer}</b>{j.phone && <small><a href={`tel:${j.phone}`}>{j.phone}</a></small>}</td>
                    <td>{j.place?.label ?? <span className="muted">No address</span>}</td>
                    <td>{t ? <><span className="dotc" style={{ ["--tc" as string]: t.color }} />{t.name}</> : <span className="muted">Not assigned</span>}</td>
                    <td>{j.type}<small>{fmtDuration(j.end - j.start)}{j.status === "done" ? " · Done" : ""}</small></td>
                    {data.canSetStatus && <td className="jt-act"><button className="btn ghost danger small" onClick={() => remove(j)} aria-label={`Remove ${j.customer}'s appointment`}>Remove</button></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
