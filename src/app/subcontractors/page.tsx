import Shell from "@/components/Shell";
import SubLeads from "@/components/SubLeads";
import { pageWorkspace, shellInfo } from "@/lib/page";

export const metadata = { title: "Sub-contractors · Smart Dispatch" };

export default async function SubPage() {
  const ws = await pageWorkspace();
  return <Shell info={await shellInfo(ws)}><SubLeads /></Shell>;
}
