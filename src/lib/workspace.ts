import "server-only";
import { seal, unseal } from "./crypto";
import { db } from "./db";
import { demoJobs, demoTechs } from "./demo";
import { nowInTz } from "./time";
import type { CrmKind, Place, Prefs, Workspace } from "./types";

export const PALETTE = ["#3B6FD4", "#8B5CF6", "#D97706", "#DB2777", "#0E9F6E", "#0891B2", "#DC2626", "#4F46E5", "#65A30D", "#C026D3", "#0F766E", "#B45309"];

type WsRow = { id: string; account_id: string | null; crm: string; crm_config: string | null; is_demo: boolean; company: string; tz: string; prefs: Partial<Prefs> };

function toWs(r: WsRow): Workspace {
  return {
    id: r.id, accountId: r.account_id, crm: (r.crm as CrmKind) ?? "native", config: unseal<Record<string, string>>(r.crm_config),
    isDemo: r.is_demo, company: r.company, tz: r.tz, prefs: r.prefs ?? {},
  };
}

export async function loadWorkspace(id: string): Promise<Workspace | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sql = await db();
  const [r] = await sql<WsRow[]>`update workspaces set seen_at = now() where id = ${id} returning *`;
  return r ? toWs(r) : null;
}

export async function workspaceForAccount(accountId: string): Promise<Workspace | null> {
  const sql = await db();
  const [r] = await sql<WsRow[]>`select * from workspaces where account_id = ${accountId} order by created_at limit 1`;
  return r ? toWs(r) : null;
}

export async function createWorkspace(opts: { accountId: string | null; company: string; tz: string; crm?: CrmKind; isDemo?: boolean }): Promise<Workspace> {
  const sql = await db();
  const [r] = await sql<WsRow[]>`
    insert into workspaces (account_id, company, tz, crm, is_demo)
    values (${opts.accountId}, ${opts.company}, ${opts.tz}, ${opts.crm ?? "native"}, ${opts.isDemo ?? false}) returning *`;
  return toWs(r);
}

export async function updateWorkspace(id: string, patch: { company?: string; tz?: string; prefs?: Partial<Prefs>; crm?: CrmKind; config?: Record<string, string> | null }) {
  const sql = await db();
  if (patch.company !== undefined) await sql`update workspaces set company = ${patch.company} where id = ${id}`;
  if (patch.tz !== undefined) await sql`update workspaces set tz = ${patch.tz} where id = ${id}`;
  if (patch.prefs !== undefined) await sql`update workspaces set prefs = ${sql.json(patch.prefs as never)} where id = ${id}`;
  if (patch.crm !== undefined) await sql`update workspaces set crm = ${patch.crm}, crm_config = ${patch.config ? seal(patch.config) : null} where id = ${id}`;
}

// ---------- Technicians (local records; for external CRMs they hold our extra info) ----------

export type TechRow = { id: string; ext_id: string | null; name: string; color: string; base: Place | null; active: boolean; phone: string | null; removed: boolean };

export async function listTechRows(wsId: string): Promise<TechRow[]> {
  const sql = await db();
  return sql<TechRow[]>`select id, ext_id, name, color, base, active, phone, removed from techs where ws_id = ${wsId} order by created_at, name`;
}

