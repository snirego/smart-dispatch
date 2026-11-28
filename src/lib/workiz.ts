import "server-only";
import { createHash } from "node:crypto";
import { geocode, zipPlace } from "./geo";
import { parseCrmDateTime, toLocalDateTime } from "./time";
import type { Job, Place } from "./types";

// Workiz connector. Written defensively: Workiz does not publish a stable machine-readable
// schema we could verify against, so every field is read through tolerant pickers and every
// failure becomes a plain-English message for the office.

const V2 = "https://api.workiz.com/crm/api/v2";
const V1 = (token: string) => `https://api.workiz.com/api/v1/${encodeURIComponent(token)}`;

export type WorkizCreds = { key: string; secret?: string; api: "v2" | "v1" };

export class WorkizError extends Error {
  constructor(message: string, public status = 502, public detail?: string) { super(message); }
}

type Obj = Record<string, unknown>;

function pick(o: unknown, ...names: string[]): unknown {
  if (!o || typeof o !== "object") return undefined;
  const rec = o as Obj;
  for (const n of names) {
    if (rec[n] != null && rec[n] !== "") return rec[n];
    const hit = Object.keys(rec).find((k) => k.toLowerCase() === n.toLowerCase());
    if (hit && rec[hit] != null && rec[hit] !== "") return rec[hit];
  }
  return undefined;
}
const str = (v: unknown) => (v == null ? "" : String(v).trim());

function listOf(data: unknown): Obj[] {
  if (Array.isArray(data)) return data as Obj[];
  for (const k of ["data", "jobs", "users", "items", "results", "records"]) {
    const v = pick(data, k);
    if (Array.isArray(v)) return v as Obj[];
    if (v && typeof v === "object") { const inner = listOf(v); if (inner.length) return inner; }
  }
  return [];
}

async function call(creds: WorkizCreds, method: string, path: string, body?: Obj): Promise<unknown> {
  const isV2 = creds.api === "v2";
  const url = isV2 ? `${V2}${path}` : `${V1(creds.key)}${path}`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (isV2) headers.Authorization = `Bearer ${creds.key}`;
  let payload = body;
  if (!isV2 && body && creds.secret) payload = { auth_secret: creds.secret, ...body };
  if (payload) headers["Content-Type"] = "application/json";

  let res: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(url, { method, headers, body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(12000), cache: "no-store" });
    } catch {
      throw new WorkizError("We couldn't reach Workiz. Please try again in a minute.", 504);
    }
    if (res.status === 429 && attempt < 2) { await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); continue; }
    break;
  }
  const text = await res.text();
  let data: unknown = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  if (res.status === 401 || res.status === 403) throw new WorkizError("Workiz didn't accept this API key. Check that it's active and has Read & Write access to Jobs and Users.", 401, text.slice(0, 300));
  if (res.status === 404) throw new WorkizError("Workiz couldn't find that. If you just created the API key, make sure the Developer API add-on is turned on.", 404, text.slice(0, 300));
  if (res.status === 429) throw new WorkizError("Workiz is busy right now. Please wait a few seconds and try again.", 429);
  if (!res.ok) throw new WorkizError(`Workiz returned an error (${res.status}). Please try again.`, 502, text.slice(0, 300));
  const flag = pick(data, "flag", "success");
  if (flag === false) throw new WorkizError(str(pick(data, "msg", "message", "error")) || "Workiz refused the request.", 400, text.slice(0, 300));
  return data;
}

export type WorkizTech = { id: string; name: string; address?: string };

export async function detectApi(key: string, secret?: string): Promise<{ creds: WorkizCreds; techs: WorkizTech[] }> {
  const k = key.trim();
  let lastErr: unknown;
  for (const api of ["v2", "v1"] as const) {
    const creds: WorkizCreds = { key: k, secret: secret?.trim() || undefined, api };
    try {
      const techs = await listTechs(creds);
      return { creds, techs };
    } catch (e) { lastErr = e; }
  }
  throw lastErr instanceof WorkizError ? lastErr : new WorkizError("We couldn't connect to Workiz with that key.");
}

