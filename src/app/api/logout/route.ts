import { handle, json } from "@/lib/api";
import { endSession } from "@/lib/session";

export const POST = handle(async () => { await endSession(); return json({ ok: true }); });
