"use client";

import { useActionState, useState } from "react";
import { setSignupModeAction, type SwitchState } from "./actions";
import type { SignupMode } from "@/lib/auth/signup-gate";

/** Switch sign-up between invite only and open. One button for the other mode, then a confirm step. */
export function SignupSwitch({ mode }: { mode: SignupMode }) {
  const [state, action, pending] = useActionState<SwitchState, FormData>(setSignupModeAction, { result: null });
  const [confirming, setConfirming] = useState(false);
  const target: SignupMode = mode === "invite" ? "open" : "invite";
  const r = state.result;
  return (
    <div className="admin-switch" data-testid="admin-signup-switch">
      {!confirming ? (
        <button type="button" className="button secondary" onClick={() => setConfirming(true)}>
          {target === "invite" ? "Make sign-up invite only" : "Open sign-up to everyone"}
        </button>
      ) : (
        <form action={action} className="admin-inline-confirm" onSubmit={() => setConfirming(false)}>
          <input type="hidden" name="mode" value={target} />
          <p className="admin-note">{target === "invite"
            ? "Only people on the Invites list (and in Vercel) will be able to create an account. People already in a household keep their access."
            : "Anyone with an email address will be able to create an account and upload documents."}</p>
          <button type="submit" className={target === "open" ? "button danger" : "button primary"} disabled={pending}>
            {pending ? "Saving…" : target === "invite" ? "Yes, invite only" : "Yes, open to everyone"}
          </button>
          <button type="button" className="button secondary" onClick={() => setConfirming(false)}>Cancel</button>
        </form>
      )}
      {r && <p className={r.ok ? "alert success" : "alert error"} role={r.ok ? "status" : "alert"}>{r.ok ? r.message : r.reason}</p>}
    </div>
  );
}
