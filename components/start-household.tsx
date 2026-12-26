"use client";
import { useState } from "react";
import { send } from "@/components/customer-fetch";
import { signOutHere } from "@/components/sign-out";
import { useFocusBack } from "@/components/use-focus-back";
import { customerMessage } from "@/components/customer-text";

const FALLBACK = "A new household could not be started just now. Please try again in a moment.";

/** The two real next steps for someone signed in with no household: start one, or sign out. Every household page would
 * fail for them. Used where "Permanently delete household" lands and by /household/none. */
export function StartHousehold({ testid, eyebrow, title, lead, footnote, other = null, onLeave }: { testid: string; eyebrow: string; title: string; lead: string; footnote: string; /** The name of the household they still belong to; null when there is none. */ other?: string | null; /** They have gone on from this page. */ onLeave?: () => void }) {
  const [busy, setBusy] = useState<"" | "start" | "signout">("");
  const holdFocus = useFocusBack(!!busy);
  const [error, setError] = useState("");
  /** What to do next, when starting needs a step elsewhere (the emailed link): not an error. */
  const [notice, setNotice] = useState("");
  async function startNew() {
    holdFocus(); setBusy("start"); setError(""); setNotice("");
    try {
      const response = await send("/api/household/start", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok) {
        // The server's own sentence matters here: with invite-only sign-up it has just emailed a link, or sign-up is
        // closed, and "try again in a moment" sent the person round in circles.
        const payload = await response.json().catch(() => ({}));
        const said = customerMessage(payload.error, FALLBACK);
        if (payload.reasonCode === "CONFIRM_EMAIL_SENT") setNotice(said); else setError(said);
        setBusy("");
        return;
      }
      onLeave?.();
      window.location.assign("/family");
    } catch {
      setError(FALLBACK);
      setBusy("");
    }
  }
  async function signOut() {
    holdFocus(); setBusy("signout"); setError(""); setNotice("");
    const problem = await signOutHere();
    if (problem) { setError(`You\u2019re still signed in. ${problem}`); setBusy(""); return; }
    onLeave?.();
    window.location.assign("/login");
  }
  return (
    <div className="page" style={{ maxWidth: 560, paddingTop: 72 }} data-testid={testid}>
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      <p className="lead">{lead}</p>
      <div className="hero-actions" style={{ marginTop: 20 }}>
        {other === null
          ? <button type="button" className="button primary" disabled={!!busy} onClick={() => void startNew()}>{busy === "start" ? "Starting…" : "Start a new household"}</button>
          : <a className="button primary" href="/" onClick={onLeave}>{other ? <>Open &ldquo;{other}&rdquo;</> : "Open your other household"}</a>}
        <button type="button" className="button secondary" disabled={!!busy} onClick={() => void signOut()}>{busy === "signout" ? "Signing out…" : "Sign out"}</button>
      </div>
      {notice && <div className="alert" role="status" style={{ marginTop: 16 }}>{notice}</div>}
      {error && <div className="alert error" role="alert" style={{ marginTop: 16 }}>{error}</div>}
      {footnote && <p className="muted" style={{ marginTop: 16 }}>{footnote}</p>}
    </div>
  );
}

/** Instead of the page above when the read failed: it says nothing of whether they have a household. */
export function HouseholdNotLoaded() {
  return <div className="page" style={{ maxWidth: 560, paddingTop: 72 }}><div className="alert error" role="alert" data-testid="household-load-failed"><strong>Your household couldn&rsquo;t be loaded.</strong><span> Nothing in it has changed. Refresh the page in a moment.</span></div></div>;
}
