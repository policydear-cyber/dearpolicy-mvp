/** True only when the server answered that this person is in no household at all. A read that failed, or one that names a
 * household it could not open, is not that: the person's household is fine. */
export function hasNoHousehold(answer: unknown): boolean {
  const data = answer as { memberships?: unknown; activeHouseholdId?: unknown } | null;
  return Array.isArray(data?.memberships) && data.memberships.length === 0 && !data.activeHouseholdId;
}

/** Leaves the page for the one that says so. Replaces this page in the history, so Back does not return to a page that can't load. */
export function openNoHousehold(): void {
  window.location.replace("/household/none");
}
