import { handle, json } from "@/lib/api";
import { startSession } from "@/lib/session";
import { createDemo, pruneDemos } from "@/lib/workspace";

export const POST = handle(async () => {
  const ws = await createDemo();
  await startSession(ws.id, null);
  pruneDemos().catch(() => {});
  return json({ ok: true });
});
