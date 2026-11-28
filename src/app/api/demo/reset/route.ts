import { HttpError, handle, json, requireWorkspace } from "@/lib/api";
import { seedDemo } from "@/lib/workspace";

export const POST = handle(async () => {
  const ws = await requireWorkspace();
  if (!ws.isDemo) throw new HttpError(400, "Only demo data can be reset.");
  await seedDemo(ws.id, ws.tz);
  return json({ ok: true });
});
