import { NextResponse, type NextRequest } from "next/server";
import { isUuid, isValidDateString } from "@/lib/db/client";
import { requireHouseholdOwnerContext, routeErrorResponse } from "@/lib/auth/request-context";
import { anotherHouseholdIsOpen } from "@/lib/household/shown-household";
import { createUserSupabaseClient } from "@/lib/db/authz-client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { hasSexColumn, parseSex } from "@/lib/household/member-profile";
import { linkPapersNaming } from "@/lib/policies/added-person";
import {
  DeletionValidationError,
  HasLinkedActivityError,
  finishFamilyMemberDeletion,
  requestFamilyMemberDeletion,
} from "@/lib/lifecycle/coordinator";
import { recorded } from "@/lib/inputs/record";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

class SelfProfileConflict extends Error {}

export const PATCH = recorded("detail", "family", async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
  try {
    const ctx = await requireHouseholdOwnerContext(request);
    const elsewhere = anotherHouseholdIsOpen(ctx.householdId, request.nextUrl.searchParams.get("household"));
    if (elsewhere) return elsewhere;
    const { id } = await context.params;
    if (!isUuid(id)) return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    const body = (await request.json().catch(() => ({}))) as { displayName?: string; relationship?: string; dateOfBirth?: string | null; preferredName?: string | null; notes?: string | null; sex?: unknown };
    // Not sent (an older page): what is stored is kept.
    const sex = parseSex(body.sex);
    if (sex === "invalid") return NextResponse.json({ error: "Choose female, male or prefer not to say." }, { status: 400 });
    if (!body.displayName?.trim() || !body.relationship?.trim()) return NextResponse.json({ error: "Full name and relationship are required" }, { status: 400 });
    if (body.displayName.trim().length > 200) return NextResponse.json({ error: "That name is too long." }, { status: 400 });
    if (body.relationship.trim().length > 100) return NextResponse.json({ error: "That relationship is too long." }, { status: 400 });
    if (body.preferredName && body.preferredName.trim().length > 100) return NextResponse.json({ error: "That preferred name is too long." }, { status: 400 });
    if (body.notes && body.notes.trim().length > 2000) return NextResponse.json({ error: "That note is too long." }, { status: 400 });
    if (body.dateOfBirth && !isValidDateString(body.dateOfBirth)) return NextResponse.json({ error: "That date of birth isn't valid." }, { status: 400 });
    // A year before 1900 is a typo ("1917" for "2017"), never a living member (Critic on #527).
    if (body.dateOfBirth && body.dateOfBirth < "1900-01-01") return NextResponse.json({ error: "Check the year of that date of birth." }, { status: 400 });
    // Round 5: a date of birth cannot be in the future (compared as calendar
    // dates; a day of slack keeps every time zone's "today" valid).
    if (body.dateOfBirth && body.dateOfBirth > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) return NextResponse.json({ error: "A date of birth can't be in the future." }, { status: 400 });

    const member = await createUserSupabaseClient(ctx.userId, async (client) => {
      if (body.relationship!.trim().toLowerCase() === "self") {
        const existingSelf = await client.query<{ id: string }>(
          `SELECT id FROM family_members WHERE account_id=$1 AND relationship='self' AND id<>$2 AND ${activePredicate()}`,
          [ctx.householdId, id],
        );
        if (existingSelf.rows.length) throw new SelfProfileConflict();
      }
      const result = await client.query(
        `UPDATE family_members
            SET display_name=$1,relationship=$2,date_of_birth=$3,preferred_name=$4,notes=$5,updated_at=now()
          WHERE id=$6 AND account_id=$7 AND ${activePredicate()}
          RETURNING id,display_name,relationship,date_of_birth::text,preferred_name,notes`,
        [body.displayName!.trim(), body.relationship!.trim(), body.dateOfBirth || null, body.preferredName?.trim() || null, body.notes?.trim() || null, id, ctx.householdId],
      );
      const row = (result.rows[0] ?? null) as Record<string, unknown> | null;
      if (row && await hasSexColumn(client)) {
        if (sex !== undefined) await client.query(`UPDATE family_members SET sex=$1 WHERE id=$2 AND account_id=$3`, [sex, id, ctx.householdId]);
        row.sex = sex !== undefined ? sex : (await client.query<{ sex: string | null }>(`SELECT sex FROM family_members WHERE id=$1 AND account_id=$2 AND ${activePredicate()}`, [id, ctx.householdId])).rows[0]?.sex ?? null;
      }
      return row;
    });
    if (!member) return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    // A name put right may be the one their papers print. The change is saved whatever happens here.
    await linkPapersNaming(ctx.householdId, id).catch((error) => console.warn("Linking papers to a renamed person failed:", error instanceof Error ? error.message : error));
    return NextResponse.json({ member });
  } catch (error) {
    if (error instanceof SelfProfileConflict) {
      return NextResponse.json(
        { error: "This household already has a profile marked \"self\". Use a different relationship for this person." },
        { status: 409 },
      );
    }
    return routeErrorResponse(error);
  }
});

// There is no UI or API path to undo an accidental "+ Add person" (a typo, a
// duplicate, a one-off test profile) once it's on the household list -- this
// closes that gap. Deletion is refused, rather than cascaded, whenever the
// profile has any real activity attached (an uploaded policy, chat history,
// a claim, a coverage rule, a premium record): silently cascading a delete
// through a family member's policy documents and claim history in a family
// insurance app is exactly the kind of data loss that must never be a single
// click, so those profiles are left for the person to explicitly clear out
// (remove the documents/history) before the profile itself can go. An
// accepted deletion is a recoverable pending_deletion transition (CAS state
// machine, idempotent, audited), not an immediate row delete.
/** D15 (Wave 2 adversarial audit): family-member deletion now goes through
 * the shared lifecycle coordinator (lib/lifecycle/coordinator.ts) instead
 * of an inline hard DELETE -- idempotency, deletion-audit-log recording,
 * and the "reject when linked activity exists" check are all centralized
 * there (HasLinkedActivityError), rather than duplicated per route. */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireHouseholdOwnerContext(request);
    const elsewhere = anotherHouseholdIsOpen(ctx.householdId, request.nextUrl.searchParams.get("household"));
    if (elsewhere) return elsewhere;
    const { id } = await context.params;
    if (!isUuid(id)) return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    const idempotencyKey = request.headers.get("idempotency-key") || `delete:${id}`;
    const outcome = await createUserSupabaseClient(ctx.userId, async (client) => {
      try {
        return await requestFamilyMemberDeletion({ client, accountId: ctx.householdId, actorUserId: ctx.userId, familyMemberId: id, reasonCategory: "user_requested", idempotencyKey });
      } catch (error) {
        if (error instanceof DeletionValidationError) return null;
        throw error;
      }
    });
    if (!outcome) return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    if (outcome.status === "accepted") {
      await finishFamilyMemberDeletion({ accountId: ctx.householdId, actorUserId: ctx.userId, familyMemberId: id, deletionRequestId: outcome.deletionRequestId });
    }
    return NextResponse.json({ ok: true, deletionRequestId: outcome.deletionRequestId, status: outcome.status === "accepted" ? "completed" : outcome.status });
  } catch (error) {
    if (error instanceof HasLinkedActivityError) {
      return NextResponse.json(
        { error: "This profile has linked documents or activity, so it can't be deleted. Remove those first." },
        { status: 409 },
      );
    }
    return routeErrorResponse(error);
  }
}
