import Messages from "@/components/Messages";
import Shell from "@/components/Shell";
import { pageWorkspace, shellInfo } from "@/lib/page";

export const metadata = { title: "Arrival texts · Smart Dispatch" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const ws = await pageWorkspace();
  const sp = await searchParams;
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : "";
  return <Shell info={await shellInfo(ws)}><Messages key={day} day={day} /></Shell>;
}
