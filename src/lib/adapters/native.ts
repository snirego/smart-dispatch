import "server-only";
import { db } from "../db";
import type { Job, Place } from "../types";
import { listTechRows } from "../workspace";
import type { CrmAdapter } from "./types";

type JobRow = {
  id: string; tech_ext: string | null; day: string; start_min: number; end_min: number; win_start: number | null; win_end: number | null;
  place: Place | null; customer: string; phone: string | null; email: string | null; address: string | null; type: string; notes: string | null;
  status: string; source: string;
};

/** Smart Dispatch as the CRM: technicians and jobs live in our own database. */
export function nativeAdapter(wsId: string): CrmAdapter {
  return {
    kind: "native",
    label: "Smart Dispatch",
    managesTechs: true,
    canSetStatus: true,

    async listTechs() {
      const rows = await listTechRows(wsId);
      return rows.filter((r) => !r.removed).map((r) => ({ extId: r.ext_id ?? r.id, name: r.name }));
    },

    async listJobs(from, to) {
      const sql = await db();
      const rows = await sql<JobRow[]>`
        select j.*, t.ext_id as tech_ext from jobs j left join techs t on t.id = j.tech_id
        where j.ws_id = ${wsId} and j.day >= ${from} and j.day <= ${to} and j.status <> 'canceled'
        order by j.day, j.start_min`;
      return rows.map((r): Job => ({
        id: r.id, techId: r.tech_ext, day: r.day, start: r.start_min, end: r.end_min,
        window: r.win_start != null && r.win_end != null ? [r.win_start, r.win_end] : undefined,
        place: r.place, customer: r.customer, phone: r.phone ?? undefined, type: r.type, notes: r.notes ?? undefined,
        status: r.status, source: r.source === "crm" ? "crm" : "smart-dispatch",
      }));
    },

    async createJob(b) {
      const sql = await db();
      const [t] = await sql<{ id: string }[]>`select id from techs where ws_id = ${wsId} and ext_id = ${b.techExtId}`;
      const [row] = await sql<{ id: string }[]>`
        insert into jobs (ws_id, tech_id, day, start_min, end_min, win_start, win_end, place, customer, phone, email, address, type, notes)
        values (${wsId}, ${t?.id ?? null}, ${b.day}, ${b.start}, ${b.end}, ${b.window[0]}, ${b.window[1]}, ${sql.json(b.place as never)},
                ${b.customer}, ${b.phone}, ${b.email ?? null}, ${b.address}, ${b.jobType || "Job"}, ${b.notes ?? null})
        returning id`;
      return { id: row.id, warnings: [] };
    },

    async moveJob(jobId, m) {
      const sql = await db();
      const [t] = await sql<{ id: string }[]>`select id from techs where ws_id = ${wsId} and ext_id = ${m.techExtId}`;
      await sql`
        update jobs set tech_id = ${t?.id ?? null}, day = ${m.day}, start_min = ${m.start}, end_min = ${m.end},
          win_start = ${m.window[0]}, win_end = ${m.window[1]}, updated_at = now()
        where id = ${jobId} and ws_id = ${wsId}`;
      return { warnings: [] };
    },

    async setStatus(jobId, status) {
      const sql = await db();
      await sql`update jobs set status = ${status}, updated_at = now() where id = ${jobId} and ws_id = ${wsId}`;
    },
  };
}
