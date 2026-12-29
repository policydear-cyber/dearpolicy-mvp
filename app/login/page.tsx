"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { PRIVACY_NOTICE_FINAL } from "@/lib/privacy/notice-status";
import { useSearchParams } from "next/navigation";
import { customerMessage } from "@/components/customer-text";
import { safeInviteNext } from "@/lib/auth/invite-return";
// Only ever navigate within this app after sign-in: `next` comes from the query string and could point anywhere.
import { sameSitePath } from "@/lib/auth/same-site-path";
import { send } from "@/components/customer-fetch";
import { useFocusBack } from "@/components/use-focus-back";
import { LINK_SENT_EARLIER_MESSAGE, NEW_LINK_SENT_MESSAGE } from "@/lib/auth/confirm-link";
import "@/components/public/account-form.css";

const LINK_ERRORS: Record<string, string> = {
  missing_code: "That link is incomplete. Sign in to request a new link if you still need to confirm your email.",
  invalid_or_expired_link: "That link has expired or has already been used. Sign in below with your email and password. If your email still needs confirming, we’ll send you a new link.",
  invalid_credentials: "Incorrect email or password.",
  missing_credentials: "Enter your email and password.",
  try_again: "We couldn’t finish signing you in just now. Wait a moment, then sign in below.",
  confirm_email_failed: "We couldn’t email your confirmation link just now. Please try again in a few minutes.",
  other_browser: "That link opened in a different browser from the one you used here, so it could not sign you in. Sign in again in the browser you signed up in, and open the new link we email you there.",
  different_account: "That link was for a different account, so we signed you out. Sign in to the account you want to use.",
  invite_only: "DearPolicy is open by invitation only at the moment. If you were invited, use the email address the invitation was sent to.",
};

/** Good news shown above the form. email_confirmed: the emailed link was opened in another browser than the one that
 * asked for it, so the address is confirmed but this browser is not signed in yet (lib/auth/email-link.ts). */
const LINK_NOTICES: Record<string, string> = {
  confirm_email: "Check your email. We sent you a link to confirm your address. Opening it signs you in.",
  new_link_sent: NEW_LINK_SENT_MESSAGE,
  link_sent_earlier: LINK_SENT_EARLIER_MESSAGE,
  email_confirmed: "If you just confirmed your email address, you can now sign in with your email and password.",
};

/** The sentence for a name in the address, only if it is one of ours: "constructor" or "__proto__" is on every object. */
const known = (sentences: Record<string, string>, name: string | null) => (name && Object.hasOwn(sentences, name) ? sentences[name] : null);

/**
 * Sign-in.
 *
 * V1.1 defect "the login button sometimes required two clicks". Root cause:
 * the button was disabled until React state held an email and a password,
 * and that state only changed on typed input. When the browser or a
 * password manager fills the fields, the values are on screen but no input
 * event reaches the page until the person first interacts with it -- so the
 * first click landed on a disabled button (doing nothing but "waking up" the
 * autofill), and only the second click signed in. The same happened when
 * someone typed before the page's scripts had loaded. A second, smaller
 * cause: after a successful sign-in the page did router.push() and then
 * router.refresh(), two navigations racing each other, which could leave
 * the person on this page with a session they could not see.
 *
 * Fix: the fields are read from the form itself at the moment of submitting
 * (whatever is on screen is what is sent); the button is disabled only while
 * a sign-in is actually in flight; after success the browser loads the
 * destination once, as a full page, so every part of the app starts from the
 * new session. The form also posts natively (method=post, never GET) so a
 * submit before scripts load can never put a password in the address bar.
 */
function LoginForm() {
  const params = useSearchParams();
  // Invited and new here: the sign-up page keeps the invitation, so they come back to join after creating an account.
  const inviteNext = safeInviteNext(params.get("next"));
  const [error, setError] = useState("");
  /** What to do next when signing in needs the emailed link: not an error. */
  const [notice, setNotice] = useState("");
  /** Once a new link has gone out, the old link's message stays away, whatever the next press says. */
  const [newLinkSent, setNewLinkSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const holdFocus = useFocusBack(busy);
  const [showPassword, setShowPassword] = useState(false);
  const linkError = known(LINK_ERRORS, params.get("error"));
  // The form's own post (before scripts load) comes back with ?error=, whichever of the two it is.
  const linkNotice = known(LINK_NOTICES, params.get("notice")) ?? known(LINK_NOTICES, params.get("error"));

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }
    holdFocus();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await send("/api/auth/signin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, ...(inviteNext ? { next: inviteNext } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const said = customerMessage(data.error, "Could not sign in. Please try again.");
        if (data.reasonCode === "CONFIRM_EMAIL_SENT") { setNotice(said); setNewLinkSent(true); } else setError(said);
        setBusy(false);
        return;
      }
      // One navigation, as a full page load: the destination is rendered
      // with the new session cookie from its first byte. Busy stays on until
      // the browser leaves, so there is nothing to click twice.
      window.location.assign(sameSitePath(params.get("next")) ?? sameSitePath(data.destination) ?? "/");
    } catch {
      setError("Could not sign in. Please check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <div className="account-layout signin-layout">
      <header className="account-intro">
        <h1 id="signin-title">{inviteNext ? "You’re invited" : "Sign in"}</h1>
        {inviteNext && <p data-testid="login-invited-lead">Use your invited email to join the household.</p>}
      </header>
      <div className="account-panel">
        {inviteNext && <p className="auth-links invited-new" data-testid="login-invited-new"><Link className="button secondary" href={`/signup?next=${encodeURIComponent(inviteNext)}`}>Create an account</Link></p>}
        {/* Hide the old link message once a new link is sent. */}
        {!newLinkSent && linkError && <div className="alert error" role="alert">{linkError}</div>}
        {!newLinkSent && !linkError && linkNotice && <div className="alert" role="status">{linkNotice}</div>}
        <form onSubmit={submit} className="field account-form" method="post" action="/api/auth/signin" noValidate aria-labelledby="signin-title">
          <input type="hidden" name="next" value={sameSitePath(params.get("next")) ?? ""} />
          <div className="account-field">
            <label htmlFor="dp-email">Email</label>
            <input id="dp-email" suppressHydrationWarning name="email" type="email" autoComplete="email" autoFocus required />
          </div>
          <div className="account-field">
            <label htmlFor="dp-password">Password</label>
            <div className="password-field">
              <input id="dp-password" suppressHydrationWarning name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required />
              <button type="button" className="mini-button" aria-label={showPassword ? "Hide password" : "Show password"} aria-controls="dp-password" onClick={() => setShowPassword((v) => !v)}>{showPassword ? "Hide" : "Show"}</button>
            </div>
          </div>
          {error && <div className="alert error" role="alert">{error}</div>}
          {notice && <div className="alert" role="status">{notice}</div>}
          <button className="button primary account-submit" type="submit" disabled={busy} aria-busy={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="auth-links account-help">
          <Link href={inviteNext ? `/reset-password?next=${encodeURIComponent(inviteNext)}` : "/reset-password"}>Forgot your password?</Link>
          {!inviteNext && <Link href="/signup">Create an account</Link>}
        </div>
        {PRIVACY_NOTICE_FINAL ? (
          <p className="field-hint">
            <Link href="/privacy">Privacy notice</Link> · <Link href="/terms">Terms of use</Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
