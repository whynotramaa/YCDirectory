"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons.generated";

const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Chat", icon: "chat" },
  { href: "/leads", label: "Leads", icon: "users" },
  { href: "/dashboard", label: "Dashboard", icon: "chart" },
  { href: "/evals", label: "Evals", icon: "list" },
  { href: "/setup", label: "Setup", icon: "settings" },
];

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 26 26" aria-hidden="true">
      <rect width="26" height="26" rx="7.5" fill="currentColor" />
      <path d="M8 13.4a3.2 3.2 0 0 1 3.2-3.2h1.6M18 12.6a3.2 3.2 0 0 1-3.2 3.2h-1.6" stroke="var(--bg)" strokeWidth="1.9" strokeLinecap="round" fill="none" />
      <circle cx="18.6" cy="8.4" r="1.6" fill="#2d3bff" />
    </svg>
  );
}

export function TopBar() {
  const path = usePathname();
  const [mode, setMode] = useState<{ mode: string; failure_mode: string } | null>(null);
  useEffect(() => {
    fetch("/api/settings").then((r) => r.json()).then(setMode).catch(() => {});
  }, [path]);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <header className="top">
      <Link className="brand" href="/" aria-label="LoanSaathi home"><Mark />LoanSaathi</Link>
      <nav className="rail" aria-label="Sections">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined}>
            <Icon name={n.icon} /><span>{n.label}</span>
          </Link>
        ))}
      </nav>
      {mode && mode.failure_mode !== "none" && <span className="badge bad"><span className="d live" />Outage simulated</span>}
      {mode && (
        <Link href="/setup" className={`badge ${mode.mode === "live" ? "ok" : "warn"}`} style={{ textDecoration: "none" }}>
          <span className={`d ${mode.mode === "live" ? "live" : ""}`} />{mode.mode === "live" ? "Live models" : "Offline demo"}
        </Link>
      )}
      <span className="badge line demo-tag">Unofficial demo</span>
    </header>
  );
}
