/** Customer availability from the booking screen: [from, to] in minutes from midnight, or null. */
export function parseAvail(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [a, b] = v.map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b > 1440 || b <= a) return null;
  return [Math.round(a), Math.round(b)];
}
