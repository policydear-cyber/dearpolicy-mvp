import { activePredicate } from "@/lib/lifecycle/scopes";

/** The household's payment records (Premiums > Payment records; GET /api/premiums). A record filed under no one is listed
 * only when it has no document (entered by hand) or its document is linked to someone in the family: a premium read
 * from a document whose only named person is not in the family, or not confirmed yet, is not the household's until the
 * owner says who that person is, as Home says (TE2 round 44 #1: a stranger's term life was listed as "Shared family
 * payment"). A record filed under a removed member counts as filed under no one (Critic #1005). Premiums' own totals already apply the same rule (premium-summary.ts). $1 is the household.
 * `starts_on` is the record's printed period start, else its document's printed start: a schedule's, renewal's or
 * endorsement's premium is stored with neither period nor payment date, and the list says "from <date>" for one that has not
 * started (TE2 round 52 #2).
 * `covered_names`: for a record filed under no one, the family members its document is linked to (a family plan's one
 * premium), so its row says whose it is (TE2 rounds 62 and 63: "Choice PPO 1500 · CRH-C-4410938" named nobody). */
export const PAYMENT_RECORDS_SQL = `SELECT pr.id,pr.family_member_id,f.display_name AS family_member_name,pr.insurer,pr.product_name,pr.policy_number,
                pr.amount::text,pr.currency,pr.frequency,pr.payment_date::text,pr.period_start::text,pr.period_end::text,pr.notes,pr.created_at::text,
                CASE WHEN f.id IS NULL THEN (SELECT string_agg(n.display_name,', ' ORDER BY n.display_name) FROM (SELECT DISTINCT fm.display_name FROM policy_members pm
                  JOIN family_members fm ON fm.id=pm.family_member_id AND fm.account_id=pm.account_id AND ${activePredicate("fm")}
                  WHERE pm.account_id=pr.account_id AND pm.policy_id IN (pr.policy_id,pr.source_document_id)) n) END AS covered_names,
                COALESCE(pr.period_start,(SELECT d.effective_date FROM policies d WHERE d.account_id=pr.account_id AND d.id=COALESCE(pr.source_document_id,pr.policy_id) AND ${activePredicate("d")}))::text AS starts_on
         FROM premium_records pr LEFT JOIN family_members f ON f.id=pr.family_member_id AND ${activePredicate("f")}
         WHERE pr.account_id=$1
           AND ((pr.family_member_id IS NOT NULL AND f.id IS NOT NULL) OR coalesce(pr.policy_id,pr.source_document_id) IS NULL
             OR EXISTS (SELECT 1 FROM policy_members pm JOIN family_members fm ON fm.id=pm.family_member_id AND fm.account_id=pm.account_id AND ${activePredicate("fm")}
                         WHERE pm.account_id=pr.account_id AND pm.policy_id IN (pr.policy_id,pr.source_document_id)))
         ORDER BY COALESCE(pr.payment_date,pr.period_start,pr.created_at::date) DESC,pr.created_at DESC`;
