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
function ask(lines: string[], quote: string, amount: string, currency: string | null = null, other: string[] = []) {
  const doc = { policyId: "p", name: "p.pdf", insurer: "Made-up Insurer", productName: "Made-up Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Chidi Okonkwo", linkedPeople: ["Chidi Okonkwo"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: lines.join("\n") }, ...(other.length ? [{ page: 2, text: other.join("\n") }] : [])] };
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

// The currency printed in the figure's own column heading, on a page that says it nowhere else.
const column = (heading: string, row: string, amount: string, rest: string[] = [], before: string[] = []) => ask([J, "SCHEDULE", ...before, heading, "Funeral expenses" + "\t800".repeat(row.split("\t").length - 1), ...rest, row], row, amount, "SGD");
for (const h of ["Sum insured (S$)", "Limit S$", "Sum Insured (SGD)", "S$", "SGD", "Limit per year (S$)", "Sum insured (S$) per person", "Benefit amount in S$", "Plan A (S$)", "Gold (S$)", "Sum Insured (S$)*", "S$ Amount", "Limits (Singapore dollars)", "Sum insured [S$]"])
  for (const [row, amount] of [["Emergency care\t5,000", "S$5,000"], ["Weekly income\t300", "S$300"]] as const) test(`a column headed ${h}: ${row.replace("\t", " | ")}`, () => shown(column(`Benefit\t${h}`, row, amount), amount));
for (const [h, amount] of [["RM", "RM5,000"], ["MYR", "RM5,000"], ["US$", "US$5,000"], ["HK$", "HK$5,000"], ["EUR", "\u20ac5,000"], ["THB", "THB 5,000"]] as const) {
  test(`a column headed (${h}) is in ${h}`, () => shown(column(`Benefit\tLimit (${h})`, ROW, amount), amount));
  test(`a column headed (${h}) is never S$`, () => hidden(column(`Benefit\tLimit (${h})`, ROW, "S$5,000")));
  test(`a column headed (${h}) is in ${h}, also on a page in S$`, () => shown(ask([...FIELD, `Benefit\tLimit (${h})`, ROW], ROW, amount), amount));
}
const TWO = "Emergency care\t5,000\t3,700";
test("two currencies, each in its column: S$", () => shown(column("Benefit\tSGD\tUSD", TWO, "S$5,000"), "S$5,000"));
test("two currencies, each in its column: US$", () => shown(column("Benefit\tSGD\tUSD", TWO, "US$3,700"), "US$3,700"));
test("two currencies, one taken for the other", () => hidden(column("Benefit\tSGD\tUSD", TWO, "S$3,700")));
test("the same figure under two currencies names neither", () => hidden(column("Benefit\tSGD\tUSD", "Emergency care\t5,000\t5,000", "S$5,000")));
test("the same figure under two plans in S$", () => shown(column("Benefit\tPlan A (S$)\tPlan B (S$)", "Emergency care\t5,000\t5,000", "S$5,000"), "S$5,000"));
test("a limit beside a count", () => shown(column("Benefit\tLimit (S$)\tVisits", "Physiotherapy\t500\t12", "S$500"), "S$500"));
test("the count beside the limit", () => hidden(column("Benefit\tLimit (S$)\tVisits", "Physiotherapy\t500\t12", "S$12")));
test("a unit row under the heading, in S$", () => shown(ask([J, "Benefit\tLimit", "\tS$", "Room\t800", ROW], ROW, "S$5,000"), "S$5,000"));
test("a subheading of cover inside the table", () => shown(column("Benefit\tLimit (S$)", ROW, "S$5,000", ["Section B - Medical expenses"]), "S$5,000"));
test("a row in words inside the table", () => shown(column("Benefit\tLimit (S$)", ROW, "S$5,000", ["Ward charges\tAs charged"]), "S$5,000"));
for (const h of ["Units (S$)", "Rate per 1,000 (S$)", "Amount per unit (S$)", "Limit (S$'000)", "Limit (S$ or US$)", "Days (S$)"]) test(`a column headed ${h} gives no S$ sum`, () => hidden(column(`Benefit\t${h}`, "Emergency care\t90", "S$90")));
for (const row of ["Number of visits\t12", "Waiting period (days)\t30", "Persons insured\t3", "Expiry age\t99", "Year of issue\t2019", "Plan\t2", "Postal code\t520123", "Occupation class\t2", "Co-payment (%)\t10", "Policy number\t70012345"])
  test(`under a S$ column, not a sum: ${row.replace("\t", " | ")}`, () => hidden(column("Benefit\tLimit (S$)", row, `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`)));
