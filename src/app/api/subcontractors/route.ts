import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { db } from "@/lib/db";

export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ name?: string; phone?: string; email?: string }>(req);
  const name = clean(b.name, 80);
  if (!name) throw new HttpError(400, "Add the sub-contractor's name.");
  const email = clean(b.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "That email doesn't look right.");
  const sql = await db();
  const [row] = await sql`insert into subcontractors (ws_id, name, phone, email) values (${ws.id}, ${name}, ${clean(b.phone, 40) || null}, ${email || null}) returning id, name, phone, email`;
  return json({ ok: true, subcontractor: row });
});

export const DELETE = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Unknown sub-contractor.");
  const sql = await db();
  await sql`delete from subcontractors where ws_id = ${ws.id} and id = ${id}`;
  return json({ ok: true });
});
