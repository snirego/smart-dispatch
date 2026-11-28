import "server-only";
import { fmtWindow } from "../time";
import * as wz from "../workiz";
import type { CrmAdapter } from "./types";

/** Workiz: the schedule lives in Workiz; Smart Dispatch reads it and writes bookings back. */
export function workizAdapter(config: Record<string, string>): CrmAdapter {
  const creds: wz.WorkizCreds = { key: config.key, secret: config.secret || undefined, api: config.api === "v1" ? "v1" : "v2" };
  let techs: wz.WorkizTech[] | null = null;
  const getTechs = async () => (techs ??= await wz.listTechs(creds));
  const techRef = (id: string, name: string): wz.WorkizTech => ({ id, name });

  return {
    kind: "workiz",
    label: "Workiz",
    managesTechs: false,
    canSetStatus: false,

    async listTechs() {
      return (await getTechs()).map((t) => ({ extId: t.id, name: t.name, address: t.address }));
    },

    async listJobs(from, to, opts) {
      return wz.listJobs(creds, await getTechs(), opts?.tz ?? "America/New_York", from, to, opts?.fresh);
    },

    async createJob(b) {
      const warnings: string[] = [];
      const [first, ...rest] = b.customer.split(/\s+/);
      const m = b.address.match(/^(.*?),\s*([^,]+),\s*([A-Za-z]{2})\s*(\d{5})?/);
      const id = await wz.createJob(creds, {
        firstName: first, lastName: rest.join(" ") || "-", phone: b.phone, email: b.email,
        address: m ? m[1] : b.address, city: m ? m[2] : undefined, state: m ? m[3].toUpperCase() : undefined, zip: m?.[4] ?? b.place.zip,
        day: b.day, start: b.start, end: b.end, jobType: b.jobType,
        notes: [b.notes, `Arrival window ${fmtWindow(b.window[0], b.window[1])}. Booked by Smart Dispatch (${b.match}% match).`].filter(Boolean).join("\n"),
      });
      await wz.assignTech(creds, id, techRef(b.techExtId, b.techName)).catch(() => warnings.push(`The job is in Workiz, but please assign ${b.techName} to it there.`));
      wz.invalidateJobs(creds);
      return { id, warnings };
    },

    async moveJob(jobId, m) {
      const warnings: string[] = [];
      await wz.updateJobTime(creds, jobId, m.day, m.start, m.end);
      if (m.prevTechExtId !== m.techExtId) {
        await wz.assignTech(creds, jobId, techRef(m.techExtId, m.techName)).catch(() => warnings.push(`Please assign ${m.techName} to this job in Workiz.`));
        if (m.prevTechExtId) await wz.unassignTech(creds, jobId, techRef(m.prevTechExtId, m.prevTechName ?? "")).catch(() => warnings.push(`Please remove ${m.prevTechName ?? "the old technician"} from this job in Workiz.`));
      }
      wz.invalidateJobs(creds);
      return { warnings };
    },

    async createSubLead(l) {
      return wz.createSubLead(creds, { name: l.customer, phone: l.phone, address: l.address, jobType: l.jobType, notes: l.notes });
    },

    async test() {
      await wz.listTechs(creds);
    },
  };
}

/** Try the key against both Workiz API versions and return the config that works. */
export async function connectWorkiz(key: string, secret?: string): Promise<{ config: Record<string, string>; techCount: number }> {
  const { creds, techs } = await wz.detectApi(key, secret);
  return { config: { key: creds.key, secret: creds.secret ?? "", api: creds.api }, techCount: techs.length };
}