for (const rest of [["Age band\tLoading"], ["FUND HOLDINGS"], ["Policy details"], ["Waiting periods in days"], ["Benefit\tDays"]]) test(`the heading does not reach past "${rest[0].replace("\t", " | ")}"`, () => hidden(column("Benefit\tLimit (S$)", "Reference\t4,000.00", "S$4,000", rest)));
for (const note of ["All figures are in units of S$1,000.", "Figures in thousands", "Sums insured are expressed as a multiple of monthly salary."]) test(`a note changes the figures: ${note}`, () => hidden(ask([J, "Benefit\tLimit (S$)", ROW, note], ROW, "S$5,000")));
test("a mark in another currency under a S$ column", () => hidden(ask([J, "Benefit\tLimit (S$)", "Emergency care*\t5,000", "* in RM"], "Emergency care*\t5,000", "S$5,000")));
test("the same number with a unit elsewhere", () => hidden(ask([J, "Benefit\tLimit (S$)", "Excess\t14", "The excess is the first 14 days."], "Excess\t14", "S$14")));

// A subheading in another currency, a figure that counts or describes, and a sentence over a table of counts (Critic, PR 1506).
for (const sub of ["Section B - Malaysia (RM)", "Section B: Overseas benefits in RM", "Section B - Thailand THB", "Part 2 Overseas (US$)", "Section B - Thai Baht"]) test(`under a S$ column, a section "${sub}" is not S$`, () => hidden(column("Benefit\tLimit (S$)", ROW, "S$5,000", [sub])));
for (const note of ["All overseas benefits are in RM.", "The limits for surgery are in RM."]) test(`under a S$ column, "${note}" under the table`, () => hidden(ask([J, "Benefit\tLimit (S$)", ROW, note], ROW, "S$5,000")));
test("under a S$ column, a section in S$", () => shown(column("Benefit\tLimit (S$)", ROW, "S$5,000", ["Section B - Singapore (S$)"]), "S$5,000"));
for (const row of ["Children\t3", "Dependants\t2", "Insured persons\t2", "Members\t1,200", "Vehicles\t2", "Beds\t4", "Room type\t2", "Territory\t3", "Seating capacity\t7", "Engine capacity\t1,600", "Mileage\t15,000", "Issue date\t2019", "Date of birth\t1980", "Reimbursement\t80", "Share of bill\t80", "Percentage payable\t100", "Loading\t25", "Instalments\t12", "Height\t170", "Helmets\t2"])
  test(`under a S$ column, counts or describes: ${row.replace("\t", " | ")}`, () => hidden(column("Benefit\tLimit (S$)", row, `S$${row.split("\t")[1]}`)));
for (const [row, amount] of [["Children\t5,000", "S$5,000"], ["Passengers\t100,000", "S$100,000"], ["Medical reimbursement\t5,000", "S$5,000"], ["Sum insured\t2000", "S$2,000"], ["Ambulance\t100", "S$100"], ["Consultation\t50", "S$50"], ["Consultation fee\t15", "S$15"]] as const) test(`under a S$ column, still a sum: ${row.replace("\t", " | ")}`, () => shown(column("Benefit\tLimit (S$)", row, amount), amount));
for (const [head, row, amount] of [["Members\tCount", "Staff\t1,200", "S$1,200"], ["Fund\tUnits held", "Equity fund\t1,234.50", "S$1,234.50"]] as const) test(`"All amounts are in S$." is not about ${head.replace("\t", " | ")}`, () => hidden(ask([J, "Benefit\tSum insured", "Funeral expenses\t8,000", "All amounts are in S$.", head, row], row, amount)));

