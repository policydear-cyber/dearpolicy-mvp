/**
 * Who is asking: the household owner, or a member who joined by invitation (members view and use Ask only).
 *
 * The household's family details are written by the owner: "self" is the owner, and every other relationship ("spouse",
 * "son", "mother") is the owner's. Read for a member, "I", "me", "my" and "my husband" would land on the owner or the
 * owner's relatives (TE round 16: a member asking "Am I covered for critical illness?" was answered about the owner, by
 * the owner's chip). So for a member the relationships are not read as theirs: the owner is "household owner", and the
 * others carry no relationship, so no word of the member's is resolved through them. The member's own chip, or a name,
 * still picks the person; otherwise the chat asks who is meant, as it does for anyone unnamed.
 */
export const HOUSEHOLD_OWNER = "household owner";

export function familyAsSeenBy<T extends { relationship: string }>(family: T[], askerIsMember: boolean | undefined): T[] {
  if (!askerIsMember) return family;
  return family.map((p) => ({ ...p, relationship: /^self$/i.test(p.relationship ?? "") ? HOUSEHOLD_OWNER : "" }));
}
