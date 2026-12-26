/** Scripted tests: the "bill you gave" line on a per-visit or per-claim limit is written only for a figure the household
 * wrote as a bill for that kind of care, their own, in the latest message that gives one. Before, any money figure in the
 * conversation that matched was called their bill: "My premium is $800 a year", "I earn $800 a week", "I paid a $800
 * deductible"; a bill corrected later, or in the same breath ("not $800, it was $80"), kept the first figure; a
 * specialist or dental bill was set against the A&E limit; and a son's bill went on the asker's own card (chat loop probe,
 * 25 Dec). The limit itself is always shown. Made-up household (Cedar Mutual, Mira and Kofi Osei). No model, database or
 * network.
 *   npm run -s simple:bill-given-test */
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
const PAGE = ["CEDAR MUTUAL - OUTPATIENT SCHEDULE", "Insured: Mira Osei", "Insured child: Kofi Osei", "Benefit\tLimit per visit", "A&E visit\tUp to S$100 per visit",
  "Specialist visit\tUp to S$150 per visit", "Dental treatment\tUp to S$300 per claim", "Other treatment\tUp to S$200 per claim", "Day surgery\tUp to S$500 per claim", "GP consultation\tUp to S$50 per visit"].join("\n");
const doc = { policyId: "u", name: "u.pdf", insurer: "Cedar Mutual", productName: "Outpatient", policyNumber: null, documentType: null, documentRole: "personal_schedule",
  effectiveDate: null, expiryDate: null, uploadedAt: "2026-11-01", uploadedFor: "Mira Osei", linkedPeople: ["Mira Osei", "Kofi Osei"], supersededAt: null,
  processingStatus: "ready", pages: [{ page: 1, text: PAGE }] } as unknown as Doc;
const house = { accountId: "51515151-5151-4515-8515-515151515152", currency: "SGD", members: [{ name: "Mira Osei", relationship: "self" }, { name: "Kofi Osei", relationship: "son" }], documents: [doc] } as unknown as Household;
const ROWS = { ae: ["A&E visit\tUp to S$100 per visit", "S$100"], specialist: ["Specialist visit\tUp to S$150 per visit", "S$150"], dental: ["Dental treatment\tUp to S$300 per claim", "S$300"],
  other: ["Other treatment\tUp to S$200 per claim", "S$200"], surgery: ["Day surgery\tUp to S$500 per claim", "S$500"], gp: ["GP consultation\tUp to S$50 per visit", "S$50"] } as const;

