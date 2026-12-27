import { NextResponse, type NextRequest } from "next/server";
import { refreshSupabaseSession } from "@/lib/supabase/middleware";
import { isProduction } from "@/lib/launch/guards";
import { checkRequestOrigin } from "@/lib/http/csrf";
import { CORRELATION_ID_HEADER, resolveCorrelationId } from "@/lib/telemetry/correlation";
import { isWarmPing } from "@/lib/http/warm-ping";
import { inviteReturnPath } from "@/lib/auth/invite-return";
import { isAppSection } from "@/lib/public-site/app-sections";

/** Routes reachable before a visitor has a session: the sign-in/sign-up
 * pages and their APIs, the invitation-acceptance and password-reset/
 * callback flows (which authenticate the visitor as their own first step), the privacy notice (static text, readable
 * before signing up),
 * and the health check the sidebar polls before anyone has signed in.
 *
 * The household's former shared-password gate (lib/auth/gate.ts,
 * app/api/login/route.ts) is intentionally NOT in this allowlist and is no
 * longer consulted anywhere below -- real per-user Supabase Auth sessions
 * are now the only authentication mechanism this middleware recognizes, in
 * every environment, not just production. lib/auth/gate.ts's functions
 * still exist (and are still hard-disabled in production, still covered by
 * scripts/launch-guard-regressions.ts) only because app/api/login/route.ts
 * itself has not been deleted yet -- neither is reachable through any
 * protected page or API any more. */
const OPEN_PATHS = new Set([
  "/login",
  "/signup",
  "/reset-password",
  "/privacy",
  "/terms",
  "/api/auth/signup",
  "/api/auth/signin",
  "/api/auth/callback",
  // Emailed links that work in any browser (lib/auth/email-link.ts): the one-button page and its POST.
  "/confirm",
  "/api/auth/confirm",
  "/api/auth/reset-password",
  "/api/health",
]);

/** Server-to-server callback routes (checkpoint 4, claude/v1-launch-
 * hardening) -- a real scan-provider webhook, unlike every other route in
 * this app, is never sent by a browser and carries no Origin/Referer
 * header at all, so lib/http/csrf.ts's Origin check would reject it
 * outright (it fails closed on a missing Origin by design). These routes
 * are exempt from BOTH the CSRF Origin check and the Supabase-session
 * requirement below -- they are not unauthenticated: each one verifies an
 * HMAC signature, a bounded timestamp and a single-use event id itself
 * (see lib/scanning/callback-auth.ts's verifyAndConsumeCallback()), a
 * STRONGER authentication than an Origin header check would provide. This
 * updates the invariant lib/http/csrf.ts's own module comment used to
 * document ("no webhooks, no server-to-server caller") -- see that file's
 * regression suite for the explicit proof this exemption is scoped to
 * exactly these paths and nothing else. */
const INTERNAL_CALLBACK_PATHS = new Set([
  "/api/policies/scan-callback",
  // Vercel Cron's background-job runner: a GET carrying
  // `Authorization: Bearer <CRON_SECRET>`, verified in constant time by
  // lib/jobs/cron-runner.ts's authorizeJobRunner(); refuses every call when
  // CRON_SECRET is not configured.
  "/api/internal/jobs/run",
  // Daily maintenance is a separate bearer-authenticated cron, not a public API.
  "/api/internal/jobs/maintenance",
  // Stripe's billing webhook: verified by its Stripe-Signature HMAC (lib/billing/stripe.ts verifyStripeSignature()),
  // and answers 404 while billing is off.
  "/api/billing/webhook",
]);

/** Public, read-only pages a signed-out visitor (or a search engine) may open: the landing page at "/", the Learn
 * library ("/learn" and exactly one level of guide slug below it), and the crawler files. Every one is static text
 * that reads no household, document, chat or session data (scripts/public-site/auth-boundary-test.ts checks their
 * sources). Nothing under /api/ is ever public through this rule. */
const PUBLIC_PAGE_PATHS = new Set(["/", "/learn", "/robots.txt", "/sitemap.xml"]);
const LEARN_GUIDE_PATH = /^\/learn\/[a-z0-9-]{1,80}$/;
export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGE_PATHS.has(pathname) || LEARN_GUIDE_PATH.test(pathname);
}
/** Where a signed-out visit to "/" is served from (the address bar keeps "/"); a signed-in visit to "/" is the
 * household's Portfolio, unchanged. Opened directly, it sends the visitor to "/". */
const LANDING_PATH = "/welcome";
/** Tells the page layout whether this request has a session, so a public page shows the sign-in header or the app
 * menu. Set here on every page request this middleware lets through, overwriting anything a visitor sends; it only chooses which menu to draw and
 * is never used to authorize anything (every protected page and API is decided above it, in this file). */
export const SESSION_HINT_HEADER = "x-dearpolicy-signed-in";

function devAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProduction(env)) return false;
  return /^(1|true|on|yes)$/i.test(env.DEV_AUTH_ENABLED?.trim() ?? "");
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");

  // Checkpoint 9: resolved once, here, for every request this middleware
  // sees (matching this file's own `config.matcher` below) -- accepted
  // from the incoming header only under lib/telemetry/correlation.ts's
  // strict format/length rule, generated fresh otherwise. Attached to
  // EVERY response this function returns (including the CSRF-block and
  // unauthenticated-401 short-circuits below) via withCorrelationId() so
  // a caller always gets one back, whether or not the request succeeded.
  // Never used for authorization or as a database identifier anywhere --
  // see that module's doc comment.
  const correlationId = resolveCorrelationId(request.headers.get(CORRELATION_ID_HEADER));
  const withCorrelationId = <T extends NextResponse>(res: T): T => {
    res.headers.set(CORRELATION_ID_HEADER, correlationId);
    return res;
  };

  // Checked first, before session refresh or the auth-gate below, and
  // regardless of OPEN_PATHS -- a forged cross-site request against an
  // unauthenticated endpoint (e.g. login/signup CSRF) is exactly as much
  // this check's job as one against an authenticated route. See
  // lib/http/csrf.ts for the full reasoning (Origin-first, Referer
  // fallback, fails closed).
  const isInternalCallback = INTERNAL_CALLBACK_PATHS.has(pathname);
  if (isApi && !isInternalCallback) {
    const originCheck = checkRequestOrigin(request, request.nextUrl.origin);
    if (!originCheck.allowed) {
      return withCorrelationId(NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 }));
    }
  }

  let response: NextResponse = NextResponse.next({ request });
  let user: { id: string } | null = null;
  try {
    const refreshed = await refreshSupabaseSession(request);
    response = refreshed.response;
    user = refreshed.user;
  } catch {
    // Supabase Auth isn't configured yet (e.g. local development before a
    // real Supabase project is wired up). Production can't reach this
    // branch: instrumentation.ts's assertProductionSafe() refuses to boot
    // without SUPABASE_URL/SUPABASE_ANON_KEY configured. Falls through to
    // the dev-auth-enabled check below.
  }

  // Every /api/* response can carry a household's private insurance, health
  // and financial data. Next.js's own default for a dynamic route handler
  // ("public, max-age=0, must-revalidate") still lets a shared cache or
  // proxy between here and the browser store the response; setting this
  // explicitly closes that off instead of relying on the framework default.
  if (isApi) response.headers.set("Cache-Control", "private, no-store");

  // isInternalCallback routes authenticate themselves (see the comment on
  // INTERNAL_CALLBACK_PATHS above) and are never reachable via a Supabase
  // session at all -- exempt from the session requirement below for the
  // same reason they are exempt from the CSRF check above.
  const signedIn = Boolean(user) || devAuthEnabled();
  // Every page this middleware lets through carries the session hint, set here and overwriting anything a visitor
  // sent, so the layout draws the right frame even after client-side navigation from an open page such as /privacy.
  const pass = (rewriteTo?: URL): NextResponse => {
    if (isApi) return withCorrelationId(response);
    const headers = new Headers(request.headers);
    headers.set(SESSION_HINT_HEADER, signedIn ? "1" : "0");
    const forwarded = rewriteTo ? NextResponse.rewrite(rewriteTo, { request: { headers } }) : NextResponse.next({ request: { headers } });
    // Keep any session cookie the refresh above renewed.
    for (const cookie of response.cookies.getAll()) forwarded.cookies.set(cookie);
    return withCorrelationId(forwarded);
  };
  if (OPEN_PATHS.has(pathname) || isInternalCallback) return pass();
  if (!isApi && pathname === LANDING_PATH) {
    const home = request.nextUrl.clone();
    home.pathname = "/";
    home.search = "";
    return withCorrelationId(NextResponse.redirect(home, 308));
  }
  if (!isApi && isPublicPage(pathname)) {
    if (pathname === "/" && !signedIn) { const landing = request.nextUrl.clone(); landing.pathname = LANDING_PATH; return pass(landing); }
    return pass();
  }
  // The Benefits keep-awake ping (lib/http/warm-ping.ts): exactly GET /api/benefits?warm=1. The route answers it with
  // an empty 204 before reading any session or household, so letting it through signed out exposes nothing.
  if (isWarmPing(request)) return withCorrelationId(response);
  if (signedIn) return pass();

  if (isApi) return withCorrelationId(NextResponse.json({ error: "Not authenticated" }, { status: 401 }));
  // An address that names no page (a typo, an old link) gets the ordinary "page not found", not a sign-in page for
  // something that doesn't exist. Every real page sits under a known section and still goes to sign-in below.
  if (!isAppSection(pathname)) return pass();
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  // The sign-in page gets only where to return to. An invitation link keeps its token in that return address (and
  // only there, never as a query of its own on /login), so the invited person lands on the join page ready to join.
  url.search = "";
  url.searchParams.set("next", (pathname === "/invite" && inviteReturnPath(request.nextUrl.searchParams.get("token"))) || pathname);
  return withCorrelationId(NextResponse.redirect(url));
}

// Static files in public/ (the logo, icons) are served to signed-out pages
// too: without this, the sign-in and sign-up pages' own logo was redirected to
// /login and never displayed. Never applies under /api/: every API path keeps
// the CSRF Origin check and the session requirement below.
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|(?!api/)[^?]*\\.(?:png|jpg|jpeg|gif|svg|webp|ico)$).*)"] };
