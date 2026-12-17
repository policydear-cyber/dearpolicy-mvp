/** A re-scan of a policy document already on file (TE2 round 56 #2: the same schedule uploaded twice showed as two identical
 * Documents cards and nothing said one was a copy). Exact-byte duplicates are refused at upload; this is the near-duplicate:
 * a later personal schedule or certificate that prints the same policy number (4+ letters and digits), product, start and
 * end dates, premium (a printed number; 1200 = 1200.00) and currency as an earlier one, and is linked to exactly the same people. Its card says it looks like a
 * copy of the earlier document; nothing is hidden or deleted for the household. Never a copy: a document with no printed
 * start (a renewal and its earlier year may share everything else), a different date, premium, product or person, or any
 * other kind of document (a receipt for the same premium is not a copy of the schedule). Pure, apart from the SQL text. */
import { activePredicate } from "@/lib/lifecycle/scopes";

const number = (alias: string) => `regexp_replace(upper(coalesce(${alias}.policy_number,'')),'[^A-Z0-9]','','g')`;
const people = (alias: string) => `(SELECT array_agg(pm.family_member_id ORDER BY pm.family_member_id) FROM policy_members pm WHERE pm.policy_id=${alias}.id AND pm.account_id=${alias}.account_id)`;
const premium = (alias: string, field: string) => `(${alias}.extracted_json->'premium'->>'${field}')`;

/** The id of the earliest document `p` looks like a copy of, or NULL. `p` is the outer query's policies alias. */
export const COPY_OF_SQL = `CASE WHEN p.document_role IN ('personal_schedule','certificate') AND p.effective_date IS NOT NULL
  AND jsonb_typeof(p.extracted_json->'premium'->'amount')='number' AND length(${number("p")})>=4 THEN
  (SELECT o.id FROM policies o WHERE o.account_id=p.account_id AND o.id<>p.id AND ${activePredicate("o")} AND o.superseded_at IS NULL
     AND o.document_role=p.document_role AND o.created_at<p.created_at AND o.processing_status='ready'
     AND ${number("o")}=${number("p")} AND o.effective_date=p.effective_date
     AND o.renewal_or_expiry_date IS NOT DISTINCT FROM p.renewal_or_expiry_date
     AND lower(coalesce(o.product_name,'')) = lower(coalesce(p.product_name,''))
     AND o.extracted_json->'premium'->'amount' = p.extracted_json->'premium'->'amount' AND upper(${premium("o", "currency")}) IS NOT DISTINCT FROM upper(${premium("p", "currency")})
     AND ${people("p")} IS NOT NULL AND ${people("o")}=${people("p")}
   ORDER BY o.created_at LIMIT 1) END`;

/** The card's line, around a link to the earlier document: "Looks like a copy of the earlier <title>: same policy number,
 * dates and premium. If it is, delete this one." */
export function copyOfLine(canManage: boolean): { before: string; after: string } {
  return { before: "Looks like a copy of the earlier ", after: ": same policy number, dates and premium. " + (canManage ? "If it is, delete this one." : "The household owner can delete it if it is.") };
}
