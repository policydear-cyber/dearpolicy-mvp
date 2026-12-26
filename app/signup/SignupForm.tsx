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
export const INVITE_ONLY_NOTE = "DearPolicy is open by invitation only at the moment. Use the email address your invitation was sent to.";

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
  // The button stays disabled until the form can be sent; these lines say
  // why, instead of leaving a greyed-out button with no reason.
  const [emailTouched, setEmailTouched] = useState(false);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const emailLooksWrong = emailTouched && !!email.trim() && !emailOk;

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
        setNotice(inviteNext ? "Check your email. Open the link we sent to finish creating your account. Then you join the household you were invited to. Not there? Check your spam folder, or sign up again with the right address. If you already have an account with this email, sign in instead." : "Check your email. Open the link we sent to finish creating your account. Then add your family and upload your first policy. Not there? Check your spam folder, or sign up again with the right address. If you already have an account with this email, sign in instead.");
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
    <div className="page" style={{ maxWidth: 420, paddingTop: 96 }}>
      {/* Same policy folder as sign in, so the signed-out pages read as one set. */}
      <div className="folder-face"><span className="folder-tab" aria-hidden="true">Your family&rsquo;s policies</span>
        <h1>{inviteNext ? "You\u2019re invited" : "Create your account"}</h1>
        {inviteNext
          ? <p className="lead" data-testid="signup-invited-lead">Create your account to join the household you were invited to. Use the email address your invitation was sent to.</p>
          : <p className="lead">Keep your family&apos;s insurance documents in one place. See who is covered for what, and ask questions in plain English. Each answer shows the page it comes from.</p>}
      </div>
      {/* Said before the form, so an invited person uses the right address and anyone else knows before typing a password.
          Someone who came from an invitation link has just been told which address to use, so it is not said twice. */}
      {inviteOnly && !inviteNext ? <p className="alert" role="note" data-testid="signup-invite-only">{INVITE_ONLY_NOTE}</p> : null}
      <form onSubmit={submit} className="field">
        {askHousehold && <>
        <label htmlFor="su-household">Household name (optional)</label>
        <p className="field-hint" style={{ marginTop: 0 }}>For example, &ldquo;The Tan family&rdquo; or your own name. You can change it later.</p>
        <input id="su-household" suppressHydrationWarning type="text" autoFocus value={householdName} onChange={(e) => setHouseholdName(e.target.value)} />
        <label htmlFor="su-currency" style={{ marginTop: 12 }}>Policy currency</label>
        <p id="su-currency-hint" className="field-hint" style={{ marginTop: 0 }}>Used only for amounts a document prints without a currency. A currency the document prints always comes first. You can change it later in Account settings.</p>
        <select id="su-currency" ref={currencyRef} suppressHydrationWarning required value={currency} onChange={(e) => setCurrency(e.target.value)} aria-describedby="su-currency-hint">
          <option value="" disabled>Choose a currency…</option>
          {[...HOUSEHOLD_CURRENCIES, NO_HOUSEHOLD_CURRENCY].map((code) => <option value={code} key={code}>{HOUSEHOLD_CURRENCY_LABELS[code]}</option>)}
        </select>
        </>}
        <label htmlFor="su-email" style={{ marginTop: askHousehold ? 12 : 0 }}>
          Email
        </label>
        <input id="su-email" suppressHydrationWarning type="email" autoComplete="email" autoFocus={!askHousehold} value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => setEmailTouched(true)} aria-invalid={emailLooksWrong || undefined} aria-describedby="su-email-hint" />
        <p id="su-email-hint" className={`field-hint${emailLooksWrong ? " invalid" : ""}`} aria-live="polite">{emailLooksWrong ? "That doesn’t look like an email address." : ""}</p>
        <label htmlFor="su-password" style={{ marginTop: 12 }}>
          Password
        </label>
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
        <p id="su-password-hint" className={`field-hint${password && password.length < 8 ? " invalid" : ""}`} aria-live="polite">{password && password.length < 8 ? `At least 8 characters (${8 - password.length} more).` : "At least 8 characters."}</p>
        {error ? (
          <div className="alert error" role="alert">
            {error}
          </div>
        ) : null}
        {/* An invitation that has expired, or was sent to another address, can't be used here, and this form asks for no
            household details: the way to an account of their own is one tap away (Critic 2, PR 1371). */}
        {error && inviteNext && invitationRefused ? <p className="auth-links" data-testid="signup-without-invitation"><a href="/signup">Create an account without this invitation</a></p> : null}
        {notice ? (
          <div className="alert" role="status">
            {notice}
          </div>
        ) : null}
        <button className="button primary" type="submit" aria-busy={busy} disabled={busy || !email.trim() || password.length < 8 || (askHousehold && !currency)} style={{ marginTop: 10 }} aria-describedby="su-ready-hint">
          {busy ? "Creating…" : "Create account"}
        </button>
        <StillWorking busy={busy} />
        {!busy && !email.trim() ? <p id="su-ready-hint" className={`field-hint${emailTouched ? " invalid" : ""}`}>{emailTouched ? "Enter your email to continue." : "Add your email and a password to create your account."}</p>
          : !busy && askHousehold && !currency ? <p id="su-ready-hint" className="field-hint">Choose your policy currency to continue.</p>
          : !busy && !notice && !inviteNext && emailOk && password.length >= 8 ? <p id="su-ready-hint" className="field-hint" data-testid="signup-next-step">Next: you may need to open a link we email you. Then add your family and upload your first policy.</p> : null}
      </form>
      <p className="auth-links" style={{ marginTop: 16 }}>
        Already have an account? <Link href={inviteNext ? `/login?next=${encodeURIComponent(inviteNext)}` : "/login"}>Sign in</Link>
      </p>
      {footer}
    </div>
  );
}
