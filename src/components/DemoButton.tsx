"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function DemoButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button className="btn ghost big" disabled={busy} onClick={async () => {
      setBusy(true);
      await fetch("/api/demo", { method: "POST" });
      router.push("/dispatch");
      router.refresh();
    }}>{busy ? <><span className="spin" />Opening demo</> : "Try it with demo data"}</button>
  );
}