// Only a label that names a sum is one, whatever its column's heading prints; the rest say nothing (Test engineer, PR 1506).
const NO_SUMS = ["Cover ceases at\t70", "Salary multiple\t36", "Sum insured (x monthly salary)\t24", "Time excess\t30", "NCD\t25", "Loading\t150", "Pro-ration\t85", "Family members\t25", "Occupants\t25", "Quantity\t25", "Telephone\t62221234", "Policy\t7,001", "Account\t120,345", "NRIC last digits\t1,234",
  "Engine capacity (cc)\t1,600", "Odometer\t45,000", "Units insured\t1,200", "Benefit band\t25", "Benefit option\t25", "Score\t720", "Sum insured\t2024", "Distance (km)\t500", "Benefit months\t24", "Operations\t25", "Accidents\t25", "Ward\t45", "Whole life\t99", "Length of cover\t365", "Notice of loss\t30", "Level of cover\t85", "Degree of disability\t75", "Reference to cover\t1,234", "Agent code\t4,512"];
const NAMED_SUMS: [string, string][] = [["Loss of sight in one eye\t50,000", "S$50,000"], ["Death due to accident\t200,000", "S$200,000"], ["Room and board per day\t350", "S$350"], ["X-ray\t45", "S$45"], ["Personal items\t1,000", "S$1,000"], ["Level term\t250,000", "S$250,000"], ["Monthly instalment\t120", "S$120"], ["(a) Travel delay\t100", "S$100"],
  ["Medical expenses - overseas\t5,000", "S$5,000"], ["Damage to contents\t20,000", "S$20,000"], ["Total\t55,000", "S$55,000"]];
for (const head of ["Benefit\tAmount (S$)", "Item\tSum insured (S$)", "Benefit\tSGD", "Currency: SGD\nBenefit\tAmount (S$)"]) {
  const at = head.replace(/[\t\n]/g, " | ");
  // Beside "Currency: SGD" a figure with a comma is the page's own, as before.
  for (const row of NO_SUMS.filter((r) => !head.startsWith("Currency") || !r.includes(","))) test(`under "${at}", no sum: ${row.replace("\t", " | ")}`, () => hidden(ask([J, ...head.split("\n"), "Accidental death\t100,000", row], row, `S$${Number(row.split("\t")[1].replace(/,/g, "")).toLocaleString("en-US")}`)));
  for (const [row, amount] of NAMED_SUMS) test(`under "${at}", a sum: ${row.replace("\t", " | ")}`, () => shown(ask([J, ...head.split("\n"), "Accidental death\t100,000", row], row, amount), amount));
}
for (const row of ["Mileage\t12,000", "Policy\t7,001", "Employees\t1,250", "Adults\t2,400"]) test(`under a title in S$, no sum: ${row.replace("\t", " | ")}`, () => hidden(ask([J, "Schedule of benefits (S$)", "Benefit\tAmount", "Accidental death\t100,000", row], row, `S$${row.split("\t")[1]}`)));
test("a row that does not line up with two currency columns", () => { for (const claim of ["S$5,000", "US$5,000"]) hidden(ask([J, "Benefit\tSGD\tUSD", "Death\t8,000\t6,000", "Medical\tInpatient\t5,000"], "Medical\tInpatient\t5,000", claim)); });
for (const line of ["FUND HOLDINGS", "Policy details", "Insured persons"]) test(`under a S$ column, past "${line}"`, () => hidden(column("Benefit\tLimit (S$)", ROW, "S$5,000", [line])));
test("\"Currency : SGD\" is no column's heading", () => hidden(ask([J, "Currency\t: SGD", "Surgery\t500"], "Surgery\t500", "S$500")));
test("two sentences in two currencies", () => hidden(ask([J, "All amounts are in S$.", "All limits are in RM.", "Benefit\tSum insured", ROW], ROW, "S$5,000")));
test("a title of something else in S$", () => hidden(ask([J, "Fund holdings (S$)", "Benefit\tSum insured", ROW], ROW, "S$5,000")));
for (const note of ["All figures are in S$ thousands unless stated", "Amounts are in thousands of Singapore dollars, unless stated otherwise."]) test(`a column under "${note}"`, () => hidden(ask([J, note, "Benefit\tLimit (S$)", ROW], ROW, "S$5,000")));
test("a title over a table in thousands", () => hidden(ask([J, "Schedule of benefits (S$)", "Benefit\tSum insured", ROW, "Figures in thousands"], ROW, "S$5,000")));

