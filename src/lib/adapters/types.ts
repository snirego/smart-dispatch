import type { Job, Place } from "../types";

/**
 * Every CRM plugs into Smart Dispatch through this interface. The engine, screens and
 * database never talk to a CRM directly, so adding ServiceTitan, Jobber, Housecall Pro
 * and so on means writing one new adapter file and registering it in ./index.ts.
 *
 * Technician ids here are the CRM's own ids ("extId"). Smart Dispatch keeps its extra
 * info about each technician (start point, color, takes-jobs toggle) in its own table.
 */
export interface CrmAdapter {
  kind: string;
  /** Shown to the office, e.g. "Workiz". */
  label: string;
  /** Technicians are created and removed inside Smart Dispatch (true) or in the CRM (false). */
  managesTechs: boolean;
  /** Jobs can be marked done or canceled from Smart Dispatch. */
  canSetStatus: boolean;

  listTechs(): Promise<CrmTech[]>;
  /** Jobs from `from` to `to` (YYYY-MM-DD, inclusive). `techId` on each job is the CRM's technician id. */
  listJobs(from: string, to: string, opts?: { fresh?: boolean; tz: string }): Promise<Job[]>;
  createJob(b: NewBooking): Promise<{ id: string; warnings: string[] }>;
  moveJob(jobId: string, m: JobMove): Promise<{ warnings: string[] }>;
  setStatus?(jobId: string, status: "scheduled" | "done" | "canceled"): Promise<void>;
  /** Copy a sub-contractor lead into the CRM, if it has a place for unscheduled leads. */
  createSubLead?(l: SubLeadInput): Promise<string | null>;
  /** Called once when the office connects. Throws a friendly error if the credentials don't work. */
  test?(): Promise<void>;
}

export type CrmTech = { extId: string; name: string; address?: string };

export type NewBooking = {
  techExtId: string; techName: string;
  day: string; start: number; end: number; window: [number, number];
  place: Place; customer: string; phone: string; email?: string; address: string;
  jobType?: string; notes?: string; match: number;
};

export type JobMove = {
  techExtId: string; techName: string; prevTechExtId: string | null; prevTechName?: string;
  day: string; start: number; end: number; window: [number, number];
};

export type SubLeadInput = { customer: string; phone: string; address: string; jobType: string; notes: string };