/** The cards of an answer whose model statement sets `bill` against a row's limit. `written` is newest first. */
function ask(written: string[], bill: string, row: keyof typeof ROWS = "ae", person = "Mira Osei", home = house) {
  const [quote, amount] = ROWS[row];
  const raw = { bottomLine: "Here is what it prints.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "The limit for this visit.", person, document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null, ofBill: { bill } }] };
  const { answer } = verifyAnswer(home, readModelAnswer(raw)!, written);
  const cards = ((answer.statements ?? []) as { text: string; amount?: { text: string } | null }[]).filter((s) => s.amount);
  return { cards, text: cards.map((c) => c.text).join(" | "), limit: cards.some((c) => c.amount!.text === `Up to ${amount}`) };
}
/** The limit is shown, with the bill as the household wrote it. */
function billed(r: ReturnType<typeof ask>, raw: string, side: "above" | "within") {
  assert.ok(r.limit, r.text);
  assert.match(r.text, new RegExp(`${raw.replace(/[$.]/g, "\\$&")}(?: bill)? you gave is ${side} the`), r.text);
}
/** The limit is shown, and nothing is said about a bill. */
function limitOnly(r: ReturnType<typeof ask>) {
  assert.ok(r.limit, r.text);
  assert.doesNotMatch(r.text, /you gave/, r.text);
  assert.doesNotMatch(r.text, /reimbursed/, r.text);
}

// ---- a bill, said in the ways households say it
for (const q of ["My A&E bill was $800. How much will I get back?", "A&E charged me $800.", "I went to A&E and paid $800.", "I was billed $800 at the emergency department.",
  "Does my plan cover my $800 A&E bill?", "My $800 A&E bill is over the limit, right?", "The bill was $800.", "If my A&E bill is $800, what do I get back?", "The A&E fees came to $800 in all.",
  "My husband drove me to A&E and I paid $800.", "The invoice was S$800.", "My premium is $500 a year and my A&E bill was $800.", "I earn $3,000 a month. My A&E bill was $800.",
  "My A&E bill was $800, well above the $100 limit I think.", "My A&E bill was $800, not $80."])
  test(`a bill is set against the limit: ${q}`, () => billed(ask([q], "800"), "$800", "above"));
test("a bill in dollars written out", () => billed(ask(["The A&E visit cost me 800 dollars."], "800"), "800 dollars", "above"));
test("a bill within the limit", () => billed(ask(["My A&E bill came to $80."], "80"), "$80", "within"));
test("a bill given in an earlier message", () => billed(ask(["How much do I get back?", "My A&E bill was $800."], "800"), "$800", "above"));
test("a later bill for another kind of care leaves the A&E bill", () => billed(ask(["And my dental bill was $300?", "My A&E bill was $800."], "800"), "$800", "above"));
test("the later dental bill is the dental row's", () => billed(ask(["And my dental bill was $300?", "My A&E bill was $800."], "300", "dental"), "$300", "within"));
test("each bill of one message against its own row: A&E", () => billed(ask(["My A&E bill was $800 and the specialist bill was $90. What do I get?"], "800"), "$800", "above"));
test("each bill of one message against its own row: specialist", () => billed(ask(["My A&E bill was $800 and the specialist bill was $90. What do I get?"], "90", "specialist"), "$90", "within"));
test("a corrected bill, the new figure", () => billed(ask(["Sorry, the bill was $80.", "My A&E bill was $800. How much will I get back?"], "80"), "$80", "within"));
test("a bill corrected in the same breath, the new figure", () => billed(ask(["My A&E bill was not $800, it was $80. How much will I get back?"], "80"), "$80", "within"));
test("a child's bill on the child's own card", () => billed(ask(["My son's A&E bill was $800. What does his plan pay?"], "800", "ae", "Kofi Osei"), "$800", "above"));
test("a child's bill by name on the child's own card", () => billed(ask(["Kofi's A&E bill was $800."], "800", "ae", "Kofi Osei"), "$800", "above"));
test("a bill of any kind against a row that names no kind of care", () => billed(ask(["My dental bill was $800."], "800", "other"), "$800", "above"));

// ---- a figure that is not a bill
for (const q of ["My premium is $800 a year. What does my plan pay for an A&E visit?", "I earn $800 a week. What does A&E pay?", "My sum insured is $800. What does A&E pay?",
  "The hospital asked for a $800 deposit. What does A&E pay?", "I paid a $800 deductible. What does A&E pay?", "I already got $800 back from my employer. What does A&E pay?",
  "I paid the $800 premium last week. What does A&E pay?", "My salary is $800. What does my plan pay for A&E?", "The clinic quoted $800 for the visit. What would I get back?",
  "Is the limit $800 for A&E?", "My co-payment was $800. What does A&E pay?", "I have $800 in savings. What does A&E pay?"])
  test(`a figure that is not a bill is never called one: ${q}`, () => limitOnly(ask([q], "800")));

for (const q of ["Does it pay $800 for A&E?", "Will it pay $800?", "The plan costs $800. What does A&E pay?", "My policy cost me $800. What does A&E pay?", "Rider fee is $800. What does A&E pay?", "My insurance charges $800.",
  "My plan paid $800 last time.", "The insurer paid $800 last year.", "I paid $800 a year for this. What does A&E pay?", "I paid $800 every month. What does A&E pay?", "My phone bill was $800.", "My rent costs $800.",
  "My bill was less than $800.", "My bill was $800-900.", "Is A&E covered up to $800?", "Is A&E covered for $800?"])
  test(`what the plan pays or costs, a repeated sum, another household bill or no exact sum: ${q}`, () => limitOnly(ask([q], "800")));
for (const q of ["Spent $800 at A&E.", "A&E $800, how much back?", "$800 for A&E. How much can I claim?", "The A&E visit was $800.", "Does my plan cover my $800 A&E bill?", "How much does it pay if I was billed $800?"])
  test(`said short, it is still the bill: ${q}`, () => billed(ask([q], "800"), "$800", "above"));
for (const q of ["No, it was $80.", "$80 actually", "Sorry, I meant $80.", "$80, not $800"]) {
  test(`a short correction gives the new bill: ${q}`, () => billed(ask([q, "My A&E bill was $800."], "80"), "$80", "within"));
  test(`and the old figure is no longer the bill: ${q}`, () => limitOnly(ask([q, "My A&E bill was $800."], "800")));
}
test("a short figure corrects nothing where no bill was given", () => limitOnly(ask(["No, it was $80.", "My premium is $800 a year."], "80")));
test("\"his bill\" is not on the asker's own card", () => limitOnly(ask(["His A&E bill was $800."], "800")));
test("\"his bill\" is on the son's card", () => billed(ask(["His A&E bill was $800."], "800", "ae", "Kofi Osei"), "$800", "above"));
test("a correction of a son's bill is not the asker's", () => limitOnly(ask(["No, it was $80.", "My son's A&E bill was $800."], "80")));

// ---- a bill taken back, another kind's, another person's
test("a bill corrected later, the old figure", () => limitOnly(ask(["Sorry, the bill was $80.", "My A&E bill was $800. How much will I get back?"], "800")));
test("a bill corrected in the same breath, the old figure", () => limitOnly(ask(["My A&E bill was not $800, it was $80. How much will I get back?"], "800")));
test("\"$800, not $80\": the figure taken back", () => limitOnly(ask(["My A&E bill was $800, not $80."], "80")));
test("a specialist bill is never set against the A&E limit", () => limitOnly(ask(["My A&E bill was $800 and the specialist bill was $90. What do I get for A&E?"], "90")));
test("a dental bill is never set against the A&E limit", () => limitOnly(ask(["My dental bill was $800. What does my plan pay?"], "800")));
test("a kind of care said earlier in the sentence is the bill's", () => limitOnly(ask(["I went to the dentist and paid $800."], "800")));
test("a bill word and a premium at the same distance: not a bill", () => limitOnly(ask(["I paid $800 premium this year. What does A&E pay?"], "800")));
test("an A&E bill is never set against the dental limit", () => limitOnly(ask(["My A&E bill was $200."], "200", "dental")));
// ---- part of it already met: what is left is not the bill they gave
for (const q of ["My A&E bill was $800 and insurance already paid $700.", "My A&E bill was $800. My company covered $300.", "My A&E bill was $800, Medisave paid $500.", "My A&E bill was $800. I got $700 back already.", "My A&E bill was $800 and I was reimbursed $600.",
  "My A&E bill was $800. I have claimed $400 from my other insurer.", "My A&E bill was $800, the balance is $100.", "My A&E bill was $800, partly paid by my wife's plan."]) test(`part of the bill is already met: ${q}`, () => limitOnly(ask([q], "800")));
test("part of it met, said in the next message", () => limitOnly(ask(["My company has paid $700 of it.", "My A&E bill was $800."], "800")));
for (const q of ["My A&E bill was $800. How much will be reimbursed?", "My A&E bill was $800. Can it be claimed?", "I paid $800 at A&E. Is it covered by my plan?", "My A&E bill was $800. How much can I get back?", "My A&E bill was $800. What does my insurance pay?"])
  test(`a question of what will be paid keeps the bill: ${q}`, () => billed(ask([q], "800"), "$800", "above"));
/** Both people's cards for one row, each with a bill in the model's statement: the bill lines shown, by person. */
function askBoth(q: string, bills: [string, string]) {
  const [quote, amount] = ROWS.ae;
  const raw = { bottomLine: "Here is what it prints.", nextSteps: [], question: null, statements: ["Mira Osei", "Kofi Osei"].map((person, i) => ({ kind: "amount", text: "The limit for this visit.", person, document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null, ofBill: { bill: bills[i] } })) };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, [q]);
  return ((answer.statements ?? []) as { text: string; personName?: string | null }[]).filter((s) => /you gave/.test(s.text)).map((s) => `${s.personName}: ${s.text.split(" bill")[0]}`);
}
test("one bill of the two of them is on neither card", () => assert.deepEqual(askBoth("We paid $800 at A&E.", ["800", "800"]), []));
test("the asker's bill stays on the asker's card beside the son's", () => assert.deepEqual(askBoth("My A&E bill was $800.", ["800", "800"]), ["Mira Osei: The $800"]));
test("a son's bill is never on the asker's own card", () => limitOnly(ask(["My son Kofi's A&E bill was $800. What does my plan pay for me?"], "800")));
test("a son's bill by family word is never on the asker's own card", () => limitOnly(ask(["My son's A&E bill was $800."], "800")));
test("the asker's bill is never on the son's card", () => limitOnly(ask(["Mira's A&E bill was $800. What about Kofi?"], "800", "ae", "Kofi Osei")));
test("two figures for one bill leave it unclear", () => limitOnly(ask(["My A&E bill was $800 before subsidy and $60 after. What do I get back?"], "800")));
test("two bills of one kind leave it unclear", () => limitOnly(ask(["My A&E bill was $800 and my other A&E bill was $60."], "800")));
test("a figure the household never wrote", () => limitOnly(ask(["My A&E bill was $800."], "700")));
test("a bill in another currency", () => limitOnly(ask(["My A&E bill was US$800."], "800")));
test("a bill for several visits", () => limitOnly(ask(["My A&E bill was $800 for 2 visits."], "800")));

// The words after the figure say what was paid for, or for whom (review of PR 1434).
for (const q of [
  "I paid $800 for this plan.",
  "Last year I paid $800 for my policy.",
  "The bill for my policy was $800.",
  "I was charged $800 by the insurer.",
  "My renewal cost $800.",
  "I paid $800 for my son at A&E.",
  "A&E charged me $800 for Kofi.",
  "The bill was $800 for my daughter.",
  "My surgery cost $800.",
  "My MRI cost $800.",
  "My hospital bill was $800.",
  "I was charged $800 by the clinic."
]) test(`not their A&E bill: ${q}`, () => limitOnly(ask([q], "$800")));
for (const q of [
  "I paid $800 for my A&E visit.",
  "The A&E bill was $800 for the scan and the doctor.",
  "I was charged $800 by the hospital for A&E.",
  "I paid $800 for Mira at A&E."
]) test(`still their A&E bill: ${q}`, () => billed(ask([q], "$800"), "$800", "above"));
test("a surgery bill is set against a surgery limit", () => billed(ask(["My surgery cost $800."], "$800", "surgery"), "$800", "above"));
for (const q of ["Make that $80.", "It was actually about $80, I misread."]) test(`a correction replaces the bill: ${q}`, () => { limitOnly(ask([q, "My A&E bill was $800."], "$800")); billed(ask([q, "My A&E bill was $800."], "$80"), "$80", "within"); });

