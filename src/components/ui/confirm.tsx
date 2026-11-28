"use client";
import { useEffect, useRef, useState } from "react";

type Opts = { title: string; text?: string; ok?: string; cancel?: string | null; danger?: boolean };
type Req = Opts & { resolve: (v: boolean) => void };

let push: ((r: Req) => void) | null = null;

/** A styled replacement for window.confirm / window.alert. Resolves true when the user confirms. */
export function confirmDialog(o: Opts): Promise<boolean> {
  return new Promise((resolve) => {
    if (!push) { resolve(window.confirm(o.title)); return; }
    push({ ...o, resolve });
  });
}

export function alertDialog(title: string, text?: string) {
  return confirmDialog({ title, text, ok: "OK", cancel: null });
}

/** Rendered once in the root layout. */
export function ConfirmHost() {
  const [req, setReq] = useState<Req | null>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { push = setReq; return () => { push = null; }; }, []);
  useEffect(() => {
    if (!req) return;
    const prev = document.activeElement as HTMLElement | null;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") done(false); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [req]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = (v: boolean) => { req?.resolve(v); setReq(null); };
  if (!req) return null;
  return (
    <div className="modal-bg" onMouseDown={() => done(false)}>
      <div className="card modal ui-dialog" role="alertdialog" aria-modal="true" aria-labelledby="ui-dlg-t" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="ui-dlg-t">{req.title}</h2>
        {req.text && <p className="muted">{req.text}</p>}
        <div className="ui-dialog__actions">
          {req.cancel !== null && <button type="button" className="btn ghost" onClick={() => done(false)}>{req.cancel ?? "Cancel"}</button>}
          <button ref={okRef} type="button" className={`btn${req.danger ? " danger-solid" : ""}`} onClick={() => done(true)}>{req.ok ?? "OK"}</button>
        </div>
      </div>
    </div>
  );
}
