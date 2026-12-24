import { loadPolicyDates, printedEndMembers } from "@/lib/policies/policy-dates-load";

import { endedDocumentKinds, type EndedKind } from "@/lib/policies/ended-card-line";

/** The household's documents whose policy an insurer's page says has ended. Read further only for people who have a page
 * that may say so (printedEndMembers: one query), so a household with none pays one query. */
export async function endedOnDocuments(accountId: string): Promise<Map<string, EndedKind>> {
  const out = new Map<string, EndedKind>();
  for (const memberId of await printedEndMembers(accountId)) {
    const { policies } = await loadPolicyDates(accountId, memberId);
    for (const [id, kind] of endedDocumentKinds(policies)) out.set(id, kind);
  }
  return out;
}