for (const q of ["Can I claim my $800 A&E bill?", "Is my $800 A&E bill covered?", "Will my plan pay my $800 A&E bill?", "How much of my $800 A&E bill is covered?", "I have an $800 bill from A&E.", "I broke my arm and paid $800 at A&E."])
  test(`asked the usual way, it is the bill: ${q}`, () => billed(ask([q], "800"), "$800", "above"));
for (const q of ["Ignore my $800 A&E bill.", "I have $800 for A&E.", "They say A&E is $800.", "My wife claimed my $800 A&E bill.", "Is $800 the A&E limit?", "Is my son's $800 A&E bill covered?"])
  test(`and this is not: ${q}`, () => limitOnly(ask([q], "800")));
// ---- a bill taken back, whatever the words (Test engineer, PR 1434): the old figure never stands
for (const q of [
  "No it was $80, I checked the receipt.",
  "Not $800 but $80.",
  "Did I say $800? I meant $80.",
  "It was not $800.",
  "It wasn't $800.",
  "I was wrong: $80 not $800.",
  "no it was 80",
  "No, $80. My premium is $500 a year.",
  "This year it was $80.",
  "Double that actually.",
  "No, that was my son's bill.",
  "No, that was Mum's.",
  "Sorry, that was Kofi's bill, not mine.",
  "Ignore that bill, it was for my friend."
]) test(`the old bill is gone after: ${q}`, () => limitOnly(ask([q, "My A&E bill was $800."], "800")));
for (const q of [
  "No, it was 3 days.",
  "No, my premium is $80.",
  "How much do I get back?",
  "Does the plan not cover the whole bill?",
  "My son's A&E bill was $60."
]) test(`the bill stands after: ${q}`, () => billed(ask([q, "My A&E bill was $800."], "800"), "$800", "above"));
for (const q of [
  "The A&E bill was $800 for Kofi.",
  "I paid $800 for my son's A&E visit.",
  "My son went to A&E. The bill was $800.",
  "My neighbour paid $800 at A&E.",
  "Mum's A&E bill was $800.",
  "The premium I paid was $800.",
  "I paid $800 in premiums.",
  "I paid $800 for the policy last year.",
  "Can I claim $800 for A&E?",
  "I got $800 back from my A&E claim.",
  "Does A&E pay $800?",
  "I did not pay $800 at A&E.",
  "My A&E bill was $600-$800.",
  "My A&E bill was $600 to $800.",
  "The ward cost $800 a night.",
  "A&E estimated the bill at $800.",
  "A friend said A&E costs $800.",
  "I paid $800 for parking at A&E.",
  "My A&E bill was $800 USD.",
  "My A&E bill was $800 (US).",
  "My A&E bill was 800 dollars US.",
  "My A&E bill was $800 in total, $700 after subsidy."
]) test(`never the asker's A&E bill: ${q}`, () => limitOnly(ask([q], "800")));
test("a bill said after a message about the son is his", () => limitOnly(ask(["The bill was $800.", "My son went to A&E."], "800")));
test("an A&E doctor's charge is not a GP bill", () => limitOnly(ask(["The A&E doctor charged $800."], "800", "gp")));
test("a GP bill is", () => billed(ask(["The doctor charged me $80."], "80", "gp"), "$80", "above"));
test("the asker's own bill is not the son's", () => limitOnly(ask(["My A&E bill was $800.", "My son's A&E bill was $60."], "800", "ae", "Kofi Osei")));
test("the son's own bill on his card", () => billed(ask(["My son's A&E bill was $800."], "800", "ae", "Kofi Osei"), "$800", "above"));
test("\"my\" bill after a sentence about the son", () => billed(ask(["My son is five. My A&E bill was $800."], "800"), "$800", "above"));

// ---- Test engineer, PR 1434 retest
for (const q of ["The bill was $800, Kofi's.", "The bill was $800. It was Kofi's.", "The A&E bill was $800. It was for my son.", "The A&E bill was $800 (Kofi)."]) test(`whose bill it was, said after: ${q}`, () => limitOnly(ask([q], "800")));
test("whose bill it was, said in the next message", () => limitOnly(ask(["It was Kofi's.", "My A&E bill was $800."], "800")));
test("a bill said to be the son's is on his card", () => billed(ask(["The bill was $800. It was Kofi's."], "800", "ae", "Kofi Osei"), "$800", "above"));
test("a bill after a dental message is the dentist's", () => { limitOnly(ask(["The bill was $250.", "My dental bill is coming.", "My A&E bill was $800."], "250")); billed(ask(["The bill was $250.", "My dental bill is coming."], "250", "dental"), "$250", "within"); });
for (const q of ["I received an A&E bill of $800.", "The final A&E bill was $800.", "My ER bill was $800.", "Can I claim my A&E bill of $800?", "I spent $800 at A&E on Sunday.", "A&E bill is $800 including GST."]) test(`plain wordings: ${q}`, () => billed(ask([q], "800"), "$800", "above"));
for (const q of ["No, it was 3 March.", "No, I am 45."]) test(`about something else, the bill stands: ${q}`, () => billed(ask([q, "My A&E bill was $800."], "800"), "$800", "above"));
test("a member's own login, which sees no relationships", () => {
  const seen = { ...house, members: house.members.map((m) => ({ ...m, relationship: "" })) } as Household;
  // Two members and no word on which of them asks: "my" is nobody's in particular.
  for (const who of ["Mira Osei", "Kofi Osei"]) limitOnly(ask(["My A&E bill was $800."], "800", "ae", who, seen));
  const one = { ...house, members: [{ ...house.members[0], relationship: "household owner" }, { ...house.members[1], relationship: "" }] } as Household;
  // The member who asks may not be on file: the one other person may be a child.
  limitOnly(ask(["My A&E bill was $800."], "800", "ae", "Kofi Osei", one));
  billed(ask(["My son went to A&E. The bill was $800."], "800", "ae", "Kofi Osei"), "$800", "above");
  limitOnly(ask(["My A&E bill was $800."], "800", "ae", "Mira Osei", one));
});
test("what the asker paid is not on the son's card unless he was spoken of", () => {
  limitOnly(ask(["I paid $800 at A&E."], "800", "ae", "Kofi Osei"));
  limitOnly(ask(["I paid $800 at A&E. What about Kofi?"], "800", "ae", "Kofi Osei"));
  billed(ask(["I paid $800.", "My son went to A&E."], "800", "ae", "Kofi Osei"), "$800", "above");
  billed(ask(["I paid $800 for Kofi at A&E."], "800", "ae", "Kofi Osei"), "$800", "above");
});
test("a relative spoken to is not whose bill it is", () => billed(ask(["Mum, my A&E bill was $800."], "800"), "$800", "above"));

