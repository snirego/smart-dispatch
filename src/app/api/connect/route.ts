import { HttpError, clean, handle, json, readJson } from "@/lib/api";
import { saveWorkspace } from "@/lib/session";
import { isValidTz } from "@/lib/time";
import { detectApi } from "@/lib/workiz";

export const POST = handle(async (req: Request) => {
  const body = await readJson<{ key?: string; secret?: string; company?: string; tz?: string }>(req);
  const key = clean(body.key, 400);
  if (key.length < 8) throw new HttpError(400, "Please paste the whole API key from Workiz.");
  const { creds, techs } = await detectApi(key, clean(body.secret, 400) || undefined);
  if (!techs.length) throw new HttpError(400, "We connected to Workiz, but found no technicians. Add your field techs in Workiz, then try again.");
  const tz = body.tz && isValidTz(body.tz) ? body.tz : process.env.DEFAULT_TIMEZONE || "America/New_York";
  await saveWorkspace({ v: 1, mode: "workiz", company: clean(body.company, 80) || "My company", tz, workiz: creds, techs: {}, createdAt: Date.now() });
  return json({ ok: true, techs: techs.length });
});
