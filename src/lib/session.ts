import "server-only";
import { cookies } from "next/headers";
import { seal, unseal } from "./crypto";
import { loadWorkspace } from "./workspace";
import type { Workspace } from "./types";

const COOKIE = "sd_s";
const MAX_AGE = 60 * 60 * 24 * 30;

type Session = { v: 2; ws: string; acc: string | null; iat: number };

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  const s = unseal<Session>(jar.get(COOKIE)?.value);
  return s?.v === 2 && Date.now() - s.iat < MAX_AGE * 1000 ? s : null;
}

export async function getWorkspace(): Promise<Workspace | null> {
  const s = await getSession();
  if (!s) return null;
  const ws = await loadWorkspace(s.ws);
  if (!ws || ws.accountId !== s.acc) return null;
  return ws;
}

export async function startSession(wsId: string, accountId: string | null): Promise<void> {
  const jar = await cookies();
  const value: Session = { v: 2, ws: wsId, acc: accountId, iat: Date.now() };
  jar.set(COOKIE, seal(value), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: MAX_AGE });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}
