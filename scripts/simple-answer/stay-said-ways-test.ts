/** Scripted tests: ordinary ways of saying a hospital stay that the chat did not read, so it gave the daily rate alone
 * (chat loop probe, 24 Dec): "My stay was 5 days", "My hospitalisation lasted 5 days", "I spent 5 days in the ward", "I was
 * discharged after 5 days"; a bare number in reply to the days question; and a stay given in weeks, which is asked about
 * in days and never converted. Stays elsewhere, other people's stays and times said by when are still not read. Made-up
 * insurers, people and documents. No model, database or network.
 *   npm run -s simple:stay-said-ways-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { NIGHTS_QUESTION, WEEKS_QUESTION, readModelAnswer, stayWeeksSaid, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
type Card = { text: string; amount?: { text: string } | null };
type Member = { name: string; relationship: string };
const MIRA: Member = { name: "Mira Castell", relationship: "self" }, LEO: Member = { name: "Leo Castell", relationship: "child" }, OTTO: Member = { name: "Otto Castell", relationship: "spouse" };
function ask(written: string[], o: { stayDays?: number | null; person?: Member; members?: Member[]; row?: string } = {}) {
  const person = o.person ?? MIRA, members = o.members ?? [MIRA];
  const row = o.row ?? "Hospital cash\tS$150 per day in hospital, from the first day, up to 30 days per accident";
  const doc = { policyId: "p", name: "p.pdf", insurer: "Juniper Mutual Assurance", productName: "Hospital Cash Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: person.name, linkedPeople: [person.name], supersededAt: null, processingStatus: "ready",
    pages: [{ page: 1, text: ["Juniper Mutual Assurance", "HOSPITAL CASH PLAN - SCHEDULE", `Insured: ${person.name}`, "Benefit\tWhat we pay", row].join("\n") }] };
  const house = { accountId: "61616161-6161-4616-8616-616161616161", currency: "SGD", members, documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here is what the schedule prints.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "Daily cash.", person: person.name, document: "D1", quote: row, amount: "S$150",
    percentOf: null, conditions: [], alternativeGroup: null, perDay: o.stayDays ? { stayDays: o.stayDays } : null, ofBill: null }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, written);
  return { cards: ((answer.statements ?? []) as Card[]).filter((s) => s.amount).map((s) => s.amount!.text), questions: ((answer as { questions?: { text: string }[] }).questions ?? []).map((q) => q.text), all: JSON.stringify(answer) };
}
const rateOnly = (r: ReturnType<typeof ask>) => { assert.deepEqual(r.cards, ["S$150"], r.all); assert.ok(!/-day stay/.test(r.all), r.all); };
const worked = (r: ReturnType<typeof ask>, total: string, days: number) => { assert.deepEqual(r.cards, ["S$150", total], r.all); assert.ok(new RegExp(`${days}-day stay`).test(r.all), r.all); };

const EARLIER = "I was in hospital last month. How much is my hospital cash?";
const SAID: [string[], number, string][] = [
  [["My stay was 5 days. How much hospital cash?"], 5, "S$750"], [["My hospital stay was 5 days."], 5, "S$750"], [["My hospitalisation lasted 5 days"], 5, "S$750"], [["My hospitalization lasted 12 days"], 12, "S$1,800"],
  [["A hospital stay of 5 days, how much?"], 5, "S$750"], [["The admission was for 5 days."], 5, "S$750"], [["I spent 5 days in the ward"], 5, "S$750"], [["I spent six days in a hospital ward"], 6, "S$900"],
  [["I was 5 days warded"], 5, "S$750"], [["I was 5 days hospitalised"], 5, "S$750"], [["5 days as an inpatient, how much?"], 5, "S$750"], [["I was discharged after 5 days"], 5, "S$750"], [["My stay was about 5 days in total", EARLIER], 5, "S$750"],
  [["My stay was 5 days."], 5, "S$750"],
];
for (const [written, days, total] of SAID) for (const given of [true, false]) test(`read (${given ? "length from the model" : "no length from the model"}): ${written[0]}`, () => worked(ask(written, { stayDays: given ? days : null }), total, days));

for (const q of ["I was discharged after 5 days during my holiday in Bali.", "My admission was 5 days, on a trip to Penang.", "The hospital confinement lasted 5 days while I was on holiday."])
  test(`a stay in hospital on a trip is still read: ${q}`, () => worked(ask([q], { stayDays: 5 }), "S$750", 5));
const NOT_SAID: [string[], number][] = [
  [["My stay was 5 days in Bali. What is my hospital cash?"], 5], [["My hotel stay was 5 days. What is my hospital cash?"], 5], [["My admission was 5 days ago"], 5],
  [["My son's stay was 5 days. What is my hospital cash?"], 5], [["I was discharged 5 days ago"], 5], [["My stay was 5 days at my mother's place after the hospital."], 5], [["The trip took 5 days. I was in hospital once."], 5],
  [["I spent 5 days in the ICU"], 5],
];
for (const [written, days] of NOT_SAID) for (const given of [true, false]) test(`not read (${given ? "length from the model" : "no length from the model"}): ${written[0]}`, () => rateOnly(ask(written, { stayDays: given ? days : null })));

// A bare number answers the days question, which follows a stay given in nights or weeks.
const NIGHTS = "I was in hospital for 5 nights after a fall. How much do I get?", WEEK = "I was hospitalised for a week. How much do I get?";
for (const reply of ["6", "six", "about 6", "6."]) test(`a bare "${reply}" after nights is the stay's days`, () => worked(ask([reply, NIGHTS], { stayDays: 6 }), "S$900", 6));
test("a bare number after weeks too", () => worked(ask(["8", WEEK], { stayDays: 8 }), "S$1,200", 8));
test("a bare number is never a length the model did not give", () => rateOnly(ask(["6", NIGHTS])));
test("a bare number that is not the model's length is not read", () => rateOnly(ask(["2", NIGHTS], { stayDays: 6 })));
test("a bare number after any other message is not a stay", () => rateOnly(ask(["6", "How much is my hospital cash?"], { stayDays: 6 })));
test("a bare number two messages after the nights is not a stay", () => rateOnly(ask(["6", "And the fracture benefit?", NIGHTS], { stayDays: 6 })));

// Weeks are asked about in days; nothing is worked out from them.
for (const q of [WEEK, "I stayed in hospital two weeks", "2 weeks in hospital, how much?"]) for (const stayDays of [null, 7, 14]) test(`weeks ask for the days (model length ${stayDays}): ${q}`, () => {
  const r = ask([q], { stayDays });
  assert.deepEqual(r.questions, [WEEKS_QUESTION], r.all);
  rateOnly(r);
});
test("a row that could not be worked out for days either asks nothing about weeks", () => assert.deepEqual(ask([WEEK], { row: "Hospital cash\tS$150 per day in hospital" }).questions, []));
test("days said beside weeks are worked out with no question", () => { const r = ask(["I was in hospital 2 weeks ago for 5 days"], { stayDays: 5 }); worked(r, "S$750", 5); assert.deepEqual(r.questions, []); });
test("weeks said by when ask nothing", () => assert.deepEqual(ask(["I was in hospital 2 weeks ago. What does it pay per day?"]).questions, []));
test("weeks of something else ask nothing", () => assert.deepEqual(ask(["I was off work for two weeks. What does my hospital cash pay per day?"]).questions, []));
test("nights win over weeks in one message", () => assert.deepEqual(ask(["I was in hospital for 5 nights two weeks ago"]).questions, [NIGHTS_QUESTION]));
test("read alone: weeks", () => { assert.equal(stayWeeksSaid(["I was hospitalised for a week"]), 1); assert.equal(stayWeeksSaid(["I stayed in hospital two weeks"]), 2); assert.equal(stayWeeksSaid(["I was in hospital for 5 days last week"]), null); });

test("a follow-up in weeks after a stay worked out in days asks nothing beside the working (Test engineer, PR 1406)", () => {
  const r = ask(["And what about 2 weeks in hospital?", "I was in hospital for 5 days. How much?"], { stayDays: 5 });
  assert.deepEqual(r.questions, [], r.all);
});

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`stay-said-ways: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
