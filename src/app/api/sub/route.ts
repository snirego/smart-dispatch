import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { getAdapter } from "@/lib/adapters";
import { db } from "@/lib/db";
import type { SubLead } from "@/lib/types";

type Row = {
  id: string; created_at: Date; customer: string; phone: string; email: string | null; address: string | null; type: string;
  duration: number | null; notes: string | null; reason: string | null; status: SubLead["status"]; sent_to: string | null; sent_at: Date | null; crm_id: string | null;
};
const toLead = (r: Row): SubLead => ({
  id: r.id, createdAt: r.created_at.toISOString(), customer: r.customer, phone: r.phone, email: r.email, address: r.address, type: r.type,
  duration: r.duration, notes: r.notes, reason: r.reason, status: r.status, sentTo: r.sent_to, sentAt: r.sent_at?.toISOString() ?? null, crmId: r.crm_id,
});
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500) : []);

export const GET = handle(async () => {
  const ws = await requireWorkspace();
  const sql = await db();
  const [leads, subs] = await Promise.all([
    sql<Row[]>`select * from sub_leads where ws_id = ${ws.id} order by created_at desc limit 1000`,
    sql`select id, name, phone, email from subcontractors where ws_id = ${ws.id} order by name`,
  ]);
  return json({ leads: leads.map(toLead), subcontractors: subs, company: ws.company });
});

export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ name?: string; phone?: string; email?: string; address?: string; jobType?: string; duration?: number; notes?: string; reason?: string; opId?: string }>(req);
  const customer = clean(b.name, 80), phone = clean(b.phone, 40);
  if (!customer) throw new HttpError(400, "Add the customer's name.");
  if (phone.replace(/\D/g, "").length < 7) throw new HttpError(400, "Add a phone number for the sub-contractor.");
  const sql = await db();
  const opId = clean(b.opId, 36);
  if (/^[0-9a-f-]{36}$/i.test(opId)) {
    const [dup] = await sql<Row[]>`select * from sub_leads where id = ${opId} and ws_id = ${ws.id}`;
    if (dup) return json({ ok: true, lead: toLead(dup) });
  }
  const address = clean(b.address, 200), type = clean(b.jobType, 60) || "Job", notes = clean(b.notes, 1000) || null, reason = clean(b.reason, 200) || null;

  let crmId: string | null = null, warning: string | undefined;
  const adapter = getAdapter(ws);
  if (adapter.createSubLead) {
    try { crmId = await adapter.createSubLead({ customer, phone, address, jobType: type, notes: `SUB-CONTRACTOR. ${reason ?? ""}${notes ? `\n${notes}` : ""}` }); }
    catch (e) { warning = `Saved here, but ${adapter.label} didn't take it: ${(e as Error).message}`; }
  }
  const [row] = await sql<Row[]>`
    insert into sub_leads (id, ws_id, customer, phone, email, address, type, duration, notes, reason, crm_id)
    values (${/^[0-9a-f-]{36}$/i.test(opId) ? opId : sql`gen_random_uuid()`}, ${ws.id}, ${customer}, ${phone}, ${clean(b.email, 120) || null}, ${address},
            ${type}, ${Number(b.duration) || null}, ${notes}, ${reason}, ${crmId})
    returning *`;
  return json({ ok: true, lead: toLead(row), warning });
});

/** Bulk update: status and who it was sent to. */
export const PATCH = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ ids?: string[]; status?: string; sentTo?: string }>(req);
  const list = ids(b.ids);
  if (!list.length) throw new HttpError(400, "Select at least one lead.");
  const sql = await db();
  if (b.status === "sent") {
    await sql`update sub_leads set status = 'sent', sent_to = ${clean(b.sentTo, 80) || null}, sent_at = now() where ws_id = ${ws.id} and id in ${sql(list)}`;
  } else if (b.status === "new" || b.status === "done") {
    await sql`update sub_leads set status = ${b.status} where ws_id = ${ws.id} and id in ${sql(list)}`;
  } else throw new HttpError(400, "Unknown status.");
  return json({ ok: true });
});

export const DELETE = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ ids?: string[] }>(req);
  const list = ids(b.ids);
  if (!list.length) throw new HttpError(400, "Select at least one lead.");
  const sql = await db();
  await sql`delete from sub_leads where ws_id = ${ws.id} and id in ${sql(list)}`;
  return json({ ok: true });
});
