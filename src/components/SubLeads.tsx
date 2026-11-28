"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SubLead, Subcontractor } from "@/lib/types";
import { api } from "./client";

type Tab = "new" | "sent" | "done" | "all";
type Data = { leads: SubLead[]; subcontractors: Subcontractor[]; company: string };

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const today = () => new Date().toISOString().slice(0, 10);

function leadLines(l: SubLead, i?: number) {
  return [
    `${i != null ? `${i + 1}. ` : ""}${l.customer} · ${l.phone}`,
    l.address ? `   ${l.address}` : "",
    `   ${l.type}${l.duration ? ` (${Math.round(l.duration / 6) / 10}h)` : ""}${l.notes ? ` · ${l.notes}` : ""}`,
  ].filter(Boolean).join("\n");
}

function messageFor(leads: SubLead[], company: string, subName?: string) {
  return `Hi${subName ? ` ${subName}` : ""}, ${company} has ${leads.length === 1 ? "a job" : `${leads.length} jobs`} for you:\n\n${leads.map(leadLines).join("\n\n")}\n\nPlease contact the customer${leads.length > 1 ? "s" : ""} directly to schedule. Thank you!`;
}

function toCsv(leads: SubLead[]) {
  const head = ["Customer", "Phone", "Email", "Address", "Job type", "Job length (min)", "Notes", "Why sub-contractor", "Added", "Status", "Sent to"];
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = leads.map((l) => [l.customer, l.phone, l.email, l.address, l.type, l.duration, l.notes, l.reason, l.createdAt.slice(0, 10), l.status, l.sentTo]);
  return "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

function download(name: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function printSheet(leads: SubLead[], company: string, subName?: string) {
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Jobs for ${esc(subName ?? "sub-contractor")}</title>
  <style>body{font:14px/1.45 Inter,system-ui,sans-serif;color:#13211E;margin:32px}h1{font-size:22px;margin:0 0 4px}p{margin:0 0 18px;color:#5A6B67}
  table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid #D6DEDB;vertical-align:top}th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#5A6B67}
  td b{display:block}.n{color:#5A6B67;width:24px}@media print{body{margin:12mm}}</style></head><body>
  <h1>${esc(company)} · Jobs${subName ? ` for ${esc(subName)}` : ""}</h1><p>${new Date().toLocaleDateString(undefined, { dateStyle: "long" })} · ${leads.length} job${leads.length === 1 ? "" : "s"}</p>
  <table><thead><tr><th></th><th>Customer</th><th>Address</th><th>Job</th><th>Notes</th></tr></thead><tbody>
  ${leads.map((l, i) => `<tr><td class="n">${i + 1}</td><td><b>${esc(l.customer)}</b>${esc(l.phone)}${l.email ? `<br>${esc(l.email)}` : ""}</td><td>${esc(l.address)}</td><td>${esc(l.type)}${l.duration ? `<br>${Math.round(l.duration / 6) / 10}h` : ""}</td><td>${esc(l.notes)}</td></tr>`).join("")}
  </tbody></table><script>window.onload=()=>{window.print()}</script></body></html>`);
  w.document.close();
  return true;
}

export default function SubLeads() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("new");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState(false);
  const toastT = useRef<ReturnType<typeof setTimeout>>(undefined);

  const say = (t: string) => { setToast(t); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(null), 3500); };
  const load = useCallback(async () => {
    try { setData(await api<Data>("/api/sub")); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const c = { new: 0, sent: 0, done: 0, all: 0 };
    data?.leads.forEach((l) => { c[l.status]++; c.all++; });
    return c;
  }, [data]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.leads ?? []).filter((l) => (tab === "all" || l.status === tab) && (!needle || [l.customer, l.phone, l.address, l.type, l.notes, l.sentTo].some((v) => v?.toLowerCase().includes(needle))));
  }, [data, tab, q]);

  const selected = useMemo(() => (data?.leads ?? []).filter((l) => sel.has(l.id)), [data, sel]);
  const allShownSelected = shown.length > 0 && shown.every((l) => sel.has(l.id));
  const someShownSelected = shown.some((l) => sel.has(l.id));
  const headBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (headBox.current) headBox.current.indeterminate = someShownSelected && !allShownSelected; }, [someShownSelected, allShownSelected]);

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSel((s) => { const n = new Set(s); if (allShownSelected) shown.forEach((l) => n.delete(l.id)); else shown.forEach((l) => n.add(l.id)); return n; });

  const patch = async (status: "new" | "sent" | "done", sentTo?: string) => {
    const ids = [...sel];
    await api("/api/sub", { method: "PATCH", body: { ids, status, sentTo } });
    await load();
    return ids.length;
  };

  if (err) return <p className="err">{err}</p>;
  if (!data) return <div className="empty"><span className="spin" />Loading leads</div>;

  return (
    <div className={`subs${selected.length ? " has-bar" : ""}`}>
      <div className="cal-top">
        <div>
          <h1>Sub-contractor leads</h1>
          <p className="muted small">Calls no technician could take. Select them, then send or export.</p>
        </div>
        <button className="btn" onClick={() => setAdding(true)}>+ Add a lead</button>
      </div>

      <div className="subs-tools">
        <div className="seg" role="tablist" aria-label="Show">
          {(["new", "sent", "done", "all"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t === "new" ? "New" : t === "sent" ? "Sent" : t === "done" ? "Done" : "All"} <span className="cnt">{counts[t]}</span>
            </button>
          ))}
        </div>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, town" aria-label="Search leads" style={{ maxWidth: 320 }} />
      </div>

      <div className="card subs-table" role="table" aria-label="Sub-contractor leads">
        <div className="lhead" role="row">
          <label className="cb" role="columnheader"><input ref={headBox} type="checkbox" checked={allShownSelected} onChange={toggleAll} aria-label="Select all shown" disabled={!shown.length} /></label>
          <span role="columnheader">Customer</span><span role="columnheader">Where</span><span role="columnheader">Job</span><span role="columnheader">Why</span><span role="columnheader">Status</span>
        </div>
        {shown.length === 0 && (
          <div className="empty">
            {q ? "No leads match your search." : tab === "new" ? <>No new leads. When nobody on your team fits a call, the booking screen offers <b>Send to a sub-contractor</b>.</> : "Nothing here yet."}
          </div>
        )}
        {shown.map((l) => (
          <div key={l.id} role="row" className={`lrow${sel.has(l.id) ? " on" : ""}`} onClick={(e) => { if ((e.target as HTMLElement).closest("a,input")) return; toggle(l.id); }}>
            <label className="cb" role="cell"><input type="checkbox" checked={sel.has(l.id)} onChange={() => toggle(l.id)} aria-label={`Select ${l.customer}`} /></label>
            <span role="cell" className="who"><b>{l.customer}</b><a href={`tel:${l.phone}`}>{l.phone}</a></span>
            <span role="cell">{l.address || <span className="muted">No address</span>}</span>
            <span role="cell">{l.type}{l.notes && <small className="muted" title={l.notes}>{l.notes}</small>}</span>
            <span role="cell" className="muted small">{l.reason || "Added by the office"}<small>Added {fmtDate(l.createdAt)}</small></span>
            <span role="cell"><StatusPill l={l} /></span>
          </div>
        ))}
      </div>

      {selected.length > 0 && (
        <div className="actionbar" role="toolbar" aria-label="Selected leads">
          <b>{selected.length} selected</b>
          <button className="btn" onClick={() => setSending(true)}>Send to sub-contractor</button>
          <div className="menu-wrap">
            <button className="btn ghost" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>Export ▾</button>
            {menu && (
              <div className="menu" role="menu" onMouseLeave={() => setMenu(false)}>
                <button role="menuitem" onClick={() => { download(`sub-contractor-leads-${today()}.csv`, toCsv(selected)); setMenu(false); say(`Downloaded ${selected.length} lead${selected.length > 1 ? "s" : ""} for Excel`); }}>Excel / Google Sheets (.csv)</button>
                <button role="menuitem" onClick={() => { setMenu(false); if (!printSheet(selected, data.company)) say("Allow pop-ups to print"); }}>Print or save as PDF</button>
                <button role="menuitem" onClick={async () => { await navigator.clipboard.writeText(messageFor(selected, data.company)); setMenu(false); say("Copied. Paste it into a text, WhatsApp or email."); }}>Copy as text</button>
              </div>
            )}
          </div>
          <button className="btn ghost" onClick={async () => { const n = await patch("done"); setSel(new Set()); say(`Marked ${n} as done`); }}>Mark done</button>
          {selected.some((l) => l.status !== "new") && <button className="btn ghost" onClick={async () => { const n = await patch("new"); say(`Moved ${n} back to New`); }}>Move to New</button>}
          <button className="btn ghost danger" onClick={async () => {
            if (!window.confirm(`Delete ${selected.length} lead${selected.length > 1 ? "s" : ""}? This can't be undone.`)) return;
            await api("/api/sub", { method: "DELETE", body: { ids: [...sel] } }); setSel(new Set()); await load(); say("Deleted");
          }}>Delete</button>
          <button className="link small" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}

      {sending && <SendDialog leads={selected} data={data} onClose={() => setSending(false)} onSent={async (name, how) => {
        const n = await patch("sent", name); setSending(false); setSel(new Set()); setTab("sent");
        say(`${how}. ${n} lead${n > 1 ? "s" : ""} marked as sent to ${name}.`);
      }} onSubsChanged={load} />}
      {adding && <AddLead onClose={() => setAdding(false)} onAdded={async () => { setAdding(false); setTab("new"); await load(); say("Lead added"); }} />}
      {toast && <div className="toast" role="status">{toast}</div>}

      <SubDirectory subs={data.subcontractors} onChanged={load} />
    </div>
  );
}

