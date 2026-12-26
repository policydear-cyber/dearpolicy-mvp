/**
 * Invite-only sign-up (lib/auth/signup-gate.ts): may this email make a new account at all? Asked by the public sign-up
 * route before any account is made. Always yes while sign-up is open (the admin console's switch, else DEARPOLICY_SIGNUP_MODE). Service-mediated because the
 * person has no account yet, and it reads only whether a pending invitation exists for this one email; any error is a no.
 * The real gate is still where a household is created (lib/household/repo.ts ensureDefaultHousehold).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import { withServiceTransaction } from "@/lib/db/authz-client";
import { mayCreateHousehold } from "@/lib/auth/signup-gate";
import { activePredicate } from "@/lib/lifecycle/scopes";

export async function invitedToSignUp(email: string, poolOverride?: Pick<Pool, "connect">): Promise<boolean> {
  // The mode is read inside the same transaction (householdGate), so a stored switch counts; any error is a no.
  return withServiceTransaction((client) => mayCreateHousehold(email, client), poolOverride).catch(() => false);
}

interface InvitationRow { email: string; expires_at: string; accepted_at: string | null; revoked_at: string | null }

/** Not revoked, used or expired, and sent to this address (compared in constant time, as acceptInvitation() does). */
function liveFor(invitation: InvitationRow, normalizedEmail: string): boolean {
  if (invitation.revoked_at || invitation.accepted_at) return false;
  if (new Date(invitation.expires_at).getTime() < Date.now()) return false;
  const invitedEmail = Buffer.from(invitation.email, "utf8");
  const givenEmail = Buffer.from(normalizedEmail, "utf8");
  return invitedEmail.length === givenEmail.length && timingSafeEqual(invitedEmail, givenEmail);
}

/**
 * Whether `token` is a live household invitation issued to `email`: the same checks acceptInvitation() makes
 * (lib/household/repo.ts: looked up by its hash; not revoked, used or expired; the invited address compared in constant
 * time), but it only reads and changes nothing. The public sign-up route uses it so a person joining someone else's
 * household is not asked to set up one of their own (app/api/auth/signup). Service-mediated because the person has no
 * account yet; it answers only yes or no for this one token and email. Any doubt, and any error, is a no.
 */
export async function invitationIsFor(token: string, email: string, poolOverride?: Pick<Pool, "connect">): Promise<boolean> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!token || !normalizedEmail) return false;
  return withServiceTransaction(async (client) => {
    const { rows } = await client.query<InvitationRow>(
      // The inviting household must still be there: an invitation to a deleted household cannot be joined (Test engineer, PR 1371).
      `select i.email, i.expires_at, i.accepted_at, i.revoked_at from household_invitations i
         join accounts a on a.id = i.household_id and ${activePredicate("a")} where i.token_hash = $1`,
      [createHash("sha256").update(token).digest("hex")],
    );
    return !!rows[0] && liveFor(rows[0], normalizedEmail);
  }, poolOverride).catch(() => false);
}

/**
 * The household a live invitation opens, for the signed-in person it was sent to (the join page names it before they
 * press Join), or the one this same person already joined with it. Null for everything else, never saying which. The
 * address check is invitationIsFor()'s, so the two can't disagree. Unlike that check, an error is thrown: the page must
 * not tell an invited person that their link doesn't work because the database didn't answer.
 */
export async function invitedHousehold(token: string, userId: string, email: string, poolOverride?: Pick<Pool, "connect">): Promise<{ household: string; joined: boolean } | null> {
  if (!token || !userId) return null;
  const normalizedEmail = email.trim().toLowerCase();
  return withServiceTransaction(async (client) => {
    const { rows } = await client.query<InvitationRow & { name: string; joined: boolean }>(
      `select i.email, i.expires_at, i.accepted_at, i.revoked_at, a.name,
              (i.accepted_at is not null and i.accepted_by::text = $2
                and exists (select 1 from household_members m where m.household_id = i.household_id and m.user_id = i.accepted_by)) as joined
         from household_invitations i
         join accounts a on a.id = i.household_id and ${activePredicate("a")} where i.token_hash = $1`,
      [createHash("sha256").update(token).digest("hex"), userId],
    );
    const invitation = rows[0];
    if (!invitation || !(invitation.joined || liveFor(invitation, normalizedEmail))) return null;
    return { household: invitation.name, joined: invitation.joined };
  }, poolOverride);
}
