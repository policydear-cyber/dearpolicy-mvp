/** A person's printed premiums the answer shows no card for, beside the ones it shows, are named in one note (live 17 Dec,
 * recheck-17dec-1047: two Prudential premiums silently missing from a premium answer). Scripted test, no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ChatRow } from "@/lib/benefit-table/chat";
import { ASKS_PREMIUMS, askPremiums, premiumsNotShown, premiumsNotShownNote } from "@/lib/simple-chat/premiums-not-shown";
import { NOT_STARTED } from "@/lib/simple-chat/current-premium";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } }

const printed = { kind: "printed", amount: 100, currency: "SGD" };
const row = (id: string, personId: string, person: string, product: string, extra: Partial<ChatRow> = {}) =>
  ({ id, personId, person, product, cover: product, benefit: "Premium", premium: true, figure: printed, ...extra }) as unknown as ChatRow;
const rows = [
  row("R1", "p1", "Ann Lim (you)", "Harbour Secure", { benefit: "Premium, Monthly" }),
  row("R2", "p1", "Ann Lim (you)", "Orion Saver 20 (PW9)"),
  row("R3", "p1", "Ann Lim (you)", "Orion Saver 20 (PW9)", { benefit: "First year premium" }),
  row("R4", "p1", "Ann Lim (you)", "Kestrel Flexi"),
  row("R5", "p2", "Ben Lim", "Kestrel Flexi"),
  row("R6", "p1", "Ann Lim (you)", "Old Term", { notInForce: "Lapsed" }),
  row("R7", "p1", "Ann Lim (you)", "Short Trip", { coverEnded: "04/10/2026" }),
  row("R8", "p1", "Ann Lim (you)", "Harbour Next", { benefit: `Premium, Monthly from 01/01/2027 (${NOT_STARTED})` }),
  { ...row("R9", "p1", "Ann Lim (you)", "Benefit Only"), premium: undefined } as unknown as ChatRow,
  row("R10", "p1", "Ann Lim (you)", "Unread Plan", { figure: { kind: "not_read" } } as never),
];

test("plans of a carded person with a printed premium and no card are named; numbers never shown", () => {
  const out = premiumsNotShown(rows, ["R1"]);
  assert.deepEqual(out, [{ plan: "Orion Saver (PW9)", person: "Ann Lim" }, { plan: "Kestrel Flexi", person: "Ann Lim" }]);
  const note = premiumsNotShownNote(out)!;
  assert.equal(note, "Premiums also printed in your documents, not shown in this answer: Orion Saver (PW9) and Kestrel Flexi (Ann Lim). Ask about each by name to see the amount.");
  assert.doesNotMatch(note, /(?<![A-Z])\d/);
});
test("a plan with any carded premium row, a lapsed or ended cover, a next premium, a non-premium row or an unread figure is not named", () => {
  assert.deepEqual(premiumsNotShown(rows, ["R1", "R3", "R4"]), []);
});
test("a person with no premium card is not named (the answer is not about them)", () => {
  assert.deepEqual(premiumsNotShown(rows, ["R1", "R2", "R4"]).map((x) => x.person), []);
  assert.deepEqual(premiumsNotShown(rows, ["R5"]), []);
});
test("two people: one sentence part each", () => {
  const out = premiumsNotShown([...rows, row("R11", "p2", "Ben Lim", "Ben Shield")], ["R1", "R2", "R4", "R5"]);
  assert.equal(premiumsNotShownNote(out), "Premiums also printed in your documents, not shown in this answer: Ben Shield (Ben Lim). Ask about it by name to see the amount.");
  const two = premiumsNotShown([...rows, row("R11", "p2", "Ben Lim", "Ben Shield")], ["R1", "R5"]);
  assert.match(premiumsNotShownNote(two)!, /Orion Saver \(PW9\) and Kestrel Flexi \(Ann Lim\); Ben Shield \(Ben Lim\)\./);
});
test("no cards at all: nothing", () => { assert.deepEqual(premiumsNotShown(rows, []), []); assert.equal(premiumsNotShownNote([]), null); });
test("live 17 Dec, recheck-17dec-1052: no broken bracket, no plan sharing a word with a card, none the answer already names", () => {
  const live = [
    row("A1", "p1", "Cara Ong", "READYBUILDER 10", { benefit: "PREMIUM, MONTHLY" }),
    row("A2", "p1", "Cara Ong", "ReadyBuilder Regular Premium"),
    row("A3", "p1", "Cara Ong", "PruFlexiCash Protection Plus (7th Series) (EJ7)"),
    row("A4", "p1", "Cara Ong", "PruLink Enhanced Protector (PW9)"),
    row("A5", "p1", "Cara Ong", "Kestrel Saver (2nd edition, 10-pay)"),
  ];
  assert.deepEqual(premiumsNotShown(live, ["A1"]).map((x) => x.plan), ["PruFlexiCash Protection Plus (EJ7)", "PruLink Enhanced Protector (PW9)", "Kestrel Saver"]);
  // Named by a word of its own in the answer's words: not again; a generic word ("Protection", "Plus") names nothing.
  const said = "Cara's PruLink Enhanced Protector prints premiums without saying how often. Every plan has protection plus a premium.";
  assert.deepEqual(premiumsNotShown(live, ["A1"], said).map((x) => x.plan), ["PruFlexiCash Protection Plus (EJ7)", "Kestrel Saver"]);
});
test("one shared word never hides a plan: brand words, and answer words said of other things (TE2 #1055)", () => {
  const person = (id: string, product: string) => row(id, "p1", "Cara Ong", product);
  const brands = [person("B1", "Singlife Shield Plan"), person("B2", "Singlife Flexi Life"), person("B3", "GREAT Eastern Supreme Health"), person("B4", "GREAT Critical Cover"),
    person("B5", "HSBC Life Shield"), person("B6", "HSBC Life Wealth Voyage")];
  assert.deepEqual(premiumsNotShown(brands, ["B1", "B3", "B5"]).map((x) => x.plan), ["Singlife Flexi Life", "GREAT Critical Cover", "HSBC Life Wealth Voyage"]);
  const plans = [person("C0", "Harbour Secure"), person("C1", "Monthly Critical Illness Cover"), person("C2", "Annual Travel"), person("C3", "Hospital Cash Plus"),
    person("C4", "Flexi Saver"), person("C5", "Kestrel Income Builder"), person("C6", "Accident Guard")];
  const said = "You pay S$100 monthly. The annual premium is below. Cash is paid for each day in hospital. A flexible saver plan gives monthly income after an accident.";
  assert.deepEqual(premiumsNotShown(plans, ["C0"], said).map((x) => x.plan), ["Monthly Critical Illness Cover", "Annual Travel", "Hospital Cash Plus", "Flexi Saver", "Kestrel Income Builder", "Accident Guard"]);
  // A rider of a carded plan with its own printed premium is its own plan: "rider" is a word of its own (TE2 #1055 LOW).
  assert.deepEqual(premiumsNotShown([person("D1", "Harbour Secure 2"), person("D2", "Harbour Secure Rider")], ["D1"]).map((x) => x.plan), ["Harbour Secure Rider"]);
  // Another code or number, or one more word of its own, is another plan (Critic #1055).
  for (const [carded, other] of [["PruLink PW9", "PruLink PW7"], ["Orion Saver 20 (PW9)", "Orion Saver 10 (PW7)"], ["Hospital Cash Plus", "Hospital Cash"], ["AIA Pro Lifetime Protector", "AIA Pro Lifetime Protector Plus"]]) {
    assert.deepEqual(premiumsNotShown([person("E1", carded), person("E2", other)], ["E1"]).length, 1, `${carded} / ${other}`);
  }
  // The plan's own words side by side in the answer name it.
  assert.deepEqual(premiumsNotShown(plans, ["C0"], "Your Hospital Cash Plus premium is printed without a frequency.").map((x) => x.plan).includes("Hospital Cash Plus"), false);
});
test("the people asked about count even with no card of theirs; one plan's row for two people carded for one is on screen (TE2 #1052)", () => {
  const two = [row("F1", "p1", "Ann Lim (you)", "Harbour Secure"), row("F2", "p2", "Ben Lim", "Ben Shield"), row("F3", "p3", "Cal Lim", "Cal Saver")];
  assert.deepEqual(premiumsNotShown(two, ["F1"]), []);
  assert.deepEqual(premiumsNotShown(two, ["F1"], "", ["Ann Lim", "Ben Lim"]), [{ plan: "Ben Shield", person: "Ben Lim" }]);
  // No premium card at all: not a premium answer, nobody named.
  assert.deepEqual(premiumsNotShown(two, [], "", ["Ann Lim", "Ben Lim"]), []);
  const shared = [{ ...row("G1", "p1", "Ann Lim", "Family Shield"), source: { documentId: "d1" } }, { ...row("G2", "p2", "Ben Lim", "Family Shield"), source: { documentId: "d1" } },
    { ...row("G3", "p2", "Ben Lim", "Family Shield"), source: { documentId: "d2" } }] as unknown as ChatRow[];
  assert.deepEqual(premiumsNotShown(shared.slice(0, 2), ["G1"], "", ["Ben Lim"]), []);
  // Each person's own premium under one plan name, with another figure, is not on screen (Critic #1061).
  const family = [{ ...row("H1", "p1", "Ann Lim", "Harbour Family Shield"), source: { documentId: "d1" }, figure: { kind: "printed", amount: 100, currency: "SGD" } },
    { ...row("H2", "p2", "Ben Lim", "Harbour Family Shield"), source: { documentId: "d1" }, figure: { kind: "printed", amount: 80, currency: "SGD" } }] as unknown as ChatRow[];
  assert.deepEqual(premiumsNotShown(family, ["H1"], "", ["Ann Lim", "Ben Lim"]).map((x) => x.person), ["Ben Lim"]);
  // The same plan name on another document is another premium.
  assert.deepEqual(premiumsNotShown([shared[0], shared[2]], ["G1"], "", ["Ben Lim"]).map((x) => x.person), ["Ben Lim"]);
  assert.ok(ASKS_PREMIUMS.test("What do we pay in premiums each month?") && !ASKS_PREMIUMS.test("Is Ben covered for cancer?"));
  // The household paying counts; a payout or a treatment's cost never does (TE2 #1061).
  for (const q of ["How much do we pay?", "What are we paying each year?", "Have I paid this year?", "How much do I spend on insurance?",
    "What do our policies cost?", "How much does my health insurance cost?", "What does it cost us each month?", "Total contributions for Ben?"])
    assert.ok(ASKS_PREMIUMS.test(q), q);
  for (const q of ["How much does it pay if I'm hospitalised?", "What does the policy pay for a broken arm?", "How much will I be paid for 3 days in hospital?",
    "Has my claim been paid?", "What would surgery cost me?", "Will they pay for physiotherapy?", "Does the plan cover the cost of an MRI?"])
    assert.ok(!ASKS_PREMIUMS.test(q), q);
  // A household member, a relative or a pronoun as the payer counts; an insurer, a policy or a payout never does (TE2 LOW on #1061).
  const members = ["Ben Tan", "Mei Ling", "Ethan Lee"];
  for (const q of ["What does Ben pay?", "How much does Mei pay a month?", "How much does my wife pay for insurance?", "Is she paying too much?", "How much does Mei Ling pay per year?", "What does Ben Tan pay?", "How much does Ben pay for his health insurance?", "What does Ethan pay in total?"])
    assert.ok(askPremiums(q, members), q);
  for (const q of ["Does Prudential pay for surgery?", "What does my policy pay for a broken arm?", "How much does it pay?", "Does Ben pay out if I die?", "Is Ben covered?", "Does the insurer pay?",
    // A claim's own cost is not a premium question (Critic and TE2 on #1197).
    "Does my rider pay for dental?", "Does my Shield pay for a private ward?", "Does my deductible pay anything?", "Does my mother-in-law pay for dental?",
    "Did Ben pay the excess at the hospital?", "Does he pay the bill first and claim later?", "Is Ethan paying the A&E fee?", "Does my husband pay tax on payouts?",
    "Does she pay anything for a hospital stay?", "What does my husband pay at the clinic?", "How much does Ethan pay for a ward upgrade if hospitalised?",
    "Does Ben pay the deductible?", "Is my wife paying the co-payment?"])
    assert.ok(!askPremiums(q, members), q);
  assert.match(readFileSync("lib/simple-chat/hook.ts", "utf8"), /!askPremiums\(message, household\.members\.map\(\(m\) => m\.name\)\) \? null : subjects\.people \?\? \(context\.conversation\.family_member_id/);
});
test("the chat wires it after the row notes, only for cards still shown, never for a one-plan question", () => {
  const hook = readFileSync("lib/simple-chat/hook.ts", "utf8");
  assert.match(hook, /\.map\(\(\[id\]\) => id\), \[answer\.summary, answer\.bottomLine \?\? "", \.\.\.answer\.statements!\.filter\(\(st\) => st\.id !== PREMIUMS_NOT_SHOWN_ID\)\.map\(\(st\) => st\.text\), \.\.\.\(answer\.nextSteps \?\? \[\]\)\]\.join\(" "\),/);
  assert.match(hook, /premiumAboutOnePlan\(message\) \|\| namesOneProduct\(message, household\) \? null : premiumsNotShownNote\(premiumsNotShown\(rows!, Object\.entries\(fromRows\.report\.cards \?\? \{\}\)\.filter\(\(\[, c\]\) => answer\.statements!\.some\(\(st\) => st\.amount && st\.text === c\.text\)\)/);
});
console.log(`premiums not shown: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
