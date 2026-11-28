"use client";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fmtDay, fmtDuration, fmtTime, fmtWindow } from "@/lib/time";
import type { Place, Stop } from "@/lib/types";
import { Select } from "./ui";
import { api, ApiError, initials, opId } from "./client";
import { googleMapsUrl, type MapRoute } from "./MapView";

const MapView = dynamic(() => import("./MapView"), { ssr: false, loading: () => <div className="map" /> });

type Change = { jobId: string; customer: string; label: string; from: number; to: number };
type Option = {
  techId: string; techName: string; techColor: string; day: string; windowStart: number; windowEnd: number; arrive: number;
  match: number; addedDriveMin: number; dayDriveMin: number; jobsThatDay: number; reason: string; route: Stop[];
  changes: Change[]; warnings: string[]; outside?: boolean;
};
type Moving = { id: string; customer: string; techId: string | null; day: string; start: number };
type Result = { place: Place; duration: number; avail: [number, number] | null; outsideAvail: [number, number] | null; subBelow: number; options: Option[]; sub: { suggested: boolean; reason: string }; moving: Moving | null };
type Booked = { summary: string; warnings: string[]; option: Option; reordered: number; sub?: boolean };

const DURATIONS = [30, 60, 90, 120, 180, 240];
const AV_HOURS = Array.from({ length: 31 }, (_, i) => 360 + i * 30); // 6 AM .. 9 PM

