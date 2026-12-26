/** A trip's cover once the trip is over (live check, 22 to 26 Dec: Home and the cover's page said "Covered" for a trip that
 * ended on 4 October). A printed end date never ends a policy that may have been renewed: the household is asked, and its
 * card stays "Covered" until they answer. A trip is not renewed, so there is nothing to wait for: its card says "Ended
 * <date>" in place of "Covered". The card, its amounts and its documents stay: something that happened on the trip may
 * still be claimed.
 *
 * Which policies those are is decided by the dates Home's Policy dates list shows (lib/policies/policy-dates.ts): one short
 * printed term that has passed, with no payment, renewal or newer paper after it. Only a paper that is itself travel cover:
 * a short motor or medical plan may be renewed. Fails toward "Covered". Pure.
 *   Test: scripts/coverage/trip-ended-test.ts */
import type { TileDocuments } from "@/lib/coverage/not-started";
import { REFERENCE_DOCUMENT_ROLES, SCHEME_NAME, travelName } from "@/lib/coverage/table-figures";
import { planTileOf } from "@/lib/insurance";
import { canonicalInsurer } from "@/lib/policies/insurer-name";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";

export type EndedTrip = { text: string; day: string };
type Paper = { id: string; policy_type: string | null; product_name: string | null; policy_number: string | null; document_role: string | null; insurer: string | null; effective_date: string | null; renewal_or_expiry_date: string | null };
type Dated = Pick<PolicyDate, "state" | "documentIds" | "endsOn" | "endsText" | "daysLeft" | "shortTerm" | "severalPolicies" | "nextTerm" | "maturesOnEnd" | "personEnd">;
const numberKey = (n: string | null) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** A paper of travel cover, by its stored type or its product's name; never a scheme's, whose cover goes on. */
export const travelPaper = (p: Pick<Paper, "policy_type" | "product_name">): boolean =>
  !SCHEME_NAME.test(`${p.policy_type ?? ""} ${p.product_name ?? ""}`) && (planTileOf(p.policy_type) === "Travel" || travelName({ product: p.product_name }));

/** Papers that go with a policy and prove no cover of their own: a trip's wording or its purchase receipt. */
const ACCOMPANYING: ReadonlySet<string> = new Set([...REFERENCE_DOCUMENT_ROLES, "benefit_guide", "premium_receipt"]);
/** The tile documents of trips that are over, each with its last day as printed. A paper outside the policy's own goes with
 * the trip by the same printed number, never one another of the person's policies prints; and a travel wording or receipt
 * that prints no number and no later day, from the same insurer, goes with it too. */
export function endedTrips(policies: readonly Dated[], papers: readonly Paper[]): Map<string, EndedTrip> {
  const out = new Map<string, EndedTrip>();
  const byId = new Map(papers.map((p) => [p.id, p]));
  // The day after the last one is still that last day somewhere: nothing is said until it has passed everywhere.
  const over = (p: Dated) => p.state === "renewal_due" && !!p.shortTerm && !p.severalPolicies && !p.nextTerm && !p.maturesOnEnd && !p.personEnd && !!p.endsOn && !!p.endsText && (p.daysLeft ?? 0) < -1;
  const trips = policies.filter((p) => over(p) && p.documentIds.some((id) => { const d = byId.get(id); return !!d && travelPaper(d); }));
  const others = policies.filter((p) => !trips.includes(p));
  const numbers = (list: readonly Dated[]) => new Set(list.flatMap((p) => p.documentIds).map((id) => numberKey(byId.get(id)?.policy_number ?? null)).filter(Boolean));
  const kept = new Set(others.flatMap((p) => p.documentIds)), keptNumbers = numbers(others);
  for (const trip of trips) {
    const own = numbers([trip]), insurers = new Set(trip.documentIds.map((id) => byId.get(id)?.insurer).filter((n): n is string => !!n).map((n) => canonicalInsurer(n)).filter(Boolean));
    for (const paper of papers) {
      const key = numberKey(paper.policy_number);
      const later = [paper.effective_date, paper.renewal_or_expiry_date].some((d) => d && (dayOf(d) ?? Infinity) > dayOf(trip.endsOn)!);
      const loose = !key && ACCOMPANYING.has(paper.document_role ?? "") && travelPaper(paper) && !later && !!paper.insurer && insurers.has(canonicalInsurer(paper.insurer));
      if (kept.has(paper.id) || (!trip.documentIds.includes(paper.id) && !(key.length >= 5 && own.has(key) && !keptNumbers.has(key)) && !loose)) continue;
      const before = out.get(paper.id);
      if (!before || before.day < trip.endsOn!) out.set(paper.id, { text: trip.endsText!, day: trip.endsOn! });
    }
  }
  return out;
}

/** The day all of these documents' trips were over (the last of them), or null when one of them is no ended trip. */
export function allEnded(ids: readonly (string | null | undefined)[], ended: ReadonlyMap<string, EndedTrip>): string | null {
  const days = ids.map((id) => (id ? ended.get(id) : undefined));
  if (!days.length || days.some((d) => !d)) return null;
  return days.reduce((a, b) => (b!.day > a!.day ? b : a))!.text;
}

/** The categories whose every document is a trip that is over, each with the last day printed. */
export function endedCategories(t: TileDocuments, ended: ReadonlyMap<string, EndedTrip>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [category, ids] of t.docs) {
    const text = t.untied.has(category) ? null : allEnded([...ids], ended);
    if (text) out.set(category, text);
  }
  return out;
}

/** The tile documents without those of trips that are over: a tile left with a trip still to come says when that one starts. */
export function withoutEnded(t: TileDocuments, ended: ReadonlyMap<string, EndedTrip>): TileDocuments {
  return { untied: t.untied, docs: new Map([...t.docs].map(([category, ids]) => [category, new Set([...ids].filter((id) => !ended.has(id)))])) };
}

/** A tile's policy names beside cover in force, without a trip that is over: "+ 1 more" counts what covers now. The cover's
 * own page still lists it, with its end. */
export function namesInForce(names: ReadonlyMap<string, string>, docs: ReadonlyMap<string, ReadonlySet<string | null>> | undefined, ended: ReadonlyMap<string, EndedTrip>): Map<string, string> {
  return new Map([...names].filter(([key]) => !allEnded([...(docs?.get(key) ?? [])], ended)));
}

/** A tile's parts beside cover in force: one of a trip that is over says so, and the total is what covers now. A total that
 * is not the plain sum of the parts can't have one taken out of it, so none is given (as partsWithStarts). */
export function partsWithEnds<P extends { amount: number | null }>(parts: P[], total: number | null, docsOf: (part: P) => readonly (string | null | undefined)[] | undefined, ended: ReadonlyMap<string, EndedTrip>): { parts: (P & { endedText?: string })[]; total: number | null; over: boolean } {
  const out = parts.map((p): P & { endedText?: string } => { const end = allEnded(docsOf(p) ?? [], ended); return end ? { ...p, endedText: end } : p; });
  const now = out.filter((p) => !p.endedText);
  if (now.length === out.length) return { parts, total, over: false };
  const sum = (list: { amount: number | null }[]) => list.reduce((t, p) => t + (p.amount ?? 0), 0);
  return { parts: out, total: total != null && now.length && Math.abs(sum(out) - total) < 0.005 && now.every((p) => p.amount != null) ? sum(now) : null, over: true };
}
