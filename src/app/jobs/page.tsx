import Shell from "@/components/Shell";
import Jobs from "@/components/Jobs";
import { pageWorkspace, shellInfo } from "@/lib/page";

export const metadata = { title: "Jobs · Smart Dispatch" };

export default async function JobsPage() {
  const ws = await pageWorkspace();
  return <Shell info={await shellInfo(ws)}><Jobs /></Shell>;
}
