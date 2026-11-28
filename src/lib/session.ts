import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { Workspace } from "./types";

const COOKIE = "sd_ws";
const MAX_AGE = 60 * 60 * 24 * 30;

function key(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET is missing or too short");
    return createHash("sha256").update("dev-only-secret-do-not-use-in-production").digest();
  }
  return createHash("sha256").update(secret).digest();
}

/** AES-256-GCM. The Workiz key lives only inside this encrypted, httpOnly cookie. */
export function seal(ws: Workspace): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(ws), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function unseal(token: string): Workspace | null {
  try {
    const buf = Buffer.from(token, "base64url");
    const d = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    const json = Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
    const ws = JSON.parse(json) as Workspace;
    return ws?.v === 1 ? ws : null;
  } catch {
    return null;
  }
}

export async function getWorkspace(): Promise<Workspace | null> {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  return t ? unseal(t) : null;
}

export async function saveWorkspace(ws: Workspace): Promise<void> {
  // Browsers cap a cookie at ~4 KB. Demo history is trimmed oldest-first to fit.
  let token = seal(ws);
  while (token.length > 3900 && (ws.demoBookings?.length || ws.subLeads?.length || Object.keys(ws.demoEdits ?? {}).length)) {
    if (ws.subLeads && ws.subLeads.length > 3) ws.subLeads.shift();
    else if (ws.demoBookings?.length) ws.demoBookings.shift();
    else if (Object.keys(ws.demoEdits ?? {}).length) delete ws.demoEdits![Object.keys(ws.demoEdits!)[0]];
    else ws.subLeads?.shift();
    token = seal(ws);
  }
  const jar = await cookies();
  jar.set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: MAX_AGE });
}

export async function clearWorkspace(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
}
