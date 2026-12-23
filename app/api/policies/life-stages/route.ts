import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isUuid } from "@/lib/db/client";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { loadPolicyDates } from "@/lib/policies/policy-dates-load";
import { openingPersonId } from "@/lib/family/opening-person";
import { lifeStages, type LifeCover, type LifeValueRow } from "@/lib/policies/life-stages";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { maskShownText } from "@/lib/chat/identity-numbers";
import { personDocumentsRead } from "@/lib/policies/person-documents-read";

/** One person's policies across the stages of their life (lib/policies/life-stages.ts), for the Life stages page. Read from
 * stored documents, readings and premium records only: no model call. Members may view it (DC 18 Nov). */
export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireHouseholdContext(request);
    const requested = new URL(request.url).searchParams.get("member") ?? "";
    // With no person asked for, open where Home opens: the owner, or the first person with a document when the owner has none.
    const loaded = await loadPolicyDates(ctx.householdId, isUuid(requested) ? requested : await openingPersonId(ctx.householdId));
    // A renewal not started yet is placed on the schedule in force, the policy the dates list keeps (Critic, PR 1053).
    const covers: LifeCover[] = (loaded.table?.covers ?? []).map((c) => ({ documentId: loaded.inForceDoc?.get(c.source.documentId) ?? c.source.documentId, coverKey: c.coverKey, name: c.cover || c.product || "",
      premiumEndDate: c.premiumEndDate ?? null, premiumTerm: c.premiumTerm ?? null, maturityDate: c.maturityDate ?? null, page: c.source.page ?? null }));
    const values: LifeValueRow[] = (loaded.table?.rows ?? []).flatMap((r) => r.valueAt && (r.figure.kind === "value" || r.figure.kind === "projected")
      ? [{ coverKey: r.coverKey, benefit: r.benefit, column: r.column, amount: r.figure.amount, currency: r.figure.currency, kind: r.figure.kind, basis: r.figure.kind === "projected" ? r.figure.basis : undefined,
          age: r.valueAt.age, policyYear: r.valueAt.policyYear, rate: r.valueAt.rate, repeatedAt: r.repeatedAt, documentId: r.source.documentId, document: r.source.document, page: r.source.page }] : []);
    const stages = lifeStages({ dates: loaded.policies, covers, values, dateOfBirth: loaded.dateOfBirth, today: singaporeDay(new Date()) });
    // Nothing to show although this person's documents were read: the page says that, not "No policies on file… Upload"
    // (TE2 round 78 #3). Counted only when the page would be empty.
    const onFile = loaded.memberId && !stages.policies.length ? await personDocumentsRead(ctx.householdId, loaded.memberId) : 0;
    // Every document of theirs still being read: the page says so, never "No policies on file… Upload" (TE2 on #1287).
    const reading = !stages.policies.length ? loaded.reading ?? 0 : 0;
    return NextResponse.json(maskShownText({ member: loaded.memberId ? { id: loaded.memberId, name: loaded.name } : null, ...stages, onFile, reading }));
  } catch (error) {
    const response = routeErrorResponse(error);
    if (response.status === 500) return NextResponse.json({ error: "Life stages are unavailable" }, { status: 500 });
    return response;
  }
}
