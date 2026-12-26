import { ageWords } from "@/lib/family/age-words";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isUuid } from "@/lib/db/client";
import { sharingReads } from "@/lib/db/once-per-request";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { loadPolicyDates } from "@/lib/policies/policy-dates-load";
import { withRenewalPayBy } from "@/lib/policies/renewal-pay-by";
import { paidNowFor } from "@/lib/policies/being-paid";
import { heldForOthers } from "@/lib/policies/held-for-others";
import { withOwnDays } from "@/lib/policies/own-days";
import { withCoverContinues } from "@/lib/policies/cover-continues";
import { withTripsOver } from "@/lib/policies/trips-over";
import { openingPersonId } from "@/lib/family/opening-person";
import { lifeStages, type LifeCover, type LifeValueRow } from "@/lib/policies/life-stages";
import { loadAgeLimits } from "@/lib/policies/age-limit";
import { endedPremiumsOf } from "@/lib/policies/premium-summary";
import { loadPrintedPayouts } from "@/lib/policies/printed-payouts";
import { loadPaidOnce } from "@/lib/policies/paid-once";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { personSaidDied } from "@/lib/family/said-died";
import { maskShownText } from "@/lib/chat/identity-numbers";
import { notFullyRead } from "@/lib/policies/not-fully-read";
import { personDocumentsRead } from "@/lib/policies/person-documents-read";
import { maturityNoticesFor, numbersOfDocuments, placeMaturityNotices } from "@/lib/policies/maturity-notice";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

/** One person's policies across the stages of their life (lib/policies/life-stages.ts), for the Life stages page. Read from
 * stored documents, readings and premium records only: no model call. Members may view it (DC 18 Nov). */
export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;
export const maxDuration = 30;

