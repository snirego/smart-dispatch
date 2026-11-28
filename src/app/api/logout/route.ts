import { handle, json } from "@/lib/api";
import { clearWorkspace } from "@/lib/session";

export const POST = handle(async () => { await clearWorkspace(); return json({ ok: true }); });
