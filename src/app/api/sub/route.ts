import { randomUUID } from "node:crypto";
import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { saveWorkspace } from "@/lib/session";
import type { SubLead } from "@/lib/types";
import * as wz from "@/lib/workiz";

export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ name?: string; phone?: string; address?: string; jobType?: string; notes?: string; reason?: string; opId?: string }>(req);
  const name = clean(b.name, 80), phone = clean(b.phone, 40);
  if (!name) throw new HttpError(400, "Add the customer's name.");
  if (phone.replace(/\D/g, "").length < 7) throw new HttpError(400, "Add a phone number for the sub-contractor.");
  const opId = clean(b.opId, 64);
  const existing = ws.subLeads?.find((l) => l.id === opId);
  if (existing) return json({ ok: true, lead: existing });

  const lead: SubLead = { id: opId || randomUUID().slice(0, 8), at: Date.now(), customer: name, phone, place: clean(b.address, 120), type: clean(b.jobType, 40) || "Job", notes: clean(b.notes, 300) || undefined, reason: clean(b.reason, 160) };
  let warning: string | undefined;
  if (ws.mode === "workiz") {
    try {
      lead.crmId = await wz.createSubLead(ws.workiz!, { name, phone, address: lead.place, jobType: lead.type, notes: `SUB-CONTRACTOR. ${lead.reason}${lead.notes ? `\n${lead.notes}` : ""}` });
    } catch (e) {
      warning = `Saved here, but Workiz didn't take it: ${(e as Error).message}`;
    }
  }
  ws.subLeads = [...(ws.subLeads ?? []), lead];
  await saveWorkspace(ws);
  return json({ ok: true, lead, warning });
});

export const DELETE = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const id = new URL(req.url).searchParams.get("id");
  ws.subLeads = (ws.subLeads ?? []).filter((l) => l.id !== id);
  await saveWorkspace(ws);
  return json({ ok: true });
});
