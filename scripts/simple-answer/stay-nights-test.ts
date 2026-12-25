/** Scripted tests: a hospital stay given in nights ("I was in hospital for 5 nights") against a benefit paid by the day.
 * A night is not a day, so nothing is worked out from the nights; where the row prints every term a stay needs, the
 * household is asked for the days (one question, in place of the model's own), and a later message giving the days is
 * worked out as before (chat loop probe, 24 Dec: the answer showed the daily rate and said nothing more). Made-up
 * insurers, people and documents. No model, database or network.
 *   npm run -s simple:stay-nights-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { NIGHTS_QUESTION, readModelAnswer, stayNightsSaid, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
type Card = { text: string; amount?: { text: string } | null };
function ask(row: string, written: string[], o: { stayDays?: number | null; question?: string | null; amount?: string; insurer?: string; currency?: string } = {}) {
  const doc = { policyId: "p", name: "p.pdf", insurer: o.insurer ?? "Juniper Mutual Assurance", productName: "Hospital Cash Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Mira Castell", linkedPeople: ["Mira Castell"], supersededAt: null, processingStatus: "ready",
    pages: [{ page: 1, text: [o.insurer ?? "Juniper Mutual Assurance", "HOSPITAL CASH PLAN - SCHEDULE", "Insured: Mira Castell", "Benefit\tWhat we pay", row].join("\n") }] };
  const house = { accountId: "61616161-6161-4616-8616-616161616161", currency: o.currency ?? "SGD", members: [{ name: "Mira Castell", relationship: "self" }], documents: [doc] } as unknown as Household;
  const amount = o.amount ?? row.match(/(?:S\$|RM|US\$)[\d,]+/)![0];
  const raw = { bottomLine: "Here is what the schedule prints.", nextSteps: [], question: o.question ?? null, statements: [{ kind: "amount", text: "Daily cash.", person: "Mira Castell", document: "D1", quote: row, amount,
    percentOf: null, conditions: [], alternativeGroup: null, perDay: o.stayDays ? { stayDays: o.stayDays } : null, ofBill: null }] };
  const { answer, report } = verifyAnswer(house, readModelAnswer(raw)!, written);
  const all = JSON.stringify(answer);
  return { cards: ((answer.statements ?? []) as Card[]).filter((s) => s.amount).map((s) => s.amount!.text), questions: ((answer as { questions?: { text: string }[] }).questions ?? []).map((q) => q.text), all, report };
}
const DAILY = "Hospital cash\tS$150 per day in hospital, from the first day, up to 30 days per accident";
const NIGHTS = "I was in hospital for 5 nights after a fall. How much do I get?";

test("P1 nights against a benefit paid by the day: the days are asked for, and nothing is worked out from the nights", () => {
  const r = ask(DAILY, [NIGHTS], { stayDays: 5 });
  assert.deepEqual(r.questions, [NIGHTS_QUESTION], r.all);
  assert.deepEqual(r.cards, ["S$150"], r.all);
  assert.ok(!/750|5-day/.test(r.all), r.all);
});
test("P2 the same when the model gave no length", () => assert.deepEqual(ask(DAILY, [NIGHTS]).questions, [NIGHTS_QUESTION]));
test("P3 another insurer, currency and wording (RM, \"a 4-night stay\")", () => {
  const r = ask("Daily hospital income\tRM200 per day in hospital, from the first day, up to 60 days per policy year", ["What does my plan pay for a 4-night hospital stay?"], { insurer: "Tanjung Life Berhad", currency: "MYR" });
  assert.deepEqual(r.questions, [NIGHTS_QUESTION], r.all);
  assert.deepEqual(r.cards, ["RM200"], r.all);
});
test("P4 one question back: the model's own question gives way and is recorded as left out", () => {
  const r = ask(DAILY, [NIGHTS], { question: "Which hospital was it?" });
  assert.deepEqual(r.questions, [NIGHTS_QUESTION], r.all);
  assert.ok(r.report.questionsLeftOut.some((q) => /Which hospital/.test(q)), JSON.stringify(r.report.questionsLeftOut));
});
test("P5 the next message gives the days: worked out as before, and not asked again", () => {
  const r = ask(DAILY, ["The hospital counted 6 days.", NIGHTS], { stayDays: 6 });
  assert.deepEqual(r.questions, [], r.all);
  assert.ok(/900/.test(r.all) && /6-day stay/.test(r.all), r.all);
});
test("P6 nights given in an earlier message only: not asked again, whatever the model sends", () => assert.deepEqual(ask(DAILY, ["Thanks. And what about the fracture?", NIGHTS]).questions, []));

test("N1 the stay given in days is worked out, with no question", () => {
  const r = ask(DAILY, ["I was in hospital for 5 days after a fall. How much do I get?"], { stayDays: 5 });
  assert.deepEqual(r.questions, [], r.all);
  assert.ok(/750/.test(r.all), r.all);
});
test("N2 a row that could not be worked out for days either (no printed start) asks nothing", () =>
  assert.deepEqual(ask("Hospital cash\tS$150 per day in hospital, up to 30 days per accident", [NIGHTS], { stayDays: 5 }).questions, []));
test("N3 a benefit printed by the night is not asked about in days, and not worked out", () => {
  const r = ask("Hospital cash\tS$200 per night in hospital, from the first night, up to 90 nights per policy year", ["I was in hospital for 4 nights with dengue. How much do I get?"], { stayDays: 4 });
  assert.deepEqual(r.questions, [], r.all);
  assert.ok(!/800/.test(r.all), r.all);
});
test("N4 a lump sum is not a stay benefit: no question", () => assert.deepEqual(ask("Accidental death\tS$100,000", [NIGHTS]).questions, []));
test("N5 the model's own question is kept when no nights were given", () =>
  assert.deepEqual(ask(DAILY, ["How much is my hospital cash?"], { question: "How many days was the stay?" }).questions.length, 1));
for (const [k, [q, want]] of ([["I was in hospital for 5 nights after a fall.", 5], ["What about a 4-night hospital stay?", 4], ["I stayed 4 nights in hospital", 4], ["hospitalised two nights", 2],
  ["admitted last night for 3 days", null], ["3 nights ago I was admitted", null], ["in hospital for 2 nights, 3 days in all", null], ["I was in hospital for 5 days", null], ["We booked a hotel for 5 nights", null], ["", null]] as [string, number | null][]).entries())
  test(`S${k + 1} nights read from "${q}"`, () => assert.equal(stayNightsSaid([q]), want));

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`stay-nights: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
