import type { PolicyExtraction } from "@/lib/ai/extract-policy";
import { withServiceTransaction } from "@/lib/db/authz-client";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { familyMembersForAccount, findFamilyMatchWithKind, syncInsuredPersonToMember } from "@/lib/policies/linking";
import { notExcludedClause } from "@/lib/policies/member-exclusions";
import { notDismissedClause } from "@/lib/policies/name-dismissals";
import { refreshReviewState } from "@/lib/policies/review-state";

/** Links somebody just added to Family (or whose name was just put right) to the papers already read that print their
 * name. A paper read before they were added had nobody to match, so Home went on asking "Who is Tobi Nwosu?" about the
 * very person the household had just added, and their cover stayed off every page (TE2 round 190 #2).
 *
 * Only what an upload would do by itself if they had been in Family that day, and less: the whole printed name must be
 * theirs, and nobody else's in the family. A name the household said is not family, a person it took off that paper and
 * a name already matched to someone are left alone. Returns the papers linked. The caller has authorised the household. */
export async function linkPapersNaming(accountId: string, memberId: string): Promise<string[]> {
  const waiting = (await query<{ policy_id: string; detected_name: string }>(
    `SELECT pd.policy_id::text AS policy_id, pd.detected_name FROM policy_detected_people pd
       JOIN policies p ON p.id=pd.policy_id AND p.account_id=pd.account_id AND p.processing_status='ready' AND p.extracted_json IS NOT NULL AND ${activePredicate("p")}
      WHERE pd.account_id=$1 AND pd.matched_family_member_id IS NULL${await notDismissedClause()}${await notExcludedClause("$1::uuid", "p.id", "$2::uuid")}
      ORDER BY pd.policy_id, pd.detected_name`, [accountId, memberId])).rows;
  if (!waiting.length) return [];
  const family = await familyMembersForAccount(accountId);
  const names = new Map<string, string[]>();
  for (const row of waiting) {
    const found = findFamilyMatchWithKind(row.detected_name, family);
    if (found?.kind === "exact" && found.member.id === memberId) names.set(row.policy_id, [...(names.get(row.policy_id) ?? []), row.detected_name]);
  }
  const linked: string[] = [];
  for (const [policyId, printed] of names) {
    const done = await withServiceTransaction(async (client) => {
      const paper = (await client.query<{ extracted_json: PolicyExtraction | null }>(`SELECT extracted_json FROM policies WHERE id=$1 AND account_id=$2 AND ${activePredicate()} FOR UPDATE`, [policyId, accountId])).rows[0];
      if (!paper?.extracted_json) return false;
      // The sync writes this person's rows for the paper afresh, so names already theirs there are rebuilt with these.
      const already = (await client.query<{ detected_name: string }>(`SELECT detected_name FROM policy_detected_people WHERE account_id=$1 AND policy_id=$2 AND matched_family_member_id=$3`, [accountId, policyId, memberId])).rows.map((r) => r.detected_name);
      // A name on this paper that is theirs from before a rename and is not their name now may be somebody else's ("John
      // Tan" put right to "Jane Tan", on a paper naming both): linking this one too would show both people's cover as
      // theirs. The household is asked instead, as before.
      if (already.some((name) => findFamilyMatchWithKind(name, family)?.member.id !== memberId)) return false;
      await syncInsuredPersonToMember({ accountId, sourcePolicyId: policyId, familyMemberId: memberId, detectedName: printed[0], alsoNames: [...printed.slice(1), ...already],
        // Papers they were taken off are already left out above, so no second look outside this transaction.
        extraction: paper.extracted_json, db: client, householdChoice: true, link: { source: "ai_name_match", confidence: 0.95 } });
      if (!(await client.query(`SELECT 1 FROM policy_members WHERE policy_id=$1 AND account_id=$2 AND family_member_id=$3`, [policyId, accountId, memberId])).rows.length) return false;
      await client.query(`UPDATE policy_detected_people SET matched_family_member_id=$3,confidence=0.95 WHERE account_id=$1 AND policy_id=$2 AND detected_name=ANY($4::text[]) AND matched_family_member_id IS NULL`, [accountId, policyId, memberId, printed]);
      // The ledger reads the paper again, as when someone is ticked on it; it only adds rows.
      await client.query(`UPDATE policies SET ledger_read_at=NULL WHERE id=$1 AND account_id=$2 AND ledger_read_at IS NOT NULL`, [policyId, accountId]);
      return true;
    });
    if (!done) continue;
    linked.push(policyId);
    await refreshReviewState(accountId, policyId).catch((error) => console.warn("Refreshing the review flag failed:", error instanceof Error ? error.message : error));
  }
  return linked;
}
