/** Scripted tests: "Every document was read" is never left standing above documents the library holds as read only in
 * part, not yet read for benefits, or not read at all (live 16 Dec: "None of your documents is still being read, on hold
 * or unreadable. Every document was read." above three "read in part" lines). The sentence names what was not read in
 * full; when every document was read in full it is kept as written. Made-up household (Grace and Daniel Tern, Heron
 * Assurance). No model, database or network.
 *   npm run -s simple:every-read-in-part-test */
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
const doc = (policyId: string, product: string, extra: Partial<Doc> = {}): Doc => ({ policyId, name: `${product}.pdf`, insurer: "Heron Assurance", productName: product, policyNumber: null,
  documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-11-01", uploadedFor: "Grace Tern", linkedPeople: ["Grace Tern"], supersededAt: null, processingStatus: "ready",
  pages: [{ page: 1, text: "HERON ASSURANCE - POLICY SCHEDULE" }, { page: 2, text: "Benefits" }], ...extra } as unknown as Doc);
const house = (docs: Doc[]): Household => ({ accountId: "51515151-5151-4515-8515-515151515151", members: [{ name: "Grace Tern", relationship: "self" }, { name: "Daniel Tern", relationship: "spouse" }], documents: docs } as unknown as Household);
const bottom = (h: Household, bottomLine: string) => verifyAnswer(h, readModelAnswer({ bottomLine, nextSteps: [], question: null, statements: [] })!, ["Which documents are still being read or couldn't be read?"]).answer.bottomLine ?? "";

const FULL = doc("a", "Heron Care Plus");
const PART = doc("b", "Heron Shield", { unreadablePages: [1] } as Partial<Doc>);
const LEAD = "None of your documents is still being read, on hold or unreadable.";

test("P1 one document read in part: \"Every document was read\" names it", () => {
  const out = bottom(house([FULL, PART]), `${LEAD} Every document was read.`);
  assert.doesNotMatch(out, /Every document was read\.(?!\S)/);
  assert.match(out, /Heron Shield/);
  assert.match(out, /not read in full|in part/);
});
test("P2 \"All your documents were read\" wording: same", () => {
  const out = bottom(house([FULL, PART]), "All of your documents were read.");
  assert.match(out, /Heron Shield/);
});
test("P3 a document not read at all: the sentence is replaced by the library's count", () => {
  const failed = doc("c", "Heron Travel", { processingStatus: "failed" } as Partial<Doc>);
  const out = bottom(house([FULL, failed]), "Every uploaded document was read.");
  assert.doesNotMatch(out, /Every uploaded document was read/);
  assert.match(out, /Not every document has been read: Heron Travel could not be read\./);
});
test("C1 control: every document read in full keeps the sentence word for word", () => {
  assert.match(bottom(house([FULL, doc("d", "Heron Term")]), `${LEAD} Every document was read.`), /Every document was read\./);
});
test("C2 control: \"Not every document was read\" is not a claim that all were", () => {
  assert.match(bottom(house([FULL, PART]), "Not every document was read in full."), /Not every document was read in full\./);
});
test("C3 control: a replaced upload read in part does not count", () => {
  assert.match(bottom(house([FULL, doc("e", "Heron Shield", { unreadablePages: [1], supersededAt: "2026-11-02" } as Partial<Doc>)]), "Every document was read."), /^Every document was read\.$/);
});

test("P4 a document still being read: said in the Documents page's words", () => {
  const out = bottom(house([FULL, doc("r", "Heron Home", { processingStatus: "extracting", readingLive: true } as Partial<Doc>)]), "Every document was read.");
  assert.match(out, /Not every document has been read: Heron Home is still being read\./);
});
for (const s of ["Your documents were all read.", "DearPolicy read every document.", "Everything you uploaded has been read."])
  test(`P5 other wording of the claim: "${s}"`, () => assert.match(bottom(house([FULL, PART]), s), /Every document was read, but Heron Shield was not read in full\./));
