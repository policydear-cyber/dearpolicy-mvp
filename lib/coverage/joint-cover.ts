/** A joint-life policy that pays once, on the first death of the people it covers, shows "Covered" on each of their Home
 * Death tiles. Counted per person, a household would add it up twice, so the tile says it pays once (TE2 round 118 #1).
 *
 * Only from the document's own words: one of its pages prints a first-death basis ("joint life, first death", "payable on
 * the first death"), none prints a second-death or last-survivor basis, and the document is linked to two or more people.
 * A policy merely linked to two people, or one named "Joint", says nothing. Pure parts here; the SQL runs in the dashboard. */

/** PostgreSQL (ARE) patterns, used with ~* on policy_pages.text. */
export const FIRST_DEATH_SQL = String.raw`\mfirst[[:space:]-]+(death|to die)\M|\mdeath of the first\M`;
export const SECOND_DEATH_SQL = String.raw`\m(second|last)[[:space:]-]+(death|to die|survivor)\M|\msurvivorship\M`;

export type JointDocument = { id: string; joint_first_death?: boolean | null; people?: number | string | null };

/** Documents that pay once on the first death of two or more people linked to them. */
export function firstDeathDocuments(rows: readonly JointDocument[]): Set<string> {
  return new Set(rows.filter((r) => r.joint_first_death === true && Number(r.people ?? 0) >= 2).map((r) => r.id));
}

/** The Death tile's line, when one of its documents pays once: names the policy when the tile has more than one document
 * and the policy's name is known; null otherwise. */
export function jointTileNote(tileDocIds: ReadonlySet<string> | undefined, joint: ReadonlySet<string>, nameOf: (id: string) => string | null | undefined): string | null {
  const ids = [...(tileDocIds ?? [])];
  const hits = ids.filter((id) => joint.has(id));
  if (!hits.length) return null;
  if (ids.length === 1) return "Joint: pays once, on the first death";
  const names = [...new Set(hits.map((id) => nameOf(id)?.trim()).filter((n): n is string => !!n))];
  if (names.length !== 1 || hits.length !== 1) return null;
  return `${names[0]} is joint: pays once, on the first death`;
}
