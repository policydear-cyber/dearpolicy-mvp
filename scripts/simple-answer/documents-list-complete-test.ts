/** "What documents do we have?" never leaves a document out: once the answer gives one person's files, it is that
 * person's list as the library records it (even when the model quoted a page), every other person with documents gets
 * theirs, and a document linked to no one is said too (live 16 Dec: an answer named 2 of one person's 11 documents and
 * left CareShield Life and the information booklet unnamed). A question naming a person, a reading-status question and an
 * answer with no per-person point are unchanged. Made-up household (Rowan and Mei Hartley); no model, database or network.
 *   npm run -s simple:documents-list-complete-test */
import assert from "node:assert/strict";
import type { Household, HouseholdDocument } from "../../lib/simple-chat/library";
import type { ModelStatement } from "../../lib/simple-chat/prompt";
import { verifyAnswer } from "../../lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const base = { policyId: "dddddddd-0000-4000-8000-000000000001", name: "x.pdf", insurer: "Example Insurance", productName: null, policyNumber: null, documentType: null,
  documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-10-28", uploadedFor: "Rowan Hartley", linkedPeople: ["Rowan Hartley"],
  supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: "Example Shield policy schedule for the insured\nWaiting period: 30 days" }], tableState: "read" } as unknown as HouseholdDocument;
const doc = (n: number, extra: Partial<HouseholdDocument>): HouseholdDocument => ({ ...base, policyId: `dddddddd-0000-4000-8000-00000000000${n}`, ...extra });
const H = { accountId: "33333333-3333-4333-8333-333333333333", members: [{ name: "Rowan Hartley", relationship: "self" }, { name: "Mei Hartley", relationship: "spouse" }],
  documents: [doc(1, { name: "Shield.pdf", productName: "Example Shield" }), doc(2, { name: "Care.pdf", productName: "Example Care", linkedPeople: ["Rowan Hartley", "Mei Hartley"] }),
    doc(3, { name: "Travel.pdf", productName: "Example Travel" }), doc(4, { name: "Life.pdf", productName: "Example Life", linkedPeople: ["Mei Hartley"], uploadedFor: "Mei Hartley" }),
    doc(5, { name: "Loose.pdf", productName: "Example Loose", linkedPeople: [] }), doc(6, { name: "Old.pdf", productName: "Example Old", supersededAt: "2026-11-01" })] } as unknown as Household;
const st = (text: string, document: string | null, quote: string | null, extra: Partial<ModelStatement> = {}): ModelStatement =>
  ({ kind: "fact", text, person: null, document, quote, amount: null, alternativeGroup: null, percentOf: null, conditions: [], ...extra } as ModelStatement);
const QUOTED = [st("Rowan has the Example Shield policy schedule.", "D1", "Example Shield policy schedule")];
const lines = (statements: ModelStatement[], q: string) =>
  verifyAnswer(H, { bottomLine: "You have 5 documents on file.", nextSteps: [], question: null, statements } as never, [q]).answer.statements!.map((s) => s.text);

