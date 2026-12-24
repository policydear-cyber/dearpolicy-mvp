/**
 * Which household a person opens when this browser remembers none (a new phone, a cleared browser, a first sign-in on
 * another device). Pure: no I/O. lib/household/repo.ts supplies the memberships and which households hold anything.
 *
 * Every account gets a household of its own at sign-up, so a person invited into a family's household belongs to two:
 * their own, usually empty, and the family's. "The oldest" always chose the empty one, and the family's documents were
 * gone on the next device with no way back. The rule, for any household:
 *   1. the oldest household that has something on file (a person or a document);
 *   2. otherwise the household joined most recently by invitation, where its owner adds the documents;
 *   3. otherwise the oldest.
 * Only ever chooses among the caller's own memberships, so it can never widen access.
 */
export type DefaultCandidate = { householdId: string; role: "owner" | "member" };

/** `memberships` oldest first (as listMemberships() returns them); `withContent` = ids of households holding a person or a document. */
export function defaultMembership<M extends DefaultCandidate>(memberships: readonly M[], withContent: ReadonlySet<string>): M | null {
  if (memberships.length === 0) return null;
  const used = memberships.find((m) => withContent.has(m.householdId));
  if (used) return used;
  for (let i = memberships.length - 1; i >= 0; i--) if (memberships[i].role === "member") return memberships[i];
  return memberships[0];
}
