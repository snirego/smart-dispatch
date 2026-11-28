import Link from "next/link";
import AuthForm from "@/components/AuthForm";

export const metadata = { title: "Create your account · Smart Dispatch" };

export default function Signup() {
  return (
    <div className="narrow">
      <Link href="/" className="brand" style={{ marginBottom: 18 }}><img src="/icon.svg" alt="" />Smart Dispatch</Link>
      <div className="card">
        <h1 style={{ fontSize: 30 }}>Create your account</h1>
        <AuthForm mode="signup" />
        <p className="muted small">Already have an account? <Link href="/login">Log in</Link></p>
      </div>
    </div>
  );
}
