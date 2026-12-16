/** The bottom line never tells the household about their own question's wording ("The question says "I" without a name,
 * so here is what the documents show for each of you"): the cards say whose each amount is and the question below asks
 * who it is (DC, 16 Dec: no "AI-mansplaining"; live q1 16 Dec). Only that lead-in goes; a clause after "so" that says
 * something is kept, and a sentence about anything else that is unclear (whose policy pays first, who treated you) is
 * untouched. Made-up household; no model, database or network.
 *   npm run -s simple:question-talk-test */
import assert from "node:assert/strict";
import type { Household, HouseholdDocument } from "../../lib/simple-chat/library";
import { verifyAnswer, withoutQuestionTalk } from "../../lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const cut = (text: string) => { const d: string[] = []; return withoutQuestionTalk(text, d); };

test("Q1 the lead-in and a clause that only introduces what follows go together", () => {
  assert.equal(cut('The question says "I" without a name, so here is what the documents show for each of you if you are hospitalised. Rowan and Mei both have a daily hospital cash benefit.'),
    "Rowan and Mei both have a daily hospital cash benefit.");
  assert.equal(cut("It isn't clear who is asking, so here are both. Rowan has cover."), "Rowan has cover.");
  assert.equal(cut("The question uses “my” without naming anyone. Rowan has cover."), "Rowan has cover.");
  assert.equal(cut("You didn't say which of you was admitted, so both are shown. Rowan has cover."), "Rowan has cover.");
});
test("Q2 a clause after \"so\" that says something is kept in its own words", () => {
  assert.equal(cut("Your question doesn't name anyone, so both of you are covered from day 11."), "Both of you are covered from day 11.");
});
test("C1 control: other unclear things and plain sentences about the question stay", () => {
  for (const s of ["It isn't clear whose policy pays first, so the insurer decides.", "You didn't say who treated you, so the panel rule may apply.",
    "The question asks about Rowan's plan.", "Rowan has cover. The question is who was admitted.", "Since the question does not say which of you, both are shown below."])
    assert.equal(cut(s), s, s);
});
test("C2 control (Critic #948): a figure or a condition is never cut with the lead-in, and a leftover that leans on it keeps the whole sentence", () => {
  for (const s of ['The question says "I" and Rowan has S$10,000 cover.', "The question mentions which of you is covered only if the policy was issued before 2020, then S$5,000 applies.",
    "The question doesn't say which of you, but only Rowan has cover, so ask.", 'The question asks about "my" policy, which is Rowan\'s Example Shield.', "You didn't say who is asking, so I assumed Rowan."])
    assert.equal(cut(s), s, s);
});
test("C3 control (TE2 #948 HIGH 1): what follows an introduction is never lost with it", () => {
  for (const [s, want] of [
    ["The question says \"I\" without a name, so here is what the documents show for each of you: Rowan is covered and Mei is not.", "Here is what the documents show for each of you: Rowan is covered and Mei is not."],
    ["You didn't say which of you was admitted, so both are shown, and neither policy covers dental.", "Both are shown, and neither policy covers dental."],
    ["It isn't clear who is asking, so here is each person's cover; neither covers pre-existing conditions.", "Here is each person's cover; neither covers pre-existing conditions."],
    ["It isn't clear who is asking, so here is what each plan pays, except Mei's rider is still being read.", "Here is what each plan pays, except Mei's rider is still being read."],
    ["It isn't clear who is asking, so this answer covers both: only Rowan's plan pays for physiotherapy.", "This answer covers both: only Rowan's plan pays for physiotherapy."],
  ]) assert.equal(cut(s), want, s);
});
test("C4 control (TE2 #948 HIGH 2): a bottom line that is only this talk keeps the model's words", () => {
  const s = 'The question says "I" without a name, so here is what the documents show for each of you.';
  const d: string[] = [];
  assert.equal(withoutQuestionTalk(s, d), s); assert.deepEqual(d, []);
});
const doc = { policyId: "eeeeeeee-0000-4000-8000-000000000001", name: "x.pdf", insurer: "Example Insurance", productName: "Example Shield", policyNumber: null, documentType: null,
  documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-10-28", uploadedFor: "Rowan Hartley", linkedPeople: ["Rowan Hartley", "Mei Hartley"],
  supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: "Daily hospital cash is paid for each day in hospital." }], tableState: "read" } as unknown as HouseholdDocument;
const H = { accountId: "44444444-4444-4444-8444-444444444444", members: [{ name: "Rowan Hartley", relationship: "self" }, { name: "Mei Hartley", relationship: "spouse" }], documents: [doc] } as unknown as Household;
test("Q3 in a whole answer the bottom line loses only the lead-in", () => {
  const { answer } = verifyAnswer(H, { bottomLine: 'The question says "I" without a name, so here is what the documents show for each of you. Both of you have daily hospital cash.', nextSteps: [], question: "Who was in hospital, Rowan or Mei?", statements: [] } as never, ["What do I get if I'm hospitalised?"]);
  assert.equal(answer.bottomLine, "Both of you have daily hospital cash.");
});
test("C5 control (TE2 #948 HIGH 2): when a later check removes the rest of the line, the model's words stay", () => {
  for (const rest of ["Who was in hospital, Rowan or Mei?", "Rowan gets S$999 a day."]) {
    const line = `It isn't clear which of you was admitted, so both are shown. ${rest}`;
    const { answer } = verifyAnswer(H, { bottomLine: line, nextSteps: [], question: null, statements: [] } as never, ["What do I get if I'm hospitalised?"]);
    assert.equal(answer.bottomLine, "It isn't clear which of you was admitted, so both are shown.", rest);
  }
});
console.log(`question talk: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) process.exit(1);
