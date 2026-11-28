export type LatLng = { lat: number; lng: number };

export type Place = LatLng & {
  /** Short label for people, e.g. "Towson, MD 21212". */
  label: string;
  zip?: string;
  /** "zip" when we only know the zip-code center, "address" when geocoded precisely. */
  precision: "zip" | "address";
};

export type Tech = {
  id: string;
  name: string;
  color: string;
  base: Place | null;
  active: boolean;
  /** Working hours, minutes from midnight in the workspace time zone. */
  dayStart: number;
  dayEnd: number;
  /** 0 = Sunday ... 6 = Saturday */
  workDays: number[];
};

export type Job = {
  id: string;
  techId: string | null;
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** Minutes from midnight, local. */
  start: number;
  end: number;
  place: Place | null;
  customer: string;
  type: string;
  status?: string;
  source: "crm" | "smart-dispatch";
  /** Arrival window promised to the customer, if known. */
  window?: [number, number];
  phone?: string;
  notes?: string;
};

export type Stop = {
  kind: "base" | "job" | "new";
  /** Job id ("new" for the stop being booked). */
  id?: string;
  label: string;
  lat: number;
  lng: number;
  /** Arrival, minutes from midnight. */
  arrive?: number;
  leave?: number;
  customer?: string;
  /** Arrival window promised to the customer. */
  window?: [number, number];
};

export type SlotOption = {
  techId: string;
  techName: string;
  techColor: string;
  day: string;
  windowStart: number;
  windowEnd: number;
  /** Planned arrival inside the window. */
  arrive: number;
  match: number;
  addedDriveMin: number;
  dayDriveMin: number;
  jobsThatDay: number;
  reason: string;
  route: Stop[];
};

/**
 * Soft preferences. None of these are hard walls: going over a limit lowers the match
 * score in proportion to how far over it is, so a slightly-over option can still win
 * when nothing better exists.
 */
export type Prefs = {
  /** Preferred longest drive between two back-to-back stops. */
  legLimit: number;
  legUnit: "min" | "mi" | "km";
  /** Preferred most jobs per technician per day. */
  jobsPerDay: number;
  /** Preferred most driving per technician per day, minutes. */
  dayDriveLimit: number;
  /** Preferred farthest job from where the technician starts the day (in distUnit). */
  radius: number;
  distUnit: "mi" | "km";
  /** Length of the arrival window promised to customers, minutes. */
  windowLen: number;
  /** Custom arrival windows, e.g. [[480,660],[660,840]] for 8-11 and 11-2. Empty means even blocks of windowLen. */
  windows: [number, number][];
  /** Default job length, minutes. */
  duration: number;
  /** How many days ahead to offer times. */
  horizonDays: number;
  /** Below this match %, the lead is suggested for a sub-contractor. */
  subBelow: number;
  /** What to favor when options are close. */
  priority: "balanced" | "soonest" | "least-driving";
  /** Default working hours for technicians. */
  dayStart: number;
  dayEnd: number;
  workDays: number[];
  /** Length of the short arrival range texted to customers the day before, minutes. */
  notifyLen: number;
  /** The day-before text. {name} {company} {tech} {day} {time} are filled in. */
  notifyText: string;
};

export const DEFAULT_NOTIFY_TEXT = "Hi {name}, this is {company}. {tech} will be at your place {day} between {time}. Reply to this message if that doesn't work for you.";

export const DEFAULT_PREFS: Prefs = {
  legLimit: 45, legUnit: "min", jobsPerDay: 5, dayDriveLimit: 240, radius: 60, distUnit: "mi", windowLen: 120, windows: [],
  duration: 60, horizonDays: 14, subBelow: 40, priority: "balanced", dayStart: 480, dayEnd: 1080, workDays: [1, 2, 3, 4, 5],
  notifyLen: 60, notifyText: DEFAULT_NOTIFY_TEXT,
};

export type SubLeadStatus = "new" | "sent" | "done";

export type SubLead = {
  id: string; createdAt: string; customer: string; phone: string; email?: string | null; address?: string | null;
  type: string; duration?: number | null; notes?: string | null; reason?: string | null;
  status: SubLeadStatus; sentTo?: string | null; sentAt?: string | null; crmId?: string | null;
};

export type Subcontractor = { id: string; name: string; phone?: string | null; email?: string | null };

/** Which system holds the schedule. "native" means Smart Dispatch itself is the CRM. */
export type CrmKind = "native" | "workiz";

export type Workspace = {
  id: string;
  accountId: string | null;
  crm: CrmKind;
  /** Decrypted connector settings (API keys) for external CRMs. */
  config: Record<string, string> | null;
  isDemo: boolean;
  company: string;
  tz: string;
  prefs: Partial<Prefs>;
};
