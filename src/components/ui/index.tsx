"use client";
/**
 * Smart Dispatch design system. Every screen builds from these parts instead of
 * plain browser controls, so they look the same everywhere and in both themes.
 */
import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* ---------- Button ---------- */

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "warm" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
  block?: boolean;
  loading?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = "primary", size = "md", block, loading, className, children, disabled, type = "button", ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={cx("btn", variant === "secondary" && "ghost", variant === "warm" && "warm", variant === "danger" && "ghost danger", variant === "ghost" && "plain", size === "lg" && "big", size === "sm" && "small", block && "block", className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading && <span className="spin" aria-hidden />}
      {children}
    </button>
  );
});

/* ---------- Text inputs ---------- */

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { size?: never; big?: boolean }>(function Input({ className, big, ...rest }, ref) {
  return <input ref={ref} className={cx("input", big && "q", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx("input", className)} {...rest} />;
});

export function Field({ label, hint, optional, children, className }: { label: React.ReactNode; hint?: React.ReactNode; optional?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx("field", className)}>
      <span>{label}{optional && <small> (optional)</small>}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/* ---------- Select (custom listbox) ---------- */

export type SelectOption<T extends string | number> = { value: T; label: string; hint?: string };

type SelectProps<T extends string | number> = {
  value: T | null;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  "aria-label"?: string;
  placeholder?: string;
  disabled?: boolean;
  size?: "sm" | "md" | "lg";
  autoOpen?: boolean;
  className?: string;
  style?: React.CSSProperties;
};

export function Select<T extends string | number>({ value, options, onChange, placeholder = "Choose", disabled, size = "md", autoOpen, className, style, ...aria }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ s: "", t: 0 });
  const id = useId();
  const idx = options.findIndex((o) => o.value === value);
  const current = idx >= 0 ? options[idx] : null;

  const openList = useCallback(() => {
    if (disabled) return;
    const r = btn.current?.getBoundingClientRect();
    setUp(!!r && window.innerHeight - r.bottom < 280 && r.top > 280);
    setActive(Math.max(0, idx));
    setOpen(true);
  }, [disabled, idx]);

  useEffect(() => { if (autoOpen) { btn.current?.focus(); openList(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!btn.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = list.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (i: number) => { const o = options[i]; if (o) onChange(o.value); setOpen(false); btn.current?.focus(); };

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    const k = e.key;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(k)) { e.preventDefault(); openList(); }
      return;
    }
    if (k === "Escape" || k === "Tab") { setOpen(false); return; }
    if (k === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    else if (k === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (k === "Home") { e.preventDefault(); setActive(0); }
    else if (k === "End") { e.preventDefault(); setActive(options.length - 1); }
    else if (k === "Enter" || k === " ") { e.preventDefault(); pick(active); }
    else if (k.length === 1) {
      const now = Date.now();
      typed.current = { s: (now - typed.current.t < 700 ? typed.current.s : "") + k.toLowerCase(), t: now };
      const j = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.s));
      if (j >= 0) setActive(j);
    }
  };

  return (
    <div className={cx("ui-select", `ui-select--${size}`, open && "is-open", className)} style={style}>
      <button ref={btn} type="button" className="ui-select__btn" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKey} {...aria}>
        <span className={cx("ui-select__value", !current && "is-placeholder")}>{current?.label ?? placeholder}</span>
        <svg className="ui-select__chev" width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <ul ref={list} id={id} role="listbox" className={cx("ui-select__list", up && "is-up")} aria-activedescendant={`${id}-${active}`} tabIndex={-1}>
          {options.map((o, i) => (
            <li key={String(o.value)} id={`${id}-${i}`} role="option" aria-selected={o.value === value} className={cx("ui-select__opt", i === active && "is-active")} onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(i); }}>
              <span>{o.label}</span>
              {o.hint && <small>{o.hint}</small>}
              {o.value === value && <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="ui-select__tick"><path d="M2.5 7.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- Number stepper ---------- */

export function Stepper({ value, onChange, min = 0, max = 999, step = 1, suffix, "aria-label": label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string; "aria-label": string }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  return (
    <div className="ui-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Less`} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>−</button>
      <input inputMode="decimal" value={text} aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={() => { const n = Number(text); if (Number.isFinite(n)) onChange(clamp(n)); else setText(String(value)); }} onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); onChange(clamp(value + step)); } if (e.key === "ArrowDown") { e.preventDefault(); onChange(clamp(value - step)); } if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      {suffix && <span className="ui-stepper__suffix">{suffix}</span>}
      <button type="button" aria-label={`More`} disabled={value >= max} onClick={() => onChange(clamp(value + step))}>+</button>
    </div>
  );
}

/* ---------- Checkbox, Switch, Radio cards ---------- */

export function Checkbox({ checked, indeterminate, onChange, disabled, "aria-label": label, children }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; disabled?: boolean; "aria-label"?: string; children?: React.ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate; }, [indeterminate]);
  return (
    <label className={cx("ui-check", disabled && "is-disabled")}>
      <input ref={ref} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="ui-check__box" aria-hidden>
        {indeterminate ? <svg viewBox="0 0 14 14"><path d="M3 7h8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          : <svg viewBox="0 0 14 14"><path d="M2.8 7.4l2.8 2.8 5.6-6.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </span>
      {children && <span className="ui-check__label">{children}</span>}
    </label>
  );
}

export function Switch({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children?: React.ReactNode; disabled?: boolean }) {
  return (
    <label className={cx("ui-switch", disabled && "is-disabled")}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="ui-switch__track" aria-hidden><span className="ui-switch__thumb" /></span>
      {children && <span>{children}</span>}
    </label>
  );
}

export function ChoiceCards<T extends string>({ value, onChange, options, name, columns }: { value: T; onChange: (v: T) => void; options: { value: T; title: React.ReactNode; text?: React.ReactNode }[]; name: string; columns?: number }) {
  return (
    <div className="ui-choices" role="radiogroup" style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}>
      {options.map((o) => (
        <label key={o.value} className={cx("ui-choice", value === o.value && "is-on")}>
          <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span className="ui-choice__dot" aria-hidden />
          <span className="ui-choice__body"><b>{o.title}</b>{o.text && <small>{o.text}</small>}</span>
        </label>
      ))}
    </div>
  );
}

/* ---------- Segmented control ---------- */

export function Segmented<T extends string | number>({ value, onChange, options, "aria-label": label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; "aria-label": string; size?: "sm" | "md" }) {
  return (
    <div className={cx("ui-seg", `ui-seg--${size}`)} role="group" aria-label={label}>
      {options.map((o) => <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

/* ---------- Small display parts ---------- */

export function Chip({ tone = "neutral", children, onRemove, removeLabel }: { tone?: "neutral" | "accent" | "warm" | "bad"; children: React.ReactNode; onRemove?: () => void; removeLabel?: string }) {
  return (
    <span className={cx("ui-chip", `ui-chip--${tone}`, onRemove && "ui-chip--removable")}>
      {children}
      {onRemove && <button type="button" aria-label={removeLabel ?? "Remove"} onClick={onRemove}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 2l6 6M8 2L2 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>}
    </span>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("card", className)} {...rest}>{children}</div>;
}

/* ---------- Time helpers for pickers ---------- */

export function timeOptions(from: number, to: number, step = 30, fmt: (m: number) => string): SelectOption<number>[] {
  const out: SelectOption<number>[] = [];
  for (let m = from; m <= to; m += step) out.push({ value: m, label: fmt(m) });
  return out;
}

export function useOptions<T extends string | number>(make: () => SelectOption<T>[], deps: unknown[]) {
  return useMemo(make, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
