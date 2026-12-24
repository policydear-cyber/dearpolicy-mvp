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
    const { rows } = await client.query<{ email: string; expires_at: string; accepted_at: string | null; revoked_at: string | null }>(
      // The inviting household must still be there: an invitation to a deleted household cannot be joined (Test engineer, PR 1371).
      `select i.email, i.expires_at, i.accepted_at, i.revoked_at from household_invitations i
         join accounts a on a.id = i.household_id and ${activePredicate("a")} where i.token_hash = $1`,
      [createHash("sha256").update(token).digest("hex")],
    );
    const invitation = rows[0];
    if (!invitation || invitation.revoked_at || invitation.accepted_at) return false;
    if (new Date(invitation.expires_at).getTime() < Date.now()) return false;
    const invitedEmail = Buffer.from(invitation.email, "utf8");
    const givenEmail = Buffer.from(normalizedEmail, "utf8");
    return invitedEmail.length === givenEmail.length && timingSafeEqual(invitedEmail, givenEmail);
  }, poolOverride).catch(() => false);
}
