/** Schedule says a thing once for a policy when every row would say the same (Live tester 12 Dec: one policy printed the
 * same two names on 20 rows and the same "Name: S$600,000 (PLAN)" lines under 12). Nothing is dropped: what every row
 * would repeat moves to the policy's heading. No imports, so the page component may use it. */

/** Whether a row still names who it is for: not when it names exactly the people its policy's heading already names. */
export function rowNamesOwners(rowOwners: readonly string[], headingOwners: readonly string[]): boolean {
  if (!rowOwners.length) return false;
  const a = [...new Set(rowOwners)].sort(), b = [...new Set(headingOwners)].sort();
  return !(a.length === b.length && a.every((name, i) => name === b[i]));
}

export type BasisLine = { owner: string; amount: string; plan?: string | null };
const lineKey = (lines: readonly BasisLine[]) => JSON.stringify(lines.map((l) => [l.owner, l.amount, l.plan ?? null]));

/** The sum each person's share rows are worked out on, when it can be said once for the policy: two or more share rows,
 * and every share row of the policy shows exactly the same lines in the same order. A share row that shows no lines (its
 * sum is not known, or two documents give different amounts) keeps every row's own lines, so no row ever sits under a sum
 * it was not worked out on. `rows`: null for a row that is not a share of the sum insured, else its lines ([] for none). */
export function sharedBasis(rows: readonly (readonly BasisLine[] | null)[]): BasisLine[] | null {
  const share = rows.filter((lines): lines is readonly BasisLine[] => lines !== null);
  if (share.length < 2 || share.some((lines) => lines.length === 0)) return null;
  const key = lineKey(share[0]);
  return share.every((lines) => lineKey(lines) === key) ? [...share[0]] : null;
}

export type PlanBasis = { plan: string; lines: BasisLine[] };

/** When a policy's share rows cannot all be said under one sum (sharedBasis is null), each named plan's sum is said once
 * above the rows and every row worked out on it is marked with its plan ("Sum insured used: PLAN"). Two cases: the rows use
 * more than one sum, one per printed plan (a group policy with a life plan and an accident plan); or some share row shows
 * no sum at all (its base is not known), which then carries no mark, so it never reads as worked out on a sum it was not.
 * Only when it is exact: every row that shows lines shows lines of one named plan; rows of the same plan show exactly the
 * same lines; and saying it once is shorter (more such rows than plans). Otherwise null, and rows keep their own lines. */
export function basesByPlan(rows: readonly (readonly BasisLine[] | null)[]): PlanBasis[] | null {
  const share = rows.filter((lines): lines is readonly BasisLine[] => lines !== null);
  const withSum = share.filter((lines) => lines.length > 0);
  const byPlan = new Map<string, { key: string; lines: BasisLine[] }>();
  for (const lines of withSum) {
    const plan = lines[0]?.plan?.trim();
    if (!plan || lines.some((l) => l.plan?.trim() !== plan)) return null;
    const key = lineKey(lines), seen = byPlan.get(plan);
    if (seen && seen.key !== key) return null;
    if (!seen) byPlan.set(plan, { key, lines: [...lines] });
  }
  // One plan and every share row shows it: that is sharedBasis's case, said without marks.
  if (byPlan.size === 1 && withSum.length === share.length) return null;
  if (withSum.length <= byPlan.size) return null;
  return [...byPlan].map(([plan, { lines }]) => ({ plan, lines }));
}

/** The plan a row's sum is said under, when basesByPlan said the sums once. */
export function planOf(lines: readonly BasisLine[]): string | null {
  return lines[0]?.plan?.trim() || null;
}
