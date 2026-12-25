/** Scripted tests: a length of stay is worked out on a daily hospital benefit only when it is a stay in hospital, and
 * the stay of the card's own person. "My trip was a 5-day stay in Bali. What does my hospital cash pay per day?", "I stayed
 * home for 5 days with flu" and "My mother stayed 5 days with us" were each worked out as five days in hospital (S$750),
 * and "My son was in hospital for 5 days. What is my hospital cash?" put the son's stay on the asker's own card (chat loop
 * probe, 24 Dec). Stays said in the usual ways are worked out as before. Made-up insurers, people and documents. No
 * model, database or network.
 *   npm run -s simple:stay-is-hospital-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { NIGHTS_QUESTION, readModelAnswer, stayDaysSaid, verifyAnswer } from "@/lib/simple-chat/verify";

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
function ask(written: string[], o: { stayDays?: number | null; person?: Member; members?: Member[] } = {}) {
  const person = o.person ?? MIRA, members = o.members ?? [MIRA];
  const row = "Hospital cash\tS$150 per day in hospital, from the first day, up to 30 days per accident";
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

// Not a stay in hospital: the rate is shown and nothing is worked out, whether or not the model gave a length.
const ELSEWHERE = [
  "My trip was a 5-day stay in Bali. What does my hospital cash pay per day?",
  "We had a 5-day stay in Bali. What does my hospital cash pay per day?",
  "I had 5 days stay at a resort, then fell ill. What is my hospital cash?",
  "My mother stayed 5 days with us. What is my hospital cash per day?",
  "I stayed home for 5 days with flu. What is my hospital cash?",
  "I stayed 5 days at the hotel during quarantine. What is my hospital cash?",
  "I stayed home for 5 days after I left the hospital. What is my hospital cash?",
  "Our holiday was a 5-day stay and I saw a hospital doctor once. What is my hospital cash?",
  "What does my hospital cash pay for a 5-day stay in Phuket?",
];
for (const q of ELSEWHERE) for (const stayDays of [5, null]) test(`not in hospital (${stayDays ? "length given by the model" : "no length given"}): ${q}`, () => rateOnly(ask([q], { stayDays })));
test("a stay elsewhere stays out when the conversation named the hospital earlier", () => rateOnly(ask(["Then I stayed 5 days at my sister's home.", "I was in hospital last month."], { stayDays: 5 })));

// Another person's stay is never worked out on this person's card.
test("a son's stay is not worked out on the asker's own card", () => rateOnly(ask(["My son was in hospital for 5 days. What is my hospital cash?"], { stayDays: 5 })));
test("the same with no length from the model", () => rateOnly(ask(["My son was admitted for 5 days. What is my hospital cash?"])));
for (const q of ["I was in hospital for 5 days with Leo.", "I was in hospital for 5 days to be with Leo.", "I spent 5 days in hospital with him.", "I was a carer in hospital for 5 days.", "I was in the hospital ward with him for 5 days.", "I stayed in the hospital room with Leo for 5 days.", "I stayed in the ward with my son for 5 days."])
  test(`beside another member: ${q}`, () => rateOnly(ask([q], { stayDays: 5, members: [MIRA, LEO] })));
test("a stay with my son is his on his own card", () => assert.ok(ask(["I was in hospital for 5 days with my son."], { stayDays: 5, person: LEO, members: [MIRA, LEO] }).cards.length > 1));
for (const q of ["I was warded for 5 days together with Leo.", "I was in hospital for 5 days sharing a ward with Leo.", "I was in hospital for 5 days in the same room with Leo."]) test(`both were in hospital: ${q}`, () => assert.ok(ask([q], { stayDays: 5, members: [MIRA, LEO] }).cards.length > 1, q));
test("Leo by the bed is not Leo in it", () => assert.ok(ask(["I was in hospital for 5 days with Leo by my side."], { stayDays: 5, members: [MIRA, LEO] }).cards.length > 1));
// A carer's stay, or that of someone outside the household, was worked out on the asker's own card.
for (const q of [
  "My mother was warded and I stayed in the ward for 5 days to look after her.",
  "I stayed in hospital for 5 days with my son.",
  "I stayed in the ward for 5 days as his caregiver.",
  "I stayed in hospital 5 days while my daughter had surgery.",
  "I stayed 5 days in hospital for my daughter's operation.",
  "Dana was in hospital for 5 days.",
  "I was in hospital for 5 days while my wife was ill.",
  "I stayed in the ward for 5 days because my mum was warded.",
  "Mr Tan was in hospital for 5 days.",
  "Uncle Bob was in hospital for 5 days.",
  "Kofi has been in hospital for 5 days.",
  "My neighbour was warded for 5 days.",
  "The dog was warded for 5 days at the vet.",
  "Someone was in hospital for 5 days.",
  "My mum was in hospital. She stayed for 5 days."
]) test(`not the asker's stay: ${q}`, () => { rateOnly(ask([q], { stayDays: 5 })); rateOnly(ask([q])); });
for (const q of [
  "I was in hospital for 5 days because my appendix was infected.",
  "I was in hospital for 5 days while they were monitoring me.",
  "I was in hospital for 5 days with my broken arm.",
  "I was in hospital for 5 days with my wife by my side.",
  "I was in hospital for 5 days and my wife took care of the kids.",
  "My wife looked after me while I was in hospital for 5 days.",
  "I was in hospital for 5 days and my sister had to look after my son.",
  "I was in hospital for 5 days when my son was born.",
  "I was in hospital for 5 days while my wife was overseas.",
  "I was warded for 5 days together with my wife after the accident.",
  "Doctor Lim said I was in hospital for 5 days.",
  "Assume I was hospitalised for 5 days.",
  "Unfortunately was in hospital for 5 days.",
  "Last May was in hospital for 5 days.",
  "Mira was in hospital for 5 days.",
  "The insured was in hospital for 5 days.",
  "I gave birth and stayed in hospital for 5 days with my baby."
]) test(`still the asker's stay: ${q}`, () => { for (const stayDays of [5, null]) assert.ok(ask([q], { stayDays }).cards.length > 1, q); });
test("another member's stay, by name, is not worked out on this card", () => rateOnly(ask(["Leo was in hospital for 5 days. How much do I get?"], { stayDays: 5, members: [MIRA, LEO] })));
test("a relative who is not in the household: not worked out on a child's card either", () => rateOnly(ask(["My mother was in hospital for 5 days."], { stayDays: 5, person: LEO, members: [MIRA, LEO] })));
test("the son's stay is worked out on the son's own card", () => worked(ask(["My son was in hospital for 5 days. How much does his plan pay?"], { stayDays: 5, person: LEO, members: [MIRA, LEO] }), "S$750", 5));
test("a member's stay, by name, is worked out on that member's card", () => worked(ask(["Leo was in hospital for 5 days. How much does his plan pay?"], { stayDays: 5, person: LEO, members: [MIRA, LEO] }), "S$750", 5));
test("a husband's stay is worked out on the spouse's card", () => worked(ask(["My husband was admitted for 6 days."], { stayDays: 6, person: OTTO, members: [MIRA, OTTO] }), "S$900", 6));
test("the asker named with the stay keeps it", () => worked(ask(["My son visited while Mira was in hospital for 5 days."], { stayDays: 5, members: [MIRA, LEO] }), "S$750", 5));
test("a relative named after the stay does not take it", () => worked(ask(["I was in hospital for 5 days and my wife looked after me."], { stayDays: 5 }), "S$750", 5));

// Stays in hospital, said the usual ways: worked out as before.
const USUAL: [string[], number, string][] = [
  [["I was in hospital for 5 days. How much do I get?"], 5, "S$750"], [["I was warded for 10 days in total"], 10, "S$1,500"], [["Admitted for 5 days at Mount Hope"], 5, "S$750"],
  [["5 days hospital stay, how much can I claim?"], 5, "S$750"], [["What if I stay 5 days in hospital?"], 5, "S$750"], [["If I'm hospitalised for 5 days how much?"], 5, "S$750"], [["5-day stay in hospital"], 5, "S$750"],
  [["I stayed in the hospital for 5 days"], 5, "S$750"], [["I stayed 5 days when I was warded in March."], 5, "S$750"], [["I had a 5-day stay at the hospital."], 5, "S$750"],
  [["What about a 6-day stay?", "I was in hospital for 4 days. How much do I get?"], 6, "S$900"], [["And if I stayed 6 days?", "I was in hospital for 4 days. How much do I get?"], 6, "S$900"],
  [["Sorry, it was 6 days, not 4", "I was in hospital for 4 days. How much do I get?"], 6, "S$900"], [["6 days", "I was hospitalised. How much is my hospital cash?"], 6, "S$900"],
  [["What does my hospital cash pay for a 5-day stay?", "I was in hospital last month."], 5, "S$750"],
];
for (const [written, days, total] of USUAL) test(`in hospital: ${written[0]}`, () => worked(ask(written, { stayDays: days }), total, days));
test("with no length from the model, the latest message's hospital stay is used", () => worked(ask(["I was in hospital for 5 days. How much do I get?"]), "S$750", 5));
test("with no length from the model, a stay elsewhere in the latest message is not", () => rateOnly(ask(["We had a 5-day stay in Bali. What is my hospital cash?", "I was in hospital last month."])));

test("a stay in hospital during a trip is still a hospital stay", () => worked(ask(["I was hospitalised for 5 days during my holiday in Bali. How much do I get?"], { stayDays: 5 }), "S$750", 5));
test("with no length from the model, a follow-up about another length of stay is worked out", () => worked(ask(["What about a 6-day stay?", "I was in hospital for 4 days. How much do I get?"]), "S$900", 6));
test("a bare count of days after a stay elsewhere is not a hospital stay", () => rateOnly(ask(["5 days", "I stayed at a hotel in Bali. What does it pay per day?"], { stayDays: 5 })));
test("a follow-up in nights about a stay asks for the days", () => assert.deepEqual(ask(["What about a 4-night stay?", "I was in hospital for 5 days. How much do I get?"]).questions, [NIGHTS_QUESTION]));
test("read alone: a stay on a trip gives no length", () => assert.equal(stayDaysSaid(["My trip was a 5-day stay in Bali."]), null));
test("read alone: a bare stay with no place said is a hospital stay", () => assert.equal(stayDaysSaid(["What about a 6-day stay?"]), 6));

// Days of something else, a length taken back, and the nearest person (Test engineer, PR 1391 nights MED).
const FIVE_NIGHTS = "I was in hospital for 5 nights after a fall. How much do I get?";
for (const [q, days] of [["I also took 5 days of leave. What do I get?", 5], ["I have 3 days of MC after that", 3], ["I took 5 days leave after that. How much?", 5], ["My boss gave me 5 days off", 5]] as [string, number][])
  test(`days of something else after a stay are not its length: ${q}`, () => rateOnly(ask([q, FIVE_NIGHTS], { stayDays: days })));
for (const stayDays of [5, null]) test(`a length taken back is not the stay (model length ${stayDays}): not 5 days in hospital`, () => rateOnly(ask(["It was not 5 days in hospital, it was 5 nights"], { stayDays })));
test("a length taken back after the nights is not the stay", () => rateOnly(ask(["I was in hospital 5 nights, not 5 days"], { stayDays: 5 })));
test("a correction keeps the length it gives and drops the one it takes back", () => worked(ask(["It was 6 days, not 4 days", "I was in hospital for 4 days. How much do I get?"], { stayDays: 6 }), "S$900", 6));
test("read alone: the length kept in a correction", () => assert.equal(stayDaysSaid(["I was in hospital for 6 days, not 4 days"]), 6));
test("the length taken back is not confirmed either", () => rateOnly(ask(["It was 6 days, not 4 days", "I was in hospital for 4 days. How much do I get?"], { stayDays: 4 })));
const BOTH = "Mira was in hospital for 5 nights and Otto was in hospital for 5 days";
test("two people in one message: the days belong to the person named nearest before them", () => rateOnly(ask([BOTH], { stayDays: 5, members: [MIRA, OTTO] })));
test("and they are worked out on that person's card", () => worked(ask([BOTH], { stayDays: 5, person: OTTO, members: [MIRA, OTTO] }), "S$750", 5));
test("a family word that fits the card's person, nearest before the stay, keeps it", () => worked(ask(["Mira was away when my son was in hospital for 5 days"], { stayDays: 5, person: LEO, members: [MIRA, LEO] }), "S$750", 5));
test("a family word nearest before the stay wins over the card's own name before it", () => rateOnly(ask(["Mira was at work when my son was in hospital for 5 days"], { stayDays: 5, members: [MIRA] })));

// Critic, PR 1406: a stay said by its place in the hospital, a hospital's name after "at", and "I" nearer than a relative.
for (const q of ["I stayed in ICU for 5 days", "I stayed in a private room for 5 days after surgery", "I stayed at Mount Alvernia for 5 days. How much do I get?", "I stayed at the medical centre for 5 days", "My stay was 5 days at Gleneagles."])
  test(`in hospital: ${q}`, () => worked(ask([q], { stayDays: 5 }), "S$750", 5));
test("a name after \"at\" with a trip word in the sentence is still another place", () => rateOnly(ask(["On holiday I stayed at Marina Sands for 5 days. What is my hospital cash?"], { stayDays: 5 })));
for (const q of ["My husband drove me to hospital and I stayed 5 days", "My wife thinks I was in hospital for 5 days"]) test(`"I" nearer the length than a relative keeps the stay: ${q}`, () => worked(ask([q], { stayDays: 5 }), "S$750", 5));
test("a relative nearer the length than \"I\" takes it", () => rateOnly(ask(["I think my son was in hospital for 5 days"], { stayDays: 5 })));
test("a length taken back and the right one given", () => worked(ask(["I was not in hospital for 5 days, it was 7 days"], { stayDays: 7 }), "S$1,050", 7));

// ---- Test engineer, PR 1406
for (const q of ["I was hospitalised and then on MC for 5 days.", "I was warded overnight and took leave for 5 days.", "I was admitted and was given MC for 5 days.", "I was admitted then rested at home for 5 days.",
  "I was admitted overnight and then quarantined for 5 days.", "I was warded and my husband took leave for 5 days.", "I was warded and the bill came in for 5 days of physiotherapy", "I stayed in bed at home for 5 days.",
  "I was hospitalised once and off work for 5 days.", "I was admitted for tests and given MC for 5 days.", "My confinement lasted 5 days. Can I claim hospital cash?", "My confinement was 5 days after the birth.",
  "Our stay was 5 days. What does my hospital cash pay per day?", "His stay was 5 days. What is my hospital cash?", "I was in hospital for less than 5 days.", "I was in hospital for almost 5 days.",
  "I was in hospital for not more than 5 days.", "I was never in hospital for more than 5 days.", "I wasn't in hospital for 5 days, it was 3.", "I was not in hospital for 5 days, it was 7 days."])
  for (const stayDays of [5, null]) test(`days of leave, rest, home confinement, another's stay or no clear length are not a hospital stay (model ${stayDays}): ${q}`, () => rateOnly(ask([q], { stayDays })));
for (const q of ["I was on MC for 5 days.", "I rested 5 days.", "I missed work for 5 days in total.", "Then I was quarantined for 5 days.", "My flight was delayed 5 days."]) {
  test(`later days of something else are not the stay: ${q}`, () => rateOnly(ask([q, "I was in hospital for 12 days. How much?"], { stayDays: 5 })));
  test(`and the stay given earlier is still worked out: ${q}`, () => worked(ask([q, "I was in hospital for 12 days. How much?"], { stayDays: 12 }), "S$1,800", 12));
}
for (const q of ["I was in hospital 5 days after a fall.", "in hospital 5 days after a fall", "I stayed 5 days with pneumonia. How much?", "I stayed 5 days in a B1 ward. How much?", "I was warded in a B1 ward for 5 days",
  "I gave birth to my daughter and stayed in hospital for 5 days. How much?", "I stayed in hospital with my newborn daughter for 5 days.", "I was an inpatient for 5 days. How much?", "My hospital confinement lasted 5 days."])
  test(`a hospital stay said plainly is worked out: ${q}`, () => worked(ask([q], { stayDays: 5 }), "S$750", 5));
for (const q of ["It was 5 days in a private hospital in KL.", "5 days at Gleneagles.", "5 days at Gleneagles Hospital.", "I stayed 5 days after my doctor's visit."])
  test(`a reply after a message about the stay gives its length: ${q}`, () => worked(ask([q, "I was hospitalised last week. How much?"], { stayDays: 5 }), "S$750", 5));
for (const q of ["I was in hospital almost 5 days.", "I stayed nearly 5 days in hospital.", "I was hospitalised at least 5 days.", "I stayed in bed for 5 days with flu."])
  test(`no clear length of a hospital stay: ${q}`, () => rateOnly(ask([q], { stayDays: 5 })));
test("two lengths in one message leave the stay unclear", () => { for (const stayDays of [3, 5]) rateOnly(ask(["I was hospitalised for 3 days then 5 days in a community hospital. How much?"], { stayDays })); });
test("\"not 5 days, only 3 days\" gives 3", () => worked(ask(["I was not in hospital for 5 days, only 3 days. How much?"], { stayDays: 3 }), "S$450", 3));
for (const q of ["I stayed 5 days at Grandma's.", "I stayed 5 days at Uncle Bob's.", "I stayed at Grandma's for 5 days. What does my hospital cash pay?", "I stayed at Tom's for 5 days. What does my hospital cash pay?", "My stay was 5 days at Aunt May's."])
  test(`someone's home after "at" is another place: ${q}`, () => rateOnly(ask([q], { stayDays: 5 })));
for (const q of ["I stayed at St Luke's for 5 days.", "I stayed at St Luke's Hospital for 5 days.", "I stayed at KK Women's for 5 days."])
  test(`a hospital's own name with a possessive is not a home: ${q}`, () => worked(ask([q], { stayDays: 5 }), "S$750", 5));
test("a hospital's name ending in s is still the hospital", () => worked(ask(["I stayed at Gleneagles for 5 days. How much do I get?"], { stayDays: 5 }), "S$750", 5));

// ---- Test engineer, PR 1406 retest: with no length from the model, a name after "at" or a room is in hospital only
// where the message says a hospital itself; a date gap is not a length.
for (const q of ["I stayed at Marina Bay Sands for 5 days. How much do I get?", "I stayed at Shangri-La for 5 days. How much do I get?", "I stayed at Hilton for 5 days. What is my hospital cash?",
  "I stayed 5 days at Genting. How much do I get?", "I stayed in a single room for 5 days. How much do I get?", "I stayed in a private room for 5 days. What is my hospital cash?", "I stayed in the room for 5 days. How much do I get?",
  "I was in hospital 5 days later. How much?", "I was back in hospital 5 days after discharge. How much?", "I ended up in hospital 5 days after the fall. How much?", "I was in hospital 5 days before my surgery was cancelled. How much?"])
  test(`no length from the model, and none read from: ${q}`, () => rateOnly(ask([q], { stayDays: null })));
for (const q of ["I was admitted and stayed at Mount Alvernia for 5 days. How much do I get?", "I was warded and stayed in a single room for 5 days.", "I stayed at Gleneagles Hospital for 5 days."])
  test(`no length from the model, read where the message says a hospital: ${q}`, () => worked(ask([q], { stayDays: null }), "S$750", 5));
test("\"warded for observation for 5 days\" is a stay", () => { for (const stayDays of [5, null]) worked(ask(["I was warded for observation for 5 days. How much?"], { stayDays }), "S$750", 5); });
for (const q of ["I meant 5 days.", "More like 5 days."]) test(`a correction gives the stay's length: ${q}`, () => worked(ask([q, "I was in hospital for 12 days. How much?"], { stayDays: 5 }), "S$750", 5));

// ---- Test engineer, PR 1406 retest 2: "in N days" says when; a hospital left behind is not where the stay was.
for (const q of ["I will be admitted for surgery in 5 days. How much?", "I am being admitted for tests in 5 days", "I'll be warded for an operation in 5 days", "I will be admitted for surgery in 5 days' time",
  "I will be admitted in 5 days. How much?", "I will be admitted in about 5 days.", "I am admitted for surgery scheduled for 5 days later", "I left hospital and stayed at Marina Bay Sands for 5 days",
  "I was discharged and then stayed at Shangri-La for 5 days", "I was discharged from hospital. I stayed at Marina Bay Sands for 5 days to recover.", "ICU nurse here, stayed in a shared room 5 days",
  "After hospital I stayed at Marina Bay Sands for 5 days", "I work at the hospital and stayed at Sentosa for 5 days. How much?", "The hospital was full so I stayed at Raffles for 5 days. How much?"])
  test(`no length from the model, and none read from: ${q}`, () => rateOnly(ask([q], { stayDays: null })));
test("a hospital named after \"at\" is read with no length from the model", () => worked(ask(["I stayed at Mount Alvernia Hospital for 5 days. How much?"], { stayDays: null }), "S$750", 5));
// ---- Test engineer, PR 1406 retest 3: another person's hospital word, or a negated one, is not the asker's stay.
for (const q of ["My wife was admitted so I stayed at Marina Bay Sands for 5 days. How much?", "My mum is in hospital so I stayed at Marina Bay Sands for 5 days.", "My son was warded and I stayed at Pan Pacific Orchard for 5 days.",
  "My baby is in hospital and I stayed at Ronald McDonald House for 5 days.", "My wife is in ICU and I stayed in a shared room for 5 days.", "I was not admitted but stayed at Marina Bay Sands for 5 days.",
  "Instead of being warded I stayed at Marina Bay Sands for 5 days.", "I was warded and then stayed at Shangri-La for 5 days.", "I was warded last year, this time I stayed at Marina Bay Sands for 5 days.", "I was admitted for 5 days' time. How much?"])
  test(`no length from the model, and none read from: ${q}`, () => rateOnly(ask([q], { stayDays: null })));
for (const q of ["I stayed at Raffles Medical Centre for 5 days.", "I got admitted and stayed at Mount Alvernia for 5 days."])
  test(`no length from the model, read where the asker was in hospital: ${q}`, () => worked(ask([q], { stayDays: null }), "S$750", 5));
test("a stay to come with its length is still read", () => worked(ask(["I will be admitted for surgery for 5 days. How much?"], { stayDays: null }), "S$750", 5));

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`stay-is-hospital: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
