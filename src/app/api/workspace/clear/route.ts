import { handle, json, requireWorkspace } from "@/lib/api";
import { db } from "@/lib/db";

/** Start fresh: this workspace's appointments (built-in CRM only), saved routes and arrival texts. */
export const POST = handle(async () => {
  const ws = await requireWorkspace();
  const sql = await db();
  await sql`delete from day_plans where ws_id = ${ws.id}`;
  await sql`delete from notices where ws_id = ${ws.id}`;
  await sql`delete from customer_updates where ws_id = ${ws.id}`;
  let jobs = 0;
  if (ws.crm === "native") jobs = (await sql`delete from jobs where ws_id = ${ws.id}`).count;
  return json({ ok: true, jobs });
});
