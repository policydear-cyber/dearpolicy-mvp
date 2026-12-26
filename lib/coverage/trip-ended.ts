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
export type Paper = { id: string; policy_type: string | null; product_name: string | null; policy_number: string | null; document_role: string | null; insurer: string | null; effective_date: string | null; renewal_or_expiry_date: string | null };
type Dated = Pick<PolicyDate, "state" | "documentIds" | "endsOn" | "endsText" | "daysLeft" | "shortTerm" | "severalPolicies" | "nextTerm" | "maturesOnEnd" | "personEnd"> & Partial<Pick<PolicyDate, "name" | "insurer" | "startedOn" | "startedText" | "openEnded">>;
const numberKey = (n: string | null) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** A paper of travel cover, by its stored type or its product's name; never a scheme's, whose cover goes on. */
export const travelPaper = (p: Pick<Paper, "policy_type" | "product_name">): boolean =>
  !SCHEME_NAME.test(`${p.policy_type ?? ""} ${p.product_name ?? ""}`) && (planTileOf(p.policy_type) === "Travel" || travelName({ product: p.product_name }));

/** Travel cover that is no one trip and may be renewed, by its name: a half-yearly multi-trip plan, a monthly plan for
 * someone living abroad, a student's (Critic). */
const MAY_RENEW = /\b(?:annual|yearly|year[\s-]?round|multi(?:ple)?[\s-]?trips?|half[\s-]?year\w*|(?:six|6|three|3)[\s-]?months?|monthly|quarterly|subscription|renew\w*|frequent|expat\w*|nomads?|long[\s-]?stay|stud(?:y|ents?))\b/i;
/** A trip's own cover, paid once whether or not its paper says so: a product whose name says "trip", for a hundred
 * days at most; never a plan that may be renewed or paid monthly. A plan named only "Travel" is not known to be one trip. Days are day numbers. */
export function oneTrip(product: string | null | undefined, start: number | null, end: number | null): boolean {
  if (!product || start == null || end == null || end < start || SCHEME_NAME.test(product) || MAY_RENEW.test(product) || !travelName({ product })) return false;
  return /\btrip\b/i.test(product) && end - start <= 100;
}
/** A policy whose papers start a term or more before its last one did was renewed once: it may be again. A receipt from the
 * weeks before a trip is no earlier term. */
const EARLIER_TERM_DAYS = 80;
const renewedBefore = (p: Dated) => { const first = dayOf(p.startedOn), last = dayOf(p.startedText); return first != null && last != null && last - first >= EARLIER_TERM_DAYS; };
/** Travel cover that may go on after its printed end, by its papers' names or an earlier term on file. */
export const mayRenewTravel = (p: Dated, own: readonly Pick<Paper, "policy_type" | "product_name">[]): boolean =>
  renewedBefore(p) || MAY_RENEW.test([p.name, ...own.flatMap((d) => [d.policy_type, d.product_name])].filter(Boolean).join(" \u00b7 "));
/** One insurer, printed short on one paper and in full on another: "FWD" on a wording, "FWD Singapore Pte Ltd" on the
 * certificate. The shorter name is the whole start of the longer one, so "Kestrel Life" is not "Kestrel General". */
const insurerWords = (n: string) => n.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(?:the|pte|ltd|limited|private|co|company|inc|plc|sdn|bhd|berhad|llc)$/.test(w));
const oneInsurer = (a: string | null | undefined, b: string | null | undefined): boolean => {
  if (!a || !b) return false;
  if (canonicalInsurer(a) === canonicalInsurer(b)) return true;
  const [short, long] = [insurerWords(a), insurerWords(b)].sort((x, y) => x.length - y.length);
  return short.join("").length >= 3 && short.every((w, i) => long[i] === w);
};
/** Another travel policy of the same insurer on file that runs past the trip's end and started before it was over, printing
 * no number that Home knows of: an extension the insurer sent on a page of its own. */
const extended = (p: Dated, all: readonly Dated[], number: (p: Dated) => boolean) => all.some((o) => o !== p && oneInsurer(o.insurer, p.insurer) && !!o.endsOn
  && dayOf(o.endsOn)! > dayOf(p.endsOn)! && (dayOf(o.startedOn) ?? -Infinity) <= dayOf(p.endsOn)! + 1 && (dayOf(o.startedOn) ?? Infinity) > (dayOf(p.startedText) ?? -Infinity) && number(o));

/** Papers that go with a policy and prove no cover of their own: a trip's wording or its purchase receipt. */
const ACCOMPANYING: ReadonlySet<string> = new Set([...REFERENCE_DOCUMENT_ROLES, "benefit_guide", "premium_receipt"]);
/** The tile documents of trips that are over, each with its last day as printed. A paper outside the policy's own goes with
 * the trip by the same printed number, never one another of the person's policies prints; and a travel wording or receipt
 * that prints no number and no later day, from the same insurer, goes with it too. */
export function endedTrips(policies: readonly Dated[], papers: readonly Paper[]): Map<string, EndedTrip> {
  const out = new Map<string, EndedTrip>();
  const byId = new Map(papers.map((p) => [p.id, p]));
  // The day after the last one is still that last day somewhere: nothing is said until it has passed everywhere.
  const over = (p: Dated) => p.state === "renewal_due" && !!p.shortTerm && !p.severalPolicies && !p.nextTerm && !p.maturesOnEnd && !p.personEnd && !!p.endsOn && !!p.endsText && (p.daysLeft ?? 0) < -1 && !p.openEnded && !mayRenewTravel(p, p.documentIds.flatMap((id) => byId.get(id) ?? []))
    && !extended(p, policies, (o) => !o.documentIds.some((id) => numberKey(byId.get(id)?.policy_number ?? null)));
  const trips = policies.filter((p) => over(p) && p.documentIds.some((id) => { const d = byId.get(id); return !!d && travelPaper(d); }));
  const others = policies.filter((p) => !trips.includes(p));
  const numbers = (list: readonly Dated[]) => new Set(list.flatMap((p) => p.documentIds).map((id) => numberKey(byId.get(id)?.policy_number ?? null)).filter(Boolean));
  // A wording filed as a policy of its own, with no date on it, is held back by nothing: it still goes with its trip below
  // (the live check of 26 Dec: an insurer's wording had its own "no date" row in Policy dates).
  // Not a receipt on its own: it may be for the next trip, its day unread.
  const kept = new Set(others.filter((p) => !(p.state === "no_date" && p.documentIds.length === 1 && ACCOMPANYING.has(byId.get(p.documentIds[0])?.document_role ?? "") && byId.get(p.documentIds[0])?.document_role !== "premium_receipt")).flatMap((p) => p.documentIds)), keptNumbers = numbers(others);
  for (const trip of trips) {
    const own = numbers([trip]), insurers = trip.documentIds.map((id) => byId.get(id)?.insurer);
    for (const paper of papers) {
      const key = numberKey(paper.policy_number);
      const later = [paper.effective_date, paper.renewal_or_expiry_date].some((d) => d && (dayOf(d) ?? Infinity) > dayOf(trip.endsOn)!);
      const loose = !key && ACCOMPANYING.has(paper.document_role ?? "") && travelPaper(paper) && !MAY_RENEW.test(`${paper.policy_type ?? ""} \u00b7 ${paper.product_name ?? ""}`) && !later && insurers.some((n) => oneInsurer(n, paper.insurer));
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