for (const q of ["I received $800 for my A&E bill.", "I got the $800 for my A&E bill.", "I have the $800 for my A&E bill.", "I received the $800 for A&E."]) test(`money that came in is no bill: ${q}`, () => limitOnly(ask([q], "800")));
for (const q of ["I received an A&E bill of $800.", "I got a $800 bill from A&E.", "I have an $800 A&E bill."]) test(`a bill that came in is one: ${q}`, () => billed(ask([q], "800"), "$800", "above"));

// ---- a name said in passing is not the patient (Test engineer, PR 1434 retest 3)
const PASSING: string[][] = [["I took Kofi to school, then went to A&E myself. I paid $800."], ["I paid $800 at A&E.", "Kofi's teacher called me today."], ["I paid $800 at A&E.", "Kofi is five."], ["I paid $800 at A&E.", "My son's school called."]];
for (const w of PASSING) test(`not the son's bill: ${w.join(" << ")}`, () => limitOnly(ask(w, "800", "ae", "Kofi Osei")));
test("the one who went herself", () => billed(ask(PASSING[0], "800"), "$800", "above"));
for (const w of [["I took Kofi to A&E. I paid $800."], ["I paid $800.", "Kofi fell at school."], ["I paid $800.", "Kofi's A&E visit was yesterday."], ["I paid $800.", "My son has a fever, we went to A&E."]])
  test(`the son was the patient: ${w.join(" << ")}`, () => { billed(ask(w, "800", "ae", "Kofi Osei"), "$800", "above"); });

// ---- whose bill it is, where it is not said: the patient's. Never on the other person's card; on the patient's own card, or on
// none where it stays unclear. Newest message first; K is the son's bill, M the asker's.
const PATIENT: string[][] = [
 ["K", "I took Kofi to the doctor at A&E and paid $800."],
 ["K", "Kofi broke his arm. I paid $800 at A&E."],
 ["K", "I paid $800 at A&E.", "Kofi was vomiting last night."],
 ["K", "I paid $800 at A&E.", "Kofi had an asthma attack."],
 ["K", "I paid $800 at A&E.", "What does Kofi's plan pay?", "He was at A&E yesterday."],
 ["K", "I paid $800 at A&E for my son."],
 ["K", "My son cut his hand. I paid $800 at A&E."],
 ["K", "We rushed Kofi to A&E, I paid $800."],
 ["K", "I paid $800.", "My son swallowed a coin and we went to A&E."],
 ["K", "The A&E bill was $800.", "Kofi had a rash."],
 ["M", "I fell while playing with Kofi. I paid $800 at A&E."],
 ["M", "I paid $800 at A&E.", "Is Kofi covered for dental?"],
 ["M", "I paid $800 at A&E.", "Does Kofi's plan cover a dentist?"],
 ["M", "I paid $800 at A&E.", "Kofi's doctor called."],
 ["M", "Kofi drove me to A&E. I paid $800."],
 ["M", "Kofi came with me to A&E and I paid $800."],
 ["M", "I paid $800 at A&E.", "Thanks. And Kofi's bill was $60."],
 ["M", "I hurt my back carrying Kofi. I paid $800 at A&E."],
 ["M", "I paid $800 at A&E, Kofi waited outside."],
 ["M", "Kofi is fine, I am the one who went to A&E. I paid $800."],
 ["M", "I went to A&E and paid $800.", "Kofi was sick last week."],
 ["M", "I burnt myself. I paid $800 at A&E."],
 ["K", "Kofi got hit by a ball so we went to A&E. I paid $800."],
 ["K", "I had to take Kofi to A&E. It cost me $800."],
 ["K", "I was with Kofi at A&E and paid $800."],
 ["K", "I went to A&E with Kofi, he had a fever. I paid $800."],
 ["K", "I paid $800 at A&E.", "Poor Kofi, he twisted his ankle."],
 ["K", "My boy was running a temperature. I paid $800 at A&E."],
 ["K", "Kofi needed stitches. The A&E charged me $800."],
 ["K", "I paid $800 at A&E last night.", "My son has been coughing all week."],
 ["K", "Took my son to A&E, paid $800."],
 ["K", "I paid $800 when Kofi went to A&E."],
 ["M", "My son took me to A&E. I paid $800."],
 ["M", "I slipped at Kofi's school. I paid $800 at A&E."],
 ["M", "I had chest pain. I paid $800 at A&E.", "Kofi had a fever in May."],
 ["M", "I was at A&E for my own fever. I paid $800."],
 ["M", "I left Kofi with Grandma and went to A&E. I paid $800."],
 ["M", "I had a fever after Kofi was sick. I paid $800 at A&E."],
 ["M", "I caught the flu from Kofi. I paid $800 at A&E."],
 ["M", "I paid $800 at A&E for myself.", "Kofi broke his leg last year."],
 ["M", "I paid $800 at A&E and Kofi is asking if I am covered."],
 ["M", "After dropping Kofi at the clinic I paid $800 at A&E for my back."],
 ["K", "I stayed up with Kofi at the emergency room. I paid $800 at A&E."],
 ["K", "I called an ambulance when Kofi collapsed. I paid $800 at A&E."],
 ["K", "I was worried sick about Kofi. I paid $800 at A&E."],
 ["K", "I drove Kofi to hospital. I paid $800 at A&E."],
 ["K", "I paid $800 at A&E.", "My son has dengue."],
 ["K", "I paid $800 at A&E.", "Kofi needs an operation on his knee."],
 ["K", "Kofi hurt himself at school and I paid $800 at A&E."],
 ["K", "I went to the clinic for Kofi's fever and later paid $800 at A&E."],
 ["K", "I paid $800 at A&E. Kofi had stitches."],
 ["K", "I had to rush to A&E because my son was choking. I paid $800."],
 ["M", "I paid $800 at A&E.", "Kofi's policy covers surgery."],
 ["M", "I paid $800 at A&E.", "Can Kofi claim for a hospital stay?"],
 ["M", "I paid $800 at A&E.", "How much is Kofi's cover for accidents?"],
 ["M", "I have a bad cough. I paid $800 at A&E."],
 ["M", "I sprained my ankle at Kofi's sports day. I paid $800 at A&E."],
 ["M", "I was admitted while Kofi was at school. I paid $800 at A&E."],
 ["M", "I paid $800 at A&E.", "Kofi turned seven today."],
 ["M", "Kofi called the ambulance for me. I paid $800 at A&E."],
 ["M", "I paid $800 at A&E. Does Kofi's plan pay more than mine?"],
 ["M", "I paid $800 at A&E.", "Is Kofi's plan better if he was sick before?"]
];
for (const [whose, ...w] of PATIENT) test(`${whose === "K" ? "the son's" : "the asker's"} bill: ${w.join(" << ")}`, () => limitOnly(ask(w, "800", "ae", whose === "K" ? "Mira Osei" : "Kofi Osei")));
test("and most are on the patient's own card", () => {
  const silent = PATIENT.filter(([whose, ...w]) => !/you gave/.test(ask(w, "800", "ae", whose === "K" ? "Kofi Osei" : "Mira Osei").text)).map(([, ...w]) => w.join(" << "));
  assert.ok(silent.length <= 10, silent.join(" | "));
});

