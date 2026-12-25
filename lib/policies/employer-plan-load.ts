import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { EMPLOYER_PLAN_SQL } from "@/lib/policies/employer-plan";

/** Of these documents (null: of all the household's), the ones whose own pages print them as cover through work (employer-plan.ts). */
export async function employerPlanIds(accountId: string, documentIds: readonly string[] | null): Promise<Set<string>> {
  if (documentIds && !documentIds.length) return new Set();
  return new Set((await query<{ id: string }>(`SELECT p.id::text AS id FROM policies p WHERE p.account_id=$1 AND ($2::uuid[] IS NULL OR p.id=ANY($2::uuid[])) AND ${activePredicate("p")} AND ${EMPLOYER_PLAN_SQL("p")}`,
    [accountId, documentIds && [...new Set(documentIds)]])).rows.map((r) => r.id));
}
