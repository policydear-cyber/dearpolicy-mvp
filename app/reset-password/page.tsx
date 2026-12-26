"use client";
import { Suspense, useEffect, useState } from "react";
import { rememberInvite, rememberedInvite } from "@/components/device-memory";
import { safeInviteNext } from "@/lib/auth/invite-return";
import Link from "next/link";
import { useTypedEarly } from "@/components/use-typed-early";
import { useSearchParams } from "next/navigation";
import { EMAILED_LINK_TIMEOUT_MS, NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import { StillWorking } from "@/components/still-working";
import { useFocusBack } from "@/components/use-focus-back";

/** Why a reset link sent the person back here (app/api/auth/callback). */
const LINK_ERRORS: Record<string, string> = {
  expired: "That reset link has expired or has already been used. Send yourself a new one below.",
  other_browser: "That reset link opened in a different browser from the one you asked in, so it could not sign you in. Send yourself a new link below and open it in the same browser.",
};

/** When the request itself did not go through, so no link was sent. */
const SEND_PROBLEMS = {
  tooMany: "Too many reset links have been asked for from this connection, so we have paused new ones for now. Please wait a while, then try again.",
  failed: "We could not send the link just now. Please try again in a moment.",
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
  // Came from an invitation: the way back is the sign-in page that goes on to it.
  const [backTo, setBackTo] = useState("/login");
  useEffect(() => { const invited = inviteNext ?? rememberedInvite(); if (invited) setBackTo(`/login?next=${encodeURIComponent(invited)}`); }, [inviteNext]);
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

  return (
    <div className="page" style={{ maxWidth: 420, paddingTop: 96 }}>
      <div className="folder-face"><span className="folder-tab" aria-hidden="true">Your family&rsquo;s policies</span><h1>Reset your password</h1></div>
      {!sent && linkError ? (
        <div className="alert error" role="alert">
          {linkError}
        </div>
      ) : null}
      {!sent && problem ? (
        <div className="alert error" role="alert">
          {problem}
        </div>
      ) : null}
      {sent ? (
        <p className="lead">If there is an account for that email, we have sent it a link to reset your password. The link expires soon, so use it today.</p>
      ) : (
        <>
        <p className="lead">Enter the email you signed up with. If it has an account, we will send a link to choose a new password. Open that link in this same browser.</p>
        <form onSubmit={submit} className="field">
          <label htmlFor="rp-email">Email</label>
          <input id="rp-email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="button primary" type="submit" aria-busy={busy} disabled={busy || !email.trim()} style={{ marginTop: 10 }}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
          <StillWorking busy={busy} />
        </form>
        </>
      )}
      <p className="auth-links" style={{ marginTop: 16 }}>
        <Link href={backTo}>Back to sign in</Link>
      </p>
    </div>
  );
}
