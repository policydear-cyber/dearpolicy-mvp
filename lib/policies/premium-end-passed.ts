import { query } from "@/lib/db/client";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";
import { loadPolicyDates } from "@/lib/policies/policy-dates-load";

/** A counted premium whose policy's printed end has passed while Home still asks "Renewed?": the premium stays counted
 * (every policy is in force until the household says otherwise, DC 31 Oct), and its row says so, or last year's car policy
 * reads as a cost paid today (TE2 round 151 #2). */
type Counted = { id: string; policy_id?: string | null; record_doc_id?: string | null };

/** Each counted premium's printed end as Home prints it, by the premium's id. Only what Home asks "Renewed?" about: never a
 * trip or a matured plan, nor a document that prints several policies, whose dates are not told apart. Pure. */
export function endPassedFor(items: readonly Counted[], policies: readonly Pick<PolicyDate, "state" | "documentIds" | "endsText" | "shortTerm" | "schoolYear" | "maturesOnEnd" | "severalPolicies">[]): Map<string, string> {
  const asked = policies.filter((p) => p.state === "renewal_due" && !!p.endsText && (!p.shortTerm || !!p.schoolYear) && !p.maturesOnEnd && !p.severalPolicies);
  const out = new Map<string, string>();
  for (const item of items) {
    // The document the premium was read from decides; the policy it is filed under only when that is not known.
    const doc = item.record_doc_id ?? item.policy_id;
    const ends = [...new Set(asked.filter((p) => !!doc && p.documentIds.includes(doc)).map((p) => p.endsText!))];
    if (ends.length === 1) out.set(item.id, ends[0]);
  }
  return out;
}

/** Each counted premium whose policy has not started, with its first day as printed (TE2 round 190 #3: "Total each month S$148"
 * held a plan starting in February and nothing said so). A first premium is due before cover starts, so it stays counted.
 * Never a policy any part of which has started, nor a document that prints several policies. Pure. */
export function startsLaterFor(items: readonly Counted[], policies: readonly Pick<PolicyDate, "documentIds" | "startsText" | "noneStarted" | "severalPolicies">[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const item of items) {
    const doc = item.record_doc_id ?? item.policy_id;
    const its = policies.filter((p) => !!doc && p.documentIds.includes(doc)), starts = [...new Set(its.map((p) => p.startsText))];
    if (its.length && starts.length === 1 && starts[0] && its.every((p) => p.noneStarted && !p.severalPolicies)) out.set(item.id, starts[0]);
  }
  return out;
}

/** endPassedFor and startsLaterFor over the person's policy dates, read only when one of these premiums' documents prints an
 * end that has passed or a start still to come: a person whose policies all run costs one small query. */
export async function premiumDays(accountId: string, memberId: string, items: readonly Counted[], covers: readonly { endDate?: string | null; startDate?: string | null; source: { documentId: string } }[] | null): Promise<{ passed: Map<string, string>; starts: Map<string, string> }> {
  const none = { passed: new Map<string, string>(), starts: new Map<string, string>() };
  const ids = [...new Set(items.map((i) => i.record_doc_id ?? i.policy_id).filter((x): x is string => !!x))];
  if (!ids.length) return none;
  const today = singaporeDay(new Date());
  const inTable = (covers ?? []).some((c) => { const end = dayOf(c.endDate ?? null), start = dayOf(c.startDate ?? null); return ((end != null && end < today) || (start != null && start > today)) && ids.includes(c.source.documentId); });
  if (!inTable) {
    const { rows } = await query<{ id: string }>(`SELECT id::text AS id FROM policies WHERE account_id=$1 AND ${activePredicate()} AND id=ANY($2::uuid[]) AND (renewal_or_expiry_date < $3::date OR effective_date > $3::date) LIMIT 1`,
      [accountId, ids, new Date(today * 86_400_000).toISOString().slice(0, 10)]);
    if (!rows.length) return none;
  }
  const { policies } = await loadPolicyDates(accountId, memberId);
  return { passed: endPassedFor(items, policies), starts: startsLaterFor(items, policies) };
}
