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
