"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { customerMessage } from "@/components/customer-text";
import { send } from "@/components/customer-fetch";
import { signOutHere } from "@/components/sign-out";
import { forgetInvite } from "@/components/device-memory";
import { useFocusBack } from "@/components/use-focus-back";
import { useTypedEarly } from "@/components/use-typed-early";
import { inviteReturnPath } from "@/lib/auth/invite-return";

/** Sign-in that comes back to this invitation; a malformed code gets plain sign-in rather than a mangled return. */
function loginBackTo(token: string): string {
  const back = inviteReturnPath(token);
  return back ? `/login?next=${encodeURIComponent(back)}` : "/login";
}

function InviteForm() {
  const router = useRouter();
  const params = useSearchParams();
  // From the invitation link the code is already here, so the person only presses Join. The box is for someone who
  // opened this page without the link.
  const fromLink = !!inviteReturnPath(params.get("token"));
  const [token, setToken] = useState(params.get("token") ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const holdFocus = useFocusBack(busy);
  // Off until the page can act on a press. Before that, on a slow phone, the browser sent the bare form itself: the
  // page came back without the invitation, asking for a code (member walk, 25 Dec).
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); if (fromLink) forgetInvite(); }, [fromLink]);
  useTypedEarly({ "invite-code": setToken });

  // The invitation only works for the address it was sent to: let them switch account and come back to this link.
  async function signInAsSomeoneElse() {
    holdFocus();
    setBusy(true);
    // Not signed out: the sign-in page would only send them back here as the same person, so say so instead.
    const problem = await signOutHere();
    if (problem) { setError(`You\u2019re still signed in. ${problem}`); setBusy(false); return; }
    router.push(loginBackTo(token));
    router.refresh();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    holdFocus();
    setBusy(true);
    setError("");
    try {
      const response = await send("/api/household/invitations/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        router.push(loginBackTo(token));
        return;
      }
      if (!response.ok) {
        setError(customerMessage(payload.error, "We couldn't accept this invitation. Sign in with the email address it was sent to. If you did, it may have expired or been used: ask the person who invited you for a new link."));
        return;
      }
      // A member lands on Home, their view of the household's cover, not the owner's settings.
      router.push("/");
      router.refresh();
    } catch {
      setError("We couldn't accept this invitation. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="page-header compact">
        <div>
          <div className="eyebrow">Invitation</div>
          <h1>Join the household</h1>
          <p className="lead" data-testid="invite-lead">{fromLink
            ? "You\u2019ve been invited to see a household\u2019s insurance policies and ask about them. The household owner adds and changes the documents."
            : "Open the invitation link you were sent. If you only have the code, paste it below."}</p>
        </div>
      </header>
      <section className="section">
        <form onSubmit={submit} className="profile-add-grid">
          {!fromLink && <div className="field"><label htmlFor="invite-code">Invitation code</label><input id="invite-code" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste the code from your invitation link" required /></div>}
          <button className="button primary" type="submit" disabled={!ready || !token.trim() || busy}>{busy ? "Joining…" : "Join household"}</button>
        </form>
        {error && <div className="alert error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
        {error && <p style={{ marginTop: 12 }}><button type="button" className="button secondary" onClick={() => void signInAsSomeoneElse()} disabled={busy}>Sign in with another email</button></p>}
      </section>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={<div className="page"><p className="lead">Loading…</p></div>}>
      <InviteForm />
    </Suspense>
  );
}
