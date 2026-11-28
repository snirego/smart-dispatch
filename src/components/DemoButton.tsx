"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function DemoButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  return (
    <>
      <button className="btn ghost big" disabled={busy} onClick={async () => {
        setBusy(true); setErr(false);
        const r = await fetch("/api/demo", { method: "POST" }).catch(() => null);
        if (!r?.ok) { setErr(true); setBusy(false); return; }
        router.push("/dispatch");
        router.refresh();
      }}>{busy ? <><span className="spin" />Opening demo</> : "Try the demo"}</button>
      {err && <p className="err" role="alert" style={{ flexBasis: "100%" }}>The demo couldn't open. Please try again.</p>}
    </>
  );
}
