// All scheduling math happens in "local wall-clock" terms: a calendar day (YYYY-MM-DD)
// plus minutes from midnight, in the workspace time zone. This avoids DST bugs.

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DAY_NAMES_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function nowInTz(tz: string, at: Date = new Date()): { day: string; min: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(at);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { day: `${g("year")}-${g("month")}-${g("day")}`, min: Number(g("hour")) * 60 + Number(g("minute")) };
}

export function isValidTz(tz: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

function toUTC(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(day: string, n: number): string {
  const d = toUTC(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekday(day: string): number { return toUTC(day).getUTCDay(); }

/** Monday of the week containing `day`. */
export function weekStart(day: string): string {
  const wd = weekday(day);
  return addDays(day, wd === 0 ? -6 : 1 - wd);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86400000);
}

export function fmtDay(day: string, long = false): string {
  const d = toUTC(day);
  return `${(long ? DAY_NAMES_LONG : DAY_NAMES)[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function fmtTime(min: number): string {
  const h = Math.floor(min / 60) % 24, m = Math.round(min % 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}` : `${h12} ${h < 12 ? "AM" : "PM"}`;
}

export function fmtWindow(a: number, b: number): string {
  const sameHalf = (a % 1440 < 720) === (b % 1440 < 720) && b - a < 720;
  const left = fmtTime(a);
  return sameHalf ? `${left.replace(/ (AM|PM)$/, "")} - ${fmtTime(b)}` : `${left} - ${fmtTime(b)}`;
}

export function fmtDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h}h ${String(r).padStart(2, "0")}m` : `${r} min`;
}

/** "2026-12-02 10:30:00" style local datetime, used by Workiz. */
export function toLocalDateTime(day: string, min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return `${day} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
}

/**
 * Parse a CRM datetime into local {day, min}. Strings without an offset are taken as
 * already local. Strings with Z or an offset are converted into the workspace zone.
 */
export function parseCrmDateTime(value: unknown, tz: string): { day: string; min: number } | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return nowInTz(tz, new Date(value < 1e12 ? value * 1000 : value));
  const s = String(value).trim();
  const local = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (local) return { day: local[1], min: Number(local[2]) * 60 + Number(local[3]) };
  const dateOnly = s.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnly) return { day: dateOnly[1], min: 8 * 60 };
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return nowInTz(tz, d);
}