export default function Dispatcher({ crm, isDemo, defaultDuration, tryZips, move }: {
  crm: string; isDemo: boolean; defaultDuration: number; tryZips: string[];
  move?: { id: string; q: string; duration: number; customer: string };
}) {
  const [query, setQuery] = useState(move?.q ?? "");
  const [duration, setDuration] = useState(move?.duration ?? defaultDuration);
  const [showDur, setShowDur] = useState(false);
  const [avail, setAvail] = useState<[number, number] | null>(null);
  const [showAvail, setShowAvail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [sel, setSel] = useState(0);
  const [more, setMore] = useState(false);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [subMode, setSubMode] = useState(false);
  const [roadMin, setRoadMin] = useState<number | null>(null);
  const qRef = useRef<HTMLInputElement>(null);

  const search = useCallback(async (q: string, dur = duration, av = avail) => {
    if (!q.trim()) { setError("Type the customer's zip code or address."); qRef.current?.focus(); return; }
    setBusy(true); setError(null); setBooked(null); setSubMode(false); setMore(false);
    try {
      const r = await api<Result>("/api/options", { body: { query: q, duration: dur, rescheduleJobId: move?.id, avail: av } });
      setRes(r); setSel(0);
      setSubMode(r.sub.suggested && !move);
    } catch (e) {
      setRes(null);
      setError((e as Error).message);
    } finally { setBusy(false); }
  }, [duration, avail, move?.id]);

  useEffect(() => { if (move?.q) search(move.q, move.duration); else qRef.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { setRes(null); setBooked(null); setSubMode(false); setQuery(""); setError(null); window.history.replaceState(null, "", "/dispatch"); setTimeout(() => qRef.current?.focus(), 0); };

  const opt = res?.options[sel];
  const route: MapRoute | null = useMemo(() => {
    if (!opt) return null;
    let n = 0;
    return { color: opt.techColor, initials: initials(opt.techName), stops: opt.route.map((s) => ({ ...s, n: s.kind === "base" ? undefined : ++n })) };
  }, [opt]);
  const onRoad = useCallback((m: number | null) => setRoadMin(m), []);

  if (booked) return <Success booked={booked} crm={crm} isDemo={isDemo} onNext={reset} moving={!!move} />;

  const shown = res ? res.options.slice(0, more ? 6 : 3) : [];

  return (
    <>
      {move && (
        <div className="moving note">
          <span>Moving <b>{move.customer}</b>'s appointment. Pick a new time below.</span>
          <Link href="/calendar" className="link">Cancel</Link>
        </div>
      )}
      <form className="card search" onSubmit={(e) => { e.preventDefault(); search(query); }}>
        <label className="field">
          <span>Customer's zip code or address</span>
          <input ref={qRef} className="input q" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. 21212 or 12 Main St, Towson MD" autoComplete="off" enterKeyHint="search" aria-describedby={error ? "search-err" : undefined} />
        </label>
        <button className="btn big" disabled={busy} style={{ height: 56 }}>{busy ? <><span className="spin" />Checking routes</> : "Find the best time"}</button>
        <div className="dur">
          {showDur ? (
            <span className="dur-item">Time at the job
              <Select size="sm" autoOpen aria-label="Time at the job" value={duration}
                options={[...new Set([...DURATIONS, duration])].sort((x, y) => x - y).map((d) => ({ value: d, label: fmtDuration(d).replace(" 00m", "") }))}
                onChange={(d) => { setDuration(d); if (res) search(query, d); }} />
            </span>
          ) : (
            <span>Job takes {fmtDuration(duration).replace(" 00m", "")} · <button type="button" className="link" onClick={() => setShowDur(true)}>Change</button></span>
          )}
          <span className="dur-sep" aria-hidden>|</span>
          {showAvail ? (
            <span className="dur-item">Customer is home from
              <Select size="sm" autoOpen={!avail} aria-label="Customer is home from" placeholder="Pick" value={avail?.[0] ?? null}
                options={AV_HOURS.slice(0, -1).map((h) => ({ value: h, label: fmtTime(h) }))}
                onChange={(a) => { const next: [number, number] = [a, Math.max(a + 60, avail?.[1] ?? a + 180)]; setAvail(next); if (res) search(query, duration, next); }} />
              until
              <Select size="sm" aria-label="Customer is home until" placeholder="Pick" disabled={!avail} value={avail?.[1] ?? null}
                options={AV_HOURS.filter((h) => !avail || h > avail[0]).map((h) => ({ value: h, label: fmtTime(h) }))}
                onChange={(t) => { const next: [number, number] = [avail![0], t]; setAvail(next); if (res) search(query, duration, next); }} />
              <button type="button" className="link" onClick={() => { setAvail(null); setShowAvail(false); if (res) search(query, duration, null); }}>Any time</button>
            </span>
          ) : (
            <span>Customer is home any time · <button type="button" className="link" onClick={() => setShowAvail(true)}>Set hours</button></span>
          )}
        </div>
        {tryZips.length > 0 && !res && (
          <div className="tries"><span>Try a Maryland zip:</span>{tryZips.map((z) => <button type="button" key={z} onClick={() => { setQuery(z); search(z); }}>{z}</button>)}</div>
        )}
      </form>

      {error && <p className="err" id="search-err" role="alert" style={{ marginTop: 14 }}>{error}{/Set where/.test(error) && <> <Link href="/settings">Open Settings</Link></>}</p>}

      {res && (
        <div className="results">
          <div className="col">
            <div className="place">
              <h2>{res.place.label}</h2>
              <span className="muted small">{res.options.length ? `${res.options.length} good times found` : "No times found"}</span>
            </div>

            {res.outsideAvail && res.options.length > 0 && (
              <p className="note small" role="status">No technician can come while the customer is home ({fmtWindow(res.outsideAvail[0], res.outsideAvail[1])}). These are the closest times. Ask if any of them work.</p>
            )}
            <div role="radiogroup" aria-label="Times to offer" className="col" style={{ gap: 16, marginTop: 6 }}>
              {res.sub.suggested && !move && <SubCard reason={res.sub.reason} best selected={subMode} onPick={() => setSubMode(true)} />}
              {shown.map((o, i) => (
                <OptionCard key={`${o.techId}${o.day}${o.windowStart}`} o={o} best={i === 0 && !res.sub.suggested} low={o.match < res.subBelow} selected={!subMode && i === sel} onPick={() => { setSel(i); setSubMode(false); }} />
              ))}
              {res.options.length > 3 && <button type="button" className="link" onClick={() => setMore(!more)} style={{ justifySelf: "start" }}>{more ? "Show fewer times" : "Show more times"}</button>}
              {!res.sub.suggested && !move && <SubCard reason={res.sub.reason} selected={subMode} onPick={() => setSubMode(true)} />}
            </div>
          </div>

          <div className="col">
            {subMode && <SubForm place={res.place} reason={res.sub.reason || "Sent by the office."} onDone={(b) => setBooked(b)} />}
            {opt && !subMode && (
              <>
                <div className="card mapcard">
                  <div className="route-head">
                    <div>
                      <b>{opt.techName.split(" ")[0]}'s route · {fmtDay(opt.day)}</b>
                      <div className="muted small">{fmtDuration(opt.dayDriveMin)} driving{opt.addedDriveMin > 0 ? `, +${opt.addedDriveMin} min for this call` : ""}{roadMin ? ` · ${fmtDuration(roadMin)} by road` : ""}</div>
                    </div>
                    <a className="btn ghost" href={googleMapsUrl(opt.route)} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>
                  </div>
                  <MapView route={route} onRoadTime={onRoad} />
                  <RouteList route={opt.route} color={opt.techColor} />
                </div>
                <BookForm key={`${opt.techId}${opt.day}${opt.windowStart}`} opt={opt} res={res} duration={res.duration} moving={move} onBooked={setBooked} onTaken={(options) => { setRes({ ...res, options }); setSel(0); }} />
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function pctClass(m: number) { return m >= 75 ? "" : m >= 50 ? " mid" : " low"; }

function SubCard({ reason, best, selected, onPick }: { reason: string; best?: boolean; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={selected} aria-pressed={selected} className={`opt sub-opt${best ? " best-tag sug" : ""}`} onClick={onPick}>
      <div className="row1">
        <span className="av sub-av" aria-hidden>S</span>
        <span className="when"><b>Send to a sub-contractor</b><span>{best ? "Suggested for this call" : "If none of these times work"}</span></span>
      </div>
      <p className="why">{best ? reason : "Pass this customer to one of your sub-contractors. It goes to your Sub-contractors list."}</p>
    </button>
  );
}

function OptionCard({ o, best, low, selected, onPick }: { o: Option; best: boolean; low?: boolean; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={selected} aria-pressed={selected} className={`opt${best ? " best-tag" : ""}`} onClick={onPick}>
      <div className="row1">
        <span className="av" style={{ ["--tc" as string]: o.techColor }}>{initials(o.techName)}</span>
        <span className="when"><b>{fmtDay(o.day)}, {fmtWindow(o.windowStart, o.windowEnd)}</b><span>{o.techName} · {o.jobsThatDay ? `${o.jobsThatDay} other job${o.jobsThatDay > 1 ? "s" : ""} that day` : "open day"}</span></span>
        <span className={`pct${pctClass(o.match)}`}><b>{o.match}%</b><small>match</small></span>
      </div>
      <p className="why">{o.reason}</p>
      {low && <p className="small" style={{ color: "var(--warm)", margin: 0 }}>Low fit. A sub-contractor may be better.</p>}
      {(o.warnings.length > 0 || o.changes.length > 0 || o.outside) && (
        <div className="tags">
          {o.changes.length > 0 && <span className="chip acc">Re-plans the day's route</span>}
          {o.outside && <span className="chip warm">Outside the customer's hours</span>}
          {o.warnings.map((w) => <span key={w} className="chip warm">{w}</span>)}
        </div>
      )}
    </button>
  );
}

function RouteList({ route, color }: { route: Stop[]; color: string }) {
  let n = 0;
  return (
    <ol className="stops" style={{ ["--tc" as string]: color }}>
      {route.map((s, i) => {
        const isBase = s.kind === "base";
        const num = isBase ? null : ++n;
        return (
          <li key={i} className={s.kind === "new" ? "new" : undefined} tabIndex={0}>
            <span className={`dot${isBase ? " base" : ""}`}>{isBase ? "⌂" : num}</span>
            <span className="stop-name">
              {s.kind === "new" ? <><b>New customer</b> · {s.label}</> : isBase ? `${i === 0 ? "Starts" : "Ends"} at ${s.label}` : <>{s.customer && <b>{s.customer}</b>}{s.customer ? " · " : ""}{s.label}</>}
              {s.arrive != null && !isBase && <small className="eta">Arrives about {fmtTime(s.arrive)}{s.leave != null ? `, done by ${fmtTime(s.leave)}` : ""}</small>}
              {isBase && i > 0 && s.arrive != null && <small className="eta">Back about {fmtTime(s.arrive)}</small>}
            </span>
            {s.window ? <span className="win-pill">{fmtWindow(s.window[0], s.window[1])}</span>
              : isBase && i === 0 && s.leave != null ? <span className="t">Leaves {fmtTime(s.leave)}</span> : <span />}
          </li>
        );
      })}
    </ol>
  );
}

function BookForm({ opt, res, duration, moving, onBooked, onTaken }: {
  opt: Option; res: Result; duration: number; moving?: { id: string; customer: string };
  onBooked: (b: Booked) => void; onTaken: (o: Option[]) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState(res.place.precision === "address" ? res.place.label : "");
  const [jobType, setJobType] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const op = useRef(opId());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await api<Booked>("/api/book", { body: {
        opId: op.current, techId: opt.techId, day: opt.day, windowStart: opt.windowStart, duration, place: res.place, jobType, avail: res.avail,
        rescheduleJobId: moving?.id, customer: { name, phone, address, notes },
      } });
      onBooked(r);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && Array.isArray(e.data.options)) onTaken(e.data.options as Option[]);
      setErr((e as Error).message);
      op.current = opId();
    } finally { setBusy(false); }
  };

  const first = opt.techName.split(" ")[0];
  const label = `${moving ? "Move to" : "Book"} ${first} · ${fmtDay(opt.day)}, ${fmtWindow(opt.windowStart, opt.windowEnd)}`;
  return (
    <form className="card book" onSubmit={submit}>
      <h3>{moving ? `Move ${moving.customer}'s appointment` : "Book it"}</h3>
      {opt.changes.length > 0 && (
        <p className="ok small" style={{ fontWeight: 500 }}>
          To fit this in, {first}'s route that day is re-planned: {opt.changes.map((c) => `${c.customer || c.label} moves to about ${fmtTime(c.to)}`).join(", ")}. Every customer still gets the arrival window they were promised.
        </p>
      )}
      {!moving && (
        <>
          <div className="grid2">
            <label className="field"><span>Customer name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required /></label>
            <label className="field"><span>Phone</span><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" required /></label>
          </div>
          <label className="field"><span>Street address</span><input className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder={`Street, ${res.place.label}`} autoComplete="off" /></label>
          <div className="grid2">
            <label className="field"><span>Job type <small>(optional)</small></span><input className="input" value={jobType} onChange={(e) => setJobType(e.target.value)} placeholder="e.g. Chimney sweep" /></label>
            <label className="field"><span>Notes <small>(optional)</small></span><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Gate code, dog, etc." /></label>
          </div>
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn big block" disabled={busy}>{busy ? <><span className="spin" />{moving ? "Moving" : "Booking"}</> : label}</button>
      <p className="muted small" style={{ textAlign: "center" }}>Tell the customer: "{first} will arrive between {fmtTime(opt.windowStart)} and {fmtTime(opt.windowEnd)} on {fmtDay(opt.day, true)}."</p>
    </form>
  );
}

function SubForm({ place, reason, onDone }: { place: Place; reason: string; onDone: (b: Booked) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState(place.label);
  const [jobType, setJobType] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const op = useRef(opId());
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api<{ lead: { customer: string }; warning?: string }>("/api/sub", { body: { opId: op.current, name, phone, address, jobType, notes, reason } });
      onDone({ summary: `${r.lead.customer} was sent to a sub-contractor`, warnings: r.warning ? [r.warning] : [], option: null as unknown as Option, reordered: 0, sub: true });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="card book subcard" onSubmit={submit}>
      <b>Send to a sub-contractor</b>
      <p className="small">{reason} We'll label it "Sub-contractor" so it can be passed on.</p>
      <div className="grid2">
        <label className="field"><span>Customer name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label className="field"><span>Phone</span><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" required /></label>
      </div>
      <label className="field"><span>Address</span><input className="input" value={address} onChange={(e) => setAddress(e.target.value)} /></label>
      <div className="grid2">
        <label className="field"><span>Job type <small>(optional)</small></span><input className="input" value={jobType} onChange={(e) => setJobType(e.target.value)} /></label>
        <label className="field"><span>Notes <small>(optional)</small></span><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button className="btn warm" disabled={busy}>{busy ? <><span className="spin" />Saving</> : "Send to sub-contractor"}</button>
      </div>
    </form>
  );
}

function Success({ booked, crm, isDemo, onNext, moving }: { booked: Booked; crm: string; isDemo: boolean; onNext: () => void; moving: boolean }) {
  const o = booked.option;
  const router = useRouter();
  useEffect(() => { if (moving) router.refresh(); }, [moving, router]);
  return (
    <div className="card success" role="status">
      <div className="tick" aria-hidden>✓</div>
      <h2>{booked.sub ? "Sent to a sub-contractor" : moving ? "Appointment moved" : "Booked"}</h2>
      <p style={{ fontSize: 19 }}>{booked.summary}</p>
      {!booked.sub && <p className="muted">{isDemo ? "Saved in the demo calendar." : crm ? `It's in ${crm} now.` : "It's on the calendar."}{booked.reordered ? ` The route that day was re-planned around it (${booked.reordered} stop${booked.reordered > 1 ? "s" : ""} re-ordered, all still inside their windows).` : ""}</p>}
      {booked.sub && <p className="muted">You'll find it on the <Link href="/subcontractors">Sub-contractors</Link> page{crm ? `, and in ${crm} as a lead` : ""}, ready to send or export.</p>}
      {moving && !booked.sub && <p className="note warm-note"><b>Let the customer know.</b> They're on the <Link href="/messages">Texts</Link> page with a ready message, and stay there until you mark them as told.</p>}
      {booked.warnings.map((w) => <p key={w} className="note">{w}</p>)}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
        <button className="btn big" onClick={onNext} autoFocus>Next call</button>
        {o && <a className="btn ghost big" href={googleMapsUrl(o.route)} target="_blank" rel="noopener noreferrer">Route in Google Maps ↗</a>}
        <Link className="btn ghost big" href="/calendar">See calendar</Link>
      </div>
    </div>
  );
}
