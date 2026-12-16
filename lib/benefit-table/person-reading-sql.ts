import { activePredicate } from "@/lib/lifecycle/scopes";
import { UNSURE_KEY } from "@/lib/policies/upload-owner";

/** Who each document still being read is for: the people it is linked to, or the person it was uploaded for when it is
 * linked to no one. An upload whose person was "Not sure" is filed under the first person only because a row needs an
 * owner, so it is for no one here (Critic, PR 909; as lib/policies/not-fully-read.ts reads it). Without the reading_cache
 * column such an upload cannot be told apart, so the upload owner is not used at all: the card then keeps its usual
 * wording, the safe side. $1 account id, $2 document ids (text). */
export function readingLinksSql(cache: boolean): string {
  const linked = "SELECT policy_id::text AS doc,family_member_id::text AS member FROM policy_members WHERE account_id=$1 AND policy_id::text=ANY($2::text[])";
  if (!cache) return linked;
  return linked + `
      UNION SELECT p.id::text AS doc,p.family_member_id::text AS member FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.family_member_id IS NOT NULL AND p.id::text=ANY($2::text[])
        AND NOT EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id)
        AND NOT coalesce(p.reading_cache ? '${UNSURE_KEY}',false)`;
}