// Words beside a figure don't make it a sum, a stay's days and a share of 100 aren't sums, and "Death or ..." is one cover (Critic, PR 1506).
for (const [row, amount] of [["Mileage\t15,000 per year", "S$15,000"], ["Mileage\tUp to 15,000", "S$15,000"], ["Employees\tup to 1,200", "S$1,200"], ["Members\tup to 1,200", "S$1,200"], ["Policy\t7,001 per year", "S$7,001"], ["Insured persons\t1,250", "S$1,250"], ["Drivers\t1,250", "S$1,250"],
  ["Hospitalisation\t365", "S$365"], ["ICU\t180", "S$180"], ["Loss of hearing\t100", "S$100"], ["Total permanent disability\t100", "S$100"]] as const) {
  test(`under a S$ column, no sum: ${row.replace("\t", " | ")}`, () => hidden(column("Benefit\tLimit (S$)", row, amount)));
  test(`under a title in S$, no sum: ${row.replace("\t", " | ")}`, () => hidden(ask([J, "Schedule of benefits (S$)", "Benefit\tAmount", "Accidental death\t100,000", row], row, amount)));
}
for (const [row, amount, card] of [["Death or permanent disablement\t100,000", "S$100,000", "S$100,000"], ["Outpatient\tUp to 5,000", "S$5,000", "Up to S$5,000"], ["Jewellery\tUp to 1,000", "S$1,000", "Up to S$1,000"], ["Hospitalisation\t500", "S$500", "S$500"], ["Loss of hearing\t50,000", "S$50,000", "S$50,000"]] as const)
  test(`under a S$ column, still a sum: ${row.replace("\t", " | ")}`, () => shown(column("Benefit\tLimit (S$)", row, amount), card));

// A limit on a distance, a time or people, a count beside its own words, and a row whose cells do not line up (Test engineer, PR 1506).
for (const row of ["Trip duration limit\t180", "Mileage limit\t15,000", "Distance limit\t500", "Weight limit\t300", "Altitude limit\t3,000", "Member limit\t250", "Seating limit\t450", "Vehicle limit\t120", "Premium due date\t2,027", "Screening tests\t120", "Loss of one eye\t150", "Students\t2,400 per year", "Dependants\tup to 2,500", "Kilometres\tLimited to 15,000 per year", "Km allowance\t15,000 per year"])
  test(`under a S$ column, a measure is no sum: ${row.replace("\t", " | ")}`, () => hidden(column("Benefit\tLimit (S$)", row, `S$${row.match(/[\d,]+(?=\D*$)/)![0]}`)));
for (const [row, amount] of [["Annual limit\t50,000", "S$50,000"], ["Outpatient limit\t800", "S$800"], ["Limit per visit\t80", "S$80"], ["Overall policy limit\t200,000", "S$200,000"], ["A&E\t500", "S$500"], ["GP\t35", "S$35"], ["Jewellery\t5,000", "S$5,000"], ["Accidental death due to a road accident\t50,000", "S$50,000"]] as const) test(`under a S$ column, a sum: ${row.replace("\t", " | ")}`, () => shown(column("Benefit\tLimit (S$)", row, amount), amount));
for (const heads of [["Benefit\tSGD\tUSD"], ["Benefit\tLimit (S$)\tLimit (US$)"], ["Benefit\tLimit\tLimit", "\tSGD\tUSD"]]) for (const row of ["Medical expenses\tInpatient\t5,000", "Medical expenses\t2\t5,000", "Medical expenses\tper year\t5,000"]) for (const claim of ["S$2", "S$5,000", "US$5,000"])
  test(`under "${heads.join(" / ").replace(/\t/g, " | ")}", a shifted row: ${row.replace(/\t/g, " | ")}, ${claim}`, () => hidden(ask([J, ...heads, "Dental expenses\t800\t600", row], row, claim)));
