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
export function endPassedFor(items: readonly Counted[], policies: readonly Pick<PolicyDate, "state" | "documentIds" | "endsText" | "shortTerm" | "maturesOnEnd" | "severalPolicies">[]): Map<string, string> {
  const asked = policies.filter((p) => p.state === "renewal_due" && !!p.endsText && !p.shortTerm && !p.maturesOnEnd && !p.severalPolicies);
  const out = new Map<string, string>();
  for (const item of items) {
    // The document the premium was read from decides; the policy it is filed under only when that is not known.
    const doc = item.record_doc_id ?? item.policy_id;
    const ends = [...new Set(asked.filter((p) => !!doc && p.documentIds.includes(doc)).map((p) => p.endsText!))];
    if (ends.length === 1) out.set(item.id, ends[0]);
  }
  return out;
}

/** endPassedFor over the person's policy dates, read only when one of these premiums' documents prints an end that has
 * passed: a person whose policies all run on costs one small query. */
export async function premiumEndsPassed(accountId: string, memberId: string, items: readonly Counted[], covers: readonly { endDate?: string | null; source: { documentId: string } }[] | null): Promise<Map<string, string>> {
  const ids = [...new Set(items.map((i) => i.record_doc_id ?? i.policy_id).filter((x): x is string => !!x))];
  if (!ids.length) return new Map();
  const today = singaporeDay(new Date());
  const inTable = (covers ?? []).some((c) => { const d = dayOf(c.endDate ?? null); return d != null && d < today && ids.includes(c.source.documentId); });
  if (!inTable) {
    const { rows } = await query<{ id: string }>(`SELECT id::text AS id FROM policies WHERE account_id=$1 AND ${activePredicate()} AND id=ANY($2::uuid[]) AND renewal_or_expiry_date < $3::date LIMIT 1`,
      [accountId, ids, new Date(today * 86_400_000).toISOString().slice(0, 10)]);
    if (!rows.length) return new Map();
  }
  return endPassedFor(items, (await loadPolicyDates(accountId, memberId)).policies);
}
