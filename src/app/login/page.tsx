import Link from "next/link";
import AuthForm from "@/components/AuthForm";

export const metadata = { title: "Log in · Smart Dispatch" };

export default function Login() {
  return (
    <div className="narrow">
      <Link href="/" className="brand" style={{ marginBottom: 18 }}><img src="/icon.svg" alt="" />Smart Dispatch</Link>
      <div className="card">
        <h1 style={{ fontSize: 30 }}>Log in</h1>
        <AuthForm mode="login" />
        <p className="muted small">New here? <Link href="/signup">Create an account</Link></p>
      </div>
    </div>
  );
}
