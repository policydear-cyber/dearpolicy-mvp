import { findFamilyMatchWithKind } from "@/lib/policies/linking";

/** Documents that print a name nobody has confirmed yet which may be this person's (TE2 round 68 #3: MediCare Plus names
 * "AIMAN FAIZAL BIN AHMAD FAIZAL" and waits on the owner's "Who is…?", while Aiman's own empty Home asked for an upload).
 * A name counts only when the household's own name rule finds this person alone for it, exactly or in part; a name two
 * people could be is never put on either page. Never says the document is this person's. Pure. */
export type UnmatchedName = { policy_id: string; detected_name: string };
type Person = { id: string; display_name: string; preferred_name?: string | null };

export function namedWaitingFor(rows: UnmatchedName[], family: Person[], personId: string | null | undefined): { count: number; documentId: string | null } {
  if (!personId) return { count: 0, documentId: null };
  const ids = [...new Set(rows.filter((r) => findFamilyMatchWithKind(r.detected_name, family)?.member.id === personId).map((r) => r.policy_id))];
  return { count: ids.length, documentId: ids[0] ?? null };
}
