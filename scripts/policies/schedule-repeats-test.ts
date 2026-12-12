/** Schedule says once what every row of a policy would repeat (lib/policies/schedule-repeats.ts). Made-up names; pure.
 *   node --import tsx scripts/policies/schedule-repeats-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basesByPlan, planOf, rowNamesOwners, sharedBasis, type BasisLine } from "@/lib/policies/schedule-repeats";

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
test("a policy whose share rows use one sum per plan says each plan's sum once", () => {
  const life = [{ ...a, plan: "LIFE PLAN" }, { ...b, plan: "LIFE PLAN" }];
  const acc = [{ ...a, amount: "S$600,000", plan: "ACCIDENT PLAN" }, { ...b, amount: "S$600,000", plan: "ACCIDENT PLAN" }];
  assert.deepEqual(basesByPlan([life, null, acc, acc, life.map((l) => ({ ...l }))]), [{ plan: "LIFE PLAN", lines: life }, { plan: "ACCIDENT PLAN", lines: acc }]);
  assert.equal(planOf(acc), "ACCIDENT PLAN");
  assert.equal(planOf([]), null);
  assert.equal(planOf([{ owner: "Ada Example", amount: "S$1" }]), null);
});
test("per-plan sums are not said once unless it is exact and shorter", () => {
  const life = [{ ...a, plan: "LIFE PLAN" }], acc = [{ ...a, amount: "S$600,000", plan: "ACCIDENT PLAN" }];
  assert.equal(basesByPlan([life, acc]), null, "one row per plan: nothing saved");
  assert.equal(basesByPlan([life, life]), null, "one plan only is sharedBasis's case");
  assert.equal(basesByPlan([life, acc, [{ ...a, amount: "S$700,000", plan: "ACCIDENT PLAN" }]]), null, "same plan name, different sum");
  assert.equal(basesByPlan([life, acc, [{ ...acc[0] }, { ...b, plan: "ACCIDENT PLAN" }]]), null, "same plan, another person");
  assert.equal(basesByPlan([life, acc, [{ ...a, amount: "S$600,000", plan: null }]]), null, "a row with no plan name");
  assert.equal(basesByPlan([life, acc, [{ ...a, amount: "S$600,000" }]]), null, "a row with a missing plan");
  assert.equal(basesByPlan([life, acc, [{ ...a, plan: "  " }]]), null, "a blank plan name");
  assert.equal(basesByPlan([life, acc, [acc[0], life[0]]]), null, "a row that mixes two plans");
  assert.equal(basesByPlan([null, null]), null);
  assert.equal(basesByPlan([]), null);
});
test("a share row that shows no sum does not stop the others being said once: it just carries no mark", () => {
  const acc = [{ ...a, plan: "ACCIDENT PLAN" }, { ...b, plan: "ACCIDENT PLAN" }], life = [{ ...a, plan: "LIFE PLAN" }];
  // One plan on 80 rows and a row whose base is not known: said once, and only rows with a sum are marked (planOf).
  assert.deepEqual(basesByPlan([acc, acc, [], acc, null]), [{ plan: "ACCIDENT PLAN", lines: acc }]);
  assert.equal(planOf([]), null);
  assert.deepEqual(basesByPlan([life, life, [], acc, []]), [{ plan: "LIFE PLAN", lines: life }, { plan: "ACCIDENT PLAN", lines: acc }]);
  // Still nothing when it saves nothing or is not exact.
  assert.equal(basesByPlan([acc, []]), null, "one row with a sum");
  assert.equal(basesByPlan([[], []]), null);
  assert.equal(basesByPlan([acc, acc]), null, "every share row shows the one sum: sharedBasis's case");
  assert.deepEqual(sharedBasis([acc, acc]), acc);
  assert.equal(basesByPlan([acc, [{ ...a, amount: "S$1", plan: "ACCIDENT PLAN" }, { ...b, plan: "ACCIDENT PLAN" }], []]), null, "same plan, different sum");
  assert.equal(basesByPlan([acc, acc.map((l) => ({ ...l, plan: null })), []]), null, "a row with no plan name");
});
test("the Schedule page uses both, and the helper has no imports", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /!shared\(rows\)&&rowNamesOwners\(benefit\.owners,rows\[0\]\.documentOwners\?\?rows\[0\]\.owners\)&&<small>\{benefit\.owners\.join\(", "\)\}<\/small>/);
  assert.match(page, /const basis=sharedBasis\(rows\.map\(b=>b\.formulaKind==="sum_insured"\?basisOf\(b\):null\)\);/);
  // The line said once names each person, amount and plan.
  assert.match(page, /basis\.map\(c=>`\$\{c\.owner\}: \$\{c\.amount\}\$\{c\.plan\?` \(\$\{c\.plan\}\)`:""\}`\)\.join\("; "\)/);
  assert.match(page, /\{!basis&&!plans&&basisOf\(benefit\)\.map\(/);
  // Per-plan sums are only tried when one sum for the whole policy was not said, and a row then names its plan.
  assert.match(page, /const plans=basis\?null:basesByPlan\(rows\.map\(b=>b\.formulaKind==="sum_insured"\?basisOf\(b\):null\)\);/);
  assert.match(page, /\{plans&&planOf\(basisOf\(benefit\)\)&&<small className="pays-basis" data-testid="schedule-row-plan">Sum insured used: \{planOf\(basisOf\(benefit\)\)\}<\/small>\}/);
  assert.match(page, /p\.lines\.map\(c=>`\$\{c\.owner\}: \$\{c\.amount\}`\)\.join\("; "\)/);
  // A share row with no sum says so, so it is never read as using its neighbours' sum (Critic #684).
  // Only a row that states a share: a row with no amount in use already says so, and the mark there was noise (Live tester 12 Dec, 22 rows).
  // Nor a row that gives its own figure (a plan's own amount, or the whole sum from each person's document): the mark would contradict it (TE #689).
  assert.match(page, /\{plans&&line\.established&&benefit\.formulaKind==="sum_insured"&&!benefit\.planColumns&&!benefit\.wholeSum\?\.length&&!planOf\(basisOf\(benefit\)\)&&<small className="pays-basis" data-testid="schedule-row-no-sum">Not worked out on the sums above\.<\/small>\}/);
  // The line above the rows speaks only for the rows that carry the mark.
  assert.match(page, /Where a benefit here says &ldquo;Sum insured used&rdquo;, it is worked out on:\{plans\.map\(/);
  assert.match(page, /\{basis&&<p className="muted" data-testid="schedule-basis">/);
  // What a row's lines are is unchanged: an amount in use, a share of the sum insured, no alternative amounts.
  assert.match(page, /l\.established&&!hasAlternatives\(b\.alternatives\)&&b\.formulaKind==="sum_insured"\?\(b\.calculatedAgainst\?\?\[\]\)\.filter\(c=>c\.amount\)/);
  assert.doesNotMatch(readFileSync("lib/policies/schedule-repeats.ts", "utf8"), /^\s*import\s/m);
});

console.log(`schedule-repeats: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error("  FAIL " + f); process.exit(1); }
