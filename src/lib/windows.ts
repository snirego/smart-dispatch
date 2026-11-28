import type { Prefs } from "./types";

export type Win = [number, number];

/** The arrival windows the company offers: the custom list from Settings, or even blocks across the working day. */
export function companyWindows(p: Pick<Prefs, "windows" | "windowLen" | "dayStart" | "dayEnd">): Win[] {
  const custom = (p.windows ?? []).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  if (custom.length) return custom;
  const out: Win[] = [];
  const len = p.windowLen || 120;
  for (let ws = p.dayStart; ws + 30 <= p.dayEnd; ws += len) out.push([ws, Math.min(ws + len, p.dayEnd)]);
  return out;
}

