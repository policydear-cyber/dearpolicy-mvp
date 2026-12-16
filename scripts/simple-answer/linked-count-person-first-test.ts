/** Scripted tests: a count of a person's documents said person first ("Grace is linked to 3 of them and Daniel to 2") is
 * held to the library's record, as "3 of them are linked to Grace" already is (live 16 Dec: "Desmond is linked to 12 of
 * them" above a server list that gave him 11). A wrong count is replaced by the record's counts in the server's words; a
 * right one is kept as written. Made-up household (Grace and Daniel Tern, Heron Assurance). No model, database or network.
 *   npm run -s simple:linked-count-person-first-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

type Doc = Household["documents"][number];
const doc = (policyId: string, name: string, linked: string[], supersededAt: string | null = null): Doc => ({ policyId, name, insurer: "Heron Assurance", productName: name.replace(/\.pdf$/, ""), policyNumber: null,
  documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-11-01", uploadedFor: linked[0] ?? null, linkedPeople: linked, supersededAt, processingStatus: "ready",
  pages: [{ page: 1, text: "HERON ASSURANCE - POLICY SCHEDULE" }] } as unknown as Doc);
const house = (docs: Doc[]): Household => ({ accountId: "51515151-5151-4515-8515-515151515151", members: [{ name: "Grace Tern", relationship: "self" }, { name: "Daniel Tern", relationship: "spouse" }], documents: docs } as unknown as Household);
// Grace: 3 live (one shared), Daniel: 2 live (one shared), one linked to nobody, and one of Grace's replaced by a newer upload.
const H = house([doc("a", "Heron Care Plus.pdf", ["Grace Tern"]), doc("b", "Heron Shield.pdf", ["Grace Tern"]), doc("c", "Heron Home.pdf", ["Grace Tern", "Daniel Tern"]),
  doc("d", "Heron Term.pdf", ["Daniel Tern"]), doc("e", "Heron Travel.pdf", []), doc("f", "Heron Care Plus 2024.pdf", ["Grace Tern"], "2026-11-02")]);
const bottom = (bottomLine: string) => verifyAnswer(H, readModelAnswer({ bottomLine, nextSteps: [], question: null, statements: [] })!, ["What documents do we have?"]).answer.bottomLine ?? "";

test("P1 person first, wrong count for the first person (a replaced upload counted): corrected", () => {
  const out = bottom("The household has 5 documents on file. Grace is linked to 4 of them and Daniel to 2, and one is not linked to anyone.");
  assert.doesNotMatch(out, /\b4 of them\b/);
  assert.match(out, /Grace (?:Tern )?is linked to 3\b/);
  assert.match(out, /Daniel (?:Tern )?(?:is linked )?to 2\b/);
});
test("P2 person first, wrong count for the second person (elided verb): corrected", () => {
  const out = bottom("Grace is linked to 3 of them and Daniel to 3.");
  assert.doesNotMatch(out, /Daniel (?:Tern )?to 3\b/);
  assert.match(out, /Daniel (?:Tern )?(?:is linked )?to 2\b/);
});
test("P3 person first, word count, \"documents\": wrong count corrected", () => {
  const out = bottom("Daniel is linked to three documents.");
  assert.doesNotMatch(out, /\bthree\b/);
  assert.match(out, /Daniel (?:Tern )?(?:is linked to|has) 2\b/);
});
test("C1 control: right counts are kept word for word", () => {
  const s = "Grace is linked to 3 of them and Daniel to 2, and one is not linked to anyone.";
  assert.match(bottom(s), new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});
test("C2 control: a number that is not a document count is untouched", () => {
  const s = "Grace's Heron Shield is linked to 2 riders in the schedule.";
  assert.match(bottom(s), /linked to 2 riders/);
});

test("P4 \"Grace has 4 linked\": corrected", () => {
  const out = bottom("Grace has 4 linked.");
  assert.doesNotMatch(out, /\b4\b/);
  assert.match(out, /Grace (?:Tern )?is linked to 3\b/);
});
test("P5 \"4 of them are Grace's\": corrected", () => {
  const out = bottom("Of the 5 documents, 4 of them are Grace's.");
  assert.doesNotMatch(out, /4 of them/);
  assert.match(out, /Grace (?:Tern )?is linked to 3\b/);
});
test("C3 control (TE2 F1): a benefit clause after a right count is kept whole", () => {
  const s = "Grace is linked to 3 of them and Daniel's Heron Term pays up to 5 times the sum insured.";
  assert.equal(bottom(s), s);
});
test("C4 control: a count said of two members together is not read as either one's", () => {
  const s = "Grace and Daniel are linked to 1 of them.";
  assert.equal(bottom(s), s);
});
for (const s of ["Daniel has 3 linked funds.", "Grace has 4 linked riders on Heron Shield."])
  test(`C5 control (TE2 F3): "${s}" is not a document count`, () => assert.equal(bottom(s), s));
test("P6 \"2 of them are Daniel's and 4 are Grace's\": the second clause is checked too", () => {
  const out = bottom("2 of them are Daniel's and 4 are Grace's.");
  assert.doesNotMatch(out, /4 are Grace's/);
  assert.match(out, /Grace (?:Tern )?(?:is linked )?to 3\b/);
});
console.log(`linked count person first: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) process.exit(1);
