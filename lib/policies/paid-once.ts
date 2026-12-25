import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { isPaymentRecord } from "@/lib/policies/receipt-premium";
import { isOneOffPremium, paymentsPerYear } from "@/lib/policies/premium-summary";

/** Whether every premium a document prints is paid once ("single premium", "one-time"), by document id: true only when each
 * premium record read from it, and each cover's own printed premium, says so; false when any says anything else, or prints
 * no frequency. A document with no premium read is absent, and so is a receipt: it says how one payment was made, not how
 * the policy is paid ("one-time" on a yearly plan's receipt; Critic, 25 Dec). A receipt for a recurring payment ("monthly")
 * still says the policy is not paid once. The words are Premiums' own (isOneOffPremium), so Life stages
 * and Premiums never disagree (TE2 round 155 #3: an annuity bought with one payment read "Premiums: End not printed"
 * beside "paid once" on Premiums). */
export function paidOnceByDocument(premiums: readonly { documentId: string; frequency: string | null }[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const p of premiums) out.set(p.documentId, (out.get(p.documentId) ?? true) && isOneOffPremium({ frequency: p.frequency }));
  return out;
}

export async function loadPaidOnce(accountId: string, documentIds: readonly string[], covers: readonly { documentId: string; premium: number | null | undefined; frequency: string | null | undefined }[]): Promise<Map<string, boolean>> {
  if (!documentIds.length) return new Map();
  const records = (await query<{ document_id: string; frequency: string | null; source_role: string | null }>(
    `SELECT coalesce(pr.source_document_id,pr.policy_id)::text AS document_id,pr.frequency,d.document_role AS source_role FROM premium_records pr
       JOIN policies d ON d.id=coalesce(pr.source_document_id,pr.policy_id) AND d.account_id=pr.account_id
      WHERE pr.account_id=$1 AND d.id=ANY($2::uuid[]) AND ${activePredicate("d")}`, [accountId, [...new Set(documentIds)]])).rows;
  return paidOnceByDocument([...records.filter((r) => !isPaymentRecord(r) || paymentsPerYear(r.frequency) != null).map((r) => ({ documentId: r.document_id, frequency: r.frequency })),
    ...covers.filter((c) => c.premium != null).map((c) => ({ documentId: c.documentId, frequency: c.frequency ?? null }))]);
}
