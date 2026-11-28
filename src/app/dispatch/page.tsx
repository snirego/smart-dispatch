import Shell from "@/components/Shell";
import Dispatcher from "@/components/Dispatcher";
import { prefsOf } from "@/lib/data";
import { DEMO_TRY_ZIPS } from "@/lib/demo";
import { pageWorkspace, shellInfo } from "@/lib/page";

export const metadata = { title: "Book a call · Smart Dispatch" };

export default async function DispatchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ws = await pageWorkspace();
  const sp = await searchParams;
  const prefs = prefsOf(ws);
  const move = sp.move ? { id: sp.move, q: sp.q ?? "", duration: Number(sp.d) || prefs.duration, customer: sp.c ?? "this customer" } : undefined;
  return (
    <Shell info={await shellInfo(ws)}>
      <Dispatcher key={sp.move ?? "new"} crm={ws.crm === "workiz" ? "Workiz" : ""} isDemo={ws.isDemo} defaultDuration={prefs.duration} tryZips={ws.isDemo ? DEMO_TRY_ZIPS : []} move={move} />
    </Shell>
  );
}