test("P1 a quoted point about one person's files is that person's full list, and the other person's list follows", () => {
  const t = lines(QUOTED, "What documents do we have?");
  assert.equal(t[0], "Rowan Hartley has 3 documents linked in DearPolicy: Example Shield; Example Care; Example Travel.");
  assert.equal(t[1], "Mei Hartley has 2 documents linked in DearPolicy: Example Care; Example Life.");
});
test("P2 a document linked to no one is said; a replaced one is not", () => {
  const t = lines(QUOTED, "What documents do we have?").join("\n");
  assert.match(t, /Example Loose[^\n]*not linked to anyone/);
  assert.doesNotMatch(t, /Example Old/);
});
test("P3 an unquoted one-person point starts the lists the same way", () => {
  const t = lines([st("Mei has the life schedule.", null, null)], "What documents have we uploaded?");
  assert.equal(t[0], "Mei Hartley has 2 documents linked in DearPolicy: Example Care; Example Life.");
  assert.match(t.join("\n"), /^Rowan Hartley has 3 documents/m);
});
test("P4 two points about the same person give one list", () => {
  const t = lines([...QUOTED, st("Rowan also has the travel schedule.", "D3", "Example Shield policy schedule")], "What documents do we have?");
  assert.equal(t.filter((x) => /^Rowan Hartley has/.test(x)).length, 1);
});
test("P5 \"What's in our library?\" and \"What do we have on file?\" are the same question (TE2 #936 M1)", () => {
  for (const q of ["What's in our library?", "What do we have on file?"]) assert.match(lines(QUOTED, q).join("\n"), /^Mei Hartley has 2 documents/m, q);
});
test("P6 a document still being read or that could not be read says so in the list (TE2 #936 M2)", () => {
  const h = { ...H, documents: [...H.documents, doc(7, { name: "Scan.pdf", productName: "Example Scan", linkedPeople: ["Mei Hartley"], processingStatus: "failed" })] } as unknown as Household;
  const t = verifyAnswer(h, { bottomLine: "You have 6 documents on file.", nextSteps: [], question: null, statements: QUOTED } as never, ["What documents do we have?"]).answer.statements!.map((s) => s.text).join("\n");
  assert.match(t, /^Mei Hartley has 3 documents linked in DearPolicy: [^\n]*Example Scan \(could not be read\)/m, t);
  assert.doesNotMatch(t, /Example Shield \(/, t);
});
test("C5 control: a question about one relative (\"my wife\") is not the household's list (TE2 #936 L1)", () => {
  assert.doesNotMatch(lines(QUOTED, "Which documents does my wife have?").join("\n"), /Mei Hartley has/);
});
test("C6 control (Critic #936 MED): a cover question mentioning the documents keeps a one-person condition and gets no lists", () => {
  const wait = st("Rowan's plan has a 30-day waiting period.", "D1", "Example Shield policy schedule");
  for (const q of ["What am I covered for in our documents?", "Do my documents say anything about waiting periods?", "Are the documents we uploaded enough to claim for a broken arm?"]) {
    const t = lines([wait], q);
    assert.deepEqual(t, [wait.text], q);
  }
});
test("C7 a list question's one-person point that is not about files stays as written, and every list follows it (TE2 #944 M1)", () => {
  const wait = st("Rowan's plan has a 30-day waiting period.", "D1", "Example Shield policy schedule");
  const t = lines([wait], "What documents do we have?");
  assert.equal(t[0], wait.text);
  assert.match(t.join("\n"), /^Rowan Hartley has 3 documents/m);
  assert.match(t.join("\n"), /^Mei Hartley has 2 documents/m);
  assert.match(t.join("\n"), /Example Loose[^\n]*not linked to anyone/);
});
test("P7 other list wordings: \"Show me everything we've uploaded\", \"Which files are on file for us?\"", () => {
  for (const q of ["Show me everything we've uploaded.", "Which files do we have?", "List our documents."]) assert.match(lines(QUOTED, q).join("\n"), /^Mei Hartley has 2 documents/m, q);
});
test("C8 (Critic #936 LOW, TE2 #944 M1/M2): a file point that says more than whose files they are keeps its words, and the lists follow", () => {
  for (const text of ["Rowan has hospital cover under the Example Shield policy, with a 30-day waiting period.",
    "Rowan has the Example Shield policy schedule, valid only in Singapore.", "Rowan has the Example Shield policy schedule; it ends on 31 March 2027.",
    "Rowan has the Example Shield policy schedule for his hospital stays.", "Rowan has the Example Shield policy schedule, renewed every year.",
    "Rowan has the Example Shield policy schedule, which excludes pre-existing conditions."]) {
    const t = lines([st(text, "D1", "Example Shield policy schedule")], "What documents do we have?");
    assert.ok(t.includes(text), text);
    const all = t.join("\n");
    assert.match(all, /^Rowan Hartley has 3 documents/m, text);
    assert.match(all, /^Mei Hartley has 2 documents/m, text);
    assert.match(all, /Example Loose[^\n]*not linked to anyone/, text);
    // The list carries no quote and no condition of the point it follows.
    assert.equal(t.indexOf(text) < t.findIndex((x) => /^Rowan Hartley has/.test(x)), true, text);
  }
});
test("P8 a plain file point in other words is folded into the lists (TE2 #944 LOW)", () => {
  for (const text of ["Rowan's file is the Example Shield policy schedule.", "Rowan has the Example Shield policy schedule and the Example Travel certificate."]) {
    const t = lines([st(text, "D1", "Example Shield policy schedule")], "What documents do we have?");
    assert.ok(!t.includes(text), text);
    assert.equal(t[0], "Rowan Hartley has 3 documents linked in DearPolicy: Example Shield; Example Care; Example Travel.", text);
  }
});
test("C1 control: a question naming a person gets only that person's list", () => {
  const t = lines(QUOTED, "What documents does Rowan have?").join("\n");
  assert.doesNotMatch(t, /Mei Hartley has/);
});
test("C2 control: a reading-status question is not turned into lists", () => {
  const t = lines(QUOTED, "Which documents couldn't be read?").join("\n");
  assert.doesNotMatch(t, /has \d+ documents linked/);
});
test("C3 control: with no point about one person's files, the model's points stay as written", () => {
  const said = st("The Example Shield policy schedule is on file.", "D1", "Example Shield policy schedule");
  assert.deepEqual(lines([said], "What documents do we have?"), [said.text]);
});
test("C4 a quoted point naming two people that says only whose files they are becomes both lists", () => {
  const both = st("Rowan and Mei are both linked to the Example Care schedule.", "D2", "Example Shield policy schedule");
  const t = lines([both], "What documents do we have?");
  assert.ok(!t.includes(both.text));
  assert.match(t.join("\n"), /^Rowan Hartley has 3 documents/m);
  assert.match(t.join("\n"), /^Mei Hartley has 2 documents/m);
});
console.log(`documents list complete: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) process.exit(1);
