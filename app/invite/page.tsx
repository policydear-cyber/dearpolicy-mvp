"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { customerMessage } from "@/components/customer-text";
import { send } from "@/components/customer-fetch";
import { signOutHere } from "@/components/sign-out";
import { forgetInvite, rememberHouseholdOpened } from "@/components/device-memory";
import { useFocusBack } from "@/components/use-focus-back";
import { useTypedEarly } from "@/components/use-typed-early";
import { inviteReturnPath } from "@/lib/auth/invite-return";

/** Sign-in that comes back to this invitation; a malformed code gets plain sign-in rather than a mangled return. */
function loginBackTo(token: string): string {
  const back = inviteReturnPath(token);
  return back ? `/login?next=${encodeURIComponent(back)}` : "/login";
}

/** What the server says about the link for the signed-in account (app/api/household/invitations/look). */
type Found = { forYou: true; household: string; joined: boolean } | { forYou: false; email: string };

const LOOK_LIMIT_MS = 4_000;

async function lookUp(token: string): Promise<Found | null> {
  try {
    const response = await send("/api/household/invitations/look", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
      timeoutMs: LOOK_LIMIT_MS,
    });
    const said = await response.json();
    if (!response.ok) return null;
    if (said.forYou === true && typeof said.household === "string") return { forYou: true, household: said.household, joined: said.joined === true };
    if (said.forYou === false && typeof said.email === "string") return { forYou: false, email: said.email };
  } catch { /* no answer: the page says nothing more than it did */ }
  return null;
}

/** The name an owner gave their household; the one every household starts with says nothing about whose it is. */
function givenName(found: Found | null): string {
  const name = found?.forYou ? found.household.trim() : "";
  return name === "My household" ? "" : name;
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
  useEffect(() => { if (fromLink) forgetInvite(); else setReady(true); }, [fromLink]);
  useTypedEarly({ "invite-code": setToken });
  // Which household the link opens, or that it doesn't open for this account, said before anything can be pressed: the
  // button waits for the answer, so it never moves or turns into another one under a finger (Test engineer 1, PR 1608).
  // Without an answer in LOOK_LIMIT_MS (offline, a server fault, a slow phone) the page stays as it is, for good, and
  // Join still says what is wrong.
  const [found, setFound] = useState<Found | null>(null);
  const linkToken = fromLink ? params.get("token") : null;
  useEffect(() => {
    if (!linkToken) return;
    let gone = false;
    void (async () => {
      const answer = await lookUp(linkToken);
      if (!gone) { setFound(answer); setReady(true); }
    })();
    return () => { gone = true; };
  }, [linkToken]);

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
      // Used now, however they came to it (a typed code, Back to the sign-in page): kept, it sent this browser's next
      // password reset to a join page that no longer works (Test engineer 1, PR 1607).
      forgetInvite();
      rememberHouseholdOpened(payload.householdId);
      // A member lands on Home, their view of the household's cover, not the owner's settings.
      router.push("/");
      router.refresh();
    } catch {
      setError("We couldn't accept this invitation. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const name = givenName(found);
  const joined = !!found?.forYou && found.joined;
  const notForYou = found && !found.forYou ? found.email : "";
  const lead = !fromLink
    ? "Open the invitation link you were sent. If you only have the code, paste it below."
    : notForYou
      ? `You\u2019re signed in as ${notForYou}. The invitation may have been sent to another email address, or it has expired or been used. Sign in with the address it was sent to, or ask the person who invited you for a new link.`
      : joined
        ? "You can see its insurance policies and ask about them. The household owner adds and changes the documents."
        : `You\u2019ve been invited to see ${name ? "this" : "a"} household\u2019s insurance policies and ask about them. The household owner adds and changes the documents.`;

  const title = notForYou ? "This invitation can\u2019t be opened here" : joined ? `You\u2019re already in ${name ? `\u201c${name}\u201d` : "this household"}` : name ? `Join \u201c${name}\u201d` : "Join the household";

  return (
    <div className="page">
      <header className="page-header compact">
        <div>
          <div className="eyebrow">Invitation</div>
          <h1 className="invite-title">{title}</h1>
          <p className="sr-only" role="status">{found ? title : ""}</p>
          <p className="lead invite-lead" data-testid="invite-lead">{lead}</p>
        </div>
      </header>
      <section className="section">
        <form onSubmit={submit} className="profile-add-grid">
          {!fromLink && <div className="field"><label htmlFor="invite-code">Invitation code</label><input id="invite-code" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste the code from your invitation link" required /></div>}
          {notForYou
            ? <button key="switch" type="button" className="button primary" onClick={() => void signInAsSomeoneElse()} disabled={busy}>Sign in with another email</button>
            : <button key="join" className="button primary" type="submit" disabled={!ready || !token.trim() || busy}>{joined ? (busy ? "Opening…" : "Open household") : busy ? "Joining…" : "Join household"}</button>}
        </form>
        {error && <div className="alert error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
        {error && !notForYou && <p style={{ marginTop: 12 }}><button type="button" className="button secondary" onClick={() => void signInAsSomeoneElse()} disabled={busy}>Sign in with another email</button></p>}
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
