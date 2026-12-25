"use client";

import { SignedOutNotice } from "@/components/signed-out-notice";
import { NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { HouseholdCurrencyPrompt } from "@/components/household-currency-prompt";
import { clearHouseholdDeviceMemory } from "@/components/device-memory";
import { Icon, type IconName } from "@/components/icons";
import PublicShell from "@/components/public/PublicShell";
import { PlanBadge, PlanProvider } from "@/components/plan-status";
import { isAppSection } from "@/lib/public-site/app-sections";


function NavIcon({ name }: { name: IconName }) {
  return <Icon name={name} />;
}

/** `tab` places an item in the phone's bottom bar (in that order, Ask in
 * the middle where the thumb rests); every other item sits under "More".
 * Eight tabs never fit a phone, and the ones that scrolled off the edge
 * included Ask DearPolicy itself. */
type NavItem = { href: string; label: string; icon: IconName; tab?: number; short?: string; also?: string[] };
/** Four places a household goes, plus Learn and Account settings. There is no Claims item: DearPolicy explains what a
 * household's documents say, and the insurer handles claims; a claim page opened from an answer counts as Ask. Coverage (/ledger) and Benefits (/schedule) are not in the
 * menu either: Home answers "what is each of us covered for" and links to both ("Coverage, by person", "Benefits, by
 * policy"), as do its cover pages, so they count as Home. Account settings opens on People (the family and who
 * can sign in), which every member can use; Household and Plan usage are its other tabs. */
const nav: NavItem[] = [
  { href: "/", label: "Home", icon: "home", tab: 1, also: ["/coverage", "/ledger", "/schedule"] },
  { href: "/policies", label: "Documents", icon: "documents", tab: 2 },
  { href: "/chat", label: "Ask DearPolicy", icon: "ask", tab: 3, short: "Ask", also: ["/claims"] },
  { href: "/records", label: "Premiums", icon: "payments", tab: 4 },
  { href: "/learn", label: "Learn", icon: "book" },
  { href: "/family", label: "Account settings", icon: "family", also: ["/household", "/usage"] },
];

/** DearPolicy's operator area (diagnostics, extraction review, model usage
 * and cost). Never part of household navigation; the area itself refuses
 * anyone who is not an active DearPolicy staff account (app/operator/layout.tsx). */
const operatorNav: NavItem[] = [
  { href: "/operator", label: "Overview", icon: "usage" },
  { href: "/operator/documents", label: "Document processing", icon: "documents" },
  { href: "/operator/benefits", label: "Benefit extraction", icon: "benefits" },
  { href: "/operator/coverage", label: "Coverage rows", icon: "ledger" },
  { href: "/", label: "Back to household", icon: "home" },
];

/** Pages a signed-out person uses; no sign-out control there. */
// /privacy and /terms are public and read before signing in, so it gets no app navigation and no Sign out button.
// /confirm is where an emailed link lands, before this browser is signed in (lib/auth/email-link.ts).
const SIGNED_OUT_PATHS = new Set(["/login", "/signup", "/reset-password", "/privacy", "/terms", "/confirm"]);
/** Signed in, but with no household to navigate. */
const NO_NAV_PATHS = new Set(["/household/deleted", "/privacy", "/terms"]);

/** Ends the Supabase session on the server (which clears the session cookie), then leaves for the sign-in page.
 *
 * When the server could not be reached the person is NOT signed out: the session cookie is the server's to clear. The
 * button used to stay busy for good and the page said nothing, so someone handing a shared phone back believed they
 * had signed out (first-use walk, offline, 24 Dec). Now the page says they are still signed in, and the button works
 * again. Any answer from the server itself signs the person out, as before. */
function SignOutButton({ onResult }: { onResult: (stillSignedIn: StillSignedIn) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const signOut = async () => {
    setBusy(true);
    onResult("");
    const response = await send("/api/auth/signout", { method: "POST" });
    // The session cookie is the server's to clear, so the person is signed out only when the server did it. They are
    // still signed in when the answer never came from the server (a lost connection, a page that is not ours), and
    // when the server answered anything but "done" or "you were not signed in" (an error, too many requests, a
    // blocked request): going on to the sign-in page then told someone on a shared computer they had signed out when
    // they had not (Test engineer, PR 1412). Only ok and 401 (the sign-in had already ended) go on to the sign-in page.
    const body = response.ok ? null : await response.json().catch(() => null);
    const still: StillSignedIn = body?.noConnection === true ? "unreached" : response.ok || response.status === 401 ? "" : "failed";
    if (still) {
      setBusy(false);
      onResult(still);
      // The button was off while it worked, which drops keyboard focus to the page: give it back once it is on again.
      requestAnimationFrame(() => button.current?.focus());
      return;
    }
    clearHouseholdDeviceMemory();
    router.push("/login");
    router.refresh();
  };
  return (
    <button ref={button} type="button" className="theme-toggle sign-out icon-only" onClick={signOut} disabled={busy} aria-busy={busy} aria-label={busy ? "Signing out" : "Sign out"} data-tip={busy ? "Signing out…" : "Sign out"}>
      <Icon name="signOut" />
    </button>
  );
}

/** Why a Sign out press left the person signed in: the server was not reached, or it answered that it failed. */
type StillSignedIn = "" | "unreached" | "failed";
const SIGN_OUT_FAILED_MESSAGE = "Signing out didn\u2019t work. Try again in a moment.";

type Theme = "light" | "dark";
function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const dark = theme === "dark";
  return (
    <button type="button" className="theme-toggle icon-only" onClick={onToggle} aria-pressed={dark} aria-label="Dark appearance" data-tip={dark ? "Dark" : "Light"}>
      <Icon name={dark ? "moon" : "sun"} />
    </button>
  );
}

/** Pages a signed-out visitor may open (middleware.ts isPublicPage): the landing page ("/", served from /welcome)
 * and the Learn library. Signed out, they get PublicShell's sign-in header instead of the household menu. */
function isPublicView(pathname: string): boolean {
  // An address under no page section is the "page not found" page (middleware.ts lets it through signed out).
  return pathname === "/" || pathname === "/welcome" || pathname === "/learn" || pathname.startsWith("/learn/") || !isAppSection(pathname);
}

/** `signedIn` comes from app/layout.tsx, which reads middleware.ts's per-request session hint. It only picks which
 * frame to draw; it authorizes nothing. */
export default function AppShell({ children, signedIn = true }: { children: React.ReactNode; signedIn?: boolean }) {
  const pathname = usePathname();
  const publicView = !signedIn && isPublicView(pathname);
  // Signed out on sign-in, sign-up or reset password: the landing page's top bar, not an empty sidebar. Frame only,
  // like publicView: middleware.ts still decides who may open the page.
  const authFrame = !signedIn && SIGNED_OUT_PATHS.has(pathname) && pathname !== "/privacy" && pathname !== "/terms";
  // Light is the brand default. The person's choice is kept in this browser
  // and applied before first paint by the small script in layout.tsx.
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    try { const saved = localStorage.getItem("dearpolicy-theme"); if (saved === "dark" || saved === "light") setTheme(saved); } catch {}
  }, []);
  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("dearpolicy-theme", next); } catch {}
  };
  // Households are never shown database, search, model or queue status: that
  // is the operator's view (/operator). The only thing a household needs to
  // know is whether DearPolicy can be reached at all.
  const [unreachable, setUnreachable] = useState(false);
  const [hosted, setHosted] = useState(true);
  useEffect(() => {
    if (publicView || authFrame) return;
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch("/api/health", { cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!cancelled) { setUnreachable(false); if (typeof payload.hosted === "boolean") setHosted(payload.hosted); }
      } catch {
        if (!cancelled) setUnreachable(true);
      }
    };
    void check();
    const timer = setInterval(() => void check(), 60_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [publicView, authFrame]);
  // The internal reviewer area is a DearPolicy staff tool, not part of any
  // household: it gets its own single-item navigation, never the household's.
  const reviewerArea = pathname.startsWith("/reviewer");
  const signedOutPage = SIGNED_OUT_PATHS.has(pathname);
  const operatorArea = pathname === "/operator" || pathname.startsWith("/operator/");
  // The admin console (/admin) draws its own navigation after its allow-list check (app/admin/layout.tsx), so a visitor
  // who isn't an admin sees no admin links; it is never part of a household, so no household menu, plan or currency.
  const adminArea = pathname === "/admin" || pathname.startsWith("/admin/");
  // Signed-out pages (sign-in, sign-up, password reset) and the page shown
  // after a household is deleted get no app navigation: every link would
  // only bounce to sign-in or fail for want of a household.
  const noNav = signedOutPage || NO_NAV_PATHS.has(pathname);
  const items: NavItem[] = noNav ? [] : adminArea ? [] : reviewerArea ? [{ href: "/reviewer", label: "Assigned reviews", icon: "claims" }] : operatorArea ? operatorNav : nav;
  const under = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const isActive = (href: string) => {
    const item = items.find((i) => i.href === href);
    if (item?.also?.some(under)) return true;
    return href === "/" || href === "/operator" ? pathname === href : pathname.startsWith(href);
  };
  // Only the household navigation is too long for a phone's bottom bar.
  const tabbed = items.some((item) => item.tab);
  const moreItems = tabbed ? items.filter((item) => !item.tab) : [];
  const moreActive = moreItems.some((item) => isActive(item.href));
  const [moreOpen, setMoreOpen] = useState(false);
  // Sign out was pressed and the server could not be reached: the person is told they are still signed in.
  const [stillSignedIn, setStillSignedIn] = useState<StillSignedIn>("");
  // It is about the press just made: it does not follow the person to another page.
  useEffect(() => { setStillSignedIn(""); }, [pathname]);
  // Each tab names its page ("Documents · DearPolicy"), so several open tabs
  // and the browser history can be told apart. React places <title> in the head.
  const titled = [...items].sort((a, b) => b.href.length - a.href.length).find((item) => item.href !== "/" && isActive(item.href))
    ?? (pathname === "/" && items.length ? items[0] : null);
  // Pages reached through another menu item still name themselves in the browser tab.
  const ownTitles: Record<string, string> = { "/login": "Sign in", "/signup": "Create your account", "/reset-password": "Reset password", "/privacy": "Privacy", "/terms": "Terms of use", "/confirm": "Confirm",
    "/ledger": "Coverage", "/schedule": "Benefits", "/coverage": "Coverage", "/family": "People", "/usage": "Plan usage", "/claims": "Past events" };
  const pageName = ownTitles[pathname] ?? titled?.label;
  const pageTitle = pageName ? `${pageName} · DearPolicy` : "DearPolicy";
  useEffect(() => { setMoreOpen(false); }, [pathname]);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMoreOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);
  // A public page names itself through its own metadata (title and description for search results), so no <title> here.
  // Signed out, the same light/dark switch as inside the app, so a visitor who chose dark can switch back.
  const publicThemeToggle = <ThemeToggle theme={theme} onToggle={toggleTheme} />;
  if (publicView) return <PublicShell onLearn={pathname.startsWith("/learn")} themeToggle={publicThemeToggle}>{children}</PublicShell>;
  if (authFrame) return <PublicShell onLearn={false} authPage themeToggle={publicThemeToggle}><title>{pageTitle}</title><div className="auth-frame">{children}</div></PublicShell>;
  // The household's plan beside the light/dark switch (components/plan-status.tsx): household pages only.
  const householdPage = !noNav && !reviewerArea && !operatorArea && !adminArea;
  return (
    <PlanProvider enabled={householdPage}>
    <div className={`app-shell${noNav || adminArea ? " no-nav" : ""}${adminArea ? " admin-shell" : ""}`}>
      <title>{pageTitle}</title>
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="DearPolicy home">
          <img className="brand-logo" src="/dearpolicy-logo.png" alt="DearPolicy" width={827} height={161} />
        </Link>
        <nav className={`nav${noNav || adminArea ? " nav-empty" : ""}${tabbed ? " nav-tabbed" : ""}`} aria-hidden={noNav || adminArea || undefined}>
          {reviewerArea && <div className="eyebrow">Reviewer area</div>}
          {operatorArea && <div className="eyebrow">Operator area</div>}
          {items.map((item) => {
            const active = isActive(item.href);
            return (
              <Link className={`nav-item${active ? " active" : ""}${item.tab ? " nav-tab" : " nav-more-item"}${item.href === "/chat" ? " nav-ask" : ""}`} style={item.tab ? { "--tab": item.tab } as React.CSSProperties : undefined} href={item.href} key={item.href} aria-current={active ? "page" : undefined} aria-label={item.short ? item.label : undefined}>
                <span className="nav-icon"><NavIcon name={item.icon} /></span>
                {item.short ? <><span className="nav-label-full">{item.label}</span><span className="nav-label-short" aria-hidden="true">{item.short}</span></> : item.label}
              </Link>
            );
          })}
          {tabbed && <button type="button" className={`nav-item nav-more-toggle${moreActive ? " active" : ""}`} aria-expanded={moreOpen} aria-controls="nav-more-sheet" onClick={() => setMoreOpen((open) => !open)}>
            <span className="nav-icon"><NavIcon name="more" /></span>More
          </button>}
        </nav>
        {tabbed && moreOpen && <>
          <div className="nav-more-backdrop" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <div className="nav-more-sheet" id="nav-more-sheet" role="menu" aria-label="More pages">
            {moreItems.map((item) => {
              const active = isActive(item.href);
              return (
                <Link role="menuitem" className={`nav-more-link${active ? " active" : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined} onClick={() => setMoreOpen(false)}>
                  <span className="nav-icon"><NavIcon name={item.icon} /></span>{item.label}
                </Link>
              );
            })}
          </div>
        </>}
        <div className="sidebar-footer">
          <div className="sidebar-controls">{householdPage && <PlanBadge />}<ThemeToggle theme={theme} onToggle={toggleTheme} />
          {!signedOutPage && <SignOutButton onResult={setStillSignedIn} />}</div>
          {unreachable && (
            <div className="service-fix" role="status">
              <p>DearPolicy can&rsquo;t be reached right now. Check your connection, then refresh the page.</p>
            </div>
          )}
          {!adminArea && <div className="privacy-pill" data-tip={hosted ? "Only people in your household can see your documents and questions in DearPolicy." : "Your documents and questions stay on this computer."} tabIndex={0}
            aria-label={hosted ? "Private to your household. Only people in your household can see your documents and questions in DearPolicy." : "Local-first. Your documents and questions stay on this computer."}>
            <Icon name="lock" />{hosted ? "Private to your household" : "Local-first"}</div>}
        </div>
      </aside>
      <main className="main-content">
        <div className="mobile-bar">
          <Link href="/" aria-label="DearPolicy home"><img className="brand-logo" src="/dearpolicy-logo.png" alt="DearPolicy" width={827} height={161} /></Link>
          <div className="mobile-bar-actions">
            {householdPage && <PlanBadge />}
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
            {!signedOutPage && <SignOutButton onResult={setStillSignedIn} />}
          </div>
        </div>
        {/* Household pages only; Account settings has its own currency section. */}
        {/* Not on the join page: an invited person is about to join a household whose owner chose its currency. */}
        {householdPage && pathname !== "/household" && pathname !== "/invite" && <HouseholdCurrencyPrompt key={pathname} />}
        {!signedOutPage && <SignedOutNotice path={pathname} />}
        {!signedOutPage && stillSignedIn && (
          <div className="alert error signed-out-notice" role="alert" data-testid="still-signed-in-notice">
            <span><strong>You&rsquo;re still signed in.</strong> {stillSignedIn === "failed" ? SIGN_OUT_FAILED_MESSAGE : NO_CONNECTION_MESSAGE}</span>
          </div>
        )}
        {children}
        {!noNav && !adminArea && <p className="trust-line mobile-privacy" data-testid="mobile-privacy"><Icon name="lock" />{hosted ? "Private to your household." : "Stays on this computer."}</p>}
      </main>
    </div>
    </PlanProvider>
  );
}
