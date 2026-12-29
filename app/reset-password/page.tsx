"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { rememberInvite, rememberedInvite } from "@/components/device-memory";
import { safeInviteNext } from "@/lib/auth/invite-return";
import Link from "next/link";
import { useTypedEarly } from "@/components/use-typed-early";
import { useSearchParams } from "next/navigation";
import { EMAILED_LINK_TIMEOUT_MS, NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import { StillWorking } from "@/components/still-working";
import { useFocusBack } from "@/components/use-focus-back";
import "@/components/public/account-form.css";

/** Why a reset link sent the person back here (app/api/auth/callback). */
const LINK_ERRORS: Record<string, string> = {
  expired: "This reset link expired or was used. Request a new one.",
  other_browser: "This link opened in a different browser. Request a new link and open it in this browser.",
};

/** When the request itself did not go through, so no link was sent. */
const SEND_PROBLEMS = {
  tooMany: "Too many requests from this connection. Wait a while, then try again.",
  failed: "We couldn’t send the link. Try again in a moment.",
};

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}

function ResetPasswordForm() {
  const params = useSearchParams();
  const reason = params.get("error");
  const inviteNext = safeInviteNext(params.get("next"));
  // Only a name of ours: "constructor" or "__proto__" is on every object, and broke the page.
  const linkError = reason && Object.hasOwn(LINK_ERRORS, reason) ? LINK_ERRORS[reason] : null;
  const [email, setEmail] = useState("");
  useTypedEarly({ "rp-email": setEmail });
  const [sent, setSent] = useState(false);
  const sentTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (sent) sentTitle.current?.focus(); }, [sent]);
  // Came from an invitation: the way back is the sign-in page that goes on to it.
  const [storedInvite, setStoredInvite] = useState<string | null>(null);
  useEffect(() => { setStoredInvite(rememberedInvite()); }, []);
  const returnInvite = inviteNext ?? storedInvite;
  const backTo = returnInvite ? `/login?next=${encodeURIComponent(returnInvite)}` : "/login";
  const [busy, setBusy] = useState(false);
  const holdFocus = useFocusBack(busy);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    holdFocus();
    setBusy(true);
    setProblem(null);
    // Kept when a link is asked for, not on opening the page: Back to it after joining kept a used invitation again.
    if (inviteNext) rememberInvite(inviteNext);
    try {
      const res = await send("/api/auth/reset-password", {
        method: "POST",
        timeoutMs: EMAILED_LINK_TIMEOUT_MS,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      // A refusal is the same for every email (the limit is per connection, a failure is ours), so telling the person
      // reveals nothing about accounts. A success is always shown the same way, whether or not the email matched an
      // account -- see app/api/auth/reset-password/route.ts for why.
      const body = res.ok ? null : await res.json().catch(() => null);
      if (res.ok) setSent(true);
      // Given up waiting (504): the link may well have been sent, so the inbox comes first.
      else if (body?.noConnection === true && res.status === 504) setProblem("We didn\u2019t hear back. Check your email for a link before trying again.");
      // Nothing of ours answered (no connection, or a guest Wi-Fi's own page), and why is said.
      else if (body?.noConnection === true) setProblem(NO_CONNECTION_MESSAGE);
      else setProblem(res.status === 429 ? SEND_PROBLEMS.tooMany : SEND_PROBLEMS.failed);
    } catch {
      setProblem(SEND_PROBLEMS.failed);
    } finally {
      setBusy(false);
    }
  };

  const message = problem ?? linkError;
  return (
    <div className="account-layout signin-layout account-followup">
      <header className="account-intro">
        <h1 id="reset-title">Reset your password</h1>
      </header>
      <div className="account-panel">
        {sent ? (
          <div className="account-message">
            <h2 ref={sentTitle} tabIndex={-1} aria-describedby="reset-sent-detail">Check your email</h2>
            <p id="reset-sent-detail">If your email matches an account, we sent a reset link. Open it in this browser today.</p>
          </div>
        ) : (
          <>
            {message && <div className="alert error" role="alert">{message}</div>}
            <p className="account-instruction" id="reset-instruction">Enter your email. Open the reset link in this browser.</p>
            <form onSubmit={submit} className="field account-form" aria-labelledby="reset-title" aria-describedby="reset-instruction">
              <div className="account-field">
                <label htmlFor="rp-email">Email</label>
                <input id="rp-email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <button className="button primary account-submit" type="submit" aria-busy={busy} disabled={busy || !email.trim()}>
                {busy ? "Sending…" : "Send reset link"}
              </button>
              <StillWorking busy={busy} />
            </form>
          </>
        )}
        <p className="auth-links">
          <Link href={backTo}>Back to sign in</Link>
        </p>
      </div>
    </div>
  );
}
