/** A printed name with an initial ("Mr S. Nkosi") is offered as the one family member it fits, never linked on its own
 * (lib/family/name-words.ts; TE2 round 71 #4). Made-up people. Run: node --import tsx scripts/family/initial-suggestion-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initialSuggestion } from "@/lib/family/name-words";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const sipho = { id: "s", display_name: "Sipho Nkosi" }, thandi = { id: "t", display_name: "Thandi Nkosi" }, lwazi = { id: "l", display_name: "Lwazi Nkosi" };
// The document names each of them in full too, matched: the suggestion is only ever someone it already names.
const all = [{ name: "Mr Sipho Nkosi", memberId: "s" }, { name: "Mrs Thandi Nkosi", memberId: "t" }, { name: "Tan Wei Jie", memberId: "w" }];

test("I1 an initial and a surname that fit one person only are offered as that person", () => {
  assert.equal(initialSuggestion("Mr S. Nkosi", [sipho, thandi, lwazi], all)?.id, "s");
  assert.equal(initialSuggestion("S Nkosi", [sipho, thandi], all)?.id, "s");
  assert.equal(initialSuggestion("NKOSI, T.", [sipho, thandi], all)?.id, "t");
  assert.equal(initialSuggestion("Tan W J", [{ id: "w", display_name: "Tan Wei Jie" }], all)?.id, "w");
});
test("I2 never a guess: two who fit, initials only, no initial, or a word that is not theirs", () => {
  assert.equal(initialSuggestion("Mr S. Nkosi", [sipho, { id: "x", display_name: "Sibusiso Nkosi" }], [...all, { name: "Sibusiso Nkosi", memberId: "x" }]), null, "two the document names fit");
  assert.equal(initialSuggestion("S. Nkosi", [sipho, { id: "x", display_name: "Sibusiso Nkosi" }], [{ name: "Sipho Nkosi", memberId: "s" }]), null, "a son who fits too: never the father, even if the document names only him (Critic #1159)");
  assert.equal(initialSuggestion("S. N.", [sipho], all), null);
  assert.equal(initialSuggestion("Nkosi", [sipho], all), null, "a surname alone is not an initial match");
  assert.equal(initialSuggestion("Sipho Nkosi", [sipho], all), null, "a whole name is the matcher's, not a suggestion");
  assert.equal(initialSuggestion("Mr S. Dlamini", [sipho], all), null);
  assert.equal(initialSuggestion("Mr B. Nkosi", [sipho, thandi], all), null);
  assert.equal(initialSuggestion("Mr S. Nkosi", [], all), null);
});
test("I4 only someone the document already names in full and has matched, never with the other title (Critic #1159)", () => {
  assert.equal(initialSuggestion("Mr S. Nkosi", [sipho], []), null, "nothing on the document names Sipho: the father outside the household may be printed so");
  assert.equal(initialSuggestion("Mr S. Nkosi", [{ id: "b", display_name: "Sibusiso Nkosi" }], [{ name: "Mrs Thandi Nkosi", memberId: "t" }]), null);
  assert.equal(initialSuggestion("Mrs S. Nkosi", [sipho], [{ name: "Mr Sipho Nkosi", memberId: "s" }]), null, "Mrs is never Mr Sipho");
  assert.equal(initialSuggestion("Ms S. Nkosi", [sipho], [{ name: "MR SIPHO NKOSI", memberId: "s" }]), null);
  assert.equal(initialSuggestion("Mr S. Nkosi", [sipho], [{ name: "Mr Sipho Nkosi", memberId: "s" }])?.id, "s");
  assert.equal(initialSuggestion("S. Nkosi", [sipho], [{ name: "Mr Sipho Nkosi", memberId: "s" }])?.id, "s", "no title printed: nothing to disagree");
  assert.equal(initialSuggestion("Mr S. Nkosi", [sipho], [{ name: "Mr S. Nkosi", memberId: "s" }]), null, "its own row is not another naming");
});
test("I3 Documents offers it beside the choice and links only when tapped", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /return \[\.\.\.policy\.detected_people\.map\(\(p\) => \(\{ name: p\.name, memberId: p\.matchedFamilyMemberId \}\)\), \.\.\.onPages\];/);
  assert.match(page, /const suggested = initialSuggestion\(person\.name, family, namedOnDocument\(policy, family\)\); return suggested \? <button type="button" className="button secondary" data-testid="initial-suggestion" onClick=\{\(\) => void linkPerson\(policy\.id, person\.name, suggested\.id\)\}>/);
});

for (const f of failures) console.error("FAIL", f);
console.log(`initial suggestion: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
