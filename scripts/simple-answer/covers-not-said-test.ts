/** Covers a person holds for the very thing asked join the "Also in your documents" note when the answer leaves them out (live
 * check, 26 Dec), and no word of the answer ever changes. Made-up rows; no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ChatRow } from "@/lib/benefit-table/chat";
import { askedFor, coversNotSaid, withUnsaid } from "@/lib/simple-chat/covers-not-said";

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
  row("R5", "Ann Lim", "Accident Guard", "Medical Reimbursement"),
  row("R6", "Ben Lim", "Business Trip", "Overseas medical expenses", { product: "Travel Insurance" }),
  row("R7", "Ben Lim", "Kestrel Living Care", "Critical illness"),
  row("R8", "Ben Lim", "Old Flexi Life", "Sum insured", { notInForce: "Lapsed" }),
  row("R9", "Ben Lim", "Crisis Waiver", "Death", { product: "Harbour" }),
  row("R10", "Ben Lim", "Accident Plus", "Medical expenses", { coverEnded: "04/10/2026" }),
  row("R11", "Ann Lim", "Harbour Life Shield", "Total and Permanent Disability"),
];
const BOTH = ["Ann Lim (you)", "Ben Lim", "Leo Lim"];
type Point = { id: string; kind: string; text: string; personName?: string };
const point = (text: string, extra: Partial<Point> = {}): Point => ({ id: "s", kind: "not_found", text, ...extra });
const names = (message: string | string[], cards: string[] = [], said: Point[] = [], line = "", chatFor = BOTH, rows = ROWS) =>
  coversNotSaid([message].flat(), rows, cards, said, line, chatFor, BOTH).map((x) => `${x.cover}: ${x.people.join("+")}`);

// ---- Cover asked about by name
const LIFE = "Harbour Lifetime Protector: Ann Lim", TERM = "Group Term Life: Ann Lim+Ben Lim";
test("a life plan whose name says nothing of death is named", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2"]), [LIFE]));
test("covers named for death come before a bare sum insured", () => assert.deepEqual(names("How much is my death cover?", [], [], "", ["Ann Lim"], [ROWS[2], ROWS[0]]), ["Group Term Life: Ann Lim", LIFE]));
test("a cover the answer names is not named again", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2"], [point("Harbour Lifetime Protector prints a sum assured.")]), []));
test("nor one the bottom line names", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2"], [], "Your Harbour Lifetime Protector also pays."), []));
test("one person's cover named does not stand for the other's", () => assert.deepEqual(names("my death cover?", ["R3"], [point("Group Term Life pays.", { personName: "Ben Lim" })]), ["Group Term Life: Ann Lim"]));
test("a card for its premium does not name a cover", () => assert.deepEqual(names("How much is my death cover?", ["R1", "R2", "R4"]), [LIFE]));
test("only the chat's person", () => assert.deepEqual(names("How much is my death cover?", ["R2"], [], "", ["Ben Lim"]), []));
for (const q of ["What happens if I die?", "If I die, what will my wife get?", "What does Ben get if I pass away?", "How much death cover do we have?", "Do I have any life insurance?", "If I ever die, how much does Leo get?", "If I happen to die, how much would Ben get?", "What is our life insurance?"])
  test(`the asker's own: ${q}`, () => assert.deepEqual(names(q), [TERM, LIFE]));
for (const q of ["How much is Ben's death cover?", "What does Ann get if Ben dies?", "How much will Leo get when Ben passes away?", "How much life cover does Ben have?", "Ben Lim\u2019s life insurance?"])
  test(`Ben's, who dies, not whoever is paid: ${q}`, () => assert.deepEqual(names(q), ["Group Term Life: Ben Lim"]));
for (const q of ["What will Leo get if his father dies?", "How much is my husband's death cover?", "What do we get if my wife dies?", "How much death cover does my son have?", "And if he dies?", "If I or Ben die, what is paid?", "How much is the Lims' death cover?", "How much is Lim's death cover?", "If I die, and if Ben dies?", "My phone died, is it covered?", "What does the policy say about death?", "How do I claim after a death?",
  "How much do I pay for my life insurance?", "What is the premium of my life insurance?", "What is the surrender value of my life insurance?", "Can I nominate someone for my death benefit?"]) test(`nobody's for: ${q}`, () => assert.deepEqual(names(q), []));
for (const q of ["How much is my critical illness cover?", "Is anything paid if I get cancer?", "How much critical illness cover does Ben have?", "If Ben has a stroke, what is paid?"]) test(`critical illness: ${q}`, () => assert.deepEqual(names(q), ["Kestrel Living Care: Ben Lim"]));
for (const q of ["What is our disability cover?", "What do I get if I am permanently disabled?"]) test(`disability: ${q}`, () => assert.deepEqual(names(q), ["Harbour Life Shield: Ann Lim"]));
for (const q of ["My father had a stroke", "Where can I get a cancer screening?", "What is the premium of my critical illness cover?", "Compare my death cover and my critical illness cover", "Is cancer covered?", "What is my dental limit?", "Am I covered for travel today?"]) test(`no one kind of cover asked: ${q}`, () => assert.deepEqual(names(q), []));
const one = (name: string, benefit = "Sum insured", extra: Partial<ChatRow> = {}) => [row("A", "Ann Lim", name, benefit, extra)];
for (const name of ["Fire Insurance", "Maid Insurance", "Pet Care Plus", "Gadget Protect", "Bag Protector", "Payment Protector", "Term Deposit Guard", "Long Term Lease Guard", "Term Loan Cover", "Lifelong Learning Plan", "Home Protector", "Short Term Rental Guard", "Dental Plus", "Personal Liability", "Retirement Income Plan", "Family Term (not taken)"]) test(`not named for a death: ${name}`, () => assert.deepEqual(names("How much is my death cover?", [], [], "", BOTH, one(name)), []));
for (const name of ["Kestrel Lifetime Protector", "Whole Life 100", "Direct Term", "Harbour Endowment"]) test(`named for a death: ${name}`, () => assert.equal(names("How much is my death cover?", [], [], "", BOTH, one(name)).length, 1));
test("an accident cover is not named for a death from an illness", () => { const r = one("Group Personal Accident", "Death"); assert.deepEqual(names("If I die of cancer, how much would my family get?", [], [], "", BOTH, r), []); assert.equal(names("How much is my death cover?", [], [], "", BOTH, r).length, 1); });

// ---- A medical bill after an accident
const GUARD = ["Accident Guard: Ann Lim"], BARE = "Not shown to be covered: the A&E bill.";
for (const q of [["I fell. My A&E bill was $800"], ["My A&E bill was $800 after a fall. How much do I get back?"], ["Can I claim my A&E bill?", "It was an accident"],  ["Can I claim my A&E bill?", "Accident"], ["My clinic bill was $80", "I slipped and cut my hand yesterday"], ["Ann's A&E bill was $800 after a fall"], ["Can Ann claim the hospital bill?", "Ann broke her arm"]])
  test(`named: ${q.join(" <- ")}`, () => assert.deepEqual(names(q, [], [point("No cover in your documents pays this A&E bill.")], BARE), GUARD));
for (const q of [["My A&E bill was $800"], ["My Accident & Emergency bill was $300"], ["I paid the A&E bill by accident"], ["Can I claim my A&E bill if it was an accident?"], ["Was my A&E bill from an accident?"], ["My A&E bill was $300 and it was not an accident"],
  ["Can I claim my A&E bill?", "It was not an accident", "I fell"], ["Can I claim my A&E bill?", "Illness"], ["Can I claim my A&E bill?", "Food poisoning"], ["My A&E bill was $300", "Is food poisoning covered?", "I fell"], ["My A&E bill was $300", "I did not fall"], ["I had a fever and fell. My A&E bill was $300"], ["My dog fell. The clinic bill was $90"], ["I fell and broke a tooth. The clinic bill was $900"],
  ["My A&E bill was $300", "Ben fell yesterday"], ["My clinic bill was $90", "I broke my arm last year"], ["Ben's A&E bill was $300 after a fall"], ["His A&E bill was $300 after a fall"], ["My son fell. The A&E bill was $300"], ["My car repair bill was $800 after an accident"], ["I fell. Does it pay for A&E?"]])
  test(`left alone: ${q.join(" <- ")}`, () => assert.deepEqual(names(q, [], [], BARE), []));
for (const why of ["Your plan does not pay for A&E visits.", "This visit was for a cough.", "It pays only if you are admitted.", "This bill was already repaid by your employer.", "The accident plan is on hold.", "The accident plan runs from 1 March 2027.", "The bill is for gastroenteritis.", "No hospital plan pays it in full.", "It is not covered by your hospital plan.", "The first S$100 is not covered."])
  test(`an answer that gives a reason is left alone: ${why}`, () => { assert.deepEqual(names("I fell. My A&E bill was $800", [], [], `${BARE} ${why}`), []); assert.deepEqual(names("I fell. My A&E bill was $800", [], [point(why)], BARE), []); });
for (const extra of [{ benefit: "Medical reimbursement (not taken)" }, { source: { excerpt: "Medical reimbursement\tDeclined\tS$2,000" } }, { cover: "Pet Care" }, { section: "Overseas benefits" }]) test(`a cover that is not held, or for something else: ${JSON.stringify(extra)}`, () => assert.deepEqual(names("I fell. My A&E bill was $800", [], [], BARE, BOTH, one("Accident Guard", "Medical reimbursement", extra as never)), []));
test("whose bill, and what is asked", () => { assert.deepEqual(askedFor(["My A&E bill was $800 after a fall"], BOTH), { kind: "accident_bill", whose: null }); assert.deepEqual(askedFor(["Ben's death cover?"], BOTH), { kind: "death", whose: ["Ben Lim"] }); assert.equal(askedFor([], BOTH), null); });

test("covers are joined once each, after those the note already names", () => assert.deepEqual(withUnsaid([{ cover: "Trip", people: ["Ann"] }, { cover: "TERM", people: ["Ben"] }], [{ cover: "Term", people: ["Ann", "Ben"] }, { cover: "Life", people: ["Ben"] }]), [{ cover: "Trip", people: ["Ann"] }, { cover: "TERM", people: ["Ben", "Ann"] }, { cover: "Life", people: ["Ben"] }]));
test("a name the note shows never gives way to another", () => { const five = ["A", "B", "C", "D", "E"].map((cover) => ({ cover, people: ["Ann"] })); assert.deepEqual(withUnsaid(five, [{ cover: "F", people: ["Ann"] }]), five); assert.deepEqual(withUnsaid(five.slice(0, 4), [{ cover: "F", people: ["Ann"] }, { cover: "G", people: ["Ann"] }]).map((x) => x.cover), ["A", "B", "C", "D", "F"]); });
// Covers for something or someone else, or for another cause (Test engineer, PR 1578).
const asked = (q: string, name: string, benefit: string, extra: Partial<ChatRow> = {}) => names(q, [], [], /bill/.test(q) ? BARE : "", BOTH, one(name, benefit, extra)).length;
const MINE = "How much is my death cover?", FELL = "I fell. My A&E bill was $300.";
for (const [name, benefit] of [["Maid Insurance", "Death of helper"], ["Harbour Guard", "Death of helper"], ["Pet Care Plus", "Death of pet"], ["Motor Plus", "Death of passenger"], ["Family Plan", "Death of a parent"], ["Family Plan", "Death of spouse"], ["Travel Easy", "Accidental death"], ["Harbour Plan", "Death of a business partner"]]) test(`no cover of the asker's own death: ${name}, ${benefit}`, () => assert.equal(asked(MINE, name, benefit), 0));
for (const [name, benefit] of [["Harbour Life", "Death"], ["Harbour Life", "Death benefit"], ["Harbour Term", "Death or terminal illness"], ["Harbour Endowment", "Death benefit"]]) test(`the asker's own death: ${name}, ${benefit}`, () => assert.equal(asked(MINE, name, benefit), 1));
for (const excerpt of ["Death\tNo\tS$5,000", "Death | Nil", "Death\t-\tS$5,000"]) test(`a row that prints it is not held: ${JSON.stringify(excerpt)}`, () => assert.equal(asked(MINE, "Harbour Life", "Death", { source: { excerpt } } as never), 0));
test("a sum of nothing", () => assert.equal(asked(MINE, "Harbour Life", "Death", { figure: { kind: "printed", amount: 0, currency: "SGD" } } as never), 0));
for (const [q, name, benefit] of [["What do I get if I have a heart attack?", "Harbour Cancer Care", "Cancer"], ["What do I get if I have a stroke?", "Harbour Lady", "Female cancers"], ["What do I get if I get cancer?", "Harbour Heart", "Heart attack benefit"], ["What do I get if I get cancer?", "Junior Care", "Juvenile critical illness"], ["What do I get if I get cancer?", "Harbour Lady", "Female cancers"]]) test(`another illness: ${q} ${benefit}`, () => assert.equal(asked(q, name, benefit), 0));
for (const [q, name, benefit] of [["What do I get if I have a heart attack?", "Harbour Living Care", "Critical illness"], ["What do I get if I get cancer?", "Harbour Cancer Care", "Cancer"], ["How much is my critical illness cover?", "Harbour Living Care", "Critical illness"]]) test(`the illness asked: ${q} ${benefit}`, () => assert.equal(asked(q, name, benefit), 1));
for (const [name, benefit] of [["Cancer Care", "Medical expenses"], ["Cancer Care", "Cancer medical expenses"], ["Harbour Health", "Maternity medical expenses"], ["Maid Insurance", "Medical expenses of helper"], ["Home Guard", "Third party medical expenses"], ["Harbour Health", "Inpatient medical expenses"]]) test(`does not pay an A&E bill after a fall: ${name}, ${benefit}`, () => assert.equal(asked(FELL, name, benefit), 0));
for (const benefit of ["Medical expenses", "Medical reimbursement", "Medical expenses due to accident", "Accidental medical expenses per accident"]) test(`may pay an A&E bill after a fall: ${benefit}`, () => assert.equal(asked(FELL, "Accident Guard", benefit), 1));
// The plan's name, the section and the cells beside the sum must read as plain cover too: anything else and nothing is named.
for (const name of ["Harbour Plan", "Nanny Care", "Paw Protect", "Horse Care"]) test(`a plan whose name does not say it pays for a life: ${name}`, () => assert.equal(asked(MINE, name, "Death"), 0));
for (const section of ["Dependants", "Spouse", "Benefits for your helper"]) test(`a section for someone else: ${section}`, () => { assert.equal(asked(MINE, "Group Term Life", "Death", { section }), 0); assert.equal(asked(FELL, "Accident Guard", "Medical expenses", { section }), 0); });
for (const cell of ["Selected: No", "Opted: No", "N", "No cover", "\u2717", "Pending"]) test(`a cell that may say it is not held: ${cell}`, () => { assert.equal(asked(MINE, "Group Term Life", "Death", { source: { excerpt: `Death\t${cell}\tS$5,000` } } as never), 0); assert.equal(asked(MINE, "Harbour Lifetime", "Sum insured", { source: { excerpt: `Harbour Lifetime\t${cell}\tS$5,000` } } as never), 0); });
for (const excerpt of ["Death\tS$5,000", "Section 1 Life cover\nDeath\tYes\tS$5,000 per life", "Death\tS$5,000\t1 Jan 2020\tto age 99"]) test(`a plain row: ${JSON.stringify(excerpt)}`, () => assert.equal(asked(MINE, "Group Term Life", "Death", { section: "Section 1: Life benefits", source: { excerpt } } as never), 1));
for (const name of ["COVID Care", "Fever Guard", "Critical Illness Care", "Mum & Baby", "Harbour Inpatient Plan"]) test(`a plan that names no accident: ${name}`, () => assert.equal(asked(FELL, name, "Medical expenses"), 0));
test("a section for one illness", () => assert.equal(asked(FELL, "Accident Guard", "Medical expenses", { section: "Dengue benefit" }), 0));
const DISABLED = "What do I get if I am permanently disabled?";
for (const [name, benefit] of [["Harbour Life", "Disability of dependant"], ["Harbour Life", "Disability of employee"], ["Nanny Care", "Permanent disability"]]) test(`someone else's disability: ${name}, ${benefit}`, () => assert.equal(asked(DISABLED, name, benefit), 0));
test("the asker's own disability", () => assert.equal(asked(DISABLED, "Harbour Life", "Total and permanent disability"), 1));
for (const benefit of ["Carcinoma in situ", "Loss of limbs", "Kidney failure", "Major burns", "Critical illness of child"]) test(`not a heart attack: ${benefit}`, () => assert.equal(asked("What do I get if I have a heart attack?", "Critical Illness Plus", benefit), 0));
test("a list of illnesses that holds the one asked", () => { assert.equal(asked("What do I get if I have a heart attack?", "Harbour Living Care", "Critical illness (cancer, heart attack, stroke)"), 1); assert.equal(asked("What do I get if I have a heart attack?", "Harbour Cancer Care", "Critical illness"), 0); });
test("a death and disability benefit", () => assert.equal(asked(MINE, "Group Term Life", "Death / Total and Permanent Disability"), 1));
test("an empty last column says nothing", () => assert.equal(asked(MINE, "Group Term Life", "Death", { source: { excerpt: "Death\tS$100,000\t-" } } as never), 1));
test("a heart attack by its name", () => assert.equal(asked("What do I get if I have a heart attack?", "Critical Illness Plus", "Heart attack benefit"), 1));
for (const q of ["I cut my doctor bill", "I burnt my hospital bill"]) test(`no accident: ${q}`, () => assert.deepEqual(names(q, [], [], BARE), []));
test("an answer that speaks of the accident cover is left alone", () => assert.deepEqual(names(FELL, [], [], `${BARE} No accident cover pays this bill.`), []));
test("two people asked about: neither alone", () => { for (const q of ["What is Ann and Ben's death cover?", "What is Ann's and my death cover?"]) assert.deepEqual(names(q), []); });
test("a stranger's cover is nobody's here", () => assert.deepEqual(names("How much is Zoe's death cover?"), []));
for (const q of ["Ann and Ben fell. The A&E bill was $300", "Ann fell. My A&E bill was $300"]) test(`whose bill is unclear: ${q}`, () => assert.deepEqual(names(q, [], [], BARE), []));
test("the chat uses it, and it can only add to the note", () => {
  const hook = readFileSync("lib/simple-chat/hook.ts", "utf8"), rule = readFileSync("lib/simple-chat/covers-not-said.ts", "utf8");
  assert.match(hook, /coversNotSaid\(\[message, \.\.\.history\.filter\(\(t\) => t\.role === "user"\)\.map\(\(t\) => t\.text\)\.reverse\(\)\], rows!/);
  assert.match(hook, /if \(unsaid\.length\) fromRows\.report\.alsoIn = withUnsaid\(fromRows\.report\.alsoIn, unsaid\);/);
  assert.doesNotMatch(rule, /bottomLine\s*=[^=>]|\.text\s*=[^=]/);
});

for (const f of failures) console.error("FAIL", f);
console.log(`covers not said: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
