import "server-only";
import { redirect } from "next/navigation";
import { db } from "./db";
import { getWorkspace } from "./session";
import type { Workspace } from "./types";

export async function pageWorkspace() {
  const ws = await getWorkspace();
  if (!ws) redirect("/");
  return ws;
}

export type ShellInfo = { isDemo: boolean; hasAccount: boolean; crm: string; company: string; newSubs: number };

export async function shellInfo(ws: Workspace): Promise<ShellInfo> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from sub_leads where ws_id = ${ws.id} and status = 'new'`;
  return { isDemo: ws.isDemo, hasAccount: !!ws.accountId, crm: ws.crm === "workiz" ? "Workiz" : "", company: ws.company, newSubs: n };
}
