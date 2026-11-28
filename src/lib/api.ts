import "server-only";
import { getWorkspace } from "./session";
import type { Workspace } from "./types";
import { WorkizError } from "./workiz";

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) { super(message); }
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function requireWorkspace(): Promise<Workspace> {
  const ws = await getWorkspace();
  if (!ws) throw new HttpError(401, "Your session ended. Please open Smart Dispatch again.");
  return ws;
}

export async function readJson<T>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { throw new HttpError(400, "Something went wrong sending that. Please try again."); }
}

/** Wrap a route handler: every failure becomes { error } with a message people can act on. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      if (e instanceof WorkizError) {
        console.error("workiz", e.status, e.message, e.detail);
        return json({ error: e.message }, e.status >= 400 && e.status < 600 ? e.status : 502);
      }
      console.error(e);
      return json({ error: "Something went wrong on our side. Please try again." }, 500);
    }
  };
}

export const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const hits = new Map<string, number[]>();
/** Simple per-IP limit per 10 minutes (per server instance) for sign-in style endpoints. */
export function rateLimit(req: Request, bucket: string, max: number) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const k = `${bucket}|${ip}`;
  const now = Date.now();
  const list = (hits.get(k) ?? []).filter((t) => now - t < 600000);
  if (list.length >= max) throw new HttpError(429, "Too many tries. Please wait a few minutes and try again.");
  list.push(now);
  hits.set(k, list);
  if (hits.size > 5000) hits.clear();
}
