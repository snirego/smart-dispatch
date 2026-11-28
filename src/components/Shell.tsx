"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/dispatch", label: "Book a call" },
  { href: "/calendar", label: "Calendar" },
  { href: "/settings", label: "Settings" },
];

export default function Shell({ mode, company, children }: { mode: "demo" | "workiz"; company: string; children: React.ReactNode }) {
  const path = usePathname();
  return (
    <>
      <header className="top">
        <div className="top-in">
          <Link href="/dispatch" className="brand"><img src="/icon.svg" alt="" />Smart Dispatch</Link>
          <nav className="nav" aria-label="Main">
            {NAV.map((n) => <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? "page" : undefined}>{n.label}</Link>)}
          </nav>
          <span className={`status${mode === "demo" ? " demo" : ""}`}><i />{mode === "demo" ? "Demo data" : `Connected to Workiz · ${company}`}</span>
        </div>
      </header>
      <main className="main">{children}</main>
    </>
  );
}