for (const cell of ["Plan 2", "80%", "2024", "365", "30 days", "Ward B"]) for (const claim of ["S$5,000", "US$5,000", "S$365", "S$80"]) {
  const row = `Medical expenses\t${cell}\t5,000`;
  test(`a row with a cell its heading does not have: ${cell}, ${claim}`, () => hidden(ask([J, "Benefit\tSGD\tUSD", "Dental expenses\t800\t600", row], row, claim)));
}
for (const cell of ["Nil", "Not covered", "-", "up to 6,500", "S$6,500"]) { const row = `Medical expenses\t${cell}\t5,000`; test(`a row that lines up beside "${cell}"`, () => shown(ask([J, "Benefit\tSGD\tUSD", "Dental expenses\t800\t600", row], row, "US$5,000"), "US$5,000")); }
for (const row of ["Per trip limit\t5,000", "Family limit\t100,000", "Plan limit\t100,000", "Third party limit\t500,000"]) test(`a limit: ${row}`, () => shown(ask([J, "Benefit\tAmount (S$)", row], row, "S$" + row.split("\t")[1]), "S$" + row.split("\t")[1]));
for (const row of ["Trip limit\t120", "Family limit\t4"]) test(`no limit in money: ${row}`, () => hidden(ask([J, "Benefit\tAmount (S$)", row], row, "S$" + row.split("\t")[1])));
test("under two lines of heading, a row that lines up", () => { const row = "Dental expenses\t800\t600", page = [J, "Benefit\tLimit\tLimit", "\tSGD\tUSD", row]; shown(ask(page, row, "S$800"), "S$800"); shown(ask(page, row, "US$600"), "US$600"); });
for (const note of ["Figures in S$'000", "All figures in thousands", "(in thousands)", "S$ million", "S$m", "000s omitted", "Unit: S$'000", "All figures are in multiples of 1,000."]) test(`a scale on another page: "${note}"`, () => hidden(ask([J, "Benefit\tLimit (S$)", ROW], ROW, "S$5,000", null, [note])));
for (const note of ["We insure more than a million families.", "000", "Page 1 of 100", "Sum insured (S$)\t100,000", "Limit: S$1,000", "Sums insured S$10,000", "Benefit limit 1,000", "Sum insured\t1,000,000", "The limit is S$1 million", "Sum insured S$1 million", "Limit in S$\t1,000", "Limit S$1.5 mio", "Sum insured: one million dollars", "Sum insured one hundred thousand Singapore dollars", "Limit one thousand", "Limit in RM 1,000", "Sum insured in S$ 100,000", "Limits\t1,000", "The limit is S$1 million for each policy year."]) test(`no scale on another page: "${note}"`, () => shown(ask([J, "Benefit\tLimit (S$)", ROW], ROW, "S$5,000", null, [note]), "S$5,000"));
for (const note of ["Figures in S$1,000", "Unit: 1,000", "Unit: S$1,000", "(in S$1,000)", "Figures in units of 1,000", "Figures in S$1 million", "In S$1,000's", "In S$1,000\u2019s", "(S$1,000s)", "Figures are in one thousand", "Amounts in S$ mio"]) test(`a unit printed as a figure: "${note}"`, () => hidden(ask([J, "Benefit\tLimit (S$)", ROW], ROW, "S$5,000", null, [note])));

