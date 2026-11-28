"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DAY_NAMES, fmtTime, fmtWindow } from "@/lib/time";
import { companyWindows, type Win } from "@/lib/windows";
import type { Place, Prefs } from "@/lib/types";
import { api, initials } from "./client";
import { Chip, Segmented, Select, Stepper, Switch } from "./ui";
import { confirmDialog } from "./ui/confirm";

type T = { id: string; name: string; color: string; base: Place | null; guessed: boolean; active: boolean; phone: string };
type WS = { crm: { kind: string; label: string; managesTechs: boolean }; isDemo: boolean; hasAccount: boolean; company: string; tz: string; prefs: Prefs; techs: T[] };
type Edit = { name: string; base: string; phone: string; active: boolean; removed?: boolean };

const HOURS = Array.from({ length: 33 }, (_, i) => 300 + i * 30); // 5 AM .. 9 PM
const HOUR_OPTS = HOURS.map((h) => ({ value: h, label: fmtTime(h) }));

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
              <Switch checked={e.active} onChange={(v) => edit(t.id, { active: v })}>Takes jobs</Switch>
              {ws.crm.managesTechs && <button className="link small" style={{ color: "var(--muted)" }} onClick={async () => { if (await confirmDialog({ title: `Remove ${t.name}?`, text: "Their booked jobs stay on the calendar without a technician.", ok: "Remove", danger: true })) edit(t.id, { removed: true }); }}>Remove</button>}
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
            <Stepper value={prefs.legLimit} onChange={(v) => set("legLimit", v)} step={5} max={500} aria-label="Longest drive between appointments" />
            <Select aria-label="Unit" value={prefs.legUnit} onChange={(v) => set("legUnit", v)} options={[{ value: "min", label: "minutes" }, { value: "mi", label: "miles" }, { value: "km", label: "km" }]} />
          </div>
        </Pref>
        <Pref title="Most jobs per technician per day" help="Each job over this lowers the score.">
          <Stepper value={prefs.jobsPerDay} onChange={(v) => set("jobsPerDay", v)} max={30} suffix="jobs" aria-label="Most jobs per day" />
        </Pref>
        <Pref title="Most driving per technician per day" help="Counts the whole day, from home and back.">
          <div className="unit">
            <Stepper value={prefs.dayDriveLimit / 60} onChange={(v) => set("dayDriveLimit", Math.round(v * 60))} step={0.5} max={15} suffix="hours" aria-label="Most driving per day in hours" />
          </div>
        </Pref>
        <Pref title="Farthest job from where the technician starts" help="Like a service area for each technician.">
          <div className="unit">
            <Stepper value={prefs.radius} onChange={(v) => set("radius", v)} step={5} max={1000} aria-label="Farthest job" />
            <Select aria-label="Unit" value={prefs.distUnit} onChange={(v) => set("distUnit", v)} options={[{ value: "mi", label: "miles" }, { value: "km", label: "km" }]} />
          </div>
        </Pref>
        <Pref title="Suggest a sub-contractor below" help="When the best time scores lower than this, we suggest passing the lead on.">
          <div className="unit">
            <Stepper value={prefs.subBelow} onChange={(v) => set("subBelow", v)} step={5} max={95} suffix="%" aria-label="Sub-contractor threshold" />
          </div>
        </Pref>
        <Pref title="What matters more to you?" help="Earliest date: offer the customer the soonest visit, even if it adds some driving. Less driving: offer the time that fits best into a route, even if it is a few days later. Balanced works best for most companies.">
          <Segmented aria-label="What matters more" value={prefs.priority} onChange={(v) => set("priority", v)} options={[{ value: "balanced", label: "Balanced" }, { value: "soonest", label: "Earliest date" }, { value: "least-driving", label: "Less driving" }]} />
        </Pref>
      </section>

      <section className="card sec" aria-labelledby="s-hours">
        <h2 id="s-hours">Working days and booking</h2>
        <Pref title="Working hours">
          <div className="unit">
            <Select aria-label="Day starts" style={{ flex: 1 }} value={prefs.dayStart} onChange={(v) => set("dayStart", v)} options={HOUR_OPTS} />
            <span className="muted" style={{ alignSelf: "center" }}>to</span>
            <Select aria-label="Day ends" style={{ flex: 1 }} value={prefs.dayEnd} onChange={(v) => set("dayEnd", v)} options={HOUR_OPTS.filter((o) => o.value > prefs.dayStart)} />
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
          <Select aria-label="Usual job length" style={{ width: "100%" }} value={prefs.duration} onChange={(v) => set("duration", v)} options={[30, 45, 60, 90, 120, 150, 180, 240].map((m) => ({ value: m, label: m < 60 ? `${m} min` : `${m / 60} hour${m > 60 ? "s" : ""}` }))} />
        </Pref>
        <Pref title="Offer times up to">
          <Select aria-label="Days ahead" style={{ width: "100%" }} value={prefs.horizonDays} onChange={(v) => set("horizonDays", v)} options={[3, 5, 7, 10, 14, 21, 30].map((d) => ({ value: d, label: `${d} days ahead` }))} />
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
              if (!(await confirmDialog({ title: `Disconnect ${ws.crm.label}?`, text: `Smart Dispatch will become your CRM. Jobs already in ${ws.crm.label} stay there.`, ok: "Disconnect", danger: true }))) return;
              await api("/api/connect", { method: "DELETE" }); await load(); router.refresh();
            }}>Disconnect {ws.crm.label}</button>}
        </Pref>
        {ws.isDemo && (
          <Pref title="Demo data" help="Put the 30 Maryland jobs back the way they started.">
            <button className="btn ghost" onClick={async () => { if (!(await confirmDialog({ title: "Reset the demo?", text: "Your demo bookings will be removed.", ok: "Reset" }))) return; await api("/api/demo/reset", { body: {} }); await load(); setMsg({ ok: true, text: "Demo data reset." }); }}>Reset demo data</button>
          </Pref>
        )}
        <Pref title="Start fresh" help={ws.crm.kind === "native" ? "Delete every appointment, saved route and arrival text. Technicians and settings stay." : `Forget saved routes and arrival texts. Jobs in ${ws.crm.label} are not touched.`}>
          <button className="btn ghost danger" onClick={async () => {
            if (!(await confirmDialog({ title: ws.crm.kind === "native" ? "Delete all appointments and routes?" : "Forget all saved routes?", text: "This can't be undone. Technicians and settings stay.", ok: "Delete everything", danger: true }))) return;
            const r = await api<{ jobs: number }>("/api/workspace/clear", { body: {} });
            await load(); router.refresh();
            setMsg({ ok: true, text: ws.crm.kind === "native" ? `Done. ${r.jobs} appointment${r.jobs === 1 ? "" : "s"} deleted.` : "Done. Saved routes cleared." });
          }}>Delete all appointments</button>
        </Pref>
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
      <Segmented aria-label="Window size" value={evenLen && wins[0]?.[0] === prefs.dayStart ? evenLen : 0} onChange={make} options={[120, 180, 240].map((m) => ({ value: m, label: `${m / 60} hours` }))} />
      <div className="wins">
        {wins.map(([a, b]) => (
          <Chip key={a} tone="accent" removeLabel={`Remove ${fmtWindow(a, b)}`} onRemove={() => onChange(wins.filter((w) => w[0] !== a))}>{fmtWindow(a, b)}</Chip>
        ))}
        {!wins.length && <span className="muted small">No windows. Pick a size above.</span>}
      </div>
      {adding ? (
        <div className="unit" style={{ flexWrap: "wrap", alignItems: "center" }}>
          <Select aria-label="Window starts" value={from} onChange={(v) => { setFrom(v); if (to <= v) setTo(v + 60); }} options={HOUR_OPTS} />
          <span className="muted">to</span>
          <Select aria-label="Window ends" value={to} onChange={setTo} options={HOUR_OPTS.filter((o) => o.value > from)} />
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