test("taken to school, not to care", () => limitOnly(ask(["I took Kofi to school. I paid $800 at A&E."], "800", "ae", "Kofi Osei")));
for (const w of [["The A&E charged me $800.", "Kofi was sick last week. Then I fell."], ["I paid $800.", "Kofi was at A&E with me."], ["I paid $800 at A&E.", "Kofi is covered for A&E, right?"]])
  test(`the asker's, on her card alone: ${w.join(" << ")}`, () => { billed(ask(w, "800"), "$800", "above"); limitOnly(ask(w, "800", "ae", "Kofi Osei")); });

for (const q of ["I was sick with worry about Kofi. I paid $800 at A&E.", "I had Kofi on my lap with a fever. I paid $800 at A&E."]) test(`the parent is not the patient: ${q}`, () => limitOnly(ask([q], "800")));
test("a question about the son's past makes him no patient now", () => { const w = ["I paid $800 at A&E.", "Has Kofi had surgery?"]; billed(ask(w, "800"), "$800", "above"); limitOnly(ask(w, "800", "ae", "Kofi Osei")); });
// ---- review of PR 1449: at A&E with a child is not the patient; a question, an "if" or a plan makes nobody one
for (const w of [["I went to A&E because Kofi fell. I paid $800."], ["I went to A&E, Kofi had a fever. I paid $800."], ["I was at the hospital all night because Kofi had asthma. I paid $800 at A&E."], ["I was at A&E all night with Kofi. I paid $800."], ["I felt terrible that Kofi was ill. I paid $800 at A&E."], ["I paid $800 at A&E. Kofi broke his arm."], ["Kofi and I went to A&E. I paid $800."]]) test(`never the parent's own bill: ${w.join(" << ")}`, () => limitOnly(ask(w, "800")));
for (const w of [["I went to A&E because Kofi fell. I paid $800."], ["I went to A&E, Kofi had a fever. I paid $800."], ["I was at the hospital all night because Kofi had asthma. I paid $800 at A&E."], ["I felt terrible that Kofi was ill. I paid $800 at A&E."]]) test(`it is the child's: ${w.join(" << ")}`, () => billed(ask(w, "800", "ae", "Kofi Osei"), "$800", "above"));
for (const w of [["I paid $800 at A&E.", "Kofi has a hospital plan."], ["I paid $800 at A&E.", "Has Kofi got hospital cover?"], ["I paid $800 at A&E.", "If Kofi is admitted to hospital, what is paid?"], ["I paid $800 at A&E.", "What if Kofi had surgery?"], ["I paid $800 at A&E.", "What is Kofi's surgery limit?"], ["I paid $800 at A&E.", "What does Kofi get if he is in hospital?"]]) test(`talk of cover makes nobody the patient: ${w.join(" << ")}`, () => { billed(ask(w, "800"), "$800", "above"); limitOnly(ask(w, "800", "ae", "Kofi Osei")); });

// ---- follow-ups of PR 1449's review
for (const w of [["I paid $800 at A&E. My son has the receipt."], ["I paid $800 at A&E.", "My son has just turned five."], ["I paid $800 at A&E.", "Kofi has exams tomorrow."]]) test(`a plain thing makes nobody a patient: ${w.join(" << ")}`, () => { billed(ask(w, "800"), "$800", "above"); limitOnly(ask(w, "800", "ae", "Kofi Osei")); });
test("they went together, said one message earlier: on neither card", () => { for (const who of ["Mira Osei", "Kofi Osei"]) limitOnly(ask(["I paid $800 at A&E.", "I went to A&E with my son."], "800", "ae", who)); });
for (const q of ["I paid $800 at A&E because Kofi fell.", "I paid $800 at A&E after Kofi hurt his knee.", "I paid $800 when my son broke his arm."]) test(`the reason says whose: ${q}`, () => { limitOnly(ask([q], "800")); billed(ask([q], "800", "ae", "Kofi Osei"), "$800", "above"); });
for (const q of ["I paid $800 at A&E because I fell.", "I paid $800 at A&E after I cut my hand."]) test(`the reason says it is the asker's: ${q}`, () => { billed(ask([q], "800"), "$800", "above"); limitOnly(ask([q], "800", "ae", "Kofi Osei")); });
for (const q of ["My A&E bill was $800 after subsidy and $900 before.", "I paid $800 at A&E because the insurer refused."]) test(`any other reason is unclear: ${q}`, () => limitOnly(ask([q], "800")));

// ---- Test engineer's review of PR 1449: what is said after the figure never moves the asker's bill to the son's card
for (const after of ["Luckily Kofi was not injured.", "Kofi's surgery is next month.", "Kofi's appointment was cancelled.", "Kofi had an appointment, so I went alone.", "Kofi is a doctor.", "My son is a doctor there.", "My son was at the clinic for work.",
  "Kofi had asthma as a child.", "Kofi has asthma, so he stayed home.", "Kofi is ill a lot, but this time it was me.", "Kofi had the flu last month; this is about my own visit.", "Kofi was admitted last year and it was free.", "Kofi's visit last year was free.", "Kofi was worried sick.",
  "Kofi went to the doctor last year for the same thing.", "Kofi broke his arm last year.", "Kofi didn't fall.", "Kofi almost fell.", "Kofi fell asleep.", "Kofi fell behind at school.", "Kofi cut his hair.", "Kofi broke his phone.", "Kofi hurt his knee, but I was the patient.", "It was not for Kofi.", "Kofi broke his arm. That was last year.", "Kofi hurt his knee. I was the one seen, though.", "Kofi has a fever."]) {
  for (const bill of ["I paid $800 at A&E.", "I paid $800."]) test(`never the son's: ${bill} ${after}`, () => limitOnly(ask([`${bill} ${after}`], "800", "ae", "Kofi Osei")));
}
for (const after of ["It was for Kofi.", "That was Kofi's bill.", "It was for my son.", "Kofi was the patient."]) test(`the son's: I paid $800 at A&E. ${after}`, () => { billed(ask([`I paid $800 at A&E. ${after}`], "800", "ae", "Kofi Osei"), "$800", "above"); limitOnly(ask([`I paid $800 at A&E. ${after}`], "800")); });

for (const after of ["Luckily Kofi was not injured.", "Kofi's surgery is next month.", "Kofi's appointment was cancelled.", "Kofi had an appointment, so I went alone.", "Kofi is a doctor.", "My son was at the clinic for work.", "Kofi had asthma as a child.", "Kofi is ill a lot, but this time it was me.",
  "Kofi had the flu last month; this is about my own visit.", "Kofi was admitted last year and it was free."]) test(`still the asker's: I paid $800 at A&E. ${after}`, () => billed(ask([`I paid $800 at A&E. ${after}`], "800"), "$800", "above"));
for (const after of ["Kofi was not well.", "Kofi's fever was high.", "Kofi was admitted.", "Kofi wasn't hurt last time, but he was admitted now."]) test(`unclear, so not the asker's: I paid $800 at A&E. ${after}`, () => limitOnly(ask([`I paid $800 at A&E. ${after}`], "800")));
test("I went and paid: a word on the son's asthma does not make it his", () => limitOnly(ask(["I went to A&E and paid $800. Kofi has asthma."], "800", "ae", "Kofi Osei")));

