/** "Whose document is this?" is asked once, not on every person's Home (lib/home/unclaimed-here.ts; TE2 round 70 #5).
 * Made-up people. Run: node --import tsx scripts/home/unclaimed-here-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { documentTodoHere, householdTodosHere, unclaimedForHome, unclaimedOnHome } from "@/lib/home/unclaimed-here";
import { waitingForPerson } from "@/lib/home/waiting-for-person";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const owner = { id: "o", policy_count: 2 }, spouse = { id: "s", policy_count: 1 }, child = { id: "c", policy_count: 0 };
const family = [owner, spouse, child];
const photo = { id: "d1", upload_choice: null }, forSpouse = { id: "d2", upload_choice: "s" }, notSure = { id: "d3", upload_choice: "not_sure" };

test("U1 a document chosen for no one is asked on the Home the household opens on, not on another person's", () => {
  assert.deepEqual(unclaimedOnHome([photo, notSure], family, "o"), [photo, notSure]);
  assert.deepEqual(unclaimedOnHome([photo, notSure], family, "s"), []);
});
test("U2 a document chosen at upload for someone is asked on that person's Home and on the opening Home", () => {
  assert.deepEqual(unclaimedOnHome([forSpouse], family, "s"), [forSpouse]);
  assert.deepEqual(unclaimedOnHome([forSpouse], family, "o"), [forSpouse], "the owner lands on the opening Home: it is asked there too");
  assert.deepEqual(unclaimedOnHome([forSpouse], family, "c", true), [], "an empty person is not asked about a document chosen for someone else");
});
test("U3 an empty person is asked about documents chosen for no one: their 'Choose whose it is' button leads here", () => {
  assert.deepEqual(unclaimedOnHome([photo, forSpouse], family, "c", true), [photo]);
});
test("U4 the opening person follows Family's rule: an owner with nothing opens on the first person with a document", () => {
  const fam = [{ id: "o", policy_count: 0 }, { id: "s", policy_count: 1 }];
  assert.deepEqual(unclaimedOnHome([photo], fam, "s"), [photo]);
  assert.deepEqual(unclaimedOnHome([photo], fam, "o"), []);
  assert.deepEqual(unclaimedOnHome([photo], fam, null), [photo], "no person shown: all of them");
});
test("U6 a brochure or benefit illustration is never asked about on Home: it may be for a plan never bought", () => {
  const brochure = { id: "b1", upload_choice: null, document_role: "brochure" };
  const illustration = { id: "b2", upload_choice: "s", document_role: "policy_illustration" };
  const schedule = { id: "b3", upload_choice: null, document_role: "personal_schedule" };
  const unread = { id: "b4", upload_choice: null, document_role: null };
  assert.deepEqual(unclaimedOnHome([brochure, illustration, schedule, unread], family, "o"), [schedule, unread]);
  assert.deepEqual(unclaimedOnHome([illustration], family, "s"), [], "not on the person it was chosen for either");
  assert.deepEqual(unclaimedOnHome([brochure, schedule], family, "c", true), [schedule], "nor on an empty person's Home");
  assert.deepEqual(unclaimedOnHome([brochure, schedule], family, null), [schedule], "nor with no person shown");
  assert.equal(waitingForPerson([brochure, illustration, schedule], "s", family), 1, "an empty Home doesn't count it as waiting");
});
test("U7 the list Home is sent keeps real papers ahead of sales papers, so brochures never push one off (Critic on #1345)", () => {
  const brochures = Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, document_role: "brochure" }));
  const schedule = { id: "s1", document_role: "personal_schedule" }, unread = { id: "s2", document_role: null };
  const sent = unclaimedForHome([...brochures, schedule, unread]);
  assert.equal(sent.length, 12);
  assert.deepEqual(sent.slice(0, 2), [schedule, unread], "asked-about papers first, in the order given");
  assert.deepEqual(unclaimedForHome([schedule, brochures[0], unread]), [schedule, unread, brochures[0]]);
  assert.match(readFileSync("app/api/dashboard/route.ts", "utf8"), /const unclaimedShown=unclaimedForHome\(unclaimedRows\.rows\.filter\(\(r\)=>!r\.nobody_here\)\);[\s\S]{0,400}const unclaimed=\{rows:unclaimedShown\.map\(/);
});
test("U5 Home draws the panel from the filtered list", () => {
  const page = readFileSync("app/page.tsx", "utf8");
  assert.match(page, /const unclaimedHere=unclaimedOnHome\(data\?\.unclaimed\?\?\[\],data\?\.family\?\?\[\],active\?\.id,personEmpty\);/);
  assert.match(page, /\{!!data&&!!unclaimedHere\.length&&role!=="member"&&<section className="section unclaimed-panel" id="whose-documents">/);
  assert.match(page, /<div className="unclaimed-list">\{unclaimedHere\.map\(doc=>/);
  const panel = page.slice(page.indexOf('id="whose-documents"'), page.indexOf("</section>}", page.indexOf('id="whose-documents"')));
  assert.doesNotMatch(panel, /data\.unclaimed/);
});

test("U6 the household's to-dos (passwords, unread documents, names to confirm) are listed once, on the opening Home (TE2 round 71 #5)", () => {
  assert.equal(householdTodosHere(family, "o"), true);
  assert.equal(householdTodosHere(family, "s"), false);
  assert.equal(householdTodosHere(family, "c"), false);
  assert.equal(householdTodosHere([{ id: "o", policy_count: 0 }, { id: "s", policy_count: 1 }], "s"), true, "an owner with nothing opens on the first person with a document");
  assert.equal(householdTodosHere(family, null), true, "no person shown");
  assert.equal(householdTodosHere([], "o"), true, "no person yet");
  const page = readFileSync("app/page.tsx", "utf8");
  assert.match(page, /<HomeAttention memberId=\{active\?\.id\} family=\{data\?\.family\?\?\[\]\} askedAbove=\{data&&role!=="member"\?unclaimedHere\.filter\(d=>d\.names\?\.length===1\)\.map\(d=>d\.id\):\[\]\}\/>/);
  const box = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(box, /const all = \(policies \?\? \[\]\)\.filter\(\(p\) => here \|\| documentTodoHere\(p, memberId\)\);/);
  assert.match(box, /const names = \(here \? all : \[\]\)\.filter\(/);
  assert.match(box, /if \(!here && c\.family_member_id !== memberId\) continue;/);
});

test("U7 a document's own to-do is also on its person's Home: uploaded for them or linked to them (TE2 round 72 #4)", () => {
  assert.equal(documentTodoHere({ upload_choice: "s" }, "s"), true);
  assert.equal(documentTodoHere({ upload_choice: null, linked_people: [{ id: "s" }] }, "s"), true);
  assert.equal(documentTodoHere({ upload_choice: "s" }, "c"), false);
  assert.equal(documentTodoHere({ upload_choice: "not_sure" }, "c"), false);
  assert.equal(documentTodoHere({ upload_choice: "s" }, null), false);
});

for (const f of failures) console.error("FAIL", f);
console.log(`unclaimed here: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
