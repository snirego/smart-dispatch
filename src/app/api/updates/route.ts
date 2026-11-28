import { HttpError, handle, json, readJson, requireWorkspace } from "@/lib/api";
import { markCustomerUpdated, openCustomerUpdates } from "@/lib/workspace";

/** Customers whose appointment changed and who still need to be told. */
export const GET = handle(async () => {
  const ws = await requireWorkspace();
  return json({ updates: await openCustomerUpdates(ws.id) });
});

/** Mark a customer as told (or put the reminder back). */
export const POST = handle(async (req: Request) => {
  const ws = await requireWorkspace();
  const b = await readJson<{ jobId?: string; done?: boolean }>(req);
  if (typeof b.jobId !== "string" || !b.jobId) throw new HttpError(400, "Something is missing. Please reload the page.");
  await markCustomerUpdated(ws.id, b.jobId.slice(0, 120), b.done !== false);
  return json({ ok: true });
});