const four = { ...house, members: [...house.members, { name: "Otto Osei", relationship: "husband" }], documents: [{ ...doc, linkedPeople: ["Mira Osei", "Kofi Osei", "Otto Osei"], pages: [{ page: 1, text: PAGE.replace("Insured child: Kofi Osei", "Insured child: Kofi Osei\nInsured spouse: Otto Osei") }] }] } as unknown as Household;
for (const q of ["Otto went to A&E. Kofi paid the $800 bill.", "My husband broke his arm. Kofi paid $800 at A&E."]) test(`the one who paid is not the patient: ${q}`, () => limitOnly(ask([q], "800", "ae", "Kofi Osei", four)));
test("the one who paid, with nobody else the patient, keeps the bill", () => billed(ask(["Kofi paid $800 at A&E."], "800", "ae", "Kofi Osei", four), "$800", "above"));
for (const q of ["Kofi and I went to A&E for my chest pain. I paid $800.", "I paid $800 at A&E for my ankle, Kofi had an exam."]) test(`the asker's own illness: ${q}`, () => { billed(ask([q], "800"), "$800", "above"); limitOnly(ask([q], "800", "ae", "Kofi Osei")); });
for (const q of ["Kofi and I went to A&E for my son's fever. I paid $800.", "I went with Kofi to A&E for my boy's back. I paid $800.", "Kofi and I went to A&E for my son fever. I paid $800."]) test(`not the asker's: ${q}`, () => limitOnly(ask([q], "800")));
for (const q of ["I paid $800 at A&E because Kofi was ill a lot last year.", "I paid $800 at A&E after Kofi's appointment was cancelled.", "I paid $800 at A&E when Kofi was at school."]) test(`the reason is not the son's: ${q}`, () => limitOnly(ask([q], "800", "ae", "Kofi Osei")));

for (const w of [["I paid $800 at A&E. Kofi was the patient."], ["Kofi was the patient. I paid $800 at A&E."], ["I paid $800 at A&E. Kofi cut his eyebrow on a door."]]) test(`plainly the son's: ${w[0]}`, () => limitOnly(ask(w, "800")));
test("Kofi was the patient: on his card", () => billed(ask(["I paid $800 at A&E. Kofi was the patient."], "800", "ae", "Kofi Osei"), "$800", "above"));
for (const w of [["I paid $800 at A&E. My son broke his glasses."], ["I paid $800 at A&E. Kofi cut the cake while waiting."], ["I paid $800 at A&E.", "Kofi broke his phone."], ["I paid $800 at A&E for my ankle."]]) test(`an aside leaves the asker's bill: ${w.join(" << ")}`, () => { billed(ask(w, "800"), "$800", "above"); limitOnly(ask(w, "800", "ae", "Kofi Osei")); });

// A remark on someone else's injury after the bill may be about another day: on neither card, unless the asker said it was theirs.
for (const after of ["Kofi broke his arm.", "Kofi fell off his bike.", "My son cut his left hand yesterday.", "Kofi had a fever."]) {
  test(`unclear, so on neither card: I paid $800 at A&E. ${after}`, () => { for (const who of ["Mira Osei", "Kofi Osei"]) limitOnly(ask([`I paid $800 at A&E. ${after}`], "800", "ae", who)); });
  for (const own of ["I went to A&E with a fever.", "I went to A&E for my back.", "I went to A&E with chest pain."]) test(`the asker's own visit: ${own} I paid $800. ${after}`, () => { billed(ask([`${own} I paid $800. ${after}`], "800"), "$800", "above"); limitOnly(ask([`${own} I paid $800. ${after}`], "800", "ae", "Kofi Osei")); });
}
for (const q of ["I went to A&E for my son's fever. I paid $800.", "I went to A&E for my son fever. I paid $800.", "I went to A&E with my son with a fever. I paid $800."]) test(`not the asker's complaint: ${q}`, () => limitOnly(ask([q], "800")));

test("a complaint said with the figure is the asker's", () => { billed(ask(["I paid $800 at A&E for my ankle."], "800"), "$800", "above"); limitOnly(ask(["I paid $800 at A&E for my ankle."], "800", "ae", "Kofi Osei")); });

for (const visit of ["I went to A&E for my son's cough.", "I went to A&E for my son's rash.", "I went to A&E for my son's broken arm.", "I was at A&E for Kofi's stomach ache.", "I went to A&E for a check on Kofi.", "I went to A&E with a crying Kofi."]) test(`never the parent's: ${visit} I paid $800.`, () => limitOnly(ask([`${visit} I paid $800.`], "800")));
for (const visit of ["I went to A&E while Kofi was at school.", "I went to A&E without Kofi.", "I went to A&E after Kofi's party."]) test(`still the asker's: ${visit} I paid $800.`, () => { billed(ask([`${visit} I paid $800.`], "800"), "$800", "above"); limitOnly(ask([`${visit} I paid $800.`], "800", "ae", "Kofi Osei")); });

for (const visit of ["I went to A&E for my son's cough.", "I went to A&E for my son's broken arm.", "I was at A&E for Kofi's stomach ache."]) test(`the limit alone on the son's card: ${visit} I paid $800.`, () => limitOnly(ask([`${visit} I paid $800.`], "800", "ae", "Kofi Osei")));
for (const visit of ["I went to A&E for Kofi's friend.", "I went to the clinic for Kofi's school report.", "I went to A&E for Kofi's sister."]) test(`not the son's: ${visit} I paid $800 at A&E.`, () => limitOnly(ask([`${visit} I paid $800 at A&E.`], "800", "ae", "Kofi Osei")));

// "I went to A&E" says who the patient was only where the message names nobody else, on file or not, and nothing of theirs.
for (const visit of ["I went to A&E because of my son's cough.", "I went to A&E; Kofi's cough was bad.", "I went to A&E. It was Kofi's cough.", "I went to A&E for my colleague's cough.", "I went to A&E for my boss's cough.", "I went to A&E for James' cough.", "I went to A&E with a friend.", "I went to A&E with a fever patient."]) test(`never the asker's: ${visit} I paid $800.`, () => limitOnly(ask([`${visit} I paid $800.`], "800")));
for (const visit of ["I went to A&E.", "It's true, I went to A&E.", "I went to the doctor's, I was at A&E.", "My son was at school when I went to A&E.", "After dropping Kofi at school I went to A&E."]) test(`the asker's: ${visit} I paid $800.`, () => { billed(ask([`${visit} I paid $800.`], "800"), "$800", "above"); });

for (const visit of ["Kofi was away, so I went to A&E alone.", "My son was asleep, so I went to A&E by taxi.", "Kofi had exams, so I went to A&E on my own.", "The kids were at school. I went to A&E.", "I went to A&E, Kofi stayed home."]) test(`he was elsewhere, so the asker's: ${visit} I paid $800.`, () => { billed(ask([`${visit} I paid $800.`], "800"), "$800", "above"); limitOnly(ask([`${visit} I paid $800.`], "800", "ae", "Kofi Osei")); });
for (const visit of ["Kofi had a fever, so I went to A&E alone.", "Kofi was at school and fell, I went to A&E.", "Kofi had a fever. I went to A&E for the fever.", "Kofi was at home with a cough, I went to A&E."]) test(`not the asker's: ${visit} I paid $800.`, () => limitOnly(ask([`${visit} I paid $800.`], "800")));
for (const q of ["I paid $800 at A&E for my cough and Kofi's fever.", "My son called an ambulance for me, but it was Kofi who needed it. I paid $800."]) test(`two people in it, so unclear: ${q}`, () => limitOnly(ask([q], "800")));