// The currency in the table's title, or in one sentence about all the page's amounts, by its sign or its code.
const TABLE = ["Benefit\tSum insured", "Funeral expenses\t8,000", ROW];
for (const [c, amount] of [["S$", "S$5,000"], ["SGD", "S$5,000"], ["RM", "RM5,000"], ["US$", "US$5,000"]] as const) {
  test(`a table titled Schedule of benefits (${c})`, () => shown(ask([J, `Schedule of benefits (${c})`, ...TABLE], ROW, amount), amount));
  test(`a note under the table: All amounts are in ${c}.`, () => shown(ask([J, ...TABLE, `All amounts are in ${c}.`], ROW, amount), amount));
}
test("a title in S$ over an earlier table", () => hidden(ask([J, "Schedule of benefits (S$)", "Benefit\tSum insured", "Room\tS$800", "FUND HOLDINGS", "Fund\tValue", "Equity fund\t5,000"], "Equity fund\t5,000", "S$5,000")));
for (const note of ["All amounts are in S$ or US$.", "All amounts are in S$'000.", "Not all amounts are in S$.", "All premiums are in S$.", "All amounts are in $."]) test(`a sentence that settles nothing: ${note}`, () => { const x = ask([J, ...TABLE, note], ROW, "S$5,000"); assert.ok(!x.cards.some((c) => /S\$/.test(c)), JSON.stringify(x)); });
test("two sentences that differ", () => hidden(ask([J, ...TABLE, "All amounts are in S$.", "All amounts are in RM."], ROW, "S$5,000")));
test("a title in S$ over a column of units", () => hidden(ask([J, "Schedule of benefits (S$)", "Benefit\tUnits", ROW], ROW, "S$5,000")));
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

// More titles and notes in another currency (review of PR 1495).
for (const title of ["(b) Overseas benefits (THB)", "2. Overseas benefits (RM)", "Overseas benefits THB", "Overseas benefits - Thai Baht", "Thai Baht", "Overseas cover, in Japanese yen"]) hides(`a table titled ${title}`, [title, "Benefit\tAmount", ROW]);
for (const title of ["(b) Overseas benefits", "Baht Assurance", "Plan - Dirham Gold", "Mr Won", "Agent: Yen Ling"]) keeps(`a table titled ${title}`, [title, "Benefit\tAmount", ROW]);
hides("a mark that says RM, not S$", ["Benefit\tAmount", "Emergency care*\t5,000", "* RM, not S$"], "Emergency care*\t5,000");
keeps("a mark that says S$, not RM", ["Benefit\tAmount", "Emergency care*\t5,000", "* S$, not baht"], "Emergency care*\t5,000");
keeps("a lettered note of the table before", ["Benefit\tAmount", "Room (a)\t800", "(a) in THB", "Benefit\tAmount", ROW]);

// The sum with how far or how often it applies, in a column headed in its currency.
for (const [cell, amount] of [["Up to 5,000", "Up to S$5,000"], ["Max. 5,000", "Up to S$5,000"], ["5,000 per policy year", "S$5,000"], ["5,000/year", "S$5,000"], ["5,000 (per year)", "S$5,000"], ["5,000*", "S$5,000"], ["5,000 per visit, 20,000 per year", "S$5,000"], ["5,000.00 any one accident", "S$5,000"]] as const)
  test(`a S$ column's cell: ${cell}`, () => shown(column("Benefit\tLimit (S$)", `Emergency care\t${cell}`, "S$5,000"), amount));
for (const cell of ["5,000 points", "5,000 units", "5,000 or RM 15,000", "5,000 km", "2 x 5,000 shares", "from 5,000 to be agreed"]) test(`not from a S$ column's cell: ${cell}`, () => hidden(column("Benefit\tLimit (S$)", `Emergency care\t${cell}`, "S$5,000")));

for (const title of ["CAD", "MOP", "Rider: CAD", "Adviser code: THB", "Plan: Gold PHP"]) keeps(`a table titled ${title}`, [title, "Benefit\tAmount", ROW]);
keeps("a marked note, for a row without the mark", ["Benefit\tAmount", ROW, "Room*\t800", "* Amount in THB"]);

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`row-other-currency: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
