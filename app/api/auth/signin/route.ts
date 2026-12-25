import { NextResponse } from "next/server";
import { withoutSetPasswordPass } from "@/lib/auth/set-password-pass";
import { safeInviteNext } from "@/lib/auth/invite-return";
import { sameSitePath } from "@/lib/auth/same-site-path";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LINK_NOT_SENT_MESSAGE, LINK_SENT_EARLIER_MESSAGE, NEW_LINK_SENT_MESSAGE, isEmailNotConfirmed } from "@/lib/auth/confirm-link";
import { sendConfirmLink } from "@/lib/auth/send-link";
import { ensureDefaultHousehold } from "@/lib/household/repo";
import { CONFIRM_EMAIL_MESSAGE, SIGNUP_CLOSED_MESSAGE, SignupClosedError } from "@/lib/auth/signup-gate";
import { clientKey } from "@/lib/http/rate-limit";
import { createDbRateLimiter } from "@/lib/http/db-rate-limit";
import { isReviewerOnlyAccount } from "@/lib/claims/reviewers/boundary";

export const runtime = "nodejs";
export const ROUTE_AUTH = "public" as const;

const signinAttempts = createDbRateLimiter({ name: "signin", windowMs: 15 * 60 * 1000, max: 20 });

export async function POST(request: Request) {
  const attempt = await signinAttempts.attempt(clientKey(request));
  if (!attempt.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(attempt.retryAfterMs / 1000)) } },
    );
  }

  // V1.1 (UX): the sign-in form also posts natively (method=post) so a
  // submit made before the page's scripts load still signs in, with a
  // redirect instead of JSON. The JSON contract used by the page's script is
  // unchanged.
  const contentType = request.headers.get("content-type") ?? "";
  const nativeForm = /application\/x-www-form-urlencoded|multipart\/form-data/i.test(contentType);
  let body: Record<string, unknown> = {};
  if (nativeForm) {
    const form = await request.formData().catch(() => null);
    body = { email: form?.get("email"), password: form?.get("password"), next: form?.get("next") };
  } else {
    body = await request.json().catch(() => ({}));
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const next = sameSitePath(body.next);
  const formRedirect = (path: string) => NextResponse.redirect(new URL(path, request.url), 303);
  const backToLogin = (error: string) => formRedirect(`/login?error=${error}${next ? `&next=${encodeURIComponent(next)}` : ""}`);
  if (!email || !password) {
    if (nativeForm) return backToLogin("missing_credentials");
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  // The right password, but the emailed link was never opened or has expired. "Incorrect email or password" left that
  // person with no way in and no way to a new link; signing in now sends one.
  if (isEmailNotConfirmed(error)) {
    const inviteNext = safeInviteNext(next);
    const carry = inviteNext ? `?next=${encodeURIComponent(inviteNext)}` : "";
    const sent = await sendConfirmLink(() => supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${new URL(request.url).origin}/api/auth/callback${carry}` } }));
    if (nativeForm) return backToLogin(sent === "sent" ? "new_link_sent" : sent === "earlier" ? "link_sent_earlier" : "confirm_email_failed");
    return sent === "failed"
      ? NextResponse.json({ error: LINK_NOT_SENT_MESSAGE }, { status: 503 })
      : NextResponse.json({ error: sent === "sent" ? NEW_LINK_SENT_MESSAGE : LINK_SENT_EARLIER_MESSAGE, reasonCode: "CONFIRM_EMAIL_SENT" }, { status: 403 });
  }
  if (error || !data.user) {
    // One generic message for "no such account" and "wrong password" alike
    // -- distinguishing them would let an attacker enumerate registered
    // emails one guess at a time.
    if (nativeForm) return backToLogin("invalid_credentials");
    return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
  }

  // Idempotent -- a pre-existing household is returned untouched; this only
  // does real work for an account that somehow reached sign-in without one
  // (e.g. it was provisioned before this code existed).
  //
  // A DearPolicy staff reviewer who belongs to no household is sent to the
  // reviewer area instead, and never gets a household of their own.
  if (await isReviewerOnlyAccount(data.user.id)) {
    if (nativeForm) return withoutSetPasswordPass(formRedirect("/reviewer"));
    return withoutSetPasswordPass(NextResponse.json({ ok: true, destination: "/reviewer" }));
  }
  try {
    await ensureDefaultHousehold(data.user.id, `${email.split("@")[0]}'s household`, undefined, {
      // A password proves nothing about the address (lib/auth/signup-gate.ts): only the emailed link does.
      email: data.user.email ?? email,
    });
  } catch (e) {
    // Invite-only sign-up (lib/auth/signup-gate.ts): an account with no household gets no session unless it is invited
    // and its address is proven. An invited person is emailed a link that proves it (app/api/auth/callback).
    if (!(e instanceof SignupClosedError)) {
      // The page's script says "Please try again" by itself; a form sent before it loaded would land on a bare error page.
      if (!nativeForm) throw e;
      console.error("[auth] signed in, but the household could not be opened", e);
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      return backToLogin("try_again");
    }
    if (e.reason === "unproven") {
      const origin = new URL(request.url).origin;
      // Signing in from an invitation link: the emailed link comes back to its join page (lib/auth/invite-return.ts).
      const inviteNext = safeInviteNext(next);
      const carry = inviteNext ? `?next=${encodeURIComponent(inviteNext)}` : "";
      // Signing out also drops this browser's half of a link sent moments ago, so it happens inside: a refused email puts it back.
      const sent = await sendConfirmLink(async () => {
        await supabase.auth.signOut().catch(() => {});
        return supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/api/auth/callback${carry}`, shouldCreateUser: false } });
      });
      if (sent === "failed") {
        if (nativeForm) return backToLogin("confirm_email_failed");
        return NextResponse.json({ error: LINK_NOT_SENT_MESSAGE }, { status: 503 });
      }
      if (nativeForm) return backToLogin("confirm_email");
      return NextResponse.json({ error: CONFIRM_EMAIL_MESSAGE, reasonCode: "CONFIRM_EMAIL_SENT" }, { status: 403 });
    }
    await supabase.auth.signOut().catch(() => {});
    if (nativeForm) return backToLogin("invite_only");
    return NextResponse.json({ error: SIGNUP_CLOSED_MESSAGE }, { status: 403 });
  }
  // A password sign-in starts a new session: a set-password pass left by an earlier emailed link does not carry over.
  if (nativeForm) return withoutSetPasswordPass(formRedirect(next ?? "/"));
  return withoutSetPasswordPass(NextResponse.json({ ok: true, destination: null }));
}