test("C4 control: \"Every document was read only in part\" is not a claim that all were read in full", () => {
  assert.equal(bottom(house([FULL, PART]), "Every document was read only in part."), "Every document was read only in part.");
});
test("C5 control: \"Not all of your documents were read\" is kept", () => {
  // (An earlier check leaves this sentence out on its own; it is never turned into a claim that all were read.)
  assert.doesNotMatch(bottom(house([FULL, PART]), "Not all of your documents were read."), /Every document was read|Not every document has been read/);
});
test("P9 live 16 Dec wording \"Every document in your household's list was read by the app; none is marked …\": names it", () => {
  const out = bottom(house([FULL, PART]), "Every document in your household's list was read by the app; none is marked as unreadable, still being read or on hold.");
  assert.doesNotMatch(out, /Every document in your household's list was read/);
  assert.match(out, /Heron Shield/);
  assert.match(out, /not read in full|in part/);
});
test("C9 control: the same wording with every document read in full stays as written", () => {
  const said = "Every document in your household's list was read by the app; none is marked as unreadable, still being read or on hold.";
  assert.equal(bottom(house([FULL]), said), said);
});
for (const said of ["Every document you have uploaded was read.", "Every document in DearPolicy was read.", "Every document on your Documents page was read.",
  "Every page in your library was read.", "All of your household's documents were read.", "Each of your 2 documents was read.", "Every one of your documents was read."])
  test(`P10 any wording (TE2 #935): "${said}" names the one read in part, never a generic line`, () => {
    const out = bottom(house([FULL, PART]), said);
    assert.match(out, /Heron Shield was not read in full/);
    assert.doesNotMatch(out, /Here is what your documents say/);
  });
for (const said of ["Every document linked to Daniel was read.", "Every page of the Heron Care Plus schedule was read.", "Every document you upload is read.",
  "Not every document in DearPolicy was read.", "Every document in DearPolicy will be read.", "Every file was partly read."])
  test(`C10 control: about some documents, or not a claim that all were read: "${said}" stays`, () => assert.equal(bottom(house([FULL, PART]), said), said));
for (const said of ["Every document you have uploaded was read.", "Every one of your documents was read."])
  test(`C11 control: all read in full: "${said}" stays`, () => assert.equal(bottom(house([FULL]), said), said));
const DANS = doc("c", "Heron Travel", { uploadedFor: "Daniel Tern", linkedPeople: ["Daniel Tern"] } as Partial<Doc>);
for (const said of ["Grace's documents were all read.", "Every document for Grace was read.", "Every document linked to Grace has been read.", "All of Grace's files were read.", "Every document Grace uploaded was read."])
  test(`P11 one person's documents (TE2 #935 MED): "${said}" is held to Grace's documents`, () => {
    const out = bottom(house([FULL, PART, DANS]), said);
    assert.match(out, /^Every document linked to Grace Tern was read, but Heron Shield was not read in full\./, out);
  });
for (const said of ["Daniel's documents were all read.", "Every document for Daniel was read.", "Grace's documents were not all read.", "Grace's documents were read in part."])
  test(`C12 control: "${said}" stays (true of that person, or not a claim that all were read)`, () => assert.equal(bottom(house([FULL, PART, DANS]), said), said));
const DANS_PART = doc("d", "Heron Home", { uploadedFor: "Daniel Tern", linkedPeople: ["Daniel Tern"], unreadablePages: [1] } as Partial<Doc>);
for (const said of ["Every document was read, including Grace's.", "All documents were read, for example Grace's schedule."])
  test(`P12 (Critic #939 MED): a household-wide claim naming one person is held to the household: "${said}"`, () => {
    const out = bottom(house([FULL, DANS_PART]), said);
    assert.match(out, /^Every document was read, but Heron Home was not read in full\./, out);
  });
test("P13 the same household: \"Grace's documents were all read.\" is true of Grace and stays", () =>
  assert.equal(bottom(house([FULL, DANS_PART]), "Grace's documents were all read."), "Grace's documents were all read."));
// Live 17 Dec q5 (prod 77bb0fb5): the claim reworded with "all" standing for the documents named first.
for (const said of ["None of your documents is marked as unreadable, still being read or on hold; all were read by the app.",
  "Your documents are in DearPolicy, and they were all read.", "Of your documents, every one of them was read.", "Your uploaded files: all of them have been read."])
  test(`P14 "all"/"they" for the documents: "${said}" names the one read in part`, () => {
    const out = bottom(house([FULL, PART]), said);
    assert.match(out, /Heron Shield was not read in full/, out);
  });
for (const said of ["None of your documents is marked as unreadable, still being read or on hold; all were read by the app."])
  test(`C14 control: all read in full: "${said}" stays`, () => assert.equal(bottom(house([FULL]), said), said));
for (const said of ["Your documents were not all read.", "Of your documents, not all were read.", "Your documents: all were read in part.", "Your documents list the amounts, and all of them were checked."])
  test(`C15 control: "${said}" is not a claim that all were read in full`, () => assert.doesNotMatch(bottom(house([FULL, PART]), said), /Every document was read/));
test("C13 control (Critic #939 LOW): a content sentence that only mentions read documents stays", () => {
  const said = "All amounts for Grace come from documents that were read.";
  assert.equal(bottom(house([FULL, PART]), said), said);
});
console.log(`every read in part: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) process.exit(1);
