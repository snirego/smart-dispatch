import Link from "next/link";
import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/session";
import DemoButton from "@/components/DemoButton";

export default async function Home() {
  if (await getWorkspace()) redirect("/dispatch");
  return (
    <div className="hero">
      <span className="brand" style={{ justifySelf: "center" }}><img src="/icon.svg" alt="" />Smart Dispatch</span>
      <h1>The caller's zip code in. The best time out.</h1>
      <p className="lead">Smart Dispatch checks every technician's route and tells you which time to offer. Press Book and it's in Workiz.</p>
      <div className="ctas">
        <Link className="btn big" href="/connect">Connect Workiz</Link>
        <DemoButton />
      </div>
      <div className="steps3">
        <div className="card"><span className="n">1</span><b>Type the zip code</b><p className="muted small">While the customer is on the phone.</p></div>
        <div className="card"><span className="n">2</span><b>Offer the best time</b><p className="muted small">Three choices, each with a match score.</p></div>
        <div className="card"><span className="n">3</span><b>Press Book</b><p className="muted small">The job and technician go straight into Workiz.</p></div>
      </div>
    </div>
  );
}