function StatusPill({ l }: { l: SubLead }) {
  if (l.status === "new") return <span className="chip warm">New</span>;
  if (l.status === "done") return <span className="chip">Done</span>;
  return <span className="chip acc" title={l.sentAt ? new Date(l.sentAt).toLocaleString() : undefined}>Sent{l.sentTo ? ` to ${l.sentTo}` : ""}</span>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="card modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>{title}</h2><button className="btn ghost" onClick={onClose} aria-label="Close" style={{ padding: "6px 12px" }}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

function SendDialog({ leads, data, onClose, onSent, onSubsChanged }: { leads: SubLead[]; data: Data; onClose: () => void; onSent: (name: string, how: string) => Promise<void>; onSubsChanged: () => Promise<void> }) {
  const [pick, setPick] = useState<string>(data.subcontractors[0]?.id ?? "new");
  const [nn, setNn] = useState({ name: "", phone: "", email: "" });
  const [err, setErr] = useState<string | null>(null);
  const sub = data.subcontractors.find((s) => s.id === pick);
  const target = sub ?? (nn.name.trim() ? { id: "", name: nn.name.trim(), phone: nn.phone.trim(), email: nn.email.trim() } : null);
  const [text, setText] = useState(() => messageFor(leads, data.company, sub?.name));
  const [edited, setEdited] = useState(false);
  useEffect(() => { if (!edited) setText(messageFor(leads, data.company, target?.name)); }, [target?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const ensure = async () => {
    if (!target) { setErr("Choose a sub-contractor or type a name."); return null; }
    if (!sub) { await api("/api/subcontractors", { body: nn }); await onSubsChanged(); }
    return target;
  };
  const digits = (target?.phone ?? "").replace(/\D/g, "");
  const wa = digits ? `https://wa.me/${digits.length === 10 ? `1${digits}` : digits}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
  const mail = `mailto:${encodeURIComponent(target?.email ?? "")}?subject=${encodeURIComponent(`${leads.length} job${leads.length > 1 ? "s" : ""} from ${data.company}`)}&body=${encodeURIComponent(text)}`;
  const go = async (how: string, act: () => void | Promise<void>) => {
    setErr(null);
    try { const t = await ensure(); if (!t) return; await act(); await onSent(t.name, how); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <Modal title={`Send ${leads.length} lead${leads.length > 1 ? "s" : ""}`} onClose={onClose}>
      <div className="field"><span>To which sub-contractor?</span></div>
      <div className="choice">
        {data.subcontractors.map((s) => (
          <label key={s.id}><input type="radio" name="sub" checked={pick === s.id} onChange={() => setPick(s.id)} /><span><b>{s.name}</b><small>{[s.phone, s.email].filter(Boolean).join(" · ") || "No contact saved"}</small></span></label>
        ))}
        <label><input type="radio" name="sub" checked={pick === "new"} onChange={() => setPick("new")} /><span><b>Someone new</b>
          {pick === "new" && (
            <span className="grid3" onClick={(e) => e.preventDefault()}>
              <input className="input" placeholder="Name" value={nn.name} onChange={(e) => setNn({ ...nn, name: e.target.value })} aria-label="Sub-contractor name" />
              <input className="input" placeholder="Phone" inputMode="tel" value={nn.phone} onChange={(e) => setNn({ ...nn, phone: e.target.value })} aria-label="Sub-contractor phone" />
              <input className="input" placeholder="Email" type="email" value={nn.email} onChange={(e) => setNn({ ...nn, email: e.target.value })} aria-label="Sub-contractor email" />
            </span>
          )}
        </span></label>
      </div>
      <label className="field"><span>Message</span><textarea className="input" rows={8} value={text} onChange={(e) => { setText(e.target.value); setEdited(true); }} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="send-row">
        <button className="btn" onClick={() => go("Opened WhatsApp", () => { window.open(wa, "_blank", "noopener"); })}>WhatsApp</button>
        <button className="btn" onClick={() => go("Opened your email", () => { window.location.href = mail; })}>Email</button>
        <button className="btn ghost" onClick={() => go("Copied the message", () => navigator.clipboard.writeText(text))}>Copy message</button>
        <button className="btn ghost" onClick={() => go("Downloaded the file", () => download(`jobs-for-${(target?.name ?? "sub").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${today()}.csv`, toCsv(leads)))}>Download file</button>
        <button className="btn ghost" onClick={() => go("Opened the print sheet", () => { printSheet(leads, data.company, target?.name); })}>Print / PDF</button>
      </div>
      <p className="muted small">After you send, these leads move to <b>Sent</b> with the sub-contractor's name.</p>
    </Modal>
  );
}

function AddLead({ onClose, onAdded }: { onClose: () => void; onAdded: () => Promise<void> }) {
  const [f, setF] = useState({ name: "", phone: "", address: "", jobType: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="Add a lead" onClose={onClose}>
      <form style={{ display: "grid", gap: 12 }} onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await api("/api/sub", { body: { ...f, reason: "Added by the office" } }); await onAdded(); } catch (e) { setErr((e as Error).message); setBusy(false); }
      }}>
        <div className="grid2">
          <label className="field"><span>Customer name</span><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="field"><span>Phone</span><input className="input" required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        </div>
        <label className="field"><span>Address</span><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
        <div className="grid2">
          <label className="field"><span>Job type</span><input className="input" value={f.jobType} onChange={(e) => setF({ ...f, jobType: e.target.value })} /></label>
          <label className="field"><span>Notes</span><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn big" disabled={busy}>{busy ? <><span className="spin" />Saving</> : "Add lead"}</button>
      </form>
    </Modal>
  );
}

function SubDirectory({ subs, onChanged }: { subs: Subcontractor[]; onChanged: () => Promise<void> }) {
  const [f, setF] = useState({ name: "", phone: "", email: "" });
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="card sec" style={{ marginTop: 24 }} aria-labelledby="dir">
      <h2 id="dir">Your sub-contractors</h2>
      <p className="hint">Save them once, then send leads in two clicks.</p>
      {subs.map((s) => (
        <div key={s.id} className="sublist-row">
          <span><b>{s.name}</b> <span className="muted small">{[s.phone, s.email].filter(Boolean).join(" · ")}</span></span>
          <button className="link small" style={{ color: "var(--muted)" }} onClick={async () => { if (window.confirm(`Remove ${s.name}?`)) { await api(`/api/subcontractors?id=${s.id}`, { method: "DELETE" }); await onChanged(); } }}>Remove</button>
        </div>
      ))}
      <form className="grid3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        try { await api("/api/subcontractors", { body: f }); setF({ name: "", phone: "", email: "" }); await onChanged(); } catch (e) { setErr((e as Error).message); }
      }}>
        <input className="input" placeholder="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Name" />
        <input className="input" placeholder="Phone" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} aria-label="Phone" />
        <input className="input" placeholder="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-label="Email" />
        <button className="btn ghost">Save</button>
      </form>
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
