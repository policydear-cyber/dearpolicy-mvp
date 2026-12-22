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
  + "The premium for Ana Ruiz's plan is on file under Ben Ruiz, so it is counted in Ben Ruiz’s total, not again here.";

test("one item per sentence, every word kept in order", () => {
  const parts = noteParts(NOTE);
  assert.equal(parts.length, 4);
  assert.equal(joined(NOTE), NOTE);
});

test("the names each sentence leaves out are picked out; their reason follows", () => {
  const [a, b, c, d] = noteParts(NOTE);
  assert.equal(a.names, "Certificate of Insurance, Home Shield, Care Plan");
  assert.equal(b.lead, "The total also leaves out ");
  assert.equal(b.names, "Accident Plus III (Harbour Protect (7th Series) (EJ7)), Medical III (Harbour Protect (7th Series) (EJ7))");
  assert.match(b.rest, /^: the premiums their documents print/);
  assert.equal(c.names, "Lantern Enhanced Protector (PW9)");
  assert.equal(d.names, ""); // a sentence of another shape is kept whole
  assert.equal(d.lead, "The premium for Ana Ruiz's plan is on file under Ben Ruiz, so it is counted in Ben Ruiz’s total, not again here.");
});

test("a full stop inside a name never splits a sentence; a single sentence stays one item", () => {
  const one = "The total leaves out St. Mary Plan v2.1: no premium could be confirmed from the documents on file for it.";
  assert.equal(noteParts(one).length, 1);
  assert.equal(joined(one), one);
  assert.equal(noteParts(one)[0].names, "St. Mary Plan v2.1");
});
test("with no total shown, no part says 'The total' (Critic #1148)", () => {
  const parts = partsWithoutTotal(noteParts(NOTE)), text = parts.map((x) => x.lead + x.names + x.rest).join(" ");
  assert.doesNotMatch(text, /The total|It also leaves out/);
  assert.equal(parts[0].names, "Certificate of Insurance, Home Shield, Care Plan");
  assert.match(text, /^Certificate of Insurance, Home Shield, Care Plan: no premium could be confirmed from the documents on file for them\./);
  // Another person's total is still named: that total is shown under them.
  assert.match(text, /counted in Ben Ruiz’s total, not again here\.$/);
});

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
if (failures.length) process.exit(1);
