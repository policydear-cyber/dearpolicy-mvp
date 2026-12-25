"use client";
import { useState } from "react";
import { send } from "@/components/customer-fetch";
import { signOutHere } from "@/components/sign-out";
import { useFocusBack } from "@/components/use-focus-back";
import { customerMessage } from "@/components/customer-text";

const FALLBACK = "A new household could not be started just now. Please try again in a moment.";

/** Round 5 (item 2): where "Permanently delete household" lands. The
 * household and everything in it is gone, so every household page would
 * fail; this says what happened and offers the two real next steps. */
export default function HouseholdDeletedPage() {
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
    window.location.assign("/login");
  }
  return (
    <div className="page" style={{ maxWidth: 560, paddingTop: 72 }} data-testid="household-deleted">
      <div className="eyebrow">Household deleted</div>
      <h1>Your household has been deleted.</h1>
      <p className="lead">Its family members, documents, claims and chats have been removed, and DearPolicy no longer uses any of them. You can still sign in with the same email.</p>
      <div className="hero-actions" style={{ marginTop: 20 }}>
        <button type="button" className="button primary" disabled={!!busy} onClick={() => void startNew()}>{busy === "start" ? "Starting…" : "Start a new household"}</button>
        <button type="button" className="button secondary" disabled={!!busy} onClick={() => void signOut()}>{busy === "signout" ? "Signing out…" : "Sign out"}</button>
      </div>
      {notice && <div className="alert" role="status" style={{ marginTop: 16 }}>{notice}</div>}
      {error && <div className="alert error" role="alert" style={{ marginTop: 16 }}>{error}</div>}
      <p className="muted" style={{ marginTop: 16 }}>A new household starts empty. You add your family and upload your documents again.</p>
    </div>
  );
}
