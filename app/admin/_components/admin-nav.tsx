"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/invites", label: "Invites" },
  { href: "/admin/inputs", label: "How it’s going" },
  { href: "/admin/reading", label: "Reading problems" },
  { href: "/admin/feedback", label: "Feedback" },
  { href: "/admin/settings", label: "Site settings" },
  { href: "/admin/accounts", label: "Delete an account" },
];

/** The admin console's own menu. Rendered by app/admin/layout.tsx only after the allow-list check passes. */
export function AdminNav() {
  const pathname = usePathname();
  const active = (href: string) => (href === "/admin" ? pathname === "/admin" || pathname.startsWith("/admin/households") : pathname.startsWith(href));
  return (
    <div className="admin-topbar" data-testid="admin-nav">
      <span className="admin-badge">Admin</span>
      <nav className="admin-seg admin-nav" aria-label="Admin console">
        {ITEMS.map((i) => (
          <Link key={i.href} href={i.href} className={`admin-seg-item${active(i.href) ? " active" : ""}`} aria-current={active(i.href) ? "page" : undefined}>{i.label}</Link>
        ))}
      </nav>
      <Link className="admin-row-link admin-exit" href="/">Back to my household</Link>
    </div>
  );
}