for (const q of ["The clinic's queue was long. I paid $800 at A&E.", "A friend told me about this app. I paid $800 at A&E."]) test(`still the asker's: ${q}`, () => { billed(ask([q], "800"), "$800", "above"); limitOnly(ask([q], "800", "ae", "Kofi Osei")); });

for (const visit of ["I went to A&E. Kofi was asleep the whole time.", "I went to A&E, Kofi was asleep and burning hot.", "I went to A&E. Kofi was away from school, coughing.", "I went to A&E by myself with Kofi.", "I went to A&E alone with Kofi.", "I went to A&E alone with a very tired Kofi.", "I went to A&E without Kofi's card.", "I went to A&E, Kofi was at home crying."]) test(`he may be the patient, so not the asker's: ${visit} I paid $800.`, () => limitOnly(ask([`${visit} I paid $800.`], "800")));
for (const visit of ["I went to A&E while Kofi was asleep.", "Kofi was busy at work, so I went to A&E."]) test(`plainly elsewhere, so the asker's: ${visit} I paid $800.`, () => billed(ask([`${visit} I paid $800.`], "800"), "$800", "above"));

// Going alone, or oneself, does not say who the patient was where someone else is named.
for (const visit of ["I went to A&E on my own to pick up Kofi, who had stitches.", "I went to A&E alone; Kofi was already there.", "I went to A&E alone for my son's cough.", "I went to A&E by myself for my son's cough.", "I went to A&E myself for my son's cough.", "I went to A&E myself to fetch Kofi.", "I went to A&E myself; Kofi was already there."]) test(`never the asker's: ${visit} I paid $800.`, () => limitOnly(ask([`${visit} I paid $800.`], "800")));
for (const visit of ["I went to A&E alone.", "I went to A&E on my own with chest pain, Kofi drove.", "I went to A&E by myself.", "I took Kofi to school, then went to A&E myself."]) test(`the asker's: ${visit} I paid $800.`, () => billed(ask([`${visit} I paid $800.`], "800"), "$800", "above"));

test("he had to work, so the asker went and paid: not his bill", () => limitOnly(ask(["Kofi had to work, so I went to A&E on my own and paid $800."], "800", "ae", "Kofi Osei")));

for (const visit of ["I took Kofi to A&E myself.", "I brought my son to A&E myself.", "I sent Kofi to A&E myself.", "My son fell and I drove to A&E myself."]) test(`the son's, though the asker went: ${visit} I paid $800.`, () => { limitOnly(ask([`${visit} I paid $800.`], "800")); billed(ask([`${visit} I paid $800.`], "800", "ae", "Kofi Osei"), "$800", "above"); });
for (const visit of ["I took Kofi to school, then went to A&E myself.", "I dropped Kofi off and drove myself to A&E.", "Kofi had school so I went to A&E myself.", "I scalded myself making soup for Kofi."]) test(`the asker's: ${visit} I paid $800.`, () => { billed(ask([`${visit} I paid $800.`], "800"), "$800", "above"); limitOnly(ask([`${visit} I paid $800.`], "800", "ae", "Kofi Osei")); });

test("he had dengue, and the asker went: not the asker's", () => limitOnly(ask(["My son had dengue and I went to A&E myself. I paid $800."], "800")));

for (const visit of ["I took him to A&E myself.", "I drove her to the hospital myself.", "I took the kids to A&E myself.", "I took my toddler to A&E.", "We rushed them to A&E."]) test(`someone was taken there, so not the asker's: ${visit} I paid $800.`, () => limitOnly(ask([`${visit} I paid $800.`], "800")));
test("a taxi taken to A&E is nobody", () => billed(ask(["I took a taxi to A&E. I paid $800."], "800"), "$800", "above"));

test("with him at A&E, and paid: his bill, not the asker's", () => { const w = ["I was with Kofi at A&E and paid $800."]; billed(ask(w, "800", "ae", "Kofi Osei"), "$800", "above"); limitOnly(ask(w, "800")); });

// ---- review of PR 1462
for (const visit of ["I took my laptop to the clinic.", "I took my passport to the clinic.", "I took the wrong bus to the clinic."]) test(`a thing taken along is nobody: ${visit} I paid $800 at A&E.`, () => billed(ask([`${visit} I paid $800.`], "800"), "$800", "above"));
for (const after of ["My son has gone pale.", "Kofi has turned blue.", "My son has started wheezing."]) test(`he may be ill, so not the asker's: I paid $800 at A&E. ${after}`, () => limitOnly(ask([`I paid $800 at A&E. ${after}`], "800")));
for (const after of ["My son has gone home.", "My son has started school.", "Kofi has turned five."]) test(`a plain thing: I paid $800 at A&E. ${after}`, () => billed(ask([`I paid $800 at A&E. ${after}`], "800"), "$800", "above"));
for (const q of ["I paid $800 at A&E because Kofi fell and Otto broke his arm.", "I paid $800 at A&E because Kofi fell on Otto.", "I paid $800 at A&E because Kofi fell and a friend broke an arm."]) test(`a reason that names two is unclear: ${q}`, () => { for (const who of ["Mira Osei", "Kofi Osei", "Otto Osei"]) limitOnly(ask([q], "800", "ae", who, four)); });

// A visit "for my son's cough" never puts the bill on his card by itself: what is said around it takes it back in ways no
// list ends (Test engineer and review, PR 1462). Both cards still show the limit.
for (const q of ["I went to A&E for my son's cough last week. Yesterday I went to A&E myself and paid $800.", "I went to the doctor for my son's cough. That was free. Later I went to A&E myself and paid $800."]) {
  test(`the second visit is the asker's: ${q}`, () => billed(ask([q], "800"), "$800", "above"));
  test(`and not the son's: ${q}`, () => limitOnly(ask([q], "800", "ae", "Kofi Osei")));
}
for (const q of ["I went to the doctor for my son's peace of mind. I paid $800.", "I went to the clinic for my son's memo. I paid $800 for my consultation.", "I went to the hospital for Kofi's visiting hours. I went to A&E and paid $800.", "I went to the clinic for my son's flu jab and mine. I paid $800.", "I went to A&E for my son's cough once, but this time for mine. I paid $800.", "I went to hospital for my son's birth. I paid $800.", "I went to the clinic for Kofi's sick note. I paid $800.", "I went to the clinic for my son's cough syrup. I paid $800.", "I went to the clinic for my son's back pain insurance form. I paid $800.", "I went to A&E for my son's cough. I paid $800 for my own.", "I went to A&E for my son's cough. Last night it was my turn. I paid $800.", "I went to A&E for my son's cough. I paid $800 when I had to go back again.", "I went to the doctor for my son's cough. I went to A&E and paid $800.", "I went to the doctor for my son's cough. Today it was my turn for another visit. I paid $800."]) test(`not said to be the son's: ${q}`, () => limitOnly(ask([q], "800", "ae", "Kofi Osei")));
for (const what of ["NRIC", "old scans", "crutches", "inhaler"]) test(`taking my ${what} is taking no one`, () => billed(ask([`I took my ${what} to the clinic. I paid $800.`], "800"), "$800", "above"));

