/** Scripted tests: beside the answer's own question, a next step that only asks the household to tell DearPolicy more is
 * left out, so the ask is said once (DC, 16 Dec; live "What am I covered for if I'm hospitalised?": "If a stay is coming,
 * tell me who it is for, how long it was …" under the question "Who is the hospital stay for …?"). Any other step stays,
 * and with no question every step stays. Made-up household. No model, database or network.
 *   npm run -s simple:steps-not-question-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const H = { accountId: "51515151-5151-4515-8515-515151515151", members: [{ name: "Grace Tern", relationship: "self" }], documents: [{ policyId: "a", name: "Heron Care.pdf", insurer: "Heron Assurance",
  productName: "Heron Care", policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-11-01", uploadedFor: "Grace Tern",
  linkedPeople: ["Grace Tern"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: "HERON CARE - POLICY SCHEDULE\nGive written notice of a claim within 30 days." }] }] } as unknown as Household;
const steps = (nextSteps: string[], question: string | null) =>
  verifyAnswer(H, readModelAnswer({ bottomLine: "Heron Care pays a daily hospital benefit.", nextSteps, question, statements: [] })!, ["What am I covered for if I'm hospitalised?"]).answer.nextSteps;
const Q = "Who is the hospital stay for, and was it caused by an accident or an illness?";
const TELL = "If a stay is coming, tell me who it is for, how long it was and whether it was an accident or an illness, and I can be more exact.";
const CALL = "For a claim, call Heron Assurance and give written notice within 30 days.";

test("P1 a 'tell me' step beside the question is left out; the claim step stays", () => assert.deepEqual(steps([TELL, CALL], Q), [CALL]));
test("P2 \"Let me know …\" and \"Please tell me …\" too", () => assert.deepEqual(steps(["Let me know who the stay is for.", "Please tell me whether it was an accident or an illness."], Q), []));
test("C1 control: with no question every step stays", () => assert.deepEqual(steps([TELL, CALL], null), [TELL, CALL]));
test("C2 control: a step with anything more than the ask stays whole", () => {
  const mixed = "Tell me the dates of the stay. Keep every receipt, as the insurer asks for originals.";
  assert.deepEqual(steps([mixed], Q), [mixed]);
});
test("C3 control: a step telling the household to tell the insurer stays", () => assert.deepEqual(steps(["Tell Heron Assurance within 30 days."], Q), ["Tell Heron Assurance within 30 days."]));

for (const keep of ["Tell us about the stay and send the original bill to Heron Assurance within 30 days.", "If you are admitted overseas, tell me the country and call Heron Assurance's 24-hour line first.",
  "Send me the discharge summary once you have it, and keep the original for the insurer.", "Tell me the hospital name so I can find its contact number."])
  test(`C4 control (TE2 #933): a step with an action or an ask of its own stays: "${keep}"`, () => assert.deepEqual(steps([keep], Q), [keep]));
test("C5 control: an ask for facts the question does not ask stays", () => assert.deepEqual(steps(["Let me know the dates of the stay."], Q), ["Let me know the dates of the stay."]));
test("C6 control (Critic #933): a model question with no \"?\" is not shown, so the tell-me step stays", () =>
  assert.deepEqual(steps(["Tell me which person."], "Which person"), ["Tell me which person."]));
console.log(`steps not question: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) process.exit(1);