export async function listTechs(creds: WorkizCreds): Promise<WorkizTech[]> {
  const data = await call(creds, "GET", creds.api === "v2" ? "/users" : "/team/all/");
  const users = listOf(data);
  const out: WorkizTech[] = [];
  for (const u of users) {
    const active = pick(u, "active", "isActive", "status");
    if (active === false || active === 0 || /inactive|disabled/i.test(str(active))) continue;
    const role = str(pick(u, "role", "Role", "type", "userType")).toLowerCase();
    const field = pick(u, "fieldTech", "isFieldTech", "field_tech");
    if (field === false || (role && /admin|dispatch|office|manager|csr/.test(role) && field !== true)) continue;
    const id = str(pick(u, "id", "userId", "UUID", "uuid", "Id"));
    const name = str(pick(u, "name", "Name", "fullName", "full_name")) || [str(pick(u, "firstName", "FirstName", "first_name")), str(pick(u, "lastName", "LastName", "last_name"))].filter(Boolean).join(" ");
    if (!id && !name) continue;
    const address = [pick(u, "address", "Address"), pick(u, "city", "City"), pick(u, "state", "State"), pick(u, "zip", "postalCode", "PostalCode", "zipcode")].map(str).filter(Boolean).join(", ");
    out.push({ id: id || name, name: name || `Tech ${id}`, address: address || undefined });
  }
  return out;
}

const jobCache = new Map<string, { at: number; jobs: Job[] }>();
const credKey = (c: WorkizCreds) => createHash("sha256").update(c.key).digest("hex").slice(0, 16);

export function invalidateJobs(creds: WorkizCreds) {
  const p = credKey(creds);
  for (const k of jobCache.keys()) if (k.startsWith(p)) jobCache.delete(k);
}

/** Jobs from `fromDay` to `toDay` (inclusive), normalized and located on the map. */
export async function listJobs(creds: WorkizCreds, techs: WorkizTech[], tz: string, fromDay: string, toDay: string, fresh = false): Promise<Job[]> {
  const ck = `${credKey(creds)}|${fromDay}|${toDay}`;
  const hit = jobCache.get(ck);
  if (!fresh && hit && Date.now() - hit.at < 45000) return hit.jobs;

  const raw: Obj[] = [];
  const PAGE = 100;
  for (let page = 0; page < 15; page++) {
    const offset = page * PAGE;
    const path = creds.api === "v2"
      ? `/jobs?startDate=${fromDay}&endDate=${toDay}&start_date=${fromDay}&limit=${PAGE}&offset=${offset}&records=${PAGE}`
      : `/job/all/?start_date=${fromDay}&offset=${page}&records=${PAGE}&only_open=true`;
    const batch = listOf(await call(creds, "GET", path));
    raw.push(...batch);
    if (batch.length < PAGE) break;
  }

  const byName = new Map(techs.map((t) => [t.name.toLowerCase(), t.id]));
  const ids = new Set(techs.map((t) => t.id));
  const jobs: Job[] = [];
  const toLocate: { job: Job; address: string }[] = [];
  const seen = new Set<string>();

  for (const r of raw) {
    const status = str(pick(r, "Status", "status", "SubStatus"));
    if (/cancel|deleted/i.test(status)) continue;
    const s = parseCrmDateTime(pick(r, "JobDateTime", "jobDateTime", "startDate", "start", "scheduledStart", "ScheduledDateTime"), tz);
    if (!s || s.day < fromDay || s.day > toDay) continue;
    const e = parseCrmDateTime(pick(r, "JobEndDateTime", "jobEndDateTime", "endDate", "end", "scheduledEnd"), tz);
    const id = str(pick(r, "UUID", "uuid", "id", "jobId", "SerialId"));
    if (!id || seen.has(id)) continue;
    seen.add(id);

    let techId: string | null = null;
    const team = pick(r, "Team", "team", "techs", "assignedTo", "Technicians");
    const members = Array.isArray(team) ? team : team ? [team] : [];
    for (const m of members) {
      const mid = typeof m === "object" ? str(pick(m, "id", "userId", "UUID")) : str(m);
      const mname = typeof m === "object" ? str(pick(m, "Name", "name", "fullName")) : str(m);
      if (mid && ids.has(mid)) { techId = mid; break; }
      const byN = byName.get(mname.toLowerCase());
      if (byN) { techId = byN; break; }
    }

    const lat = Number(pick(r, "Latitude", "latitude", "lat"));
    const lng = Number(pick(r, "Longitude", "longitude", "lng", "lon"));
    const city = str(pick(r, "City", "city"));
    const state = str(pick(r, "State", "state"));
    const zip = str(pick(r, "PostalCode", "postalCode", "zip", "ZipCode", "zipcode")).slice(0, 5);
    const street = str(pick(r, "Address", "address", "address1"));
    const label = [city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || street || "Address not set";
    let place: Place | null = null;
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) place = { lat, lng, zip, label, precision: "address" };
    else if (zip) { const zp = zipPlace(zip); if (zp) place = { ...zp, label: city ? label : zp.label }; }

    const customer = str(pick(r, "ClientName", "clientName")) || [str(pick(r, "FirstName", "firstName")), str(pick(r, "LastName", "lastName"))].filter(Boolean).join(" ") || "Customer";
    const job: Job = {
      id, techId, day: s.day, start: s.min, end: e && e.day === s.day && e.min > s.min ? e.min : s.min + 90,
      place, customer, type: str(pick(r, "JobType", "jobType", "type")) || "Job", status, source: "crm",
      phone: str(pick(r, "Phone", "phone")) || undefined,
    };
    if (!place && (street || city)) toLocate.push({ job, address: [street, city, state, zip].filter(Boolean).join(", ") });
    jobs.push(job);
  }

  // Jobs without a zip code: geocode a limited number per request (results are cached).
  await Promise.all(toLocate.slice(0, 40).map(async ({ job, address }) => { job.place = await geocode(address); }));

  jobCache.set(ck, { at: Date.now(), jobs });
  if (jobCache.size > 200) jobCache.delete(jobCache.keys().next().value!);
  return jobs;
}

