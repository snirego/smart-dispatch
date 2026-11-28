import { HttpError, clean, handle, json, readJson, rateLimit } from "@/lib/api";
import { verifyPassword } from "@/lib/crypto";
import { db } from "@/lib/db";
import { startSession } from "@/lib/session";
import { createWorkspace, workspaceForAccount } from "@/lib/workspace";

export const POST = handle(async (req: Request) => {
  rateLimit(req, "login", 12);
  const b = await readJson<{ email?: string; password?: string }>(req);
  const email = clean(b.email, 200).toLowerCase();
  const sql = await db();
  const [acc] = await sql<{ id: string; pw_hash: string }[]>`select id, pw_hash from accounts where email = ${email}`;
  const ok = acc ? await verifyPassword(String(b.password ?? ""), acc.pw_hash) : false;
  if (!acc || !ok) throw new HttpError(400, "That email and password don't match. Please try again.");
  const ws = (await workspaceForAccount(acc.id)) ?? (await createWorkspace({ accountId: acc.id, company: "My company", tz: "America/New_York" }));
  await startSession(ws.id, acc.id);
  return json({ ok: true, next: "/dispatch" });
});
