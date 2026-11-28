import Link from "next/link";
import ConnectForm from "@/components/ConnectForm";
import { pageWorkspace } from "@/lib/page";

export const metadata = { title: "Connect Workiz · Smart Dispatch" };

export default async function Connect() {
  await pageWorkspace();
  return (
    <div className="narrow">
      <Link href="/dispatch" className="brand" style={{ marginBottom: 18 }}><img src="/icon.svg" alt="" />Smart Dispatch</Link>
      <div className="card">
        <h1 style={{ fontSize: 30 }}>Connect your Workiz</h1>
        <ol className="howto">
          <li>In Workiz, open <b>Settings</b>, then <b>Integrations</b>, then <b>Developer</b>.</li>
          <li>Create an API key with <b>Read &amp; Write</b> access to Jobs and Users.</li>
          <li>Copy it and paste it below.</li>
        </ol>
        <ConnectForm />
        <p className="muted small">Your key is encrypted and only used to read your schedule and add the jobs you book. <Link href="/settings?welcome=crm">Skip, I'll use Smart Dispatch as my CRM</Link></p>
      </div>
    </div>
  );
}
