"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ShellInfo } from "@/lib/page";
import ThemeToggle from "./ThemeToggle";

export default function Shell({ info, children }: { info: ShellInfo; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const NAV = [
    { href: "/dispatch", label: "Book a call" },
    { href: "/calendar", label: "Calendar" },
    { href: "/jobs", label: "Jobs" },
    { href: "/messages", label: "Texts", badge: info.toTell },
    { href: "/subcontractors", label: "Sub-contractors", badge: info.newSubs },
    { href: "/settings", label: "Settings" },
  ];
  const logout = async () => { await fetch("/api/logout", { method: "POST" }); router.push("/"); router.refresh(); };
  return (
    <>
      {info.isDemo && (
        <div className="demo-bar">You're trying the demo with sample data. <Link href="/signup">Create your free account</Link> to use it for real.</div>
      )}
      <header className="top">
        <div className="top-in">
          <Link href="/dispatch" className="brand"><img src="/icon.svg" alt="" />Smart Dispatch</Link>
          <nav className="nav" aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? "page" : undefined}>
                {n.label}{n.badge ? <span className="badge" aria-label={`${n.badge} new`}>{n.badge}</span> : null}
              </Link>
            ))}
          </nav>
          <span className={`status${info.isDemo ? " demo" : ""}`}><i />{info.isDemo ? "Demo" : info.crm ? `${info.company} · Workiz` : info.company}</span>
          <ThemeToggle />
          <button className="link small" onClick={logout} style={{ color: "var(--muted)" }}>{info.isDemo ? "Exit demo" : "Log out"}</button>
        </div>
      </header>
      <main className="main">{children}</main>
    </>
  );
}
