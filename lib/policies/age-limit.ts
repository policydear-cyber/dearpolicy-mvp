import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { printedAgeLimits, type AgeLimit } from "@/lib/policies/age-limit-rules";

/** By document id: the limits its pages print. One query, only pages that name an age and an end of cover. */
export async function loadAgeLimits(accountId: string, documentIds: readonly string[]): Promise<Map<string, AgeLimit[]>> {
  const out = new Map<string, AgeLimit[]>();
  if (!documentIds.length) return out;
  const rows = (await query<{ id: string; text: string; product: string | null; insurer: string | null }>(
    `SELECT pg.policy_id::text AS id,pg.text,d.product_name AS product,d.insurer FROM policy_pages pg JOIN policies d ON d.id=pg.policy_id AND d.account_id=pg.account_id
      WHERE pg.account_id=$1 AND pg.policy_id=ANY($2::uuid[]) AND ${activePredicate("d")} AND pg.text ~* 'cover' AND pg.text ~* '(\\mage[sd]?\\M|birthday)'
      ORDER BY pg.policy_id,pg.page_number`, [accountId, [...new Set(documentIds)]])).rows;
  for (const id of new Set(rows.map((r) => r.id))) out.set(id, printedAgeLimits(rows.filter((r) => r.id === id).map((r) => r.text), rows.find((r) => r.id === id)!.product, rows.find((r) => r.id === id)!.insurer));
  return out;
}