export async function addTech(wsId: string, t: { name: string; base?: Place | null; extId?: string; phone?: string | null }): Promise<TechRow> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from techs where ws_id = ${wsId}`;
  const [row] = await sql<TechRow[]>`
    insert into techs (ws_id, ext_id, name, color, base, phone)
    values (${wsId}, ${t.extId ?? null}, ${t.name}, ${PALETTE[n % PALETTE.length]}, ${t.base ? sql.json(t.base as never) : null}, ${t.phone ?? null})
    on conflict (ws_id, ext_id) do update set name = excluded.name
    returning id, ext_id, name, color, base, active, phone, removed`;
  if (!row.ext_id) await sql`update techs set ext_id = id::text where id = ${row.id}`;
  return { ...row, ext_id: row.ext_id ?? row.id };
}

export async function updateTech(wsId: string, id: string, p: { name?: string; base?: Place | null; active?: boolean; removed?: boolean; phone?: string | null }) {
  const sql = await db();
  if (p.name !== undefined) await sql`update techs set name = ${p.name} where id = ${id} and ws_id = ${wsId}`;
  if (p.base !== undefined) await sql`update techs set base = ${p.base ? sql.json(p.base as never) : null} where id = ${id} and ws_id = ${wsId}`;
  if (p.active !== undefined) await sql`update techs set active = ${p.active} where id = ${id} and ws_id = ${wsId}`;
  if (p.phone !== undefined) await sql`update techs set phone = ${p.phone} where id = ${id} and ws_id = ${wsId}`;
  if (p.removed !== undefined) await sql`update techs set removed = ${p.removed}, active = ${!p.removed} where id = ${id} and ws_id = ${wsId}`;
}

// ---------- Demo ----------

/** A fresh demo company: Snir's 30 Maryland jobs and 6 technicians, dated from today. */
export async function createDemo(): Promise<Workspace> {
  const tz = "America/New_York";
  const ws = await createWorkspace({ accountId: null, company: "Demo Chimney Co.", tz, isDemo: true });
  await seedDemo(ws.id, tz);
  return ws;
}

export async function seedDemo(wsId: string, tz: string) {
  const sql = await db();
  await sql`delete from jobs where ws_id = ${wsId}`;
  await sql`delete from techs where ws_id = ${wsId}`;
  await sql`delete from sub_leads where ws_id = ${wsId}`;
  const idMap = new Map<string, string>();
  for (const t of demoTechs()) {
    const row = await addTech(wsId, { name: t.name, base: t.base });
    idMap.set(t.id, row.id);
  }
  const today = nowInTz(tz).day;
  const rows = demoJobs(today).map((j) => ({
    ws_id: wsId, tech_id: idMap.get(j.techId!) ?? null, day: j.day, start_min: j.start, end_min: j.end,
    place: j.place, customer: j.customer, phone: demoPhone(j.customer), address: j.place?.label ?? null, type: j.type, source: "crm",
  }));
  await sql`insert into jobs ${sql(rows as never, "ws_id", "tech_id", "day", "start_min", "end_min", "place", "customer", "phone", "address", "type", "source")}`;
  // A couple of example sub-contractor leads so the list isn't empty.
  await sql`insert into sub_leads (ws_id, customer, phone, address, type, reason) values
    (${wsId}, 'Walter Grimes', '(301) 555-0147', 'Grantsville, MD 21536', 'Chimney sweep', 'Far from every route (best fit 31%)'),
    (${wsId}, 'Irene Castle', '(410) 555-0193', 'Pocomoke City, MD 21851', 'Inspection', 'No technician has room this week')`;
  await sql`insert into subcontractors (ws_id, name, phone, email) values (${wsId}, 'Western MD Chimney Pros', '(301) 555-0110', 'jobs@example.com')`;
}

function demoPhone(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 10000;
  return `(410) 555-${String(h).padStart(4, "0")}`;
}

/** Remove demo companies nobody has opened for two weeks. */
export async function pruneDemos() {
  const sql = await db();
  await sql`delete from workspaces where is_demo and account_id is null and seen_at < now() - interval '14 days'`;
}

/** Days the office arranged by hand: "techId|day" -> job ids in order. */
export async function loadDayPlans(wsId: string, from: string, to: string): Promise<Map<string, string[]>> {
  const sql = await db();
  const rows = await sql<{ tech_id: string; day: string; job_order: string[] }[]>`
    select tech_id, day, job_order from day_plans where ws_id = ${wsId} and day >= ${from} and day <= ${to}`;
  return new Map(rows.map((r) => [`${r.tech_id}|${r.day}`, r.job_order]));
}

export async function saveDayPlan(wsId: string, techId: string, day: string, order: string[] | null) {
  const sql = await db();
  if (!order) { await sql`delete from day_plans where ws_id = ${wsId} and tech_id = ${techId} and day = ${day}`; return; }
  await sql`
    insert into day_plans (ws_id, tech_id, day, job_order) values (${wsId}, ${techId}, ${day}, ${order})
    on conflict (ws_id, tech_id, day) do update set job_order = excluded.job_order, updated_at = now()`;
}

export type Notice = { start: number; end: number; sentAt: string };

export async function loadNotices(wsId: string, day: string): Promise<Map<string, Notice>> {
  const sql = await db();
  const rows = await sql<{ job_id: string; win_start: number; win_end: number; sent_at: Date }[]>`
    select job_id, win_start, win_end, sent_at from notices where ws_id = ${wsId} and day = ${day}`;
  return new Map(rows.map((r) => [r.job_id, { start: r.win_start, end: r.win_end, sentAt: new Date(r.sent_at).toISOString() }]));
}

/** Record that a customer was texted this range, or forget it (null). */
export async function saveNotice(wsId: string, jobId: string, day: string, win: [number, number] | null) {
  const sql = await db();
  if (!win) { await sql`delete from notices where ws_id = ${wsId} and job_id = ${jobId} and day = ${day}`; return; }
  await sql`
    insert into notices (ws_id, job_id, day, win_start, win_end) values (${wsId}, ${jobId}, ${day}, ${win[0]}, ${win[1]})
    on conflict (ws_id, job_id, day) do update set win_start = excluded.win_start, win_end = excluded.win_end, sent_at = now()`;
}

export type CustomerUpdate = {
  jobId: string; customer: string; phone: string | null; techName: string | null;
  old: { day: string; start: number; end: number } | null; now: { day: string; start: number; end: number }; createdAt: string;
};

/**
 * Remember that a customer's appointment changed and they must be told. If they already had an
 * open reminder, keep the time they were originally told, so the office sees "was -> now".
 */
export async function noteCustomerUpdate(wsId: string, u: { jobId: string; customer: string; phone?: string | null; techName?: string | null; old: { day: string; start: number; end: number } | null; now: { day: string; start: number; end: number } }) {
  const sql = await db();
  if (u.old && u.old.day === u.now.day && u.old.start === u.now.start && u.old.end === u.now.end) return;
  await sql`
    insert into customer_updates (ws_id, job_id, customer, phone, tech_name, old_day, old_start, old_end, new_day, new_start, new_end)
    values (${wsId}, ${u.jobId}, ${u.customer}, ${u.phone ?? null}, ${u.techName ?? null}, ${u.old?.day ?? null}, ${u.old?.start ?? null}, ${u.old?.end ?? null}, ${u.now.day}, ${u.now.start}, ${u.now.end})
    on conflict (ws_id, job_id) do update set
      customer = excluded.customer, phone = excluded.phone, tech_name = excluded.tech_name,
      old_day = case when customer_updates.done_at is null then customer_updates.old_day else excluded.old_day end,
      old_start = case when customer_updates.done_at is null then customer_updates.old_start else excluded.old_start end,
      old_end = case when customer_updates.done_at is null then customer_updates.old_end else excluded.old_end end,
      new_day = excluded.new_day, new_start = excluded.new_start, new_end = excluded.new_end,
      created_at = now(), done_at = null`;
  // Moved back to what they were told: nothing to tell.
  await sql`update customer_updates set done_at = now() where ws_id = ${wsId} and job_id = ${u.jobId} and done_at is null
    and old_day = new_day and old_start = new_start and old_end = new_end`;
}

export async function openCustomerUpdates(wsId: string): Promise<CustomerUpdate[]> {
  const sql = await db();
  const rows = await sql<{ job_id: string; customer: string; phone: string | null; tech_name: string | null; old_day: string | null; old_start: number | null; old_end: number | null; new_day: string; new_start: number; new_end: number; created_at: Date }[]>`
    select * from customer_updates where ws_id = ${wsId} and done_at is null order by new_day, new_start`;
  return rows.map((r) => ({
    jobId: r.job_id, customer: r.customer, phone: r.phone, techName: r.tech_name,
    old: r.old_day != null && r.old_start != null && r.old_end != null ? { day: r.old_day, start: r.old_start, end: r.old_end } : null,
    now: { day: r.new_day, start: r.new_start, end: r.new_end }, createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function markCustomerUpdated(wsId: string, jobId: string, done: boolean) {
  const sql = await db();
  await sql`update customer_updates set done_at = ${done ? sql`now()` : null} where ws_id = ${wsId} and job_id = ${jobId}`;
}
