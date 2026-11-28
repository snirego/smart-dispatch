"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DAY_NAMES, fmtTime, fmtWindow } from "@/lib/time";
import { companyWindows, type Win } from "@/lib/windows";
import type { Place, Prefs } from "@/lib/types";
import { api, initials } from "./client";

type T = { id: string; name: string; color: string; base: Place | null; guessed: boolean; active: boolean; phone: string };
type WS = { crm: { kind: string; label: string; managesTechs: boolean }; isDemo: boolean; hasAccount: boolean; company: string; tz: string; prefs: Prefs; techs: T[] };
type Edit = { name: string; base: string; phone: string; active: boolean; removed?: boolean };

const HOURS = Array.from({ length: 33 }, (_, i) => 300 + i * 30); // 5 AM .. 9 PM

export default function Settings({ welcome }: { welcome: string | null }) {
  const router = useRouter();
  const [ws, setWs] = useState<WS | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [company, setCompany] = useState("");
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [adds, setAdds] = useState<Edit[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const firstAdd = useRef<HTMLInputElement>(null);

  const load = async () => {
    try {
      const d = await api<WS>("/api/workspace");
      setWs(d); setPrefs(d.prefs); setCompany(d.company);
      setEdits(Object.fromEntries(d.techs.map((t) => [t.id, { name: t.name, base: t.base?.label ?? "", phone: t.phone, active: t.active }])));
      setAdds(d.crm.managesTechs && d.techs.length === 0 ? [{ name: "", base: "", phone: "", active: true }] : []);
    } catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (welcome === "crm" && adds.length) firstAdd.current?.focus(); }, [welcome, adds.length]);

  if (err) return <p className="err">{err}</p>;
  if (!ws || !prefs) return <div className="empty"><span className="spin" />Loading settings</div>;

  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => { setPrefs({ ...prefs, [k]: v }); setMsg(null); };
  const edit = (id: string, p: Partial<Edit>) => { setEdits({ ...edits, [id]: { ...edits[id], ...p } }); setMsg(null); };

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const techs: Record<string, Record<string, unknown>> = {};
      for (const t of ws.techs) {
        const e = edits[t.id], o: Record<string, unknown> = {};
        if (e.name !== t.name) o.name = e.name;
        if (e.base !== (t.base?.label ?? "")) o.baseInput = e.base;
        if (e.phone !== t.phone) o.phone = e.phone;
        if (e.active !== t.active) o.active = e.active;
        if (e.removed) o.removed = true;
        if (Object.keys(o).length) techs[t.id] = o;
      }
      const addTechs = adds.filter((a) => a.name.trim()).map((a) => ({ name: a.name, baseInput: a.base, phone: a.phone }));
      await api("/api/workspace", { method: "PUT", body: { prefs, company, techs, addTechs } });
      await load();
      setMsg({ ok: true, text: "Saved. New searches use these settings." });
      router.refresh();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };

  const visible = ws.techs.filter((t) => !edits[t.id]?.removed);
  const missingBase = visible.filter((t) => edits[t.id]?.active && !edits[t.id]?.base && !t.guessed);

  return (
    <div className="set">
      <h1>Settings</h1>
      {welcome === "crm" && <p className="ok">Welcome! Add your technicians and where each one starts the day. Then press Save, and you're ready to book calls.</p>}
      {welcome === "workiz" && <p className="ok">Connected to Workiz. We found {ws.techs.length} technician{ws.techs.length === 1 ? "" : "s"}. Check where each one starts the day, then press Save.</p>}

      <section className="card sec" aria-labelledby="s-tech">
        <h2 id="s-tech">Technicians</h2>
        <p className="hint">
          {ws.crm.managesTechs ? "Your team, and where each one starts the day. A zip code is enough." : `Your team comes from ${ws.crm.label}. Set where each one starts the day; until you do, we use the middle of their jobs.`}
        </p>
        {missingBase.length > 0 && <p className="note small">Set a start point for {missingBase.map((t) => t.name).join(", ")} so we can offer their times.</p>}
        {visible.map((t) => {
          const e = edits[t.id];
          return (
            <div className="techrow2" key={t.id}>
              <span className="av" style={{ ["--tc" as string]: t.color }}>{initials(e.name || t.name)}</span>
              {ws.crm.managesTechs
                ? <input className="input" value={e.name} onChange={(ev) => edit(t.id, { name: ev.target.value })} aria-label="Name" />
                : <b>{t.name}</b>}
              <input className="input" value={e.base} onChange={(ev) => edit(t.id, { base: ev.target.value })} placeholder={t.guessed ? "Using the middle of their jobs" : "Start point: zip or address"} aria-label={`${t.name} starts from`} />
              <input className="input" value={e.phone} onChange={(ev) => edit(t.id, { phone: ev.target.value })} placeholder="Mobile (optional)" inputMode="tel" aria-label={`${t.name} phone`} />
              <label className="toggle"><input type="checkbox" checked={e.active} onChange={(ev) => edit(t.id, { active: ev.target.checked })} />Takes jobs</label>
              {ws.crm.managesTechs && <button className="link small" style={{ color: "var(--muted)" }} onClick={() => { if (window.confirm(`Remove ${t.name}? Their booked jobs stay on the calendar without a technician.`)) edit(t.id, { removed: true }); }}>Remove</button>}
            </div>
          );
        })}
        {adds.map((a, i) => (
          <div className="techrow2 adding" key={`a${i}`}>
            <span className="av" style={{ ["--tc" as string]: "#8A9894" }}>{initials(a.name) || "+"}</span>
            <input ref={i === 0 ? firstAdd : undefined} className="input" value={a.name} onChange={(ev) => setAdds(adds.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} placeholder="Name" aria-label="New technician name" />
            <input className="input" value={a.base} onChange={(ev) => setAdds(adds.map((x, j) => (j === i ? { ...x, base: ev.target.value } : x)))} placeholder="Start point: zip or address" aria-label="New technician start point" />
            <input className="input" value={a.phone} onChange={(ev) => setAdds(adds.map((x, j) => (j === i ? { ...x, phone: ev.target.value } : x)))} placeholder="Mobile (optional)" inputMode="tel" aria-label="New technician phone" />
            <span />
            <button className="link small" style={{ color: "var(--muted)" }} onClick={() => setAdds(adds.filter((_, j) => j !== i))}>Cancel</button>
          </div>
        ))}
        {ws.crm.managesTechs && <div><button className="btn ghost" onClick={() => setAdds([...adds, { name: "", base: "", phone: "", active: true }])}>+ Add technician</button></div>}
        {!ws.crm.managesTechs && visible.length === 0 && <p className="muted">No technicians found in {ws.crm.label}.</p>}
      </section>

      <section className="card sec" aria-labelledby="s-pref">
        <h2 id="s-pref">Your preferences</h2>
        <p className="hint">These are preferences, not hard limits. Going a little over one only lowers the match score, so a slightly-over time can still be offered when it's the best one.</p>
        <Pref title="Longest drive between two appointments" help="Back-to-back jobs farther apart than this score lower.">
          <div className="unit">
            <input className="input" type="number" min={0} value={prefs.legLimit} onChange={(e) => set("legLimit", Number(e.target.value))} aria-label="Longest drive between appointments" />
            <select className="input" value={prefs.legUnit} onChange={(e) => set("legUnit", e.target.value as Prefs["legUnit"])} aria-label="Unit"><option value="min">min</option><option value="mi">miles</option><option value="km">km</option></select>
          </div>
        </Pref>
        <Pref title="Most jobs per technician per day" help="Each job over this lowers the score.">
          <input className="input" type="number" min={0} value={prefs.jobsPerDay} onChange={(e) => set("jobsPerDay", Number(e.target.value))} aria-label="Most jobs per day" />
        </Pref>
        <Pref title="Most driving per technician per day" help="Counts the whole day, from home and back.">
          <div className="unit">
            <input className="input" type="number" min={0} step={0.5} value={prefs.dayDriveLimit / 60} onChange={(e) => set("dayDriveLimit", Math.round(Number(e.target.value) * 60))} aria-label="Most driving per day in hours" />
            <span className="unit-label">hours</span>
          </div>
        </Pref>
        <Pref title="Farthest job from where the technician starts" help="Like a service area for each technician.">
          <div className="unit">
            <input className="input" type="number" min={0} value={prefs.radius} onChange={(e) => set("radius", Number(e.target.value))} aria-label="Farthest job" />
            <select className="input" value={prefs.distUnit} onChange={(e) => set("distUnit", e.target.value as Prefs["distUnit"])} aria-label="Unit"><option value="mi">miles</option><option value="km">km</option></select>
          </div>
        </Pref>
        <Pref title="Suggest a sub-contractor below" help="When the best time scores lower than this, we suggest passing the lead on.">
          <div className="unit">
            <input className="input" type="number" min={0} max={95} value={prefs.subBelow} onChange={(e) => set("subBelow", Number(e.target.value))} aria-label="Sub-contractor threshold" />
            <span className="unit-label">% match</span>
          </div>
        </Pref>
        <Pref title="What matters more to you?" help="Earliest date: offer the customer the soonest visit, even if it adds some driving. Less driving: offer the time that fits best into a route, even if it is a few days later. Balanced works best for most companies.">
          <div className="seg" role="group" aria-label="Favor">
            {([["balanced", "Balanced"], ["soonest", "Earliest date"], ["least-driving", "Less driving"]] as const).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={prefs.priority === v} onClick={() => set("priority", v)}>{l}</button>
            ))}
          </div>
        </Pref>
      </section>

      <section className="card sec" aria-labelledby="s-hours">
        <h2 id="s-hours">Working days and booking</h2>
        <Pref title="Working hours">
          <div className="unit">
            <select className="input" style={{ width: "auto", flex: 1 }} value={prefs.dayStart} onChange={(e) => set("dayStart", Number(e.target.value))} aria-label="Day starts">{HOURS.map((h) => <option key={h} value={h}>{fmtTime(h)}</option>)}</select>
            <select className="input" style={{ width: "auto", flex: 1 }} value={prefs.dayEnd} onChange={(e) => set("dayEnd", Number(e.target.value))} aria-label="Day ends">{HOURS.map((h) => <option key={h} value={h}>{fmtTime(h)}</option>)}</select>
          </div>
        </Pref>
        <Pref title="Working days">
          <div className="days" role="group" aria-label="Working days">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button key={d} type="button" aria-pressed={prefs.workDays.includes(d)} onClick={() => set("workDays", prefs.workDays.includes(d) ? prefs.workDays.filter((x) => x !== d) : [...prefs.workDays, d])}>{DAY_NAMES[d]}</button>
            ))}
          </div>
        </Pref>
        <Pref title="Arrival windows" help="The time ranges you give customers, for example 8 - 11 AM. Pick a size, or add your own.">
          <Windows prefs={prefs} onChange={(w) => set("windows", w)} />
        </Pref>
        <Pref title="Usual job length" help="You can still change it on each call.">
          <select className="input" value={prefs.duration} onChange={(e) => set("duration", Number(e.target.value))} aria-label="Usual job length">
            {[30, 45, 60, 90, 120, 150, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} hour${m > 60 ? "s" : ""}`}</option>)}
          </select>
        </Pref>
        <Pref title="Offer times up to">
          <select className="input" value={prefs.horizonDays} onChange={(e) => set("horizonDays", Number(e.target.value))} aria-label="Days ahead">
            {[3, 5, 7, 10, 14, 21, 30].map((d) => <option key={d} value={d}>{d} days ahead</option>)}
          </select>
        </Pref>
      </section>

      <div className="card savebar">
        {msg && <span className={msg.ok ? "ok small" : "err small"} role="status" style={{ padding: "8px 12px" }}>{msg.text}</span>}
        <button className="btn big" onClick={save} disabled={busy}>{busy ? <><span className="spin" />Saving</> : "Save settings"}</button>
      </div>

      <section className="card sec" aria-labelledby="s-acc">
        <h2 id="s-acc">Company and CRM</h2>
        <Pref title="Company name" help="Shown on messages to sub-contractors.">
          <input className="input" value={company} onChange={(e) => { setCompany(e.target.value); setMsg(null); }} aria-label="Company name" />
        </Pref>
        <Pref title="Where your schedule lives" help={ws.crm.kind === "native" ? "Smart Dispatch is your CRM. Jobs and technicians are kept here." : `Bookings go straight into ${ws.crm.label}.`}>
          {ws.isDemo ? <Link className="btn ghost" href="/signup">Create an account to connect a CRM</Link>
            : ws.crm.kind === "native" ? <Link className="btn ghost" href="/connect">Connect Workiz instead</Link>
            : <button className="btn ghost" onClick={async () => {
              if (!window.confirm(`Disconnect ${ws.crm.label}? Smart Dispatch will become your CRM. Jobs already in ${ws.crm.label} stay there.`)) return;
              await api("/api/connect", { method: "DELETE" }); await load(); router.refresh();
            }}>Disconnect {ws.crm.label}</button>}
        </Pref>
        {ws.isDemo && (
          <Pref title="Demo data" help="Put the 30 Maryland jobs back the way they started.">
            <button className="btn ghost" onClick={async () => { if (!window.confirm("Reset the demo? Your demo bookings will be removed.")) return; await api("/api/demo/reset", { body: {} }); await load(); setMsg({ ok: true, text: "Demo data reset." }); }}>Reset demo data</button>
          </Pref>
        )}
      </section>
    </div>
  );
}

function Pref({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="pref">
      <div><b>{title}</b>{help && <small>{help}</small>}</div>
      <div>{children}</div>
    </div>
  );
}

function Windows({ prefs, onChange }: { prefs: Prefs; onChange: (w: Win[]) => void }) {
  const wins = companyWindows(prefs);
  const [adding, setAdding] = useState(false);
  const [from, setFrom] = useState(prefs.dayStart);
  const [to, setTo] = useState(prefs.dayStart + 120);
  const make = (len: number) => {
    const out: Win[] = [];
    for (let a = prefs.dayStart; a + len <= prefs.dayEnd; a += len) out.push([a, a + len]);
    onChange(out);
  };
  const sizes = new Set(wins.map(([a, b]) => b - a));
  const evenLen = sizes.size === 1 ? [...sizes][0] : 0;
  const clash = wins.some(([a, b]) => from < b && to > a);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="seg" role="group" aria-label="Window size">
        {[120, 180, 240].map((m) => <button key={m} type="button" aria-pressed={evenLen === m && wins[0]?.[0] === prefs.dayStart} onClick={() => make(m)}>{m / 60} hours</button>)}
      </div>
      <div className="wins">
        {wins.map(([a, b]) => (
          <span key={a} className="win">{fmtWindow(a, b)}<button type="button" aria-label={`Remove ${fmtWindow(a, b)}`} onClick={() => onChange(wins.filter((w) => w[0] !== a))}>✕</button></span>
        ))}
        {!wins.length && <span className="muted small">No windows. Pick a size above.</span>}
      </div>
      {adding ? (
        <div className="unit" style={{ flexWrap: "wrap", alignItems: "center" }}>
          <select className="input" style={{ width: "auto" }} value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label="Window starts">{HOURS.map((h) => <option key={h} value={h}>{fmtTime(h)}</option>)}</select>
          <span className="muted">to</span>
          <select className="input" style={{ width: "auto" }} value={to} onChange={(e) => setTo(Number(e.target.value))} aria-label="Window ends">{HOURS.filter((h) => h > from).map((h) => <option key={h} value={h}>{fmtTime(h)}</option>)}</select>
          <button type="button" className="btn" disabled={to <= from || clash} onClick={() => { onChange([...wins, [from, to] as Win].sort((x, y) => x[0] - y[0])); setAdding(false); }}>Add</button>
          <button type="button" className="link" onClick={() => setAdding(false)}>Cancel</button>
          {clash && <small className="muted" style={{ flexBasis: "100%" }}>That overlaps a window you already have. Remove it first.</small>}
        </div>
      ) : (
        <button type="button" className="link" style={{ justifySelf: "start" }} onClick={() => { const last = wins[wins.length - 1]; const a = last ? last[1] : prefs.dayStart; setFrom(a); setTo(a + 120); setAdding(true); }}>+ Add a window</button>
      )}
    </div>
  );
}
