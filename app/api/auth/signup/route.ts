import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LINK_NOT_SENT_AFTER_SIGNUP_MESSAGE } from "@/lib/auth/confirm-link";
import { keepEarlierLink, sendConfirmLink } from "@/lib/auth/send-link";
import { ensureDefaultHousehold } from "@/lib/household/repo";
import { currentSignupMode } from "@/lib/auth/current-signup-mode";
import { invitedToSignUp, invitationIsFor } from "@/lib/auth/signup-invited";
import { clientKey } from "@/lib/http/rate-limit";
import { createDbRateLimiter } from "@/lib/http/db-rate-limit";
import { safeInviteNext } from "@/lib/auth/invite-return";
import { parseHouseholdCurrencySetting } from "@/lib/documents/household-currency-options";
import { callerIp, TURNSTILE_FAILED_MESSAGE, turnstilePasses } from "@/lib/security/turnstile";
import { CONFIRM_EMAIL_MESSAGE, SIGNUP_CLOSED_MESSAGE, SignupClosedError } from "@/lib/auth/signup-gate";

/** Sign-up from an invitation link with an address the invitation was not issued to, or after it expired or was used. */
const INVITATION_NOT_FOR_EMAIL_MESSAGE = "This invitation was sent to a different email address, or it has expired. Use the address it was sent to, or ask the person who invited you for a new link.";

/** Sign-up with an address that already has an account: what happened, then what to do. */
const JUST_EMAILED_MESSAGE = "We\u2019ve just sent an email to this address. Check your inbox, or try again in a minute.";
const ALREADY_REGISTERED_MESSAGE = "This email already has an account. Sign in instead, or reset your password if you have forgotten it.";

export const runtime = "nodejs";
export const ROUTE_AUTH = "public" as const;