export type NewJob = {
  firstName: string; lastName: string; phone: string; email?: string;
  address: string; city?: string; state?: string; zip?: string;
  day: string; start: number; end: number; jobType?: string; notes?: string;
};

export async function createJob(creds: WorkizCreds, j: NewJob): Promise<string> {
  const body: Obj = {
    FirstName: j.firstName, LastName: j.lastName, Phone: j.phone, Email: j.email,
    Address: j.address, City: j.city, State: j.state, PostalCode: j.zip,
    JobDateTime: toLocalDateTime(j.day, j.start), JobEndDateTime: toLocalDateTime(j.day, j.end),
    JobType: j.jobType || undefined, JobSource: "Smart Dispatch", JobNotes: j.notes || undefined,
  };
  for (const k of Object.keys(body)) if (body[k] == null || body[k] === "") delete body[k];
  const data = await call(creds, "POST", creds.api === "v2" ? "/jobs" : "/job/create/", body);
  const id = str(pick(data, "UUID", "uuid", "id", "jobId")) || str(pick(listOf(data)[0], "UUID", "uuid", "id")) || str(pick(pick(data, "data"), "UUID", "uuid", "id"));
  if (!id) throw new WorkizError("Workiz saved the job but didn't return its number. Please check Workiz before booking again.", 502, JSON.stringify(data).slice(0, 300));
  return id;
}

export async function assignTech(creds: WorkizCreds, jobId: string, tech: WorkizTech): Promise<void> {
  if (creds.api === "v2") await call(creds, "POST", `/jobs/${encodeURIComponent(jobId)}/team`, { userId: tech.id, id: tech.id });
  else await call(creds, "POST", "/job/assign/", { UUID: jobId, User: tech.name });
}

export async function unassignTech(creds: WorkizCreds, jobId: string, tech: WorkizTech): Promise<void> {
  if (creds.api === "v2") await call(creds, "DELETE", `/jobs/${encodeURIComponent(jobId)}/team/${encodeURIComponent(tech.id)}`);
  else await call(creds, "POST", "/job/unassign/", { UUID: jobId, User: tech.name });
}

export async function updateJobTime(creds: WorkizCreds, jobId: string, day: string, start: number, end: number): Promise<void> {
  const body = { JobDateTime: toLocalDateTime(day, start), JobEndDateTime: toLocalDateTime(day, end) };
  if (creds.api === "v2") await call(creds, "PUT", `/jobs/${encodeURIComponent(jobId)}`, body);
  else await call(creds, "POST", "/job/update/", { UUID: jobId, ...body });
}

/** Unscheduled lead tagged for a sub-contractor. */
export async function createSubLead(creds: WorkizCreds, l: { name: string; phone: string; address: string; jobType: string; notes: string }): Promise<string> {
  const [first, ...rest] = l.name.split(/\s+/);
  const zip = l.address.match(/\b(\d{5})\b/)?.[1];
  const body: Obj = { FirstName: first, LastName: rest.join(" ") || "-", Phone: l.phone, Address: l.address, PostalCode: zip, JobType: l.jobType, LeadSource: "Smart Dispatch - Sub-contractor", JobSource: "Smart Dispatch - Sub-contractor", LeadNotes: l.notes, JobNotes: l.notes, Tags: ["Sub-contractor"] };
  for (const k of Object.keys(body)) if (body[k] == null || body[k] === "") delete body[k];
  const data = await call(creds, "POST", creds.api === "v2" ? "/leads" : "/lead/create/", body);
  return str(pick(data, "UUID", "uuid", "id", "leadId")) || str(pick(listOf(data)[0], "UUID", "uuid", "id")) || "saved";
}
