"use client";

import { useActionState, useState } from "react";
import { addInvitesAction, removeInviteAction, type InviteState } from "./actions";

/** Type one or more addresses (or @company.com for a whole company) and invite them. The server checks everything. */
export function AddInviteForm({ disabled }: { disabled: boolean }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(addInvitesAction, { result: null });
  const r = state.result;
  return (
    <form action={action} className="admin-invite-form" data-testid="admin-invite-add">
      <div className="field">
        <label htmlFor="entries">Email addresses to invite</label>
        <textarea id="entries" name="entries" inputMode="email" autoComplete="off" placeholder="name@example.com" required disabled={disabled} rows={2}
          aria-describedby="entries-hint" key={r?.ok ? r.message : "entries"} />
      </div>
      <button type="submit" className="button primary" disabled={pending || disabled}>{pending ? "Inviting…" : "Invite"}</button>
      <p id="entries-hint" className="admin-note">Paste as many as you like, one per line or separated by commas. Use @company.com to invite everyone at a company (not @gmail.com and other public email).</p>
      {r && <p className={r.ok ? "alert success" : "alert error"} role={r.ok ? "status" : "alert"}>{r.ok ? r.message : r.reason}</p>}
    </form>
  );
}

export function RemoveInviteButton({ entry }: { entry: string }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(removeInviteAction, { result: null });
  const [confirming, setConfirming] = useState(false);
  if (state.result && !state.result.ok) return <span className="admin-flag critical" role="alert">{state.result.reason}</span>;
  if (!confirming) return <button type="button" className="button secondary admin-btn-sm" onClick={() => setConfirming(true)}>Remove</button>;
  return (
    <form action={action} className="admin-inline-confirm">
      <input type="hidden" name="entry" value={entry} />
      <button type="submit" className="button danger admin-btn-sm" disabled={pending}>{pending ? "Removing…" : "Remove invite"}</button>
      <button type="button" className="button secondary admin-btn-sm" onClick={() => setConfirming(false)}>Keep</button>
    </form>
  );
}

/** Copies the sign-up link, so the owner can send it to the people they invited (DearPolicy sends no invite email). */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="button secondary admin-btn-sm" onClick={() => { void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false)); }}>
      {copied ? "Copied" : "Copy sign-up link"}
    </button>
  );
}
