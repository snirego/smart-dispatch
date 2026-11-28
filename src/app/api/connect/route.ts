import { HttpError, clean, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { connectWorkiz } from "@/lib/adapters/workiz";
import { updateWorkspace } from "@/lib/workspace";

/** Connect an external CRM. Today: Workiz. Add other CRMs by `crm` value. */
export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  if (ws.isDemo) throw new HttpError(400, "Create a free account first, then connect your CRM.");
  const body = await readJson<{ crm?: string; key?: string; secret?: string }>(req);
  const crm = body.crm ?? "workiz";
  if (crm !== "workiz") throw new HttpError(400, "That CRM isn't supported yet.");
  const key = clean(body.key, 400);
  if (key.length < 8) throw new HttpError(400, "Please paste the whole API key from Workiz.");
  const { config, techCount } = await connectWorkiz(key, clean(body.secret, 400) || undefined);
  if (!techCount) throw new HttpError(400, "We connected to Workiz, but found no technicians. Add your field techs in Workiz, then try again.");
  await updateWorkspace(ws.id, { crm: "workiz", config });
  return json({ ok: true, techs: techCount });
});

/** Disconnect: go back to using Smart Dispatch as the CRM. */
export const DELETE = handle(async () => {
  const ws = await requireWorkspace();
  await updateWorkspace(ws.id, { crm: "native", config: null });
  return json({ ok: true });
});
