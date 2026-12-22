// Pure (no database): imported by client pages too.
/** Whose page opens when no person is asked for (Home, Life stages): the owner, unless the owner has no document on file
 * and someone else does; then the first person, in Family's order (owner first, then as added), with one. A household
 * whose papers cover only a spouse or parent does not open on "No policy document … on file yet" (new-household score
 * rounds 13 and 16). Every person stays one tap away. `rows` are in Family's order. */
export function openingPerson<T extends { policy_count: number }>(rows: T[]): T | null {
  const first = rows[0];
  if (!first) return null;
  return first.policy_count === 0 ? rows.find((m) => m.policy_count > 0) ?? first : first;
}
