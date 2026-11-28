"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DAY_NAMES, fmtTime } from "@/lib/time";
import type { Prefs, SubLead, Tech } from "@/lib/types";
import { api, initials } from "./client";

type WS = { mode: "demo" | "workiz"; company: string; tz: string; prefs: Prefs; techs: Tech[]; subLeads: SubLead[] };

const HOURS = Array.from({ length: 33 }, (_, i) => 300 + i * 30); // 5 AM .. 9 PM

export default function Settings({ welcome }: { welcome: boolean }) {
  const router = useRouter();
  const [ws, setWs] = useState<WS | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [bases, setBases] = useState<Record<string, string>>({});
  const [active, setActive] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    try {
      const d = await api<WS>("/api/workspace");
      setWs(d); setPrefs(d.prefs);
      setBases(Object.fromEntries(d.techs.map((t) => [t.id, t.base && t.base.label !== "Middle of their jobs" ? t.base.label : ""])));
      setActive(Object.fromEntries(d.techs.map((t) => [t.id, t.active])));
    } catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { load(); }, []);

  if (err) return <p className="err">{err}</p>;
  if (!ws || !prefs) return <div className="empty"><span className="spin" />Loading settings</div>;

  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => { setPrefs({ ...prefs, [k]: v }); setMsg(null); };
  const dirtyTechs = () => Object.fromEntries(ws.techs.map((t) => {
    const was = t.base && t.base.label !== "Middle of their jobs" ? t.base.label : "";
    const o: { baseInput?: string; active?: boolean } = {};
    if ((bases[t.id] ?? "") !== was) o.baseInput = bases[t.id] ?? "";
    if (active[t.id] !== t.active) o.active = active[t.id];
    return [t.id, o];
  }).filter(([, o]) => Object.keys(o).length));

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await api("/api/workspace", { method: "PUT", body: { prefs, techs: dirtyTechs() } });
      await load();
      setMsg({ ok: true, text: "Saved. New searches use these settings." });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };

  const logout = async () => {
    if (!window.confirm(ws.mode === "demo" ? "Leave the demo? Demo bookings will be cleared." : "Disconnect Workiz from Smart Dispatch on this computer?")) return;
    await api("/api/logout", { method: "POST", body: {} });
    router.push("/"); router.refresh();
  };

  const missingBase = ws.techs.filter((t) => active[t.id] && !bases[t.id] && !t.base);

  return (
    <div className="set">
      <h1>Settings</h1>
      {welcome && <p className="ok">Connected to Workiz. We found {ws.techs.length} technician{ws.techs.length === 1 ? "" : "s"}. Check where each one starts the day, then press Save.</p>}

      <section className="card sec" aria-labelledby="s-pref">
        <h2 id="s-pref">Your preferences</h2>
        <p className="hint">These are preferences, not hard limits. Going a little over one only lowers the match score, so a slightly-over time can still be offered when it's the best one.</p>
        <Pref title="Longest drive between two appointments" help="Back-to-back jobs farther apart than this score lower.">
          <div className="unit">
            <input className="input" type="number" min={0} value={prefs.legLimit} onChange={(e) => set("legLimit", Number(e.target.value))} aria-label="Longest drive between appointments" />
            <select className="input" value={prefs.legUnit} onChange={(e) => set("legUnit", e.target.value as Prefs["legUnit"])} aria-label="Unit">
              <option value="min">min</option><option value="mi">miles</option><option value="km">km</option>
            </select>
          </div>
        </Pref>
        <Pref title="Most jobs per technician per day" help="Each job over this lowers the score.">
          <input className="input" type="number" min={0} value={prefs.jobsPerDay} onChange={(e) => set("jobsPerDay", Number(e.target.value))} aria-label="Most jobs per day" />
        </Pref>
        <Pref title="Most driving per technician per day" help="Counts the whole day, from home and back.">
          <div className="unit">
            <input className="input" type="number" min={0} step={0.5} value={prefs.dayDriveLimit / 60} onChange={(e) => set("dayDriveLimit", Math.round(Number(e.target.value) * 60))} aria-label="Most driving per day in hours" />
            <span className="input" style={{ width: 96, flex: "none", border: 0, background: "transparent" }}>hours</span>
          </div>
        </Pref>
        <Pref title="Farthest job from where the technician starts" help="Like a service area for each technician.">
          <div className="unit">
            <input className="input" type="number" min={0} value={prefs.radius} onChange={(e) => set("radius", Number(e.target.value))} aria-label="Farthest job" />
            <select className="input" value={prefs.distUnit} onChange={(e) => set("distUnit", e.target.value as Prefs["distUnit"])} aria-label="Unit">
              <option value="mi">miles</option><option value="km">km</option>
            </select>
          </div>
        </Pref>
        <Pref title="Suggest a sub-contractor below" help="When the best time scores lower than this, we suggest passing the lead on.">
          <div className="unit">
            <input className="input" type="number" min={0} max={95} value={prefs.subBelow} onChange={(e) => set("subBelow", Number(e.target.value))} aria-label="Sub-contractor threshold" />
            <span className="input" style={{ width: 96, flex: "none", border: 0, background: "transparent" }}>% match</span>
          </div>
        </Pref>
        <Pref title="When times are close, favor" help="Balanced works best for most companies.">
          <div className="seg" role="group" aria-label="Favor">
            {([["balanced", "Balanced"], ["soonest", "Soonest"], ["least-driving", "Less driving"]] as const).map(([v, l]) => (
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
        <Pref title="Arrival window we promise customers">
          <select className="input" value={prefs.windowLen} onChange={(e) => set("windowLen", Number(e.target.value))} aria-label="Arrival window">
            <option value={60}>1 hour</option><option value={120}>2 hours</option><option value={180}>3 hours</option><option value={240}>4 hours</option>
          </select>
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

      <section className="card sec" aria-labelledby="s-tech">
        <h2 id="s-tech">Technicians</h2>
        <p className="hint">Where each technician starts the day. A zip code is enough.{ws.mode === "workiz" ? " Until you set one, we use the middle of their jobs." : ""}</p>
        {missingBase.length > 0 && <p className="note small">Set a start point for {missingBase.map((t) => t.name).join(", ")} so we can offer their times.</p>}
        {ws.techs.map((t) => (
          <div className="techrow" key={t.id}>
            <span className="av" style={{ ["--tc" as string]: t.color }}>{initials(t.name)}</span>
            <b>{t.name}</b>
            <input className="input" value={bases[t.id] ?? ""} onChange={(e) => { setBases({ ...bases, [t.id]: e.target.value }); setMsg(null); }} placeholder={t.base?.label === "Middle of their jobs" ? "Using the middle of their jobs" : "Zip code or address"} aria-label={`${t.name} starts from`} />
            <label className="toggle"><input type="checkbox" checked={!!active[t.id]} onChange={(e) => { setActive({ ...active, [t.id]: e.target.checked }); setMsg(null); }} />Takes new jobs</label>
          </div>
        ))}
      </section>

      <div className="card savebar">
        {msg && <span className={msg.ok ? "ok small" : "err small"} role="status" style={{ padding: "8px 12px" }}>{msg.text}</span>}
        <button className="btn big" onClick={save} disabled={busy}>{busy ? <><span className="spin" />Saving</> : "Save settings"}</button>
      </div>

      <section className="card sec" aria-labelledby="s-sub">
        <h2 id="s-sub">Sub-contractor leads</h2>
        {ws.subLeads.length === 0 ? <p className="muted">None yet. When no technician fits a call, you can send it here from the booking screen.</p> : (
          <div className="sublist">
            {[...ws.subLeads].reverse().map((l) => (
              <div className="row" key={l.id}>
                <div>
                  <b>{l.customer}</b> · <a href={`tel:${l.phone}`}>{l.phone}</a>
                  <div className="muted small">{l.place} · {l.type} · {new Date(l.at).toLocaleDateString()}{l.crmId ? " · in Workiz" : ""}</div>
                  {l.reason && <div className="small" style={{ color: "var(--warm)" }}>{l.reason}</div>}
                </div>
                <button className="btn ghost" onClick={async () => { await api(`/api/sub?id=${encodeURIComponent(l.id)}`, { method: "DELETE" }); load(); }}>Done</button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card sec" aria-labelledby="s-acc">
        <h2 id="s-acc">Account</h2>
        <p>{ws.mode === "demo" ? "You're using demo data with 30 Maryland jobs. Nothing is sent to Workiz." : <>Connected to Workiz as <b>{ws.company}</b>. Time zone: {ws.tz}.</>}</p>
        <div><button className="btn ghost" onClick={logout}>{ws.mode === "demo" ? "Leave the demo" : "Disconnect Workiz"}</button></div>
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
