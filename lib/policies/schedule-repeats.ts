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

/** The sum each person's percentage rows are worked out on, when two or more rows of the policy show such lines and every
 * one of them shows exactly the same lines in the same order: then it is said once for the policy. Otherwise null, and
 * each row keeps its own lines. `rows`: each row's lines ([] for a row that shows none). */
export function sharedBasis(rows: readonly (readonly BasisLine[])[]): BasisLine[] | null {
  const shown = rows.filter((lines) => lines.length > 0);
  if (shown.length < 2) return null;
  const key = lineKey(shown[0]);
  return shown.every((lines) => lineKey(lines) === key) ? [...shown[0]] : null;
}
