/** Covers a person holds for the very thing asked are named when the answer leaves them out (live check, 26 Dec: a life plan
 * left out of "my death cover"; "no cover pays this A&E bill" beside a medical reimbursement cover). Made-up rows; no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ChatRow } from "@/lib/benefit-table/chat";
import { MAY_PAY_BY_CAUSE, MAY_PAY_LINE, askedFor, coversNotSaid, mayPayBillNote, saidAccident, sayMedicalCovers, whoIsMeant, withUnsaid } from "@/lib/simple-chat/covers-not-said";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } }

const row = (id: string, person: string, cover: string, benefit: string, extra: Partial<ChatRow> = {}) =>
  ({ id, personId: person, person, product: cover, cover, coverKey: cover.toLowerCase(), plan: null, section: null, qualifier: null, benefit, figure: { kind: "printed", amount: 100000, currency: "SGD" }, ...extra }) as unknown as ChatRow;
const ROWS = [
  row("R1", "Ann Lim", "Group Term Life", "Death"),
  row("R2", "Ben Lim", "Group Term Life", "Death"),
  row("R3", "Ann Lim", "Harbour Lifetime Protector", "Sum Assured"),
  row("R4", "Ann Lim", "Harbour Lifetime Protector", "Premium", { premium: true }),
  row("R5", "Ann Lim", "Medical Reimbursement", "Medical Reimbursement", { product: "Harbour Lifetime Protector" }),
  row("R6", "Ben Lim", "Business Trip", "Overseas medical expenses", { product: "Travel Insurance" }),
  row("R7", "Ben Lim", "Kestrel Living Care", "Critical illness"),
  row("R8", "Ben Lim", "Old Flexi", "Sum insured", { notInForce: "Lapsed" }),
  row("R9", "Ben Lim", "Crisis Waiver", "Death", { product: "Harbour" }),
  row("R10", "Ben Lim", "Accident Guard", "Medical expenses", { coverEnded: "04/10/2026" }),
];
const BOTH = ["Ann Lim (you)", "Ben Lim"];
const point = (text: string, extra: object = {}) => ({ id: "s", kind: "fact", text, ...extra });
const names = (message: string, cards: string[] = [], said: ReturnType<typeof point>[] = [], line = "", people = BOTH, rows = ROWS) =>
  coversNotSaid(message, rows, cards, said, line, people).map((x) => `${x.cover}: ${x.people.join("+")}`);

test("a life plan whose name says nothing of death is named", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2"]), ["Harbour Lifetime Protector: Ann Lim"]));
test("a death cover with no card is named for each person", () => assert.deepEqual(names("What happens if I die?", ["R3"]), ["Group Term Life: Ann Lim+Ben Lim"]));
test("covers named for death come before a bare sum insured", () => assert.deepEqual(names("my death cover?", [], [], "", ["Ann Lim"], [ROWS[2], ROWS[0]]), ["Group Term Life: Ann Lim", "Harbour Lifetime Protector: Ann Lim"]));
test("a cover the answer names is not named again", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2"], [point("Harbour Lifetime Protector prints a sum assured.")]), []));
test("nor one the bottom line names", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2"], [], "Your Harbour Lifetime Protector also pays."), []));
test("one person's cover named does not stand for the other's", () => assert.deepEqual(names("my death cover?", ["R3"], [point("Group Term Life pays.", { personName: "Ben Lim" })]), ["Group Term Life: Ann Lim"]));
test("only the people the turn is about", () => assert.deepEqual(names("What is Ben's death cover?", ["R2"], [], "", ["Ben Lim"]), []));
test("a card for its premium does not name a cover", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2", "R4"]), ["Harbour Lifetime Protector: Ann Lim"]));
for (const q of ["How much is my critical illness cover?", "Am I covered for travel today?", "What do I pay a year?", "What is my dental limit?"]) test(`nothing for: ${q}`, () => assert.deepEqual(names(q), []));

for (const q of ["My A&E bill was $800. How much do I get back?", "The clinic billed me $90", "I have a hospital bill of S$2,000", "Can I claim this doctor's receipt?"])
  test(`a medical reimbursement cover for: ${q}`, () => assert.deepEqual(names(q), ["Medical Reimbursement: Ann Lim"]));
test("travel medical cover only when the bill is from a trip", () => assert.deepEqual(names("My clinic bill overseas was $90", ["R5"]), ["Business Trip: Ben Lim"]));
for (const q of ["My dentist bill was $800", "My physio bill at the hospital was $80", "My car repair bill was $800", "Does it pay for A&E?"]) test(`no medical note for: ${q}`, () => assert.equal(askedFor(q), null));
test("shown on a card already", () => assert.deepEqual(names("My A&E bill was $800", ["R5"]), []));

const make = (id: string, text: string) => ({ id, kind: "uncertainty", text });
type A = { statements: { id: string; kind: string; text: string }[]; bottomLine: string; summary: string };
const answer = (bottomLine: string, statements: A["statements"] = []): A => ({ bottomLine, summary: bottomLine, statements });
const COVER = [{ cover: "Medical Reimbursement", people: ["Ann Lim"] }];
test("the words that no cover pays go, and the cover is named first", () => {
  const a = answer("No cover in Ann's or Ben's documents pays this A&E bill. If an ambulance was used, its cost may be paid.", [
    { id: "s1", kind: "not_found", text: "No cover in Ann's or Ben's documents pays this A&E bill." }, { id: "s2", kind: "fact", text: "The ambulance benefit pays up to its limit." }]);
  sayMedicalCovers(a, COVER, make, BOTH);
  assert.equal(a.bottomLine, `${MAY_PAY_LINE} If an ambulance was used, its cost may be paid.`);
  assert.equal(a.summary, a.bottomLine);
  assert.deepEqual(a.statements.map((s) => s.id), ["medical-cover-not-said", "s2"]);
  assert.equal(a.statements[0].text, "Your documents list Medical Reimbursement (Ann Lim), which may repay a medical bill if its conditions are met. Ask about it by name to see the limit and what must have happened.");
});
for (const line of ["Not shown to be covered: the A&E bill.", "Not shown to be covered: the $800 A&E bill.", "The A&E bill isn't covered.", "None of your policies covers that bill."]) test(`goes: ${line}`, () => { const a = answer(line); sayMedicalCovers(a, COVER, make); assert.equal(a.bottomLine, MAY_PAY_LINE); });
for (const line of ["Cosmetic treatment is not covered.", "The accident plan may pay for the scan.", "No waiting period is printed."]) test(`stays: ${line}`, () => { const a = answer(line); sayMedicalCovers(a, COVER, make); assert.equal(a.bottomLine, line); });
for (const line of ["No policy pays more than the actual bill.", "None of these plans pays twice for the same bill.", "The first S$100 of the bill is not covered.", "The S$200 deductible of this bill is not paid by the plan.",
  "Cosmetic surgery is excluded in your policy, so this bill is not covered.", "Not covered: treatment for pregnancy is excluded by your medical plan.", "None of the plans covers a bill from before 1 March 2026.", "No cover in Ben's documents pays this bill.", "Ben Lim's bill isn't covered."])
  test(`true whatever other cover there is, so it stays (Critic): ${line}`, () => { const a = answer(line, [{ id: "s1", kind: "not_found", text: line }]); sayMedicalCovers(a, COVER, make, BOTH); assert.equal(a.bottomLine, line); assert.equal(a.statements[1].text, line); });
for (const line of ["Nothing in your documents pays this A&E bill.", "There is no cover for this A&E bill.", "The A&E bill is not shown as covered.", "No cover in Ann's or Ben's documents pays this bill.", "No cover in Ann Lim's documents pays this bill."])
  test(`goes, with the household known: ${line}`, () => { const a = answer(line); sayMedicalCovers(a, COVER, make, BOTH); assert.equal(a.bottomLine, MAY_PAY_LINE); });
test("a point about a person without the cover stays", () => { const a = answer("See below.", [{ id: "s1", kind: "not_found", text: "No cover pays this bill.", personName: "Ben Lim" } as never]); sayMedicalCovers(a, COVER, make, BOTH); assert.equal(a.statements[1].text, "No cover pays this bill."); });
for (const q of ["Why was I charged S$300 for my hospital plan?", "How much do I pay for life insurance?", "What is the surrender value of my life insurance?", "Can I nominate someone to receive the death benefit?", "My phone died, is it covered?"]) test(`not a question about the cover (Critic): ${q}`, () => assert.equal(askedFor(q), null));
for (const q of ["I paid $90 at the A&E, how much back?", "My A&E visit cost $800", "The hospital charges were S$900", "Will my policy pay my hospital bill?", "Does my insurance cover this hospital bill of $900?"]) test(`a medical bill (Critic): ${q}`, () => assert.equal(askedFor(q), "medical_bill"));
test("medical expenses of a pet, dental care or outside the country are not this bill's (Critic)", () => assert.deepEqual(names("My clinic bill was $80", [], [], "", BOTH, [
  row("A", "Ann Lim", "Pet Care", "Medical expenses"), row("B", "Ann Lim", "Accident Guard", "Medical expenses for dental treatment"), row("C", "Ann Lim", "Global Guard", "Medical expenses outside Singapore"), row("D", "Ann Lim", "Accident Guard Plus", "Accidental medical expenses"), row("E", "Ann Lim", "Clinic Care", "Medical expenses outside hospital")]), ["Accident Guard Plus: Ann Lim", "Clinic Care: Ann Lim"]));
test("nothing left out, nothing changed", () => { const a = answer("No cover in Ann's documents pays this bill.", [{ id: "s1", kind: "not_found", text: "No cover pays this bill." }]), was = JSON.stringify(a); sayMedicalCovers(a, [], make); assert.equal(JSON.stringify(a), was); });
test("the notes hold no amount and no promise", () => { assert.doesNotMatch(mayPayBillNote(COVER), /\d|will pay/); assert.match(mayPayBillNote([...COVER, { cover: "Accident Guard", people: ["Ben Lim"] }]), /Medical Reimbursement \(Ann Lim\) and Accident Guard \(Ben Lim\), which may repay a medical bill if their conditions/); });
test("covers are joined once each, those asked about first", () => assert.deepEqual(withUnsaid([{ cover: "Trip", people: ["Ann"] }, { cover: "TERM", people: ["Ann", "Ben"] }], [{ cover: "Term", people: ["Ann"] }, { cover: "Life", people: ["Ben"] }]), [{ cover: "Term", people: ["Ann", "Ben"] }, { cover: "Life", people: ["Ben"] }, { cover: "Trip", people: ["Ann"] }]));
test("the live answer's shape: only the wrong words go", () => {
  const a = answer("Not shown to be covered: the A&E bill. Neither Ann's nor Ben's documents show a cover that pays an illness A&E bill, and nothing says whether this was an accident or an illness.", [
    { id: "s1", kind: "not_found", text: "No cover in Ann's or Ben's documents pays this A&E bill. The group scheme's emergency outpatient A&E benefit is for illness only, and neither person's certificate lists the medical plan that carries it." },
    { id: "s2", kind: "fact", text: "The group accident cover pays an ambulance cost only if an ambulance was needed. It does not pay the A&E bill itself." }]);
  sayMedicalCovers(a, COVER, make, BOTH);
  assert.equal(a.bottomLine, `${MAY_PAY_LINE} Neither Ann's nor Ben's documents show a cover that pays an illness A&E bill, and nothing says whether this was an accident or an illness.`, "what it says of an illness is true");
  assert.deepEqual(a.statements.map((s) => s.id), ["medical-cover-not-said", "s1", "s2"]);
  assert.equal(a.statements[1].text, "The group scheme's emergency outpatient A&E benefit is for illness only, and neither person's certificate lists the medical plan that carries it.");
  assert.match(a.statements[2].text, /does not pay the A&E bill itself/);
});
test("the chat uses it", () => { const hook = readFileSync("lib/simple-chat/hook.ts", "utf8"); assert.match(hook, /coversNotSaid\(message, rows!/); assert.match(hook, /const unsaid = .*samePerson\(st\.personName, c\.person\)/, "one person's card is not the other's"); });

// Test engineer, PR 1566: a true "not covered" was turned round.
for (const line of ["No cover in your documents pays this bill, because it was for an illness.", "This bill is not covered by your hospital plan.", "No dental cover pays this bill.", "No illness cover pays this A&E bill.", "No hospital cover pays this bill.", "No plan pays this bill in full.", "No cover pays the GST on this bill.", "No cover pays S$500 of this bill.", "No cover pays the bill for your neighbour.", "Not shown to be covered: the bill for your dog.", "Not shown to be covered: this bill needs an outpatient cover.", "No policy covers bills from a clinic that is not on the panel."])
  test(`its reason or reach is kept: ${line}`, () => { const a = answer(line, [{ id: "s1", kind: "not_found", text: line }]); sayMedicalCovers(a, COVER, make, BOTH); assert.equal(a.bottomLine, line); assert.equal(a.statements[1].text, line); });
for (const q of ["I had food poisoning. The A&E bill was $300. Can I claim it?", "I had a fever and my A&E bill was $300", "My hospital bill for giving birth was $9,000", "The clinic billed me $80 for a flu jab", "My clinic bill for a wisdom tooth was $900", "My dog's clinic bill was $400", "My neighbour's hospital bill was $400", "The hospital billed me $400 for a health screening"])
  test(`no accident cover is named for: ${q}`, () => assert.deepEqual(names(q), []));
for (const q of ["I fell and broke my arm. The A&E bill was $800", "Ann's A&E bill was $800. How much does she get back?", "My A&E bill was $800 after a fall. How much do I get back?"]) test(`named for: ${q}`, () => assert.deepEqual(names(q), ["Medical Reimbursement: Ann Lim"]));
for (const said of ["I had food poisoning yesterday", "Illness", "Food poisoning", "No, food poisoning.", "Is food poisoning covered?", "What does my plan pay for dengue?"])
  test(`nor after: ${said}`, () => assert.equal(coversNotSaid("My A&E bill was $300", ROWS, [], [], "", BOTH, BOTH, [said]).length, 0));
for (const said of ["How much is my death cover?", "I fell yesterday", "What does my plan cover?"]) test(`but after: ${said}`, () => assert.equal(coversNotSaid("My A&E bill was $300", ROWS, [], [], "", BOTH, BOTH, [said]).length, 1));
for (const line of ["The bill is for gastroenteritis, an illness.", "The bill shows a viral infection.", "Gastroenteritis is an illness, and your plan pays only for injury.", "The accident plan runs from 1 March 2027.", "The accident plan takes effect on 1 March.", "The accident plan is not in force yet.", "The accident plan was cancelled.", "You did not renew the accident plan."])
  test(`nor where the answer gives a reason: ${line}`, () => assert.deepEqual(names("My A&E bill was $300", [], [], `Not shown to be covered: the A&E bill. ${line}`), []));
test("an answer that leaves the cause open gives no reason", () => assert.equal(names("My A&E bill was $300", [], [], "Not shown to be covered: the A&E bill. Nothing says whether this was an accident or an illness.").length, 1));
test("the cause not said: the line says that it decides, and the note asks for it", () => { const a = answer("Not shown to be covered: the A&E bill."); sayMedicalCovers(a, COVER, make, BOTH, false); assert.equal(a.bottomLine, MAY_PAY_BY_CAUSE); assert.match(a.statements[0].text, /Say whether it was an accident or an illness/); });
test("an accident is one only when said", () => { for (const m of ["I fell", "My A&E bill was $800 after a fall"]) assert.equal(saidAccident([m]), true, m); for (const m of ["My A&E bill was $800", "It was not an accident"]) assert.equal(saidAccident([m]), false, m); });
test("whom a message is about", () => {
  const named = (t: string) => ["Ann", "Ben"].filter((n) => t.includes(n)), who = (m: string, earlier: string[] = []) => whoIsMeant(m, earlier, named);
  assert.deepEqual(who("Ben's bill was $800", ["Ann fell"]), ["Ben"]); assert.deepEqual(who("His A&E bill was $800", ["Ben fell"]), ["Ben"]); assert.deepEqual(who("The A&E bill was $800", ["Ben fell"]), ["Ben"]);
  assert.deepEqual(who("How much death cover does my son have?", ["Ben fell"]), []); assert.deepEqual(who("How much is his cover?"), []);
  for (const q of ["If I die, what will my wife get?", "What does Ben get if I pass away?", "My death cover, for my kids?"]) assert.equal(who(q), null, q);
  assert.deepEqual(who("What do I get if my husband dies?"), []);
  assert.equal(who("My A&E bill was $800", ["Ben fell"]), null); assert.equal(who("The A&E bill was $800"), null);
});
test("nor where the answer gives the cover's dates", () => assert.deepEqual(names("My A&E bill was $300", [], [], "Not shown to be covered: the A&E bill. The accident plan only starts on 1 March 2027."), []));
for (const extra of [{ benefit: "Medical reimbursement (not taken)" }, { source: { excerpt: "Medical reimbursement\tDeclined\tS$2,000" } }]) test(`a rider the page says is not held: ${JSON.stringify(extra)}`, () => assert.deepEqual(names("My A&E bill was $800", [], [], "", BOTH, [row("A", "Ann Lim", "Accident Guard", "Medical reimbursement", extra as never)]), []));
for (const name of ["Fire Insurance", "Maid Insurance", "Pet Care Plus", "Gadget Protect", "Home Protector", "Bag Protector", "Payment Protector", "Term Deposit Guard", "Short Term Rental Guard", "Dental Plus", "Personal Liability", "Cyber Protect", "Retirement Income Plan", "Family Term (not taken)"]) test(`not named for a death: ${name}`, () => assert.deepEqual(names("How much is my death cover?", [], [], "", BOTH, [row("A", "Ann Lim", name, "Sum insured")]), []));
for (const name of ["Kestrel Lifetime Protector", "Whole Life 100", "Direct Term", "Harbour Endowment"]) test(`named for a death: ${name}`, () => assert.equal(names("How much is my death cover?", [], [], "", BOTH, [row("A", "Ann Lim", name, "Sum insured")]).length, 1));
test("an accident cover is not named for a death from an illness", () => { const r = [row("A", "Ann Lim", "Group Personal Accident", "Death")]; assert.deepEqual(names("If I die of cancer, how much would my family get?", [], [], "", BOTH, r), []); assert.equal(names("How much is my death cover?", [], [], "", BOTH, r).length, 1); });
test("the chat uses whom the message means, what was said before, and the cause", () => { const hook = readFileSync("lib/simple-chat/hook.ts", "utf8"); assert.match(hook, /subjects\.people \?\? whoIsMeant\(message, history/); assert.match(hook, /household\.members\.map\(\(m\) => m\.name\), history\.filter\(\(t\) => t\.role === "user"\)/); assert.match(hook, /saidAccident\(\[message, \.\.\.history/); });

for (const f of failures) console.error("FAIL", f);
console.log(`covers not said: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
