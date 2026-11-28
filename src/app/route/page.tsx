import DayPlanner from "@/components/DayPlanner";
import Shell from "@/components/Shell";
import { pageWorkspace, shellInfo } from "@/lib/page";
import { nowInTz } from "@/lib/time";

export const metadata = { title: "Plan the day · Smart Dispatch" };

export default async function RoutePage({ searchParams }: { searchParams: Promise<{ tech?: string; day?: string }> }) {
  const ws = await pageWorkspace();
  const sp = await searchParams;
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : nowInTz(ws.tz).day;
  return <Shell info={await shellInfo(ws)}><DayPlanner key={`${sp.tech}|${day}`} techId={sp.tech ?? ""} day={day} /></Shell>;
}
