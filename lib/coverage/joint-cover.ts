/** A joint-life policy that pays once, on the first death of the people it covers, shows "Covered" on each of their Home
 * Death tiles. Counted per person, a household would add it up twice, so the tile says it pays once (TE2 round 118 #1).
 *
 * Only from the document's own words: one sentence or line of its pages ties a first-death basis to the death benefit itself
 * ("Basis: joint life, first death", "The sum assured is payable on the first death of either life insured"), with no word of
 * a rider, a waiver, a child's or income benefit, a premium or a claim in it ("On the first death of either parent, the Child
 * Support Benefit is payable" and "premiums are waived on the first death" are other benefits; each parent keeps their own
 * death cover; Critic, PR 1297); no page prints a second-death or last-survivor basis; and the document is linked to two or
 * more people.
 * A policy merely linked to two people, or one named "Joint", says nothing. Pure parts here; the SQL runs in the dashboard. */

/** PostgreSQL (ARE) patterns, used with ~* on policy_pages.text. */
export const FIRST_DEATH_SQL = String.raw`\mfirst[[:space:]-]+(death|to die)\M|\mdeath of the first\M`;
/** A first-death sentence counts only with a word of the death benefit or its basis, and none of another benefit's. */
export const DEATH_BENEFIT_SQL = String.raw`\m(death benefit|sum assured|sum insured|life cover|joint|basis)\M`;
export const OTHER_BENEFIT_SQL = String.raw`\m(riders?|waive[ds]?|waiver|child|children|parents?|support|income|premiums?|notify|notice|claims?|accident\w*|funeral|bonus\w*|supplementary|additional|lump|cash|terminal|illness|critical)\M`;
/** Sentences and lines of a page. */
export const SENTENCE_SPLIT_SQL = String.raw`[\n.;]+`;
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
