import "server-only";
import type { Workspace } from "../types";
import { nativeAdapter } from "./native";
import type { CrmAdapter } from "./types";
import { workizAdapter } from "./workiz";

/**
 * Adapter registry. To add a CRM: write `./<crm>.ts` implementing CrmAdapter, add it here,
 * and add its connect form (one API key field is usually enough) to the Connect page.
 */
export function getAdapter(ws: Workspace): CrmAdapter {
  switch (ws.crm) {
    case "workiz":
      if (!ws.config?.key) throw new Error("Workiz is not connected");
      return workizAdapter(ws.config);
    case "native":
    default:
      return nativeAdapter(ws.id);
  }
}

export const CRM_OPTIONS = [
  { kind: "native", label: "Smart Dispatch is my CRM", detail: "Start from scratch. Add your technicians and book jobs right here." },
  { kind: "workiz", label: "Workiz", detail: "Keep using Workiz. We read your schedule and add bookings to it." },
] as const;

export type { CrmAdapter } from "./types";
