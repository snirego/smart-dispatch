import Shell from "@/components/Shell";
import Calendar from "@/components/Calendar";
import { pageWorkspace } from "@/lib/page";

export const metadata = { title: "Calendar · Smart Dispatch" };

export default async function CalendarPage() {
  const ws = await pageWorkspace();
  return <Shell mode={ws.mode} company={ws.company}><Calendar /></Shell>;
}
