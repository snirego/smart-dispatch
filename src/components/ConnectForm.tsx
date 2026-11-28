"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./client";

export default function ConnectForm() {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try {
        await api("/api/connect", { body: { crm: "workiz", key, secret } });
        router.push("/settings?welcome=workiz");
        router.refresh();
      } catch (e) { setErr((e as Error).message); setBusy(false); }
    }}>
      <label className="field"><span>Workiz API key</span><input className="input" value={key} onChange={(e) => setKey(e.target.value)} required autoComplete="off" spellCheck={false} style={{ fontFamily: "ui-monospace, monospace" }} /></label>
      {showSecret
        ? <label className="field"><span>API secret</span><input className="input" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" spellCheck={false} style={{ fontFamily: "ui-monospace, monospace" }} /><small>Only older Workiz keys come with a secret.</small></label>
        : <button type="button" className="link small" style={{ justifySelf: "start" }} onClick={() => setShowSecret(true)}>Workiz also gave me a secret</button>}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn big" disabled={busy}>{busy ? <><span className="spin" />Checking with Workiz</> : "Connect"}</button>
    </form>
  );
}