// Backed by the shared Postgres counter (lib/http/db-rate-limit.ts), so this
// brake holds across every serverless instance, not just whichever one
// answers a given request.
const signupAttempts = createDbRateLimiter({ name: "signup", windowMs: 15 * 60 * 1000, max: 10 });

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(request: Request) {
  const attempt = await signupAttempts.attempt(clientKey(request));
  if (!attempt.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(attempt.retryAfterMs / 1000)) } },
    );
  }

  const body = await request.json().catch(() => ({}));
  // Bot check (lib/security/turnstile.ts): before anything else is looked at, so a script learns nothing about invitations.
  if (!(await turnstilePasses(body.turnstileToken, callerIp(request)))) {
    return NextResponse.json({ error: TURNSTILE_FAILED_MESSAGE, reasonCode: "TURNSTILE_FAILED" }, { status: 403 });
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const householdName = typeof body.householdName === "string" ? body.householdName.trim().slice(0, 200) : "";

  if (!isValidEmail(email) || password.length < 8) {
    return NextResponse.json({ error: "Enter a valid email and a password of at least 8 characters." }, { status: 400 });
  }
  // The household's policy currency is chosen at sign-up (DC 18 Nov: compulsory): the currency DearPolicy uses for a
  // document's amounts only when the document prints none (lib/documents/household-currency.ts).
  const currency = parseHouseholdCurrencySetting(body.currency);
  if (!currency) {
    // Two exceptions, where this sign-up makes no household to set a currency for, so the form shows no such field.
    // While sign-up is invite-only, the household is made when the emailed link is opened, and its currency is asked
    // there (app/update-password). And a person signing up from an invitation link that really was issued to this address joins
    // someone else's household, whose owner set its currency, so they are not asked for one (the form shows no such
    // field). Checked here against the stored invitation, never taken from the request's word. Their own household is
    // then made with no currency, a state the app already handles: nothing is assumed, and its owner is asked to choose
    // before using it (components/household-currency-prompt).
    const invitedNext = safeInviteNext(body.next);
    if (!invitedNext && (await currentSignupMode()).mode !== "invite") return NextResponse.json({ error: "Choose the currency your policies are in.", reasonCode: "CURRENCY_REQUIRED" }, { status: 400 });
    if (invitedNext) {
      const invited = await invitationIsFor(invitedNext.slice(invitedNext.indexOf("token=") + 6), email).catch(() => false);
      if (!invited) return NextResponse.json({ error: INVITATION_NOT_FOR_EMAIL_MESSAGE, reasonCode: "INVITATION_NOT_FOR_EMAIL" }, { status: 400 });
    }
  }

  // Invite-only sign-up (lib/auth/signup-gate.ts): checked before any account is made, so a person who is not invited
  // gets no account at all. Any error while checking is a no.
  // The mode (the admin console's switch, else DEARPOLICY_SIGNUP_MODE) is read inside that check; open mode is a yes.
  if (!(await invitedToSignUp(email).catch(() => false))) return NextResponse.json({ error: SIGNUP_CLOSED_MESSAGE }, { status: 403 });

  const origin = new URL(request.url).origin;
  // An invited person signing up from the invitation link comes back to its join page after confirming their email.
  // Only that exact shape is carried (lib/auth/invite-return.ts); the callback checks it again.
  const inviteNext = safeInviteNext(body.next);
  const carry = inviteNext ? `?next=${encodeURIComponent(inviteNext)}` : "";
  const supabase = await createSupabaseServerClient();
  const { data, error } = await keepEarlierLink(() => supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/api/auth/callback${carry}` },
  }));

  if (error) {
    // Supabase's own message here (e.g. "User already registered") describes
    // only THIS attempt's outcome, not a separate lookup -- it doesn't leak
    // anything an attacker couldn't already infer from the attempt itself.
    // Pressed again within a minute of the first email (its answer may have been lost on the way back): the auth service
    // says only "For security purposes, you can only request this after 29 seconds", never that an email is waiting.
    if (/only request this after/i.test(error.message)) return NextResponse.json({ error: JUST_EMAILED_MESSAGE }, { status: 429 });
    // Said in the household's words, with the next step (docs/copy.md), instead of the auth service's "User already registered".
    const message = /already (?:been )?(?:registered|exists)/i.test(error.message) ? ALREADY_REGISTERED_MESSAGE : error.message;
    return NextResponse.json({ error: message }, { status: error.status && error.status < 500 ? error.status : 400 });
  }

  // The address already has a confirmed account. With its "Confirm email" on, the auth service hides that: it answers with
  // a made-up user (no identities, an id that is nobody's) and sends no email. No household is made for that id, and
  // the answer stays the same as for a new address; the form's own line covers having an account already.
  if (data.user && !data.session && data.user.identities?.length === 0) return NextResponse.json({ ok: true, needsEmailConfirmation: true });

  // A household must exist before the person can do anything in the app.
  // Creating it here (rather than waiting for first sign-in) means it also
  // exists under email-confirmation-required configurations, where no
  // session comes back from signUp() yet. ensureDefaultHousehold() is
  // idempotent, so calling it again at sign-in/callback is always safe.
  if (data.user) {
    try {
      await ensureDefaultHousehold(data.user.id, householdName || `${email.split("@")[0]}'s household`, undefined, {
        // A password proves nothing about the address (lib/auth/signup-gate.ts): only the emailed link does.
        email: data.user.email ?? email,
        currency,
      });
    } catch (e) {
      if (!(e instanceof SignupClosedError)) {
        if (data.session) throw e;
        // The account is made and its email is on the way, so "We couldn't create your account" was untrue. Opening the
        // link makes the household (lib/auth/finish-email-link.ts); its owner is then asked for the currency again.
        console.error("[auth] signed up, but the household could not be made yet", e);
        return NextResponse.json({ ok: true, needsEmailConfirmation: true });
      }
      if (e.reason === "not_invited") return NextResponse.json({ error: SIGNUP_CLOSED_MESSAGE }, { status: 403 });
      // Invited, but the address is not proven yet. If the auth service signed them straight in (its "Confirm email" is
      // off), leave no session and email a sign-in link: opening it proves the address (app/api/auth/callback).
      if (data.session) {
        // Signing out drops this browser's half of an earlier link, so it happens inside: a refused email puts it back.
        const sent = await sendConfirmLink(async () => {
          await supabase.auth.signOut().catch(() => {});
          return supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/api/auth/callback${carry}`, shouldCreateUser: false } });
        });
        if (sent === "failed") return NextResponse.json({ error: LINK_NOT_SENT_AFTER_SIGNUP_MESSAGE }, { status: 503 });
      }
      return NextResponse.json({ ok: true, needsEmailConfirmation: true, message: CONFIRM_EMAIL_MESSAGE });
    }
  }

  return NextResponse.json({
    ok: true,
    // Supabase returns a null session when email confirmation is required;
    // the client uses this to show "check your email" instead of redirecting.
    needsEmailConfirmation: !data.session,
  });
}
