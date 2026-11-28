import { handle, json } from "@/lib/api";
import { saveWorkspace } from "@/lib/session";

export const POST = handle(async () => {
  await saveWorkspace({ v: 1, mode: "demo", company: "Demo Chimney Co.", tz: "America/New_York", techs: {}, createdAt: Date.now() });
  return json({ ok: true });
});
