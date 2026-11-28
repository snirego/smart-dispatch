"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Chip, Field, Segmented, Textarea } from "./ui";
import { api } from "./client";
import { addDays, daysBetween, fmtDay, fmtWindow } from "@/lib/time";

type Stop = {
  jobId: string; customer: string; phone: string | null; label: string;
  promised: [number, number] | null; narrow: [number, number]; late: boolean;
  sent: { start: number; end: number; at: string } | null;
};
type Update = { jobId: string; customer: string; phone: string | null; techName: string | null; old: { day: string; start: number; end: number } | null; now: { day: string; start: number; end: number } };
type Data = { day: string; today: string; company: string; text: string; len: number; techs: Tech[] };
type Tech = { id: string; name: string; color: string; phone: string | null; stops: Stop[] };

const first = (s: string) => s.trim().split(/\s+/)[0] ?? s;

function fill(tpl: string, d: Data, techName: string, s: Stop) {
  const ahead = daysBetween(d.today, d.day);
  const day = ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : ahead > 1 && ahead < 7 ? `on ${fmtDay(d.day, true).split(",")[0]}` : `on ${fmtDay(d.day, true)}`;
  return tpl
    .replace(/\{name\}/g, first(s.customer))
    .replace(/\{company\}/g, d.company)
    .replace(/\{tech\}/g, first(techName))
    .replace(/\{day\}/g, day)
    .replace(/\{time\}/g, fmtWindow(s.narrow[0], s.narrow[1]))
    .replace(/(\w)\.\.(\s|$)/g, "$1.$2");
}

