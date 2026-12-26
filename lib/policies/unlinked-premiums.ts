import { query } from "@/lib/db/client";
import { documentName } from "@/lib/policies/document-name";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { notDismissedCondition } from "@/lib/policies/name-dismissals";

type Doc = { id: string; product_name: string | null; original_filename: string; insurer: string | null; document_role: string | null; policy_number: string | null };

const NUMBER = (alias: string) => `regexp_replace(lower(coalesce(${alias}.policy_number,'')),'[^a-z0-9]','','g')`;

/** The policies whose printed premium was read but that are linked to no one in the family, so no person's total counts it
 * and Premiums said nothing of it (TE2 round 176 #5: a helper's policy). Named only, never the figure: until the owner says
 * whose it is, it may not be the household's cost (TE2 round 44 #1). One the household answered "Not in my family" for is
 * not said again, as Home stops asking about it (TE2 round 60 #1). Nor is a receipt or renewal of a policy whose other paper,
 * by its printed number, is linked: that policy is someone's, and its own premium is counted or explained under them (Critic). */
export async function unlinkedPremiums(accountId: string, /** Policies said elsewhere on the page, by number, else document (held-for-others.ts). */ said: ReadonlySet<string> = new Set()): Promise<string[]> {
  const kept = await notDismissedCondition("pd");
  const rows = (await query<Doc>(
    `SELECT p.id::text AS id,p.product_name,p.original_filename,p.insurer,p.document_role,p.policy_number FROM policies p
      WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NULL AND p.processing_status='ready'
        AND EXISTS(SELECT 1 FROM premium_records pr WHERE pr.account_id=p.account_id AND coalesce(pr.source_document_id,pr.policy_id)=p.id AND pr.amount>0 AND pr.family_member_id IS NULL)
        AND NOT EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id)
        AND NOT EXISTS(SELECT 1 FROM policies o JOIN policy_members om ON om.policy_id=o.id AND om.account_id=o.account_id
          WHERE o.account_id=p.account_id AND o.id<>p.id AND ${activePredicate("o")} AND length(${NUMBER("p")})>=4 AND ${NUMBER("o")}=${NUMBER("p")})
        ${kept ? `AND (NOT EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id)
          OR EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id AND ${kept}))` : ""}
      ORDER BY p.created_at,p.id`, [accountId])).rows;
  return [...new Set(rows.filter((d) => !said.has((d.policy_number ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") || d.id)).map((d) => documentName(d)))];
}
