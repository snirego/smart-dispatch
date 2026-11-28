import Shell from "@/components/Shell";
import Settings from "@/components/Settings";
import { pageWorkspace, shellInfo } from "@/lib/page";

export const metadata = { title: "Settings · Smart Dispatch" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ws = await pageWorkspace();
  const sp = await searchParams;
  return <Shell info={await shellInfo(ws)}><Settings welcome={sp.welcome ?? null} /></Shell>;
}
