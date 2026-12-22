/** A printed name with an initial ("Mr S. Nkosi") is offered as the one family member it fits, never linked on its own
 * (lib/family/name-words.ts; TE2 round 71 #4). Made-up people. Run: node --import tsx scripts/family/initial-suggestion-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initialSuggestion } from "@/lib/family/name-words";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const sipho = { id: "s", display_name: "Sipho Nkosi" }, thandi = { id: "t", display_name: "Thandi Nkosi" }, lwazi = { id: "l", display_name: "Lwazi Nkosi" };

test("I1 an initial and a surname that fit one person only are offered as that person", () => {
  assert.equal(initialSuggestion("Mr S. Nkosi", [sipho, thandi, lwazi])?.id, "s");
  assert.equal(initialSuggestion("S Nkosi", [sipho, thandi])?.id, "s");
  assert.equal(initialSuggestion("NKOSI, T.", [sipho, thandi])?.id, "t");
  assert.equal(initialSuggestion("Tan W J", [{ id: "w", display_name: "Tan Wei Jie" }])?.id, "w");
});
test("I2 never a guess: two who fit, initials only, no initial, or a word that is not theirs", () => {
  assert.equal(initialSuggestion("Mr S. Nkosi", [sipho, { id: "x", display_name: "Sibusiso Nkosi" }]), null);
  assert.equal(initialSuggestion("S. N.", [sipho]), null);
  assert.equal(initialSuggestion("Nkosi", [sipho]), null, "a surname alone is not an initial match");
  assert.equal(initialSuggestion("Sipho Nkosi", [sipho]), null, "a whole name is the matcher's, not a suggestion");
  assert.equal(initialSuggestion("Mr S. Dlamini", [sipho]), null);
  assert.equal(initialSuggestion("Mr B. Nkosi", [sipho, thandi]), null);
  assert.equal(initialSuggestion("Mr S. Nkosi", []), null);
});
test("I3 Documents offers it beside the choice and links only when tapped", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /const suggested = initialSuggestion\(person\.name, family\); return suggested \? <button type="button" className="button secondary" data-testid="initial-suggestion" onClick=\{\(\) => void linkPerson\(policy\.id, person\.name, suggested\.id\)\}>/);
});

for (const f of failures) console.error("FAIL", f);
console.log(`initial suggestion: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
