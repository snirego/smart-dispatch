"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./client";

export default function AuthForm({ mode }: { mode: "signup" | "login" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [company, setCompany] = useState("");
  const [crm, setCrm] = useState<"native" | "workiz">("native");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const r = await api<{ next: string }>(`/api/auth/${mode}`, { body: mode === "signup" ? { email, password, company, crm, tz } : { email, password } });
      router.push(r.next); router.refresh();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
      {mode === "signup" && <label className="field"><span>Company name</span><input className="input" value={company} onChange={(e) => setCompany(e.target.value)} required autoComplete="organization" placeholder="e.g. Chesapeake Chimney" /></label>}
      <label className="field"><span>Email</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
      <label className="field"><span>Password</span><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "signup" ? 8 : undefined} autoComplete={mode === "signup" ? "new-password" : "current-password"} />{mode === "signup" && <small>At least 8 characters.</small>}</label>
      {mode === "signup" && (
        <fieldset className="choice" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field" style={{ marginBottom: 8 }}><span>Where do you keep your schedule?</span></legend>
          <label><input type="radio" name="crm" checked={crm === "native"} onChange={() => setCrm("native")} /><span><b>Right here in Smart Dispatch</b><small>Start from scratch. Add your technicians and book jobs here. No other software needed.</small></span></label>
          <label><input type="radio" name="crm" checked={crm === "workiz"} onChange={() => setCrm("workiz")} /><span><b>In Workiz</b><small>Keep using Workiz. We read your schedule and put every booking into it.</small></span></label>
          <p className="muted small">More CRMs are coming. You can switch later in Settings.</p>
        </fieldset>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn big" disabled={busy}>{busy ? <><span className="spin" />{mode === "signup" ? "Creating your account" : "Logging in"}</> : mode === "signup" ? "Create account" : "Log in"}</button>
    </form>
  );
}
