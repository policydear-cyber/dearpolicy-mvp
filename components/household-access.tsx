"use client";
import { FormEvent, Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { customerMessage } from "@/components/customer-text";
import { sgDate } from "@/components/format-date";
import { forHousehold } from "@/components/for-household";
import { send } from "@/components/customer-fetch";
import { useSending } from "@/components/use-sending";

type Member = { householdId: string; userId: string; role: "owner" | "member"; createdAt: string; email?: string | null; isSelf?: boolean };
type Invitation = { id: string; householdId: string; email: string; role: "owner" | "member"; invitedBy: string; createdAt: string; expiresAt: string };

/** Who can sign in to this household, and (for its owner) invitations. Lives on the People page next to the
 * family profiles, so "the people in my household" is one place, not a Family page and a Household > Members list. */
/** A long address may wrap before "@" and after each ".", so a small phone breaks it there and not in the middle of a
    word (Test engineer, PR 1375). The text itself is unchanged: <wbr> adds no character. */
function breakableEmail(email: string) {
  return email.split(/(?=@)|(?<=\.)/).map((part, index) => <Fragment key={index}>{index > 0 && <wbr />}{part}</Fragment>);
}

/** Read once by the Family page, to say it after the page has been loaded afresh. */
export const LEFT_HOUSEHOLD = "dearpolicy.leftHousehold";

export function HouseholdAccess() {
  const [callerUserId, setCallerUserId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState("");
  const [statusBad, setStatusBad] = useState(false);
  const [confirmMemberId, setConfirmMemberId] = useState<string | null>(null);
  const [confirmInvitationId, setConfirmInvitationId] = useState<string | null>(null);
  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null);
  // A refused handover is said on that person's card, where it was asked (Test engineer #538 F5).
  const [transferError, setTransferError] = useState<{ userId: string; message: string; signIn: boolean } | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  // Who the new link is for and when it stops working, said beside it (the list row only shows the date).
  const [inviteFor, setInviteFor] = useState<{ email: string; expiresAt: string | null } | null>(null);
  const [copied, setCopied] = useState<"" | "copied" | "failed">("");
  const [inviteError, setInviteError] = useState("");
  const [sending, once] = useSending();

  // The list could not be read. What is on screen stays: a new invitation's link is shown only once, and the block used to
  // vanish with it when the read after "Create invitation link" failed (Test engineer, PR 1512).
  const [readFailed, setReadFailed] = useState(false);

  // The household this page shows: sent with every change, so none is made to another one opened since.
  const shown = useRef<string | null>(null);
  const forShown = (path: string) => forHousehold(path, shown.current);

  async function refresh() {
    const read = async (path: string) => { const r = await send(path); return r.ok ? r.json() : null; };
    const householdRes = await read("/api/household");
    if (!householdRes) return setReadFailed(true);
    const activeId: string | null = householdRes.activeHouseholdId ?? null;
    // Another household has been opened since: its people are not mixed into this page.
    if (shown.current && activeId && activeId !== shown.current) return setReadFailed(true);
    shown.current ??= activeId;
    // Every entry in `memberships` belongs to the caller, so the entry for the active household names the
    // caller's own user id -- no separate "who am I" endpoint needed just to know which member row is "you".
    const mine = (householdRes.memberships ?? []).find((m: Member) => m.householdId === activeId);
    if (activeId) {
      const [membersRes, invitationsRes] = await Promise.all([read("/api/household/members"), read("/api/household/invitations")]);
      if (!membersRes) return setReadFailed(true);
      setMembers(membersRes.members ?? []);
      if (invitationsRes) setInvitations(invitationsRes.invitations ?? []);
      // Only the owner is shown invitations, so only the owner is told theirs could not be read.
      setReadFailed(!invitationsRes && mine?.role === "owner");
    } else if (loaded && (householdRes.memberships ?? []).length) {
      // Still in a household, and the server couldn't say which one just now (it answers 200 with none): not "nobody" (Critic).
      return setReadFailed(true);
    } else {
      setMembers([]);
      setInvitations([]);
      setReadFailed(false);
    }
    setCallerUserId(mine?.userId ?? null);
    setLoaded(true);
  }
  useEffect(() => { void refresh(); }, []);
  const isOwner = members.find((m) => m.userId === callerUserId)?.role === "owner";

  async function removeMember(member: Member) {
    // A second, deliberate click is required before anything happens --
    // same arm-then-confirm pattern as the family page's own delete button.
    if (confirmMemberId !== member.userId) { setConfirmMemberId(member.userId); return; }
    setConfirmMemberId(null);
    setStatus("");
    const response = await send(forShown(`/api/household/members/${member.userId}`), { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    // Everything on screen is the household just left, its family included, so the page is loaded afresh and says so.
    if (response.ok && member.userId === callerUserId) {
      try { window.sessionStorage.setItem(LEFT_HOUSEHOLD, "1"); } catch { /* no message */ }
      window.location.reload();
      return;
    }
    setStatusBad(!response.ok);
    setStatus(response.ok
      ? "Member removed."
      : (customerMessage(payload.error, "Could not complete this action. Please try again in a moment.")));
    if (response.ok) {
      // Taken off the list here too, so they are gone even if the list can't be read again just now.
      setMembers((list) => list.filter((m) => m.userId !== member.userId));
      await refresh();
    }
  }

  /** The owner hands the household to another member and becomes a member. Asked twice, like every other change here,
   * and the second click says what happens to the person clicking. */
  async function transferOwnership(member: Member) {
    if (confirmTransferId !== member.userId) { setConfirmTransferId(member.userId); setConfirmMemberId(null); return; }
    setConfirmTransferId(null);
    setStatus("");
    setTransferError(null);
    const response = await send(forShown(`/api/household/members/${member.userId}`), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "owner" }),
    });
    const payload = await response.json().catch(() => ({}));
    // Every page on screen now has to show what a member can do, so it is loaded afresh; this list then shows the new owner.
    if (response.ok) { window.location.reload(); return; }
    setTransferError({
      userId: member.userId,
      message: customerMessage(payload.error, "Could not change the owner. Please try again in a moment."),
      // Handing over needs a recently confirmed sign-in, as deleting the household does.
      signIn: response.status === 401,
    });
  }

  async function createInvitation(event: FormEvent) {
    event.preventDefault();
    await once("invite", () => createInvitationOnce());
  }

  async function createInvitationOnce() {
    setInviteError("");
    setInviteLink(null); setInviteFor(null); setCopied("");
    const response = await send(forShown("/api/household/invitations"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      // A household has one owner: an invitation always adds a member. Ownership moves with "Make owner".
      body: JSON.stringify({ email: inviteEmail.trim(), role: "member" }),
    });
    const payload = await response.json().catch(() => ({}));
    // An answer with no link in it (an empty answer) is not an invitation: showing ".../invite?token=undefined" would
    // hand the owner a link that opens nothing.
    if (!response.ok || typeof payload.token !== "string" || !payload.token) return setInviteError(customerMessage(payload.error, "Could not create this invitation. Please try again in a moment."));
    // createInvitation() only ever returns the plaintext token once -- it
    // is never retrievable again after this response, so the link is
    // shown here for the owner to copy and send themselves (there is no
    // automated delivery yet).
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    setInviteLink(`${origin}/invite?token=${encodeURIComponent(payload.token)}`);
    setInviteFor({ email: inviteEmail.trim(), expiresAt: typeof payload.expiresAt === "string" && !Number.isNaN(Date.parse(payload.expiresAt)) ? payload.expiresAt : null });
    setInviteEmail("");
    await refresh();
  }

  async function copyInviteLink() {
    if (!inviteLink) return;
    // Cleared first, so a second press is said again.
    setCopied("");
    try { await navigator.clipboard.writeText(inviteLink); setCopied("copied"); } catch { setCopied("failed"); }
  }

  async function revokeInvitation(invitation: Invitation) {
    if (confirmInvitationId !== invitation.id) { setConfirmInvitationId(invitation.id); return; }
    setConfirmInvitationId(null);
    setStatus("");
    const response = await send(`/api/household/invitations/${invitation.id}`, { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    setStatusBad(!response.ok);
    setStatus(response.ok ? `Invitation to ${invitation.email} revoked.` : (customerMessage(payload.error, "Could not revoke this invitation. Please try again in a moment.")));
    if (response.ok) {
      setInvitations((list) => list.filter((i) => i.id !== invitation.id));
      await refresh();
    }
  }

  if (!loaded && readFailed) return (
    <section className="section">
      <div className="section-heading"><div><h2>Who can sign in</h2></div></div>
      <div className="alert error" role="alert" data-testid="access-load-failed"><strong>This list couldn&rsquo;t be loaded.</strong><span> Nothing in it has changed. Refresh the page in a moment.</span></div>
    </section>
  );
  if (!loaded || !members.length) return null;
  return (
    <>
      <section className="section">
        <div className="section-heading"><div><h2>Who can sign in</h2><p>Everyone here sees the same family, documents and answers. The household has one owner.</p>
          {/* What only the owner can do opens on a tap (DC 15 Dec: "UI still looks very cluttered"). */}
          <details className="access-what"><summary>What only the owner can do</summary><p>Only the owner can upload or change documents, add or change family members, change settings, invite or remove people, download the household&rsquo;s data and delete it. Everyone can use Ask DearPolicy.</p></details></div></div>
        <div className="profile-list" data-testid="household-access">
          {members.map((member) => {
            const isSelf = member.userId === callerUserId;
            // Only the owner may remove someone else (RLS's own
            // household_members_delete policy is the real enforcement
            // either way -- this just avoids offering a button that
            // would only come back as a 404).
            // The only owner cannot leave: the household would be left
            // with nobody able to manage or delete it.
            // A household has exactly one owner, who hands it over with "Make owner" before leaving.
            const soleOwner = isSelf && member.role === "owner";
            const canTransfer = isOwner && !isSelf && member.role === "member";
            const canAct = (isSelf || isOwner) && !soleOwner;
            const who = member.email ?? (isSelf ? "You" : member.role === "owner" ? "Household owner" : "Household member");
            return (
              <div className="profile-card" key={member.userId}>
                <div className="avatar profile-avatar" aria-hidden="true">{(member.email ?? "?").slice(0, 1).toUpperCase()}</div>
                <div className="profile-fields">
                  {/* "Member" headed every row, the owner's too, beside "Role: Owner" (TE2 round 51 #5): the row says what it shows. */}
                  <div className="field access-who"><label>{member.email ? "Email" : "Who"}</label><span>{member.email ? breakableEmail(member.email) : who}{isSelf && member.email ? " (you)" : ""}</span></div>
                  <div className="field"><label>Role</label><span>{member.role === "owner" ? "Owner" : "Member"}</span></div>
                  <div className="field"><label>Joined</label><span>{sgDate(member.createdAt)}</span></div>
                </div>
                <div className="profile-actions">
                  {canAct && (
                    <button className="mini-button danger" onClick={() => removeMember(member)}>
                      {confirmMemberId === member.userId ? "Confirm" : isSelf ? "Leave" : "Remove"}
                    </button>
                  )}
                  {confirmMemberId === member.userId && <button className="mini-button" onClick={() => setConfirmMemberId(null)}>Cancel</button>}
                  {canTransfer && confirmMemberId !== member.userId && (
                    <button className="mini-button" onClick={() => void transferOwnership(member)}>
                      {confirmTransferId === member.userId ? "Confirm: make owner" : "Make owner"}
                    </button>
                  )}
                  {confirmTransferId === member.userId && <>
                    <button className="mini-button" onClick={() => setConfirmTransferId(null)}>Cancel</button>
                    <small className="muted">They become the owner and you become a member. You&apos;ll still see everything and can use Ask DearPolicy, but only they can change things.</small>
                  </>}
                  {transferError?.userId === member.userId && <small className="alert error" role="alert">{transferError.message}{transferError.signIn && <> <Link href={`/login?next=${encodeURIComponent(typeof window !== "undefined" ? window.location.pathname : "/family")}`}>Sign in again</Link></>}</small>}
                  {soleOwner && <small className="muted">To leave, make someone else the owner first.</small>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {isOwner && (
        <section className="section">
          <div className="section-heading"><div><h2>Invite someone to sign in</h2><p>They join as a member: they see everything and can use Ask DearPolicy, and you stay the owner.</p></div></div>
          <form onSubmit={createInvitation} className="profile-add-grid">
            <div className="field"><label htmlFor="hh-invite-email">Email</label><input id="hh-invite-email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="name@example.com" required /></div>
            <button className="button primary" type="submit" disabled={!inviteEmail.trim()} aria-busy={sending.has("invite") || undefined}>{sending.has("invite") ? "Creating link\u2026" : "Create invitation link"}</button>
          </form>
          {inviteError && <div className="upload-status error" role="alert" data-testid="invite-error">{inviteError}</div>}
          {inviteLink && (
            <div className="upload-status" style={{ marginTop: 12 }}>
              DearPolicy doesn&apos;t email this link. Copy it now and send it to them yourself, because it won&apos;t be shown again: <br />
              <code style={{ wordBreak: "break-all" }} data-testid="invite-link">{inviteLink}</code>
              {inviteFor && <p data-testid="invite-link-terms" style={{ overflowWrap: "anywhere" }}>They must sign in with {inviteFor.email} to join.{inviteFor.expiresAt ? ` The link stops working on ${sgDate(inviteFor.expiresAt)}.` : ""}</p>}
              <p><button type="button" className="button secondary" onClick={() => void copyInviteLink()}>Copy link</button>{" "}
                <span role="status">{copied === "copied" ? "Link copied." : copied === "failed" ? "This browser didn't allow copying. Select the link above and copy it." : ""}</span></p>
            </div>
          )}

          {invitations.length > 0 && (
            <div className="profile-list" style={{ marginTop: 16 }}>
              {invitations.map((invitation) => (
                <div className="profile-card" key={invitation.id}>
                  <div className="avatar profile-avatar">{invitation.email.slice(0, 1).toUpperCase()}</div>
                  <div className="profile-fields">
                    <div className="field access-who"><label>Email</label><span>{breakableEmail(invitation.email)}</span></div>
                    <div className="field"><label>Role</label><span>Member</span></div>
                    <div className="field"><label>Expires</label><span>{sgDate(invitation.expiresAt)}</span></div>
                  </div>
                  <div className="profile-actions">
                    <button className="mini-button danger" onClick={() => revokeInvitation(invitation)}>
                      {confirmInvitationId === invitation.id ? "Confirm" : "Revoke"}
                    </button>
                    {confirmInvitationId === invitation.id && <button className="mini-button" onClick={() => setConfirmInvitationId(null)}>Cancel</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {readFailed && <div className="alert error" role="alert" data-testid="access-load-failed"><strong>Who can sign in may be out of date.</strong><span> {inviteLink ? "Copy the invitation link first, then refresh" : "Refresh"} the page in a moment.</span></div>}
      {status && <div className={`upload-status${statusBad ? " error" : ""}`} role={statusBad ? "alert" : "status"} data-testid="access-status">{status}</div>}
    </>
  );
}