/** Digits for WhatsApp; a 10-digit number is taken as US/Canada. */
const waNumber = (p: string) => { const d = p.replace(/\D/g, ""); return d.length === 10 ? `1${d}` : d; };
const waLink = (phone: string | null, text: string) => `https://wa.me/${phone ? waNumber(phone) : ""}?text=${encodeURIComponent(text).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

/** One message for the technician: each customer with a tap-to-send WhatsApp link. */
function techList(d: Data, t: Tech) {
  const ahead = daysBetween(d.today, d.day);
  const when = ahead === 1 ? "tomorrow" : `for ${fmtDay(d.day, true)}`;
  const lines = t.stops.map((s, i) => {
    const head = `${i + 1}. ${s.customer} · ${fmtWindow(s.narrow[0], s.narrow[1])}${s.label ? ` · ${s.label}` : ""}`;
    return s.phone ? `${head}\nTap to text: ${waLink(s.phone, fill(d.text, d, t.name, s))}` : `${head}\n(no phone number)`;
  });
  return `Hi ${first(t.name)}, here are your customers ${when}. Tap each link to send them their arrival time on WhatsApp:\n\n${lines.join("\n\n")}`;
}

function dayWord(today: string, day: string, on = true) {
  const ahead = daysBetween(today, day);
  return ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : `${on ? "on " : ""}${fmtDay(day, true)}`;
}

/** Customers whose appointment changed. Stays on screen until the office marks each one as told. */
function ToTell({ today, company, onToast }: { today: string; company: string; onToast: (t: string) => void }) {
  const router = useRouter();
  const [list, setList] = useState<Update[] | null>(null);
  const load = useCallback(async () => { try { setList((await api<{ updates: Update[] }>("/api/updates")).updates); } catch { setList([]); } }, []);
  useEffect(() => { load(); }, [load]);
  if (!list?.length) return null;
  const done = async (u: Update) => {
    setList((l) => l && l.filter((x) => x.jobId !== u.jobId));
    try { await api("/api/updates", { body: { jobId: u.jobId, done: true } }); router.refresh(); onToast(`${first(u.customer)} is marked as told.`); } catch (e) { onToast((e as Error).message); load(); }
  };
  return (
    <div className="card totell" role="region" aria-label="Customers to tell about a change">
      <div className="totell__head"><b>Tell {list.length === 1 ? "this customer" : `these ${list.length} customers`} about the change</b><span className="muted small">Stays here until you mark each one as told.</span></div>
      {list.map((u) => {
        const text = `Hi ${first(u.customer)}, this is ${company}. Your appointment has moved to ${dayWord(today, u.now.day)} between ${fmtWindow(u.now.start, u.now.end)}. Reply to this message if that doesn't work for you.`.replace(/(\w)\.\.(\s|$)/g, "$1.$2");
        return (
          <div key={u.jobId} className="totell__row">
            <div className="msg-who">
              <b>{u.customer}</b>
              <span className="small">
                {u.old ? <><s className="muted">{fmtDay(u.old.day)} {fmtWindow(u.old.start, u.old.end)}</s> → </> : null}
                <b>{fmtDay(u.now.day)} {fmtWindow(u.now.start, u.now.end)}</b>{u.techName ? <span className="muted"> · {first(u.techName)}</span> : null}
              </span>
            </div>
            <div className="msg-act">
              {u.phone ? (
                <>
                  <a className="btn ghost small" href={`tel:${u.phone}`}>Call</a>
                  <a className="btn ghost small" href={`sms:${u.phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(text)}`}>Text</a>
                  <a className="btn ghost small" href={waLink(u.phone, text)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                </>
              ) : <span className="muted small">No phone number</span>}
              <button className="btn small" onClick={() => done(u)}>Mark as told</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Messages({ day }: { day: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [len, setLen] = useState(60);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const d = await api<Data>(`/api/notify${day ? `?day=${day}` : ""}`); setData(d); setDraft(d.text); setLen(d.len); }
    catch (e) { setErr((e as Error).message); }
  }, [day]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);

  const counts = useMemo(() => {
    let all = 0, done = 0, again = 0;
    data?.techs.forEach((t) => t.stops.forEach((s) => {
      if (!s.phone) return;
      all++;
      if (s.sent && (s.sent.start !== s.narrow[0] || s.sent.end !== s.narrow[1])) again++;
      else if (s.sent) done++;
    }));
    return { all, done, again };
  }, [data]);

  if (err) return <p className="err">{err}</p>;
  if (!data) return <div className="empty"><span className="spin" />Loading</div>;

  const go = (d: string) => router.push(`/messages?day=${d}`);
  const mark = async (s: Stop, on: boolean) => {
    const win = on ? s.narrow : null;
    setData((d) => d && { ...d, techs: d.techs.map((t) => ({ ...t, stops: t.stops.map((x) => x.jobId === s.jobId ? { ...x, sent: win ? { start: win[0], end: win[1], at: new Date().toISOString() } : null } : x) })) });
    try { await api("/api/notify", { body: { day: data.day, jobId: s.jobId, window: win } }); } catch (e) { setToast((e as Error).message); load(); }
  };
  const saveText = async () => {
    setSaving(true);
    try {
      await api("/api/workspace", { method: "PUT", body: { prefs: { notifyText: draft, notifyLen: len } } });
      setEditing(false); setToast("Message saved."); await load();
    } catch (e) { setToast((e as Error).message); } finally { setSaving(false); }
  };

  const ahead = daysBetween(data.today, data.day);
  const total = data.techs.reduce((n, t) => n + t.stops.length, 0);

  return (
    <div className="msgs">
      <div className="cal-top">
        <div>
          <h1>Arrival texts</h1>
          <p className="muted small">Give each customer a shorter arrival time, based on the final route. Text them yourself, or send the list to the technician.</p>
        </div>
        <div className="weeknav">
          <button onClick={() => go(addDays(data.day, -1))} aria-label="Previous day">‹</button>
          <span>{ahead === 1 ? "Tomorrow, " : ahead === 0 ? "Today, " : ""}{fmtDay(data.day, ahead > 1 || ahead < 0)}</span>
          <button onClick={() => go(addDays(data.day, 1))} aria-label="Next day">›</button>
        </div>
      </div>

      <ToTell today={data.today} company={data.company} onToast={setToast} />

      <div className="msgs-sum">
        {total === 0 ? <span>No appointments this day.</span> : (
          <span><b>{counts.done}</b> of {counts.all} customers texted{counts.again ? <> · <em className="bad">{counts.again} need a new text</em></> : null}</span>
        )}
        {!editing && <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Edit the message</Button>}
      </div>

      {editing && (
        <div className="card msgs-edit">
          <Field label="Message" hint="{name}, {tech}, {day}, {time} and {company} are filled in for each customer.">
            <Textarea rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={600} />
          </Field>
          <div className="msgs-edit__row">
            <span className="muted small">Time range to give</span>
            <Segmented aria-label="Time range" size="sm" value={len} onChange={setLen} options={[{ value: 30, label: "30 min" }, { value: 60, label: "1 hour" }, { value: 90, label: "1.5 hours" }, { value: 120, label: "2 hours" }]} />
          </div>
          <div className="msgs-edit__row end">
            <Button variant="ghost" onClick={() => { setEditing(false); setDraft(data.text); setLen(data.len); }}>Cancel</Button>
            <Button onClick={saveText} loading={saving}>Save</Button>
          </div>
        </div>
      )}

      {data.techs.map((t) => (
        <div key={t.id} className="card msgs-tech" style={{ ["--tc" as string]: t.color }}>
          <div className="msgs-tech__head">
            <span className="msgs-dot" />{t.name}<span className="muted small">{t.stops.length} stop{t.stops.length === 1 ? "" : "s"}</span>
            <a className="btn ghost small" href={waLink(t.phone, techList(data, t))} target="_blank" rel="noopener noreferrer" title={t.phone ? `Opens WhatsApp to ${t.phone}` : "Opens WhatsApp, then pick the technician"}>Send list to {first(t.name)}</a>
            <button className="link small" onClick={async () => { try { await navigator.clipboard.writeText(techList(data, t)); setToast(`${first(t.name)}'s list is copied.`); } catch { setToast("Couldn't copy. Use the WhatsApp button instead."); } }}>Copy</button>
          </div>
          {t.stops.map((s, i) => {
            const text = fill(data.text, data, t.name, s);
            const changed = !!s.sent && (s.sent.start !== s.narrow[0] || s.sent.end !== s.narrow[1]);
            const sms = s.phone ? `sms:${s.phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(text)}` : null;
            const wa = s.phone ? waLink(s.phone, text) : null;
            return (
              <div key={s.jobId} className={`msg-row${s.sent && !changed ? " done" : ""}`}>
                <span className="msg-n">{i + 1}</span>
                <div className="msg-who">
                  <b>{s.customer}</b>
                  <span className="muted small">{s.label}{s.promised ? ` · booked ${fmtWindow(s.promised[0], s.promised[1])}` : ""}</span>
                </div>
                <div className="msg-time">
                  <span className="win-pill">{fmtWindow(s.narrow[0], s.narrow[1])}</span>
                  {s.late && <span className="msg-late">Later than booked</span>}
                </div>
                <div className="msg-act">
                  {!s.phone ? <span className="muted small">No phone number</span>
                    : s.sent && !changed ? (
                      <><Chip tone="accent">Sent ✓</Chip><button className="link small" onClick={() => mark(s, false)}>Undo</button></>
                    ) : (
                      <>
                        {changed && <Chip tone="warm">Time changed · was {fmtWindow(s.sent!.start, s.sent!.end)}</Chip>}
                        <a className="btn small" href={sms!} onClick={() => mark(s, true)}>Text</a>
                        <a className="btn ghost small" href={wa!} target="_blank" rel="noopener noreferrer" onClick={() => mark(s, true)}>WhatsApp</a>
                      </>
                    )}
                </div>
                <p className="msg-preview">{text}</p>
              </div>
            );
          })}
        </div>
      ))}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
