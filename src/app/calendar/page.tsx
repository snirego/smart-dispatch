import Shell from "@/components/Shell";
import Calendar from "@/components/Calendar";
import { pageWorkspace, shellInfo } from "@/lib/page";

export const metadata = { title: "Calendar · Smart Dispatch" };

export default async function CalendarPage() {
  const ws = await pageWorkspace();
  return <Shell info={await shellInfo(ws)}><Calendar canSetStatus={ws.crm === "native"} /></Shell>;
}
