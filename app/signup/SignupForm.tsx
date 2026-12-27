"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { customerMessage } from "@/components/customer-text";
import { getTurnstileToken } from "@/lib/security/turnstile-client";
import { safeInviteNext } from "@/lib/auth/invite-return";
import { useTypedEarly } from "@/components/use-typed-early";
import { HOUSEHOLD_CURRENCIES, HOUSEHOLD_CURRENCY_LABELS, NO_HOUSEHOLD_CURRENCY } from "@/lib/documents/household-currency-options";
import { EMAILED_LINK_TIMEOUT_MS, send } from "@/components/customer-fetch";
import { StillWorking } from "@/components/still-working";
import { useFocusBack } from "@/components/use-focus-back";

/** Shown above the form while sign-up is invite-only (DEARPOLICY_SIGNUP_MODE=invite, read by app/signup/page.tsx). */
export const INVITE_ONLY_NOTE = "Sign-up is by invitation only. Use the email address that received your invite.";

/** Form fields carry suppressHydrationWarning: browser extensions and
 * automation (password managers, the exploratory harness) add attributes
 * such as an inline caret-color to inputs before React hydrates, which
 * React otherwise reports as a hydration mismatch on this page. Only these
 * attribute differences are silenced; the markup itself is identical. */
export default function SignupForm({ inviteOnly = false, footer = null, invitedNext = null }: { inviteOnly?: boolean; footer?: React.ReactNode; invitedNext?: string | null }) {
  // Arrived from an invitation link (?next=/invite?token=..., checked by lib/auth/invite-return.ts): after the account
  // is made, or after the confirmation link, the person goes to the join page instead of the home page.
  // The page passes it in (app/signup/page.tsx), so an invited person's form is right from the first paint: they are
  // joining someone else's household, so they are not asked to name one or choose its currency.
  const [inviteNext, setInviteNext] = useState<string | null>(safeInviteNext(invitedNext));
  useEffect(() => {
    try { setInviteNext(safeInviteNext(new URLSearchParams(window.location.search).get("next"))); } catch { /* none */ }
  }, []);
  // The household's name and currency are its owner's to set. An invited person joins that household, so they are asked
  // for neither. While sign-up is invite-only, a household is made only once the emailed link proves the address, and
  // what was typed here was lost and asked again: both are asked once, on the page that link opens (app/update-password).
  // Sign-up opened to everyone after this page was drawn: the server asks for the currency, so the fields appear.
  const [currencyAsked, setCurrencyAsked] = useState(false);
  const askHousehold = !inviteNext && (!inviteOnly || currencyAsked);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [householdName, setHouseholdName] = useState("");
  // Compulsory (DC 18 Nov): nothing is chosen for the person.
  const [currency, setCurrency] = useState("");
  useTypedEarly({ "su-household": setHouseholdName, "su-currency": setCurrency, "su-email": setEmail, "su-password": setPassword });
  const [error, setError] = useState("");
  // The server said this invitation can't be used with this address (not any other failure, such as a short password).
  const [invitationRefused, setInvitationRefused] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const holdFocus = useFocusBack(busy);
  const currencyRef = useRef<HTMLSelectElement>(null);
  useEffect(() => { if (currencyAsked && !busy && !currencyRef.current?.value) currencyRef.current?.focus(); }, [currencyAsked, busy]);
  const [emailTouched, setEmailTouched] = useState(false);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const emailHint = emailTouched && !emailOk
    ? email.trim() ? "Enter a valid email address." : "Enter your email address."
    : "";
  const needsCurrency = askHousehold && !currency;
  const credentialsReady = emailOk && password.length >= 8 && !busy && !notice && !error;
  const currencyHint = credentialsReady && needsCurrency;
  const readyForNextStep = credentialsReady && !needsCurrency && !inviteNext;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    holdFocus();
    setBusy(true);
    setError("");
    setInvitationRefused(false);
    setNotice("");
    try {
      // Bot check (off unless the site key is set): a fresh single-use token, fetched when the form is sent.
      let turnstileToken: string | null = null;
      try { turnstileToken = await getTurnstileToken(); } catch {
        setError("We couldn't run the safety check. Refresh the page and try again.");
        return;
      }
      const response = await send("/api/auth/signup", {
        method: "POST",
        timeoutMs: EMAILED_LINK_TIMEOUT_MS,
        headers: { "content-type": "application/json" },
        // Where the form shows no household name or currency field, both go empty; the route checks that this is allowed.
        body: JSON.stringify({ email, password, householdName, currency, ...(inviteNext ? { next: inviteNext } : {}), ...(turnstileToken ? { turnstileToken } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        // Given up waiting (504): the account may well have been made and its email sent, so the inbox comes first.
        setError(data.noConnection === true && response.status === 504
          ? "We didn\u2019t hear back. Check your email for a link before trying again."
          : customerMessage(data.error, "We couldn't create your account. Please try again."));
        setInvitationRefused(data.reasonCode === "INVITATION_NOT_FOR_EMAIL");
        if (data.reasonCode === "CURRENCY_REQUIRED") setCurrencyAsked(true);
        return;
      }
      if (data.needsEmailConfirmation) {
        setNotice(inviteNext
          ? "Check your email. Open the link we sent to finish creating your account and join the household. Check spam if it’s missing."
          : "Check your email. Open the link we sent to finish creating your account, then add your family and first policy. Check spam if it’s missing. If you already have an account with this email, sign in instead.");
        return;
      }
      // One full-page navigation (as on sign-in): the app loads with the new session.
      window.location.assign(inviteNext ?? "/");
    } catch {
      setError("We couldn't create your account. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="account-layout">
      <header className="account-intro">
        <h1 id="signup-title">{inviteNext ? "You’re invited" : "Create your account"}</h1>
        {inviteNext ? (
          <p data-testid="signup-invited-lead">Use your invited email to join the household.</p>
        ) : inviteOnly ? (
          <p role="note" data-testid="signup-invite-only">{INVITE_ONLY_NOTE}</p>
        ) : (
          <p>Start free. No card needed.</p>
        )}
      </header>
      <div className="account-panel">
        <form onSubmit={submit} className="field account-form" aria-labelledby="signup-title">
          {askHousehold && <>
            <div className="account-field">
              <label htmlFor="su-household">Household name <span>(optional)</span></label>
              <input id="su-household" suppressHydrationWarning type="text" autoFocus aria-describedby="su-household-hint" value={householdName} onChange={(e) => setHouseholdName(e.target.value)} />
              <p id="su-household-hint" className="field-hint">Use a family name or your own name. You can change it later.</p>
            </div>
            <div className="account-field">
              <label htmlFor="su-currency">Policy currency</label>
              <select id="su-currency" ref={currencyRef} suppressHydrationWarning required value={currency} onChange={(e) => setCurrency(e.target.value)} aria-describedby="su-currency-hint">
                <option value="" disabled>Choose a currency…</option>
                {[...HOUSEHOLD_CURRENCIES, NO_HOUSEHOLD_CURRENCY].map((code) => <option value={code} key={code}>{HOUSEHOLD_CURRENCY_LABELS[code]}</option>)}
              </select>
              <p id="su-currency-hint" className="field-hint">Used for amounts without a currency. Change it later in Account settings.</p>
            </div>
          </>}
          <div className="account-field">
            <label htmlFor="su-email">Email</label>
            <input id="su-email" suppressHydrationWarning type="email" autoComplete="email" autoFocus={!askHousehold} value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => setEmailTouched(true)} aria-invalid={!!emailHint || undefined} aria-describedby="su-email-hint" />
            <p id="su-email-hint" className="field-hint invalid" aria-live="polite">{emailHint}</p>
          </div>
          <div className="account-field">
            <label htmlFor="su-password">Password</label>
            <div className="password-field">
              <input
                id="su-password" suppressHydrationWarning
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby="su-password-hint"
              />
              <button type="button" className="mini-button" aria-label={showPassword ? "Hide password" : "Show password"} aria-controls="su-password" onClick={() => setShowPassword((v) => !v)}>{showPassword ? "Hide" : "Show"}</button>
            </div>
            <p id="su-password-hint" className={`field-hint${password && password.length < 8 ? " invalid" : ""}`} aria-live="polite">{password && password.length < 8 ? `${8 - password.length} more characters needed.` : "At least 8 characters."}</p>
          </div>
          {error && <div className="alert error" role="alert">{error}</div>}
          {error && inviteNext && invitationRefused ? <p className="auth-links" data-testid="signup-without-invitation"><a href="/signup">Create an account without this invitation</a></p> : null}
          {notice && <div className="alert" role="status">{notice}</div>}
          <button className="button primary account-submit" type="submit" aria-busy={busy} disabled={busy || !email.trim() || password.length < 8 || needsCurrency} aria-describedby={currencyHint || readyForNextStep ? "su-ready-hint" : undefined}>
            {busy ? "Creating…" : "Create account"}
          </button>
          <StillWorking busy={busy} />
          {currencyHint && <p id="su-ready-hint" className="field-hint">Choose your policy currency to continue.</p>}
          {readyForNextStep && <p id="su-ready-hint" className="field-hint" data-testid="signup-next-step">Confirm your email if asked, then add your family and first policy.</p>}
        </form>
        <p className="auth-links">
          Already registered? <Link href={inviteNext ? `/login?next=${encodeURIComponent(inviteNext)}` : "/login"}>Sign in</Link>
        </p>
        {footer}
      </div>
    </div>
  );
}
