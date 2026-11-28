import { HttpError, clean, handle, json, readJson, rateLimit } from "@/lib/api";
import { hashPassword } from "@/lib/crypto";
import { db } from "@/lib/db";
import { startSession } from "@/lib/session";
import { isValidTz } from "@/lib/time";
import { createWorkspace } from "@/lib/workspace";

export const POST = handle(async (req: Request) => {
  rateLimit(req, "signup", 10);
  const b = await readJson<{ email?: string; password?: string; company?: string; crm?: string; tz?: string }>(req);
  const email = clean(b.email, 200).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Please enter a valid email address.");
  if (password.length < 8) throw new HttpError(400, "Please use a password with at least 8 characters.");
  const company = clean(b.company, 80);
  if (!company) throw new HttpError(400, "Please enter your company name.");
  const tz = b.tz && isValidTz(b.tz) ? b.tz : process.env.DEFAULT_TIMEZONE || "America/New_York";

  const sql = await db();
  const [exists] = await sql`select 1 from accounts where email = ${email}`;
  if (exists) throw new HttpError(409, "There's already an account with this email. Try logging in.");
  const [acc] = await sql<{ id: string }[]>`insert into accounts (email, pw_hash) values (${email}, ${await hashPassword(password)}) returning id`;
  // Everyone starts on the built-in CRM; connecting Workiz switches it.
  const ws = await createWorkspace({ accountId: acc.id, company, tz, crm: "native" });
  await startSession(ws.id, acc.id);
  return json({ ok: true, next: b.crm === "workiz" ? "/connect" : "/settings?welcome=crm" });
});
