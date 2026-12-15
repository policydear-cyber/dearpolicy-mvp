/** Whose page opens when no person is asked for, on Home and Life stages (lib/family/opening-person.ts): the owner unless
 * only others have a document on file (new-household score rounds 13 and 16). Pure; no database or network.
 *   npm run -s family:opening-person-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openingPerson } from "@/lib/family/opening-person";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const fam = (...counts: number[]) => counts.map((policy_count, i) => ({ id: `p${i}`, policy_count }));

test("the owner, whenever the owner has a document or nobody does", () => {
  assert.equal(openingPerson(fam(1, 0, 2))?.id, "p0");
  assert.equal(openingPerson(fam(0, 0, 0))?.id, "p0");
  assert.equal(openingPerson(fam(0))?.id, "p0");
});
test("the first person, in Family's order, with a document when the owner has none", () => {
  assert.equal(openingPerson(fam(0, 0, 3, 1))?.id, "p2");
  assert.equal(openingPerson(fam(0, 1))?.id, "p1");
});
test("nobody in the household: nobody", () => {
  assert.equal(openingPerson([]), null);
});
test("Home and Life stages both use it", () => {
  assert.match(readFileSync("app/api/dashboard/route.ts", "utf8"), /const opening=openingPerson\(familyResult\.rows\);/);
  assert.match(readFileSync("app/api/policies/life-stages/route.ts", "utf8"), /loadPolicyDates\(ctx\.householdId, isUuid\(requested\) \? requested : await openingPersonId\(ctx\.householdId\)\)/);
});

console.log(`family opening person: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