export async function GET(request: NextRequest) { return sharingReads(() => stagesFor(request)); }
async function stagesFor(request: NextRequest) {
  try {
    const ctx = await requireHouseholdContext(request);
    const requested = new URL(request.url).searchParams.get("member") ?? "";
    // With no person asked for, open where Home opens: the owner, or the first person with a document when the owner has none.
    const loaded = await loadPolicyDates(ctx.householdId, isUuid(requested) ? requested : await openingPersonId(ctx.householdId));
    loaded.policies = await withTripsOver(ctx.householdId, loaded.policies).catch(() => loaded.policies);
    if (loaded.policies.some((p) => p.state === "no_date")) loaded.policies = await withRenewalPayBy(ctx.householdId, loaded.policies, singaporeDay(new Date())).catch(() => loaded.policies);
    if (loaded.memberId) loaded.policies = await withOwnDays(ctx.householdId, loaded.policies, { id: loaded.memberId, name: loaded.name ?? "", relationship: loaded.relationship ?? null, dateOfBirth: loaded.dateOfBirth }, singaporeDay(new Date())).catch(() => loaded.policies);
    if (loaded.memberId) loaded.policies = await withCoverContinues(ctx.householdId, loaded.memberId, loaded.policies).catch(() => loaded.policies);
    // A renewal not started yet is placed on the schedule in force, the policy the dates list keeps (Critic, PR 1053).
    const covers: LifeCover[] = (loaded.table?.covers ?? []).map((c) => ({ documentId: loaded.inForceDoc?.get(c.source.documentId) ?? c.source.documentId, coverKey: c.coverKey, name: c.cover || c.product || "",
      premiumEndDate: c.premiumEndDate ?? null, premiumTerm: c.premiumTerm ?? null, maturityDate: c.maturityDate ?? null, page: c.source.page ?? null }));
    const values: LifeValueRow[] = (loaded.table?.rows ?? []).flatMap((r) => r.valueAt && (r.figure.kind === "value" || r.figure.kind === "projected")
      ? [{ coverKey: r.coverKey, benefit: r.benefit, column: r.column, amount: r.figure.amount, currency: r.figure.currency, kind: r.figure.kind, basis: r.figure.kind === "projected" ? r.figure.basis : undefined,
          age: r.valueAt.age, policyYear: r.valueAt.policyYear, rate: r.valueAt.rate, repeatedAt: r.repeatedAt, documentId: r.source.documentId, document: r.source.document, page: r.source.page }] : []);
    const today = singaporeDay(new Date());
    const paidOnce = await loadPaidOnce(ctx.householdId, loaded.policies.flatMap((p) => p.documentIds), (loaded.table?.covers ?? []).map((c) => ({
      documentId: loaded.inForceDoc?.get(c.source.documentId) ?? c.source.documentId, premium: c.premium, frequency: c.premiumFrequency }))).catch(() => undefined);
    // A policy its document prints as paid up, as Premiums reads it (TE2 round 163 #3: "No end, premium or maturity date was found").
    const premiumsOver = await endedPremiumsOf(ctx.householdId, loaded.policies.flatMap((p) => p.documentIds)).catch(() => undefined);
    // A letter on file says this person has died: no ages, timeline or stages to come (TE2 round 158 #4).
    const saidDied = !!loaded.memberId && await personSaidDied(ctx.householdId, loaded.memberId, loaded.displayName).catch(() => false);
    const stages = lifeStages({ dates: loaded.policies, covers, values, dateOfBirth: saidDied ? null : loaded.dateOfBirth, today, paidOnce, paidUp: premiumsOver?.paidUp, premiumYearsOver: premiumsOver?.yearsOver,
      ageLimits: await loadAgeLimits(ctx.householdId, loaded.policies.flatMap((p) => p.documentIds)).catch(() => undefined), relationship: loaded.relationship,
      // Cash the schedule prints as paid on a day to come (TE2 round 169 #2); none for someone a letter says has died.
      payouts: saidDied ? undefined : await loadPrintedPayouts(ctx.householdId, loaded.policies.flatMap((p) => p.documentIds), today).catch(() => undefined) });
    // A coming maturity printed only on the insurer's notice (TE2 round 143 #1): its date and its own payout lines, as
    // printed. One about a policy above is said with that policy, never twice (TE2 round 161 #1).
    const notices = loaded.memberId ? await maturityNoticesFor(ctx.householdId, loaded.memberId, today).catch(() => []) : [];
    const matures = stages.policies.flatMap((p) => (p.matures ? [{ key: p.key, insurer: p.insurer, on: p.matures.on, documentIds: loaded.policies.find((d) => d.key === p.key)?.documentIds ?? [] }] : []));
    const numbers = notices.length && matures.length ? await numbersOfDocuments(ctx.householdId, matures.flatMap((p) => p.documentIds)).catch(() => new Map<string, string | null>()) : new Map<string, string | null>();
    const placed = placeMaturityNotices(notices, matures.map((p) => ({ ...p, numbers: p.documentIds.map((id) => numbers.get(id) ?? null) })));
    const maturing = placed.alone.map((n) => ({ name: n.product_name?.trim() || null, insurer: n.insurer, on: n.on, onText: dayText(dayOf(n.on)!), payout: n.payout }));
    stages.policies = stages.policies.map((p) => (placed.withPolicy.has(p.key) ? { ...p, maturityNotice: placed.withPolicy.get(p.key) } : p));
    // Nothing to show although this person's documents were read: the page says that, not "No policies on file… Upload"
    // (TE2 round 78 #3). Counted only when the page would be empty.
    const onFile = loaded.memberId && !stages.policies.length ? await personDocumentsRead(ctx.householdId, loaded.memberId) : 0;
    // Theirs, on file and not read (TE2 round 172 #2). Asked only when the page would be empty.
    const unread = loaded.memberId && !stages.policies.length && !onFile ? await notFullyRead(ctx.householdId, loaded.memberId).catch(() => null) : null;
    const notRead = unread?.count ? { count: unread.count, failed: unread.neverRead ?? 0, locked: unread.locked ?? 0 } : null;
    // Policies of theirs still being read: the page says so, never "No policies on file… Upload" (TE2 on #1287), and never
    // nothing at all beside the policies it does show (TE2 round 147 #4: a whole life policy missing with no word).
    const reading = loaded.reading ?? 0;
    // A helper's policy this person holds: its end day was on no page (TE2 round 203 #3).
    const held = loaded.memberId && !saidDied ? (await heldForOthers(ctx.householdId, today).catch(() => [])).flatMap((h) => (h.holderId === loaded.memberId && h.endsText ? [{ name: h.name, endsText: h.endsText, ended: h.ended, open: h.open }] : [])) : [];
    // Money an insurer pays this person month by month, and when it stops, in its letter's own words (TE2 round 209 #3).
    const paidNow = loaded.memberId && !saidDied ? await paidNowFor(ctx.householdId, { id: loaded.memberId, name: loaded.displayName ?? "" }, today).catch(() => []) : [];
    // A baby under one: the heading says the age in words, as Family does ("3 weeks old"), not "age 0" (TE2 round 150 #3).
    const babyAge = stages.age === 0 ? ageWords(loaded.dateOfBirth ? String(loaded.dateOfBirth).slice(0, 10) : null, new Date(today * 86_400_000).toISOString().slice(0, 10)) : null;
    return NextResponse.json(maskShownText({ member: loaded.memberId ? { id: loaded.memberId, name: loaded.name } : null, maturing, ...(babyAge ? { babyAge } : {}), ...(saidDied ? { saidDied } : {}), ...(notRead ? { notRead } : {}), ...(held.length ? { held } : {}), ...(paidNow.length ? { paidNow } : {}), ...stages, onFile, reading }));
  } catch (error) {
    const response = routeErrorResponse(error);
    if (response.status === 500) return NextResponse.json({ error: "Life stages are unavailable" }, { status: 500 });
    return response;
  }
}
