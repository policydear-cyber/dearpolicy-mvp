/** Scripted test: a Documents card says whose it is once. When the names printed in it are exactly the people it is for,
 * "For <name> Change" replaces both "For <name>" and "Named in it: <name> Change"; any difference keeps both lines.
 *   npm run -s policies:named-as-for-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { namedAsFor } from "@/lib/policies/named-as-for";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const family = [{ id: "a", display_name: "Mei Lin Tan" }, { id: "b", display_name: "Kofi Mensah" }, { id: "c", display_name: "Ana" }];
const doc = (named: [string, string | null][], linked: string[], upload_choice: string | null = null) => ({
  upload_choice, linked_people: linked.map((id) => ({ id })), detected_people: named.map(([name, matchedFamilyMemberId]) => ({ name, matchedFamilyMemberId })) });

test("N1 one person printed as the family calls them: one line", () => assert.equal(namedAsFor(doc([["Mei Lin Tan", "a"]], ["a"]), family, ["Mei Lin Tan"]), true));
test("N2 printed in capitals is the same name; printed in another order keeps both lines", () => {
  assert.equal(namedAsFor(doc([["MEI LIN TAN", "a"]], ["a"]), family, ["Mei Lin Tan"]), true);
  assert.equal(namedAsFor(doc([["TAN, MEI LIN", "a"]], ["a"]), family, ["Mei Lin Tan"]), false);
});
test("N3 two people, both printed and both it is for: one line", () => assert.equal(namedAsFor(doc([["Mei Lin Tan", "a"], ["Kofi Mensah", "b"]], ["a", "b"]), family, ["Kofi Mensah", "Mei Lin Tan"]), true));
test("N4 matched from part of a name keeps both lines", () => assert.equal(namedAsFor(doc([["Ana Lucia Pereira", "c"]], ["c"]), family, ["Ana"]), false));
test("N5 a printed name matched to someone it is not for keeps both lines", () => assert.equal(namedAsFor(doc([["Mei Lin Tan", "a"], ["Kofi Mensah", "b"]], ["a"]), family, ["Mei Lin Tan"]), false));
test("N6 it is for someone not printed in it: both lines", () => assert.equal(namedAsFor(doc([["Mei Lin Tan", "a"]], ["a", "b"]), family, ["Mei Lin Tan", "Kofi Mensah"]), false));
test("N7 the printed names overrode the person chosen at upload: both lines (the override note stays)", () => assert.equal(namedAsFor(doc([["Kofi Mensah", "b"]], ["b"], "a"), family, ["Kofi Mensah"]), false));
test("N8 nothing matched, nothing it is for, or a member no longer in the family: no merge", () => {
  assert.equal(namedAsFor(doc([["Mei Lin Tan", null]], ["a"]), family, ["Mei Lin Tan"]), false);
  assert.equal(namedAsFor(doc([["Mei Lin Tan", "a"]], []), family, []), false);
  assert.equal(namedAsFor(doc([["Mei Lin Tan", "z"]], ["z"]), family, ["Mei Lin Tan"]), false);
});
test("N10 two members with the same name, only one printed: both lines; one person printed twice still merges", () => {
  const twins = [...family, { id: "d", display_name: "Ana" }];
  assert.equal(namedAsFor(doc([["Ana", "c"]], ["c", "d"]), twins, ["Ana", "Ana"]), false);
  assert.equal(namedAsFor(doc([["Ana", "c"], ["Ana", "d"]], ["c", "d"]), twins, ["Ana", "Ana"]), true);
  assert.equal(namedAsFor(doc([["Mei Lin Tan", "a"], ["MEI LIN TAN", "a"]], ["a"]), family, ["Mei Lin Tan"]), true);
});
test("N9 the Documents card hides its separate For line only then, and the names line says For with Change", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /policy\.personal_coverage_confirmed && !!personalLinks\.length && !namedAsFor\(policy, family, personalLinks\.map\(\(p\) => p\.name\)\) && <p className="document-for">/);
  assert.match(page, /forNames=\{policy\.personal_coverage_confirmed \? personalLinks\.map\(\(p\) => p\.name\) : \[\]\}/);
  assert.match(page, /namedAsFor\(policy, family, forNames\) \? <p className="document-for" data-testid="document-for-named"><b>For<\/b> \{forNames\.join\(", "\)\}/);
});

console.log(`named-as-for: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
