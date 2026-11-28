"use client";

export class ApiError extends Error {
  constructor(message: string, public status: number, public data: Record<string, unknown>) { super(message); }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? (init?.body ? "POST" : "GET"),
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("You seem to be offline. Check the internet connection and try again.", 0, {});
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { window.location.href = "/"; }
  if (!res.ok) throw new ApiError(data.error ?? "Something went wrong. Please try again.", res.status, data);
  return data as T;
}

export const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
export const opId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random())).slice(0, 18);
