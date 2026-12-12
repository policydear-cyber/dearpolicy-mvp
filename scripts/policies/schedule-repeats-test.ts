/** Schedule says once what every row of a policy would repeat (lib/policies/schedule-repeats.ts). Made-up names; pure.
 *   node --import tsx scripts/policies/schedule-repeats-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rowNamesOwners, sharedBasis, type BasisLine } from "@/lib/policies/schedule-repeats";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("a row naming exactly the heading's people does not name them again", () => {
  assert.equal(rowNamesOwners(["Ada Example", "Ben Example"], ["Ada Example", "Ben Example"]), false);
  assert.equal(rowNamesOwners(["Ben Example", "Ada Example"], ["Ada Example", "Ben Example"]), false);
  assert.equal(rowNamesOwners(["Ada Example", "Ada Example"], ["Ada Example"]), false);
});
test("a row for fewer, more or other people than the heading still names them; a row naming nobody shows nothing", () => {
  assert.equal(rowNamesOwners(["Ada Example"], ["Ada Example", "Ben Example"]), true);
  assert.equal(rowNamesOwners(["Ada Example", "Ben Example"], ["Ada Example"]), true);
  assert.equal(rowNamesOwners(["Cy Example"], ["Ada Example"]), true);
  assert.equal(rowNamesOwners(["Ada Example", "Ben Example"], ["Ada Example", "Cy Example"]), true);
  assert.equal(rowNamesOwners(["Ada Example"], ["Ada Example", "Ada Example", "Ben Example"]), true);
  assert.equal(rowNamesOwners(["Ada Example"], []), true);
  assert.equal(rowNamesOwners([], ["Ada Example"]), false);
});
const a: BasisLine = { owner: "Ada Example", amount: "S$600,000", plan: "GROUP PLAN" }, b: BasisLine = { owner: "Ben Example", amount: "S$600,000", plan: "GROUP PLAN" };
test("the same sum lines under two or more rows are said once", () => {
  assert.deepEqual(sharedBasis([[a, b], null, [{ ...a }, { ...b }], [a, b]]), [a, b]);
});
test("one row alone, or no row, keeps its own lines", () => {
  assert.equal(sharedBasis([[a, b], null, null]), null);
  assert.equal(sharedBasis([null, null]), null);
  assert.equal(sharedBasis([]), null);
});
// TE on #677: a share row whose sum is not known, or with alternative amounts, showed no sum before and must not sit
// under "the sum insured is ..." now.
test("a share row that shows no sum keeps every row's own lines", () => {
  assert.equal(sharedBasis([[a, b], [a, b], []]), null);
  assert.equal(sharedBasis([[], [a, b], [a, b], null]), null);
  assert.equal(sharedBasis([[], []]), null);
});
test("any difference in amount, plan, person, order or number of lines keeps every row's own lines", () => {
  assert.equal(sharedBasis([[a, b], [a, { ...b, amount: "S$500,000" }]]), null);
  assert.equal(sharedBasis([[a], [{ ...a, plan: "OTHER PLAN" }]]), null);
  assert.equal(sharedBasis([[a], [{ ...a, plan: null }]]), null);
  assert.equal(sharedBasis([[a], [b]]), null);
  assert.equal(sharedBasis([[a, b], [b, a]]), null);
  assert.equal(sharedBasis([[a, b], [a]]), null);
});
test("a missing plan and a null plan are the same line", () => {
  assert.deepEqual(sharedBasis([[{ owner: "Ada Example", amount: "S$1" }], [{ owner: "Ada Example", amount: "S$1", plan: null }]]), [{ owner: "Ada Example", amount: "S$1" }]);
});
test("the Schedule page uses both, and the helper has no imports", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /!shared\(rows\)&&rowNamesOwners\(benefit\.owners,rows\[0\]\.documentOwners\?\?rows\[0\]\.owners\)&&<small>\{benefit\.owners\.join\(", "\)\}<\/small>/);
  assert.match(page, /const basis=sharedBasis\(rows\.map\(b=>b\.formulaKind==="sum_insured"\?basisOf\(b\):null\)\);/);
  // The line said once names each person, amount and plan.
  assert.match(page, /basis\.map\(c=>`\$\{c\.owner\}: \$\{c\.amount\}\$\{c\.plan\?` \(\$\{c\.plan\}\)`:""\}`\)\.join\("; "\)/);
  assert.match(page, /\{!basis&&basisOf\(benefit\)\.map\(/);
  assert.match(page, /\{basis&&<p className="muted" data-testid="schedule-basis">/);
  // What a row's lines are is unchanged: an amount in use, a share of the sum insured, no alternative amounts.
  assert.match(page, /l\.established&&!hasAlternatives\(b\.alternatives\)&&b\.formulaKind==="sum_insured"\?\(b\.calculatedAgainst\?\?\[\]\)\.filter\(c=>c\.amount\)/);
  assert.doesNotMatch(readFileSync("lib/policies/schedule-repeats.ts", "utf8"), /^\s*import\s/m);
});

console.log(`schedule-repeats: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error("  FAIL " + f); process.exit(1); }
