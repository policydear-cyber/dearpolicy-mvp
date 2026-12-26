import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isUuid } from "@/lib/db/client";
import { sharingReads } from "@/lib/db/once-per-request";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { requireHouseholdOwner, NotHouseholdOwnerError } from "@/lib/household/repo";
import { loadPolicyDates } from "@/lib/policies/policy-dates-load";
import { withTripsOver } from "@/lib/policies/trips-over";
import { withRenewalPayBy } from "@/lib/policies/renewal-pay-by";
import { withOwnDays } from "@/lib/policies/own-days";
import { withCoverContinues } from "@/lib/policies/cover-continues";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { maskShownText } from "@/lib/chat/identity-numbers";

/** When each of a person's policies ends (lib/policies/policy-dates.ts), for Home's "Policy dates" list. Read from stored
 * documents, readings and premium records only: no model call. canAnswer: the signed-in person is the household's owner,
 * who alone may say "I didn't renew it" (Members view and ask only, DC 18 Nov), and sql/policy-not-renewed.sql is applied. */
export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;
export const maxDuration = 30;

export async function GET(request: NextRequest) { return sharingReads(() => dates(request)); }
async function dates(request: NextRequest) {
  try {
    const ctx = await requireHouseholdContext(request);
    const requested = new URL(request.url).searchParams.get("member") ?? "";
    const loaded = await loadPolicyDates(ctx.householdId, isUuid(requested) ? requested : null);
    const owner = await requireHouseholdOwner(ctx.userId, ctx.householdId).then(() => true, (e) => { if (e instanceof NotHouseholdOwnerError) return false; throw e; });
    // A trip that is over is asked nothing, as its card on Home says it ended.
    const dated = await withTripsOver(ctx.householdId, loaded.policies).catch(() => loaded.policies);
    // The day a renewal notice asks to be paid by (TE2 round 159 #1). The list still loads if this cannot be read.
    const paid = await withRenewalPayBy(ctx.householdId, dated, singaporeDay(new Date())).catch(() => dated);
    // The birthday a child's cover ends on, and the last day to change a plan, as its paper prints them (TE2 round 199).
    const dayed = !loaded.memberId ? paid : await withOwnDays(ctx.householdId, paid, { id: loaded.memberId, name: loaded.name ?? "", relationship: loaded.relationship ?? null, dateOfBirth: loaded.dateOfBirth }, singaporeDay(new Date())).catch(() => paid);
    // An insurer's letter that says the cover goes on past its printed end (TE2 round 204).
    const policies = !loaded.memberId ? dayed : await withCoverContinues(ctx.householdId, loaded.memberId, dayed).catch(() => dayed);
    return NextResponse.json(maskShownText({ memberId: loaded.memberId, policies, canAnswer: owner && loaded.answersReady }));
  } catch (error) {
    const response = routeErrorResponse(error);
    if (response.status === 500) return NextResponse.json({ error: "Policy dates are unavailable" }, { status: 500 });
    return response;
  }
}
