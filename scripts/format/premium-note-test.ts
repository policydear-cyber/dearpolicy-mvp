/** Premiums: what a person's total leaves out is drawn one item per sentence, with the left-out names in bold
 * (lib/format/premium-note.ts). Every word of the server's note is kept, in order. Made-up names.
 *   node --import tsx scripts/format/premium-note-test.ts */
import assert from "node:assert/strict";
import { noteParts, partsWithoutTotal } from "@/lib/format/premium-note";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const joined = (note: string) => noteParts(note).map((x) => x.lead + x.names + x.rest).join(" ");

const NOTE = "The total leaves out Certificate of Insurance, Home Shield, Care Plan: no premium could be confirmed from the documents on file for them. "
  + "The total also leaves out Accident Plus III (Harbour Protect (7th Series) (EJ7)), Medical III (Harbour Protect (7th Series) (EJ7)): the premiums their documents print may not be what is paid now. "
  + "It also leaves out Lantern Enhanced Protector (PW9): its document does not say how often the premium is paid. "
  + "Ana Ruiz's plan: its premium is counted in Ben Ruiz’s total.";

const ELSEWHERE = "Ana Ruiz's plan: its premium is counted in Ben Ruiz’s total.";
test("one item per sentence, every word kept in order", () => {
  const parts = noteParts(NOTE, ELSEWHERE);
  assert.equal(parts.length, 4);
  assert.equal(noteParts(NOTE, ELSEWHERE).map((x) => x.lead + x.names + x.rest).join(" "), NOTE);
});

test("the names each sentence leaves out are picked out; their reason follows", () => {
  const [a, b, c, d] = noteParts(NOTE, ELSEWHERE);
  assert.equal(a.names, "Certificate of Insurance, Home Shield, Care Plan");
  assert.equal(b.lead, "The total also leaves out ");
  assert.equal(b.names, "Accident Plus III (Harbour Protect (7th Series) (EJ7)), Medical III (Harbour Protect (7th Series) (EJ7))");
  assert.match(b.rest, /^: the premiums their documents print/);
  assert.equal(c.names, "Lantern Enhanced Protector (PW9)");
  // Counted under another person: its names bold, its reason after (TE2 round 82 #3).
  assert.equal(d.lead, ""); assert.equal(d.names, "Ana Ruiz's plan"); assert.equal(d.rest, ": its premium is counted in Ben Ruiz’s total.");
  // Alone, and with two names.
  assert.deepEqual(noteParts(ELSEWHERE, ELSEWHERE), [{ lead: "", names: "Ana Ruiz's plan", rest: ": its premium is counted in Ben Ruiz’s total." }]);
  const two = "A Plan and B Plan: their premiums are counted in Ben Ruiz’s and Ana Ruiz’s totals.";
  assert.equal(noteParts(two, two)[0].names, "A Plan and B Plan");
  // Without it, the sentence is never split off on a guess.
  assert.equal(noteParts(NOTE).length, 3);
});

test("a full stop inside a name never splits a sentence; a single sentence stays one item", () => {
  const one = "The total leaves out St. Mary Plan v2.1: no premium could be confirmed from the documents on file for it.";
  assert.equal(noteParts(one).length, 1);
  assert.equal(joined(one), one);
  assert.equal(noteParts(one)[0].names, "St. Mary Plan v2.1");
});
test("with no total shown, no part says 'The total' (Critic #1148)", () => {
  const parts = partsWithoutTotal(noteParts(NOTE, ELSEWHERE)), text = parts.map((x) => x.lead + x.names + x.rest).join(" ");
  assert.doesNotMatch(text, /The total|It also leaves out/);
  assert.equal(parts[0].names, "Certificate of Insurance, Home Shield, Care Plan");
  assert.match(text, /^Certificate of Insurance, Home Shield, Care Plan: no premium could be confirmed from the documents on file for them\./);
  // Another person's total is still named: that total is shown under them.
  assert.match(text, /counted in Ben Ruiz’s total\.$/);
});

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
if (failures.length) process.exit(1);
