import "server-only";
import { redirect } from "next/navigation";
import { getWorkspace } from "./session";

export async function pageWorkspace() {
  const ws = await getWorkspace();
  if (!ws) redirect("/");
  return ws;
}
