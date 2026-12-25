/** Scripted tests: a row that names another currency itself never takes the currency its page or table declares. Under
 * "(S$)", "Currency : SGD", "All amounts are in Singapore dollars" or a heading that says "amounts in S$", the rows
 * "Overseas limit (RM)	5,000", "Overseas limit	5,000 baht" and "Limit CAD	5,000" were shown as S$5,000 (Test engineer,
 * PR 1370 P2). The amount is left out, not converted; rows that name no other currency are shown as before, and so is a
 * row that names the declared currency itself. Made-up insurers, people and documents. No model, database or network.
 *   npm run -s simple:row-other-currency-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { LEFT_OUT_AMOUNT, readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
type Card = { text: string; amount?: { text: string } | null };
function ask(lines: string[], quote: string, amount: string, currency: string | null = null) {
  const doc = { policyId: "p", name: "p.pdf", insurer: "Made-up Insurer", productName: "Made-up Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Chidi Okonkwo", linkedPeople: ["Chidi Okonkwo"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: lines.join("\n") }] };
  const house = { accountId: "61616161-6161-4616-8616-616161616161", currency, members: [{ name: "Chidi Okonkwo", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here is what it prints.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "What the schedule prints.", person: "Chidi Okonkwo", document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, ["How much is the cover?"]);
  const statements = (answer.statements ?? []) as Card[];
  return { cards: statements.filter((s) => s.amount).map((s) => s.amount!.text), leftOut: statements.some((s) => s.text === LEFT_OUT_AMOUNT) };
}
const shown = (r: ReturnType<typeof ask>, text: string) => { assert.deepEqual(r.cards, [text], JSON.stringify(r)); assert.equal(r.leftOut, false); };
const hidden = (r: ReturnType<typeof ask>) => { assert.deepEqual(r.cards, [], JSON.stringify(r)); assert.equal(r.leftOut, true); };
const J = "Juniper Mutual Assurance";
const HEADS: [string, string[]][] = [
  ["a (S$) line", [J, "BENEFITS", "(S$)", "Benefit\tAmount"]],
  ["a currency field", [J, "Currency\t: SGD", "BENEFITS", "Benefit\tAmount"]],
  ["all amounts are in", [J, "All amounts are in Singapore dollars", "BENEFITS", "Benefit\tAmount"]],
  ["amounts in S$", [J, "SCHEDULE OF BENEFITS (amounts in S$)", "Benefit\tAmount"]],
];
const OTHER: [string, string][] = [
  ["Overseas limit (RM)\t5,000", "S$5,000"], ["Overseas limit\t5,000 RM", "S$5,000"], ["Overseas limit\t5,000 baht", "S$5,000"], ["Overseas limit\tRp 5,000,000", "S$5,000,000"],
  ["Overseas limit\tRMB 5,000", "S$5,000"], ["Limit baht\t5,000", "S$5,000"], ["Limit in Thai baht\t5,000", "S$5,000"], ["Limit CAD\t5,000", "S$5,000"], ["Limit yen\t500,000", "S$500,000"],
  ["Limit (local currency)\t5,000", "S$5,000"], ["Limit in foreign currency\t5,000", "S$5,000"], ["Limit (pounds)\t5,000", "S$5,000"], ["Limit in pounds\t5,000", "S$5,000"], ["Limit (sterling)\t5,000", "S$5,000"],
  ["Limit in New Zealand dollars\t5,000", "S$5,000"], ["Limit NT$\t5,000", "S$5,000"], ["Overseas limit\t5,000 dong", "S$5,000"], ["Overseas limit\t5,000 pounds", "S$5,000"], ["Overseas limit\t250,000.00 kyat", "S$250,000"], ["Limit Rs\t5,000", "S$5,000"], ["Limit in the currency of the country visited\t5,000", "S$5,000"],
];
const SAME: [string, string][] = [
  ["Death benefit\t100,000", "S$100,000"], ["Overseas medical expenses\t50,000", "S$50,000"], ["Loss of money (including foreign currency)\t1,000", "S$1,000"], ["Limit (S$)\t5,000", "S$5,000"],
  ["Limit in Singapore dollars\t5,000", "S$5,000"], ["Wong family benefit\t5,000", "S$5,000"], ["Emergency evacuation limit\t500,000", "S$500,000"],
];
for (const [name, head] of HEADS) {
  for (const [row, amount] of OTHER) test(`under ${name}, "${row.replace("\t", " | ")}" is left out`, () => hidden(ask([...head, "Accidental death\t80,000", row], row, amount)));
  for (const [row, amount] of SAME) test(`under ${name}, "${row.replace("\t", " | ")}" is shown`, () => shown(ask([...head, "Accidental death\t80,000", row], row, amount), amount));
  test(`under ${name}, a quote cut before the row's currency is still left out`, () => hidden(ask([...head, "Overseas limit\t5,000 RM"], "Overseas limit\t5,000", "S$5,000")));
  test(`under ${name}, the household's own currency is not given to it either`, () => hidden(ask([...head, "Overseas limit (RM)\t5,000.00"], "Overseas limit (RM)\t5,000.00", "S$5,000", "SGD")));
  test(`under ${name}, the other currency given as the amount is left out too`, () => hidden(ask([...head, "Overseas limit\t5,000 baht"], "Overseas limit\t5,000 baht", "THB 5,000")));
}
for (const [name, head] of HEADS) test(`under ${name}, "the currency of the policy" is the declared currency`, () => shown(ask([...head, "Benefit payable in the currency of the policy\t5,000"], "Benefit payable in the currency of the policy\t5,000", "S$5,000"), "S$5,000"));
test("under a (S$) line, a street called Pound in the cover's name is not a currency", () => shown(ask([...HEADS[0][1], "Pound Road clinic limit\t5,000"], "Pound Road clinic limit\t5,000", "S$5,000"), "S$5,000"));
test("under a (S$) line, another row's currency does not hide this row", () => shown(ask([...HEADS[0][1], "Overseas limit (RM)\t5,000", "Death benefit\t100,000"], "Death benefit\t100,000", "S$100,000"), "S$100,000"));
const RM = ["Tanjung Life Berhad", "TABLE OF COVER (Limits in Ringgit Malaysia)", "Benefit\tAmount"];
test("under a ringgit heading, a row that names ringgit is shown in ringgit", () => shown(ask([...RM, "Death benefit in ringgit\t100,000"], "Death benefit in ringgit\t100,000", "RM100,000"), "RM100,000"));
test("under a ringgit heading, a plain row is shown in ringgit", () => shown(ask([...RM, "Death benefit\t100,000"], "Death benefit\t100,000", "RM100,000"), "RM100,000"));
test("under a ringgit heading, a row in baht is left out", () => hidden(ask([...RM, "Death benefit\t100,000", "Limit baht\t5,000"], "Limit baht\t5,000", "RM5,000")));
test("under a ringgit currency field, a row with its own S$ code keeps its own currency", () => shown(ask(["Tanjung Life Berhad", "Currency\t: MYR", "BENEFITS", "Benefit\tAmount", "Death benefit\t100,000", "Limit SGD\t5,000"], "Limit SGD\t5,000", "RM5,000"), "S$5,000"));
test("under a ringgit currency field, a row in Singapore dollars by name is left out", () => hidden(ask(["Tanjung Life Berhad", "Currency\t: MYR", "BENEFITS", "Benefit\tAmount", "Death benefit\t100,000", "Limit in Singapore dollars\t5,000"], "Limit in Singapore dollars\t5,000", "RM5,000")));
test("with no currency declared, a row that names another currency is not given the household's", () => {
  const r = ask(["Juniper Mutual Assurance", "POLICY SCHEDULE", "Sum assured\t100,000.00", "Overseas limit (RM)\t5,000.00"], "Overseas limit (RM)\t5,000.00", "S$5,000", "SGD");
  assert.ok(!r.cards.some((c) => /S\$|RM/.test(c)), JSON.stringify(r));
});

// A code or a currency's name that is part of the cover's own name is not the row's currency (Test engineer, PR 1406).
const NAMES: [string, string][] = [["CAD benefit\t50,000", "S$50,000"], ["Coronary artery disease (CAD)\t50,000", "S$50,000"], ["Cancer, CAD and stroke benefit\t30,000", "S$30,000"], ["CHF benefit\t50,000", "S$50,000"],
  ["Congestive heart failure (CHF)\t50,000", "S$50,000"], ["ICU (CHF patients)\t7,000", "S$7,000"], ["AED (defibrillator) purchase\t2,000", "S$2,000"], ["INR monitoring\t1,500", "S$1,500"], ["PHP rider benefit\t10,000", "S$10,000"],
  ["RM rider\t10,000", "S$10,000"], ["Room (RM) and board\t3,500", "S$3,500"], ["Top dollar plan benefit\t1,000", "S$1,000"], ["Loss of sterling silverware\t5,000", "S$5,000"], ["Yen Ling Clinic panel limit\t1,000", "S$1,000"],
  ["Won Clinic panel benefit\t1,000", "S$1,000"], ["Franc family benefit\t5,000", "S$5,000"]];
const UNITS: [string, string][] = [["Limit CAD\t5,000", "S$5,000"], ["Limit (CAD)\t5,000", "S$5,000"], ["Limit in CAD\t5,000", "S$5,000"], ["Limit\tCAD\t5,000", "S$5,000"], ["Limit\t5,000 CAD", "S$5,000"], ["Limit\tCAD 5,000", "S$5,000"],
  ["Overseas treatment (RM)\t5,000", "S$5,000"], ["Benefit (in THB)\t5,000", "S$5,000"], ["Limit yen\t500,000", "S$500,000"], ["Limit (yen)\t500,000", "S$500,000"], ["Limit in francs\t5,000", "S$5,000"], ["Limit\t5,000 Swiss francs", "S$5,000"],
  ["Limit in sterling\t5,000", "S$5,000"], ["Limit\t5,000 won", "S$5,000"], ["Cover (CHF)\t50,000", "S$50,000"], ["Weekly income\t500 per week, RM", "S$500"], ["Limit\t5,000 per trip (CAD)", "S$5,000"], ["Limit 5,000 per trip, CAD", "S$5,000"], ["Limit in CAD per trip\t5,000", "S$5,000"], ["Benefit payable in yen each year\t500,000", "S$500,000"]];
for (const [name, head] of HEADS.slice(0, 2)) {
  for (const [row, amount] of NAMES) test(`under ${name}, a code or currency word in the cover's own name is not its currency: ${row.replace(/\t/g, " | ")}`, () => shown(ask([...head, row, "Accidental death\t80,000"], row, amount), amount));
  for (const [row, amount] of UNITS) test(`under ${name}, the same code or word as the row's unit is another currency: ${row.replace(/\t/g, " | ")}`, () => hidden(ask([...head, "Accidental death\t80,000", row], row, amount)));
}

// ---- a currency's name where a unit stands (25 Dec)
for (const [name, head] of HEADS) {
  for (const row of ["Limit in rand\t5,000", "Overseas limit (Vietnamese dong)\t5,000", "Limit in Danish kroner\t5,000", "Limit in Danish kroner (per year)\t5,000", "Overseas limit (Korean won)\t5,000", "Limit (naira)\t5,000", "Limit in Turkish lira\t5,000"])
    test(`${name}: another currency by name is left out: ${row.replace("\t", " | ")}`, () => hidden(ask([...head, row], row, "S$5,000")));
  for (const row of ["Cancer in colon\t5,000", "Benefit in Singapore dollars\t5,000", "Rand Street clinic limit\t5,000", "Award won in competition\t5,000", "Loss in transit (won prizes)\t5,000", "Limit (dong quai and herbs)\t5,000", "Benefit in cash\t5,000"])
    if (name !== "amounts in S$" || !/^(?:Rand|Loss|Limit)/.test(row)) test(`${name}: no other currency, shown: ${row.replace("\t", " | ")}`, () => shown(ask([...head, row], row, "S$5,000"), "S$5,000"));
}

for (const [name, head] of HEADS) for (const l of ["Limit (rand per year)", "Limit, rand", "Limit - kroner", "Limit in Czech koruna"]) test(`under ${name}, "${l}" is left out`, () => hidden(ask([...head, "Accidental death\t80,000", `${l}\t5,000`], `${l}\t5,000`, "S$5,000")));
// A person's or a clinic's name that is spelt like a currency hides nothing (review of PR 1462).
for (const row of ["Insured child (Tran Van Dong)\t5,000", "Family cover - Mr Dong\t5,000", "Dr Lim, Dr Rand\t5,000", "Named rider, Anna Rand\t5,000"]) test(`a name is not a currency: ${row.replace("\t", " | ")}`, () => shown(ask([...HEADS[0][1], "Accidental death\t80,000", row], row, "S$5,000"), "S$5,000"));
for (const [name, head] of HEADS) for (const l of ["Limit in Rand", "Limit (Rand)", "Limit, South African Rand", "Limit - Danish Kroner", "Limit, Korean won", "Limit in won", "Limit (won)", "Limit (WON)", "Limit in Won per year"]) test(`under ${name}, "${l}" is left out`, () => hidden(ask([...head, "Accidental death\t80,000", `${l}\t5,000`], `${l}\t5,000`, "S$5,000")));

// A column, a title, a mark or a note in another currency than the page's own ("Currency: SGD") counts for the rows under it.
const FIELD = [J, "Currency\t: SGD"], ROW = "Emergency care\t5,000", hides = (name: string, lines: string[], row = ROW) => test(`left out: ${name}`, () => hidden(ask([...FIELD, ...lines], row, "S$5,000")));
const keeps = (name: string, lines: string[], row = ROW) => test(`shown: ${name}`, () => shown(ask([...FIELD, ...lines], row, "S$5,000"), "S$5,000"));
for (const c of ["THB", "RM", "IDR", "INR", "CHF", "Baht", "Yen", "kr", "z\u0142", "Rs", "Rand"]) {
  hides(`a column headed Amount (${c})`, [`Benefit\tAmount (${c})`, "Room\t800", ROW]);
  hides(`a column headed Amount in ${c}`, [`Benefit\tAmount in ${c}`, ROW]);
  hides(`a table titled Overseas benefits (${c})`, [`Overseas benefits (${c})`, "Benefit\tAmount", "Room\t800", ROW]);
  hides(`a label marked for ${c}`, ["Benefit\tAmount", "Emergency care*\t5,000", `* in ${c}`], "Emergency care*\t5,000");
}
for (const c of ["R", "Rs", "kr", "Rand"]) hides(`${c} before the figure`, ["Benefit\tAmount", `Emergency care\t${c} 5,000`], `Emergency care\t${c} 5,000`);
hides("a section between the heading and the row", ["Benefit\tAmount", "Room\t800", "Section B - Malaysia (RM)", ROW]);
hides("a subheading in the other currency's column", ["Benefit\tAmount (RM)", "Outpatient", "Clinic visit\t80", "Emergency", ROW]);
hides("a sentence about all the figures", ["Benefit\tAmount", ROW, "All amounts are in Thai Baht (THB)."]);
hides("a sentence about this kind of figure", ["Overseas cover", "Benefit\tAmount", ROW, "Note: all overseas benefits are in THB."]);
hides("the figure under the other column", ["Benefit\tLimit (S$)\tLimit (RM)", "Emergency care\t1,600\t5,000"], "Emergency care\t1,600\t5,000");
keeps("a later section in the other currency", ["Benefit\tAmount", ROW, "Overseas benefits (RM)", "Benefit\tAmount", "Room\t800"]);
keeps("an earlier section in the other currency, then one in S$", ["Overseas benefits (RM)", "Benefit\tAmount", "Room\t800", "Local benefits (S$)", "Benefit\tAmount", ROW]);
keeps("a neighbour's own currency", ["Benefit\tAmount", "Overseas room\t800 baht", ROW]);
keeps("a sentence about another kind of figure", ["Benefit\tAmount", ROW, "All overseas benefits are in THB."]);
keeps("a sentence about paying", ["Premiums may be paid in Thai Baht.", "Benefit\tAmount", ROW]);
for (const who of ["MR WON", "Mr Rand", "Baht"]) keeps(`a column for a person: ${who}`, [`Benefit\tLimit for ${who}`, ROW]);
keeps("another row's mark", ["Benefit\tAmount", ROW, "Room*\t800", "* in THB"]);
keeps("a mark that names no currency", ["Benefit\tAmount", "Emergency care*\t5,000", "* once a year", "** in THB"], "Emergency care*\t5,000");
keeps("a column that names both, S$ first in its own cell", ["Benefit\tAmount (S$)", ROW]);

keeps("a sentence about where cover is paid", ["Benefit\tAmount", ROW, "Benefits are payable in Thailand, where baht is used."]);
keeps("a sentence about a country, with its code", ["Benefit\tAmount", ROW, "Cover for expenses in Thailand (THB) is optional."]);
keeps("a sentence about claims made abroad", ["Benefit\tAmount", ROW, "All claims made in Thai baht are converted to Singapore dollars."]);
hides("a row of units above the heading", ["\tTHB", "Benefit\tAmount", ROW]);
hides("a row of units under the heading", ["Benefit\tLimit\tPeriod", "\tTHB\t", "Emergency care\t5,000\tper year"], "Emergency care\t5,000\tper year");
hides("a sentence about this section", ["Section B - Thailand", "All figures in this section are in baht.", "Benefit\tAmount", ROW]);
hides("figures quoted in it", ["Benefit\tAmount", ROW, "Figures are quoted in Thai Baht"]);
hides("a numbered note", ["Benefit\tAmount", "Emergency care 1\t5,000", "1 in THB"], "Emergency care 1\t5,000");
hides("a lettered note", ["Benefit\tAmount", "Emergency care [a]\t5,000", "[a] in THB"], "Emergency care [a]\t5,000");
keeps("another number's note", ["Benefit\tAmount", "Emergency care 1\t5,000", "12 in THB"], "Emergency care 1\t5,000");

// The currency on a line of its own, over the plans' names, or marked on the figure.
for (const c of ["THB", "RM"]) {
  hides(`a section's own currency field (${c})`, ["Section B: Overseas", `Currency: ${c}`, "Benefit\tAmount", ROW]);
  hides(`a section's own currency field in two cells (${c})`, ["Section B: Overseas", `Currency\t${c}`, "Benefit\tAmount", ROW]);
  const two = "Emergency care\t5,000\t9,000";
  hides(`${c} under each plan's name`, ["Benefit\tPlan A\tPlan B", `\t${c}\t${c}`, two], two);
  hides(`(${c}) over each plan's name`, [`Benefits\t(${c})\t(${c})`, "\tPlan A\tPlan B", two], two);
  hides(`a figure marked for ${c}`, ["Benefit\tAmount", "Emergency care\t5,000*", `* ${c}`], "Emergency care\t5,000*");
  hides(`a numbered note for ${c}`, ["Benefit\tAmount", "Emergency care (1)\t5,000", `(1) in ${c}`], "Emergency care (1)\t5,000");
}
keeps("each plan's column in S$", ["Benefit\tPlan A\tPlan B", "\tS$\tS$", "Emergency care\t5,000\t9,000"], "Emergency care\t5,000\t9,000");
keeps("another numbered note", ["Benefit\tAmount", "Emergency care (1)\t5,000", "(1) once a year", "(2) in THB"], "Emergency care (1)\t5,000");

// A footnote belongs to the table above it, a name is not a currency, and the nearest heading wins (Test engineer, PR 1495).
keeps("another table's footnote just above", ["Benefit\tAmount", "Overseas room*\t800", "* in yen", "Home benefits", "Benefit\tAmount", ROW]);
for (const name of ["Plan: Rupee Shield", "Insurer: Baht Assurance Pte Ltd", "Peso Plus", "Pound Road"]) keeps(`a table titled ${name}`, [name, "Benefit\tAmount", ROW]);
keeps("its own column in S$, whatever a note says of the rest", ["Benefit\tAmount (S$)", ROW, "All amounts are in baht."]);
keeps("its own section in S$, whatever a note says of the rest", ["Overseas benefits", "Benefit\tAmount", "Room\t800", "All amounts are in baht.", "Home benefits (S$)", "Benefit\tAmount", ROW]);
keeps("a tier is not a note's number", ["Benefit\tAmount", "Tier 1\t5,000", "1. Overseas claims are paid in RM."], "Tier 1\t5,000");
keeps("a note about bills", ["Benefit\tAmount", "Emergency care[a]\t5,000", "[a] Bills in baht are converted at the bank rate."], "Emergency care[a]\t5,000");
hides("a title that ends in the code", ["Thailand cover - THB", "Benefit\tAmount", ROW]);

test("left out: a note under the table, whatever the page's own field says over it", () => hidden(ask([J, "Currency: SGD", "Benefit\tAmount", ROW, "Amounts above are shown in RM."], ROW, "S$5,000")));
test("shown: a field in S$ after a note about the table before", () => shown(ask([J, "Benefit\tAmount", "Room\t800", "All amounts are in baht.", "Currency: SGD", "Benefit\tAmount", ROW], ROW, "S$5,000"), "S$5,000"));

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`row-other-currency: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
