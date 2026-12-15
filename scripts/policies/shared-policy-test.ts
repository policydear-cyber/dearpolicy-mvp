/** One person's view of a policy that covers several household members (Benefits, app/schedule/page.tsx): it says whom
 * else the policy covers and this person's own sum on it, so a figure printed for someone else is never read as theirs.
 * Made-up names and sums in several markets. Pure: no database, no network, no model.
 *   node --import tsx scripts/policies/shared-policy-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { namesList, sharedPolicyNote, sharedPolicyText } from "@/lib/policies/shared-policy";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const rahul = { id: "m2", name: "Rahul Menon" };
test("everyone's view and a policy only one person holds say nothing extra", () => {
  assert.equal(sharedPolicyNote(["Ng Siew Lan", "Rahul Menon"], null, []), null);
  assert.equal(sharedPolicyNote(["Rahul Menon"], rahul, [[{ owner: "Rahul Menon", amount: "S$600,000" }]]), null);
  assert.equal(sharedPolicyNote([], rahul, []), null);
});
test("a person not linked to the policy gets no note", () => {
  assert.equal(sharedPolicyNote(["Ng Siew Lan", "Aiden Menon"], rahul, []), null);
});
test("a shared policy names the others and this person's own sum, by name or by id", () => {
  assert.deepEqual(sharedPolicyNote(["Ng Siew Lan", "Rahul Menon"], rahul, [null, [{ owner: "Rahul Menon", amount: "S$150,000" }]]), { others: ["Ng Siew Lan"], ownSum: "S$150,000" });
  assert.deepEqual(sharedPolicyNote(["Ama Owusu", "Kofi Owusu", "Rahul Menon"], rahul, [[{ ownerId: "m9", owner: "Rahul Menon", amount: "GH₵ 9,000" }, { ownerId: "m2", owner: "Rahul Menon", amount: "GH₵ 80,000" }]]),
    { others: ["Ama Owusu", "Kofi Owusu"], ownSum: "GH₵ 80,000" });
  assert.deepEqual(sharedPolicyNote(["Siti Aminah", "Rahul Menon"], rahul, [[{ owner: "Siti Aminah", amount: "RM 50,000" }]]), { others: ["Siti Aminah"], ownSum: null }, "another person's sum is never this person's");
});
test("a person with two different sums on the policy (a base plan and a rider) gets no one sum", () => {
  assert.equal(sharedPolicyNote(["Ana", "Ben"], { id: "a", name: "Ana" }, [[{ owner: "Ana", amount: "S$100,000" }], [{ owner: "Ana", amount: "S$50,000" }]])?.ownSum, null);
  assert.equal(sharedPolicyNote(["Ana", "Ben"], { id: "a", name: "Ana" }, [[{ owner: "Ana", amount: "S$100,000" }], [{ owner: "Ana", amount: "S$100,000" }], [{ owner: "Ana", amount: null }]])?.ownSum, "S$100,000");
  assert.equal(sharedPolicyNote(["Ana", "Ben"], { id: "a", name: "Ana" }, [[{ owner: "Ana", amount: "S$100,000" }], [{ owner: "Ana", amount: "RM 100,000" }]])?.ownSum, null);
});
test("two members with the same name: one is this person, the other is still named", () => {
  const note = sharedPolicyNote(["Rahul Menon", "Rahul Menon"], rahul, []);
  assert.deepEqual(note?.others, ["another household member named Rahul Menon"]);
  assert.equal(sharedPolicyText(note!, "Rahul Menon"),
    "Another household member named Rahul Menon is also on this policy. An amount printed below may be for Rahul Menon or for another household member named Rahul Menon.");
});
test("the same name in other capitals or spacing is still the same name (TE #793 LOW 1)", () => {
  for (const twin of ["RAHUL MENON", "rahul  menon", " Rahul Menon "])
    assert.deepEqual(sharedPolicyNote(["Rahul Menon", twin], rahul, [])?.others, [`another household member named ${twin}`], twin);
  assert.deepEqual(sharedPolicyNote(["Rahul Menon", "Rahul Menen"], rahul, [])?.others, ["Rahul Menen"]);
  const route = readFileSync("app/api/coverage/route.ts", "utf8");
  assert.match(route, /\.map\(p=>person&&sameName\(p\.name,person\.name\)\?`another household member named \$\{p\.name\}`:p\.name\)/);
});
test("a name that starts like our own words keeps its case (TE #782 LOW 2)", () => {
  for (const name of ["an Lee", "this Tan", "another Ong"])
    assert.ok(sharedPolicyText({ others: [name], ownSum: null }, "Rahul Menon").startsWith(`${name} is also on this policy. An amount printed below`), name);
});
test("the sentence never gives another person's sum as this person's", () => {
  assert.equal(sharedPolicyText({ others: ["Ng Siew Lan"], ownSum: "S$150,000" }, "Rahul Menon"),
    "Ng Siew Lan is also on this policy. Rahul Menon's own sum insured on it is S$150,000. An amount printed below may be for Ng Siew Lan rather than Rahul Menon.");
  assert.equal(sharedPolicyText({ others: ["Chidi Okafor", "Ruth Okafor"], ownSum: null }, "Ada Okafor"), "Chidi Okafor and Ruth Okafor are also on this policy. An amount printed below may be for Ada Okafor or for Chidi Okafor and Ruth Okafor.");
  // A name keeps its own case at the start of the sentence (Critic #782 LOW 1).
  assert.equal(sharedPolicyText({ others: ["de Souza Ana"], ownSum: "S$1" }, "Ben Lim"), "de Souza Ana is also on this policy. Ben Lim's own sum insured on it is S$1. An amount printed below may be for de Souza Ana rather than Ben Lim.");
  assert.equal(namesList(["A", "B", "C"]), "A, B and C");
});
test("Benefits uses it in the person view, and drops the repeated owner names there", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /sharedPolicyNote\(rows\[0\]\?\.owners\?\?\[\],selectedPerson,rows\.map\(r=>r\.calculatedAgainst\)\)/);
  assert.match(page, /data-testid="shared-policy">\{sharedPolicyText\(note,selectedPerson!\.name\)\}/);
  // Still never in the shared view; elsewhere only when the row names other people than its policy's heading (schedule-repeats.ts).
  assert.match(page, /\{!shared\(rows\)&&rowNamesOwners\(benefit\.owners,rows\[0\]\.documentOwners\?\?rows\[0\]\.owners\)&&<small>\{benefit\.owners\.join\(", "\)\}<\/small>\}/);
});
test("a cover's page says it under a shared policy's figure, unless the figure is the person's own sum", () => {
  assert.equal(sharedPolicyText({ others: ["Ng Siew Lan"], ownSum: "S$150,000" }, "Rahul Menon", "this figure"),
    "Ng Siew Lan is also on this policy. Rahul Menon's own sum insured on it is S$150,000. This figure may be for Ng Siew Lan rather than Rahul Menon.");
  assert.equal(sharedPolicyText({ others: ["Ng Siew Lan"], ownSum: null }, "Rahul Menon", "this figure"), "Ng Siew Lan is also on this policy. This figure may be for Rahul Menon or for Ng Siew Lan.");
  const page = readFileSync("app/coverage/page.tsx", "utf8"), route = readFileSync("app/api/coverage/route.ts", "utf8");
  assert.match(page, /\{x\.shared&&x\.shared\.ownSum!==x\.figure&&<p className="muted" data-testid="shared-policy">\{sharedPolicyText\(x\.shared,data\.member\.name,"this figure"\)\}/);
  assert.match(route, /shared:others\.length\?\{others,ownSum:ownSum\(r\.source\.documentId\)\}:null/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`shared-policy: ${passed} passed, fetches 0`);
