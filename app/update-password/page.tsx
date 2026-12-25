"use client";
import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTypedEarly } from "@/components/use-typed-early";
import { useRouter } from "next/navigation";
import { customerMessage } from "@/components/customer-text";
import { safeInviteNext } from "@/lib/auth/invite-return";
import { NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import { useFocusBack } from "@/components/use-focus-back";

export default function UpdatePasswordPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  useTypedEarly({ "up-current": setCurrentPassword, "up-password": setPassword });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const holdFocus = useFocusBack(busy);
  // Opened from Account settings by someone already signed in (not from an emailed link): they go back there afterwards.
  // Known from the first paint, so the Current password box doesn't arrive, and take over, while someone is typing.
  const fromSettings = use(searchParams).from === "settings";
  // The server decides who must give their current password (app/api/auth/update-password): anyone not arriving from
  // an emailed link. From settings the field is there from the start; otherwise it appears when the server asks.
  const [serverAsksCurrent, setServerAsksCurrent] = useState(false);
  const askCurrent = fromSettings || serverAsksCurrent;
  const currentRef = useRef<HTMLInputElement>(null);
  // An earlier press whose answer never came back.
  const unanswered = useRef(false);
  useEffect(() => { if (serverAsksCurrent) currentRef.current?.focus(); }, [serverAsksCurrent]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    holdFocus();
    setBusy(true);
    setError("");
    try {
      const response = await send("/api/auth/update-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(askCurrent ? { password, currentPassword } : { password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.reasonCode === "CURRENT_PASSWORD_REQUIRED") setServerAsksCurrent(true);
        // The answer can be lost after the password was changed. The next press then meets a refusal that makes no
        // sense on its own (the current password "isn't right", or the new one "should be different"), so that press
        // says what may have happened (Critic, PR 1437). 502 is a page that is not ours: nothing reached the server.
        if (data.noConnection === true) {
          if (response.status !== 502) unanswered.current = true;
          setError(response.status === 504 ? "We didn\u2019t hear back, so your password may already have changed. Try signing in with the new one." : NO_CONNECTION_MESSAGE);
          return;
        }
        if (unanswered.current && response.status === 400) {
          setError(`${customerMessage(data.error, "We couldn't change your password.")} If your last try went through, your password has already changed: try signing in with the new one.`);
          return;
        }
        setError(customerMessage(data.error, fromSettings ? "We couldn't change your password. Sign out, sign in again, then try once more." : "We couldn't change your password. The link may have expired. Ask for a new one from “Forgot your password?” on the sign-in page."));
        return;
      }
      // An invited person setting their first password goes on to join (lib/auth/invite-return.ts); anyone else, home.
      let next: string | null = null;
      try { next = safeInviteNext(new URLSearchParams(window.location.search).get("next")); } catch { /* home */ }
      if (!next && fromSettings) {
        // Read once by Account settings to say the password changed (a flag in the address could be opened by anyone).
        try { window.sessionStorage.setItem("dearpolicy.passwordChanged", "1"); } catch { /* no banner */ }
        next = "/household";
      }
      router.push(next ?? "/");
      router.refresh();
    } catch {
      setError("We couldn't change your password. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 420, paddingTop: 96 }}>
      <div className="folder-face"><span className="folder-tab" aria-hidden="true">Your family&rsquo;s policies</span><h1>{fromSettings ? "Change your password" : "Set a new password"}</h1></div>
      <form onSubmit={submit} className="field">
        {askCurrent && (
          <>
            <label htmlFor="up-current">Current password</label>
            <input id="up-current" autoFocus={fromSettings} ref={currentRef} type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            {/* Someone whose emailed link has gone stale, or who has forgotten it, is not left stuck here. */}
            <p className="auth-links" style={{ marginBottom: 12 }} data-testid="update-password-forgot"><Link href="/reset-password">Forgot your current password?</Link></p>
          </>
        )}
        <label htmlFor="up-password">New password</label>
        <input
          id="up-password"
          type="password"
          autoComplete="new-password"
          autoFocus={!fromSettings}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>At least 8 characters.</p>
        {error ? (
          <div className="alert error" role="alert">
            {error}
          </div>
        ) : null}
        <button className="button primary" type="submit" aria-busy={busy} disabled={busy || password.length < 8 || (askCurrent && !currentPassword)} style={{ marginTop: 10 }}>
          {busy ? "Saving…" : "Save new password"}
        </button>
        {fromSettings && <p className="auth-links" data-testid="update-password-back"><Link href="/household">Back to Account settings</Link></p>}
      </form>
    </div>
  );
}