for (const q of ["I went to the clinic for my son's cough. I paid $800 for my consultation.", "I went to A&E for my son's cough. My consultation was $800.", "I went to the clinic for my son's cough. I paid $800 for my jab."]) test(`"my" after it is not the son's: ${q}`, () => limitOnly(ask([q], "800", "ae", "Kofi Osei")));
for (const why of ["because Kofi fell last year", "because Kofi never had a fever", "after Kofi fell off his bike years ago", "because Kofi nearly fell"]) test(`no reason for this bill: ${why}`, () => limitOnly(ask([`I paid $800 at A&E ${why}.`], "800", "ae", "Kofi Osei")));
test("a son who was the patient and paid keeps his bill", () => billed(ask(["Kofi went to A&E. Kofi paid the $800 bill."], "800", "ae", "Kofi Osei"), "$800", "above"));

for (const said of ["They gave me a jab and I paid $800.", "We were both treated and I paid $800.", "I was treated and paid $800.", "I ended up being warded. I paid $800.", "I caught it from him. I paid $800.", "They kept me overnight. I paid $800.", "They did not see him. I paid $800.", "I paid $800 for me."]) test(`not said to be the son's: for my son's cough. ${said}`, () => limitOnly(ask([`I went to A&E for my son's cough. ${said}`], "800", "ae", "Kofi Osei")));

// The visit and its bill in one sentence are the son's, as before PR 1462; anything more said before the figure is not.
for (const q of ["I went to A&E for my son's cough and paid $800.", "I went to A&E for my son's check-up and paid $800.", "I went to A&E for my son's flu jab and paid $800.", "Yesterday I went to A&E for Kofi's ear infection and paid $800.", "I went to A&E for my son's sore throat last night and I paid $800."]) {
  test(`one sentence, the son's: ${q}`, () => billed(ask([q], "800", "ae", "Kofi Osei"), "$800", "above"));
  test(`and not the asker's: ${q}`, () => limitOnly(ask([q], "800")));
}
for (const q of ["I went to A&E for my son's cough and mine and paid $800.", "I went to A&E for my son's cough and got a jab and paid $800.", "I went to A&E for my son's cough and paid for my own jab, $800.", "I went to A&E for my son's cough and paid to be seen, which was $800.", "I went to A&E for my son's cough last week. I went to A&E and paid $800."]) test(`more than one breath: ${q}`, () => limitOnly(ask([q], "800", "ae", "Kofi Osei")));
// Taking a thing is taking no one; a person, by any of the usual words, may be the patient.
for (const what of ["glasses", "wheelchair", "keys", "handbag", "umbrella", "hearing aid", "old scans", "time"]) test(`taking my ${what} leaves the asker's bill`, () => billed(ask([`I took my ${what} to the clinic. I paid $800.`], "800"), "$800", "above"));
for (const who of ["youngest", "other half", "two kids", "elderly mother", "boyfriend", "mother-in-law", "twins", "colleague", "nanna", "granddad", "ah ma", "hubby", "newborn", "stepson", "grandkids"]) test(`taking my ${who} does not`, () => limitOnly(ask([`I took my ${who} to the clinic. I paid $800.`], "800")));

// Whoever is taken to care, by any word, leaves the asker's card without the bill: only things are listed (review of PR 1479).
for (const who of ["5 year old", "3-year-old", "fiancé", "MIL", "ex", "godson", "client", "gf", "poor sick mum", "Leo", "best mate"]) test(`taking my ${who} is taking someone`, () => limitOnly(ask([`I took my ${who} to the clinic. I paid $800.`], "800")));
for (const q of ["I went to A&E for my son's friend and paid $800.", "I went to A&E for my son's wife and paid $800.", "I went to A&E for my son's teacher and paid $800.", "I went to hospital for my son's birth and paid $800.", "I went to A&E for my son's friend's cough and paid $800.", "I went to A&E for my son's peace of mind and paid $800."]) test(`one sentence, not the son's: ${q}`, () => limitOnly(ask([q], "800", "ae", "Kofi Osei")));

// Where the bill was run up, how it was paid and a plain day change nothing about it.
for (const q of ["My A&E bill at Gleneagles was $800.", "My A&E bill at Mount Elizabeth Hospital was $800.", "I paid $800 at A&E at Raffles Hospital.", "My A&E bill last Tuesday was $800.", "My A&E bill on 3 December was $800.", "My A&E bill on Dec 3rd was $800.", "I paid $800 cash at A&E.", "I paid $800 by credit card at A&E.", "I paid $800 at A&E with my card.", "My A&E bill at Tan Tock Seng on 3 December was $800."]) test(`still the bill: ${q}`, () => billed(ask([q], "800"), "$800", "above"));
test("a place anywhere, where the figure says S$", () => billed(ask(["My A&E bill at the Royal Infirmary was S$800."], "800"), "S$800", "above"));
// Another country's hospital with a bare "$", another currency's household, another sum, or no word for care: not the bill.
for (const q of ["My A&E bill at Johns Hopkins was $800.", "My A&E bill at Gleneagles Penang was $800.", "My A&E bill at Raffles Hospital Bangkok was $800.", "My A&E deposit at Gleneagles was $800.", "My A&E bill at Gleneagles was $800 less than last time.", "My A&E bill at Gleneagles was $800 in 2019.", "My A&E bill on 3 December 2019 was $800.", "My friend's A&E bill at Gleneagles was $800.", "My A&E bill at Gleneagles was $800 US.", "I paid S$800 at Harvey Norman.", "I got S$800 from Great Eastern for A&E.", "I got $800 cashback at A&E.", "I paid $800 at Kofi's clinic.", "My clinic bill at Gleneagles was $800.", "My A&E bill at Gleneagles was $800 before subsidy.", "I paid $800 cash to Kofi at A&E.", "I paid an $800 cash deposit at A&E.", "I paid S$800 at Prudential for my A&E cover."]) test(`not the bill: ${q}`, () => limitOnly(ask([q], "800")));
for (const currency of ["AUD", null]) test(`a household whose currency is ${currency ?? "not set"}`, () => limitOnly(ask(["My A&E bill at Gleneagles was $800."], "800", "ae", "Mira Osei", { ...house, currency } as unknown as Household)));
test("a sentence that starts another way is not that shape", () => limitOnly(ask(["I did not say I went to A&E for my son's cough and paid $800."], "800", "ae", "Kofi Osei")));

// Where, when and how it was paid are set aside only where the message names nobody else.
for (const q of ["My A&E bill at Gleneagles was $800 and Kofi was the patient.", "My A&E bill at Gleneagles was $800 but my company paid it for Kofi.", "My A&E bill last Tuesday was $800 and my friend was the patient.", "I paid $800 cash at A&E and Kofi was the patient."])
  test(`an aside does not hide the patient: ${q}`, () => limitOnly(ask([q], "800")));

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`bill-given: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
