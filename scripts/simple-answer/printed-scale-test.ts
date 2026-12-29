/** Ask never shows a figure printed in thousands or millions as the plain sum: "5,000" under "Figures in S$'000" was shown as
 * S$5,000 on a page that declares its currency (chat loop probe, 25 Dec). The figure is left out. Scripted: made-up documents
 * and a fixed model statement, no real model. */
import { figuresIn, moneyFiguresIn } from "@/lib/chat/answer-verification";
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

function amounts(pages: string[][], quote: string, amount: string, currency: string | null): string[] {
  const doc = { policyId: "p1", name: "p1.pdf", insurer: "Cedar Mutual", productName: "Cedar Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Ama Mensah", linkedPeople: ["Ama Mensah"], supersededAt: null, processingStatus: "ready", pages: pages.map((lines, i) => ({ page: i + 1, text: ["Cedar Mutual", ...lines].join("\n") })) };
  const house = { accountId: "65656565-6565-4656-8656-656565656565", currency, members: [{ name: "Ama Mensah", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here it is.", nextSteps: [], question: null, statements: [{ kind: "amount", person: "Ama Mensah", document: "D1", quote, text: "Surgery.", amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  return (verifyAnswer(house, readModelAnswer(raw)!, ["What is my surgery limit?"]).answer.statements ?? []).flatMap((s) => (s.amount ? [s.amount.text] : []));
}
let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message.split("\n").slice(0, 6).join(" ") : e}`); } }
const ROW = "Surgery\t5,000", TABLE = ["Benefit\tLimit", "Medical expenses\t800", ROW], DECLARED = "All amounts are in Singapore dollars.";
type Case = [name: string, pages: string[][], quote?: string, currency?: string];
const HIDDEN: Case[] = [
  ["a note over the table", [[DECLARED, "(in thousands)", ...TABLE]]],
  ["a note over a page with a currency field", [["Currency: SGD", "Figures in S$'000", ...TABLE]]],
  ["a note in millions", [["Currency: SGD", "S$ million", ...TABLE]]],
  ["a unit printed as a figure", [["Currency: SGD", "Figures in units of S$1,000", ...TABLE]]],
  ["a note in words", [["Currency: SGD", "Figures in one thousand dollars", ...TABLE]]],
  ["a note under the table", [[DECLARED, ...TABLE, "Figures in thousands"]]],
  ["a note on a page of notes", [[DECLARED, ...TABLE], ["Notes", "All figures in thousands"]]],
  ["a title in thousands", [[DECLARED, "Schedule of benefits (S$'000)", ...TABLE]]],
  ["a sentence in thousands", [[DECLARED, "All limits below are in thousands of Singapore dollars.", ...TABLE]]],
  ["a long sentence in thousands", [[DECLARED, "The figures in this table are in thousands of Singapore dollars and are shown per policy year for each insured person.", ...TABLE]]],
  ["a table that runs on to the next page", [[DECLARED, "Figures in S$'000", "Benefit\tLimit", "Medical expenses\t800"], [DECLARED, ROW]]],
  ["the same heading printed again on the next page", [["Currency: SGD", "Figures in S$'000", "Benefit\tLimit", "Medical expenses\t800"], ["Currency: SGD", "Benefit\tLimit", ROW]]],
  ["a scale in a cell of its own", [[DECLARED, "Benefit\tLimit\t(in thousands)", "Medical expenses\t800", ROW]]],
  ["a row of scales under the heading", [[DECLARED, "Benefit\tLimit", "\t('000)", "Medical expenses\t800", ROW]]],
  ["a heading in thousands over the plans", [[DECLARED, "\tLimit (S$'000)", "Benefit\tPlan A\tPlan B", "Surgery\t5,000\t6,000"]], "Surgery\t5,000\t6,000"],
  ["a label in thousands before a colon", [["Surgery limit (in thousands): S$5,000"]], "Surgery limit (in thousands): S$5,000"],
  ["a note on the cover page", [["Figures in S$'000"], ["Currency: SGD", ...TABLE]]],
  ["a page read in the household's currency", [["(in thousands)", ...TABLE]], ROW, "SGD"],
  ["a column in thousands", [["Currency: SGD", "Benefit\tLimit ('000)", "Medical expenses\t800", ROW]]],
  ["a column in S$'000", [[DECLARED, "Benefit\tLimit (S$'000)", "Medical expenses\t800", ROW]]],
  ["a column in millions", [["Currency: SGD", "Benefit\tLimit (S$ mil)", ROW]]],
  ["a column in k", [["Currency: SGD", "Benefit\tLimit (k)", ROW]]],
  ["a row in thousands", [["Currency: SGD", "Benefit\tLimit", "Surgery (in thousands)\t5,000"]], "Surgery (in thousands)\t5,000"],
  ["a signed figure under a note", [["Figures in S$'000", "Benefit\tLimit", "Surgery\tS$5,000"]], "Surgery\tS$5,000"],
  ["a signed figure in a column in thousands", [["Benefit\tLimit ('000)", "Surgery\tS$5,000"]], "Surgery\tS$5,000"],
  ["the heading quoted with the row", [["Currency: SGD", "Benefit\tLimit ('000)", ROW]], "Benefit\tLimit ('000)\n" + ROW],
  // Other words for the same note (Critic, PR 1521).
  ...["Benefit limits are in thousands", "Sum insured in S$'000", "Coverage limits in thousands", "Schedule of benefits in S$'000", "Table 1: Benefits (S$'000)", "2. Schedule of benefits (S$'000)", "Please note that all figures are in thousands.", "All limits are per year and in thousands of Singapore dollars.", "All amounts are in Singapore dollars, in thousands", "Currency: SGD (thousands)", "Units: thousands of dollars", "Multiply all figures by 1,000"].map((note): Case => [note, [[DECLARED, note, ...TABLE]]]),
  ["a title inside the table", [[DECLARED, "Figures in S$'000", "Benefit\tLimit", "Medical expenses\t800", "Section B", ROW]]],
  ["the whole schedule's title in thousands, then a title inside it (Critic)", [[DECLARED, "Schedule of benefits (S$'000)", "Benefit\tLimit", "Medical expenses\t800", "Hospital benefits", "Benefit\tLimit", ROW]]],
  ["the same headings under a title", [[DECLARED, "Figures in S$'000", "Benefit\tLimit", "Medical expenses\t800", "Hospital benefits", "Benefit\tLimit", ROW]]],
  ["a note on a page of notes with a small table of its own", [[DECLARED, ...TABLE], ["Notes to the schedule", "Figures in S$'000", "Item\tReference", "Clause\t12"]]],
  ["colon rows past a blank line (Critic)", [["Figures in S$'000", "", "Medical expenses: S$800", "Surgery: S$5,000"]], "Surgery: S$5,000"],
  ...["Plan\tLimit", "Event\tLimit", "Name of benefit\tSum insured", "\tLimit"].flatMap((head) => ["Section B", "Hospital benefits", "For your family"].map((title): Case => [`"${title}" inside "${head}" (Critic)`, [[DECLARED, "Figures in S$'000", head, "Medical expenses\t800", title, ROW]]])),
  ["a column in thousands past a title inside its table (Critic)", [[DECLARED, "Event\tLimit (S$'000)", "Medical expenses\t800", "Overseas treatment", ROW]]],
  ["rows printed with colons", [["Figures in S$'000", "Medical expenses: S$800", "Surgery: S$5,000"]], "Surgery: S$5,000"],
];
const SHOWN: Case[] = [
  ["a colon row with no note", [["Figures in S$'000", "Fund\tSize", "Growth\t9,000", "Surgery: S$5,000"]], "Surgery: S$5,000"],
  ...["Benefits are available in thousands of clinics", "Limits apply in millions of cases worldwide", "Without cover, amounts in thousands add up", "The amounts below are not in S$'000", "Amounts are rounded to the nearest S$'000.", "Sums insured are stated in thousands in the annual report only.", "Amount in S$ 1,000"].map((line): Case => [line, [[DECLARED, line, "Benefit\tLimit", "Medical expenses\t800", ROW]]]),
  ["the next schedule, the note in the title of the one before", [["Currency: SGD", "Schedule A: figures in S$'000", "Benefit\tLimit", "Death\t800", "Schedule B: Hospital benefits", "Benefit\tLimit", ROW]]],
  ["the next table, titled in dollars", [["Currency: SGD", "Figures in S$'000", "Benefit\tLimit", "Death\t800", "Hospital benefits, amounts in S$", "Benefit\tLimit", ROW]]],
  // A schedule of its own after an illustration in thousands, with no heading row (Test engineer, PR 1521).
  ...["Figures in S$'000", "Illustration (S$'000)", "Table 1: Benefits (S$'000)"].flatMap((note) => ["Policy schedule", "Schedule of benefits", "Section B", "Your cover"].map((title): Case => [`"${title}" after "${note}"`, [["Currency: SGD", note, "Year\tCash value", "5\t20", "10\t45", title, "Funeral grant\t3,500", ROW]]])),
  ["a schedule after a column in thousands", [["Currency: SGD", "Year\tCash value (S$'000)", "5\t20", "Policy schedule", "Funeral grant\t3,500", ROW]]],
  ["signed rows after an illustration", [["Illustration (S$'000)", "Year\tCash value", "5\t20", "10\t45", "Policy schedule", "Surgery\tS$5,000"]], "Surgery\tS$5,000"],
  ["colon rows past a blank line, the note closing a table", [["Year\tCash value", "5\t20", "Figures in S$'000", "", "Medical expenses: S$800", "Surgery: S$5,000"]], "Surgery: S$5,000"],
  ["claims in thousands", [[DECLARED, "Claims for these benefits can run in thousands of dollars.", ...TABLE]]],
  ["no scale", [[DECLARED, ...TABLE]]],
  ["a rate per thousand", [[DECLARED, "Premium rate per thousand sum insured: 1.20", ...TABLE]]],
  ["a column that is a rate per thousand", [["Currency: SGD", "Benefit\tLimit\tRate per thousand", "Surgery\t5,000\t1.2"]], "Surgery\t5,000\t1.2"],
  ["prose about millions", [[DECLARED, "We look after two million members.", ...TABLE]]],
  ["a sum in words", [[DECLARED, "The limit is S$1 million", ...TABLE]]],
  ["a benefit of one thousand", [[DECLARED, "Benefit of one thousand", ...TABLE]]],
  ["units held", [[DECLARED, "Units: 1,000", ...TABLE]]],
  ["a unit's price", [[DECLARED, "Benefit unit: 1,000", ...TABLE]]],
  ["a sum on a line of its own", [[DECLARED, "Limit in S$ 1,000", ...TABLE]]],
  ["another column in thousands", [[DECLARED, "Benefit\tLimit\tFund size ('000)", "Surgery\t5,000\t90"]], "Surgery\t5,000\t90"],
  ["another page's own table in thousands", [[DECLARED, ...TABLE], ["Company accounts", "Figures in S$'000", "Revenue\t9,000"]]],
  ["a later table in thousands", [[DECLARED, ...TABLE, "Figures in S$'000", "Fund\tSize", "Growth\t9,000"]]],
  ["a table that names its currency after one in thousands", [[DECLARED, "Figures in S$'000", "Fund\tSize", "Growth\t9,000", "Benefit\tLimit (S$)", ROW]]],
  ["the next page's own table", [[DECLARED, "Figures in S$'000", "Fund\tSize", "Growth\t9,000"], [DECLARED, ...TABLE]]],
  // Lines with a scale word that are no note on this table (Test engineer, rounds 18-22).
  ...[["Without cover, a hospital stay can cost", "thousands of dollars."], ["Medical bills overseas can run into the", "hundreds of thousands."], ["We insure more than", "one million"], ["Emergency evacuation alone can cost", "S$ thousands."], ["One million"], ["Limits in S$ 10,000"], ["Benefits are expressed in multiples of the sum insured."], ["Total claims paid in 2025 (S$'000): 412,000"], ["Number of policies ('000): 120"]].flatMap((lines): Case[] => [
    [`${lines.join(" / ")}, above`, [[...lines, DECLARED, ...TABLE]]], [`${lines.join(" / ")}, below`, [[DECLARED, ...TABLE, ...lines]]], [`${lines.join(" / ")}, on another page`, [[DECLARED, ...TABLE], ["Why it matters", ...lines]]]]),
  ["benefits in the hundreds, on another page", [[DECLARED, ...TABLE], ["Why it matters", "Benefits in the hundreds of dollars"]]],
  ["the schedule after an illustration in thousands", [["Currency: SGD", "Illustration (S$'000)", "Year\tCash value", "5\t20", "10\t45", "Schedule of benefits", ...TABLE]]],
  ["a sentence on the page after a table in thousands", [["Figures in S$'000", "Year\tCash value", "5\t20"], ["We pay up to S$5,000 for surgery."]], "We pay up to S$5,000 for surgery."],
  ["a row for men (M)", [["Currency: SGD", "Benefit\tLimit", "Surgery - Male (M)\t5,000"]], "Surgery - Male (M)\t5,000"],
  ["a column for men (M)", [["Currency: SGD", "Benefit\tMale (M)\tFemale (F)", "Surgery\t5,000\t6,000"]], "Surgery\t5,000\t6,000"],
  ["a loss in hundreds of cases", [["Currency: SGD", "Benefit\tLimit", "Loss in hundreds of cases\t5,000"]], "Loss in hundreds of cases\t5,000"],
  ["how sums are rounded", [[DECLARED, "Benefits are rounded to the nearest S$1,000.", ...TABLE]]],
  ["a rate in a sentence", [[DECLARED, "Premium rates are per S$'000 of benefits.", ...TABLE]]],
  ["a company in millions", [[DECLARED, "Our benefits paid are over S$2 million.", ...TABLE]]],
  ["a row of Class K", [["Currency: SGD", "Benefit\tLimit", "Surgery (Class K)\t5,000"]], "Surgery (Class K)\t5,000"],
];
for (const [name, pages, quote = ROW, currency = null] of HIDDEN) {
  test(`left out: ${name}`, () => assert.deepEqual(amounts(pages, quote, "S$5,000", currency), []));
  test(`left out, also when scaled up: ${name}`, () => assert.deepEqual(amounts(pages, quote, "S$5,000,000", currency), []));
}
for (const [name, pages, quote = ROW, currency = null] of SHOWN) test(`shown: ${name}`, () => assert.deepEqual(amounts(pages, quote, "S$5,000", currency).map((x) => x.replace(/^Up to /, "")), ["S$5,000"]));

// Past a blank line, a sum no page prints in thousands stays (Test engineer).
for (const [row, sum] of [["Death: S$500,000", "S$500,000"], ["Funeral: S$3,500.00", "S$3,500"]]) test(`shown past a blank line: ${row}`, () => assert.deepEqual(amounts([["Figures in S$'000", "", "Medical expenses: S$800", row]], row, sum, null), [sum]));

// A title that is no part of the scaled table ends its scale; a part of it does not (Test engineer, PR 1521).
const SCALED = ["Benefit\tSum insured (S$'000)", "Death\t200", "Critical illness\t250"];
for (const title of ["Premiums", "Policy no. P-22871", "For Odell Castell", "Insured: Odell Castell", "Juniper Accident Plan", "Optional riders", "Rider benefits", "Motor insurance", "Fees and charges", "Section C Premiums", "Dependant: Odell Castell", "Spouse: Odell Castell", "Child: Ama Castell", "Second policy: Harbour Hospital Plan", "Traveller: Ama Castell", "Scheme: Gold"])
  test(`shown under a title of its own: ${title}`, () => assert.deepEqual(amounts([["Currency: SGD", ...SCALED, title, "Annual premium\t1,200"]], "Annual premium\t1,200", "S$1,200", null), ["S$1,200"]));
for (const title of ["Section B", "Part 2: Outpatient", "Hospital benefits", "For your family", "2. Accident benefits", "Benefits: Outpatient", "Geographical area: Worldwide", "Waiting period: 30 days", "Room type: Single"])
  test(`left out under a part of the same table: ${title}`, () => assert.deepEqual(amounts([["Currency: SGD", ...SCALED, title, "Surgery\t5,000"]], "Surgery\t5,000", "S$5,000", null), []));
for (const between of [["Section B"], []]) test(`a signed sum with cents is never in thousands${between.length ? ", in a later part" : ""}`, () => assert.deepEqual(amounts([[...SCALED, ...between, "Annual premium\tS$1,234.50"]], "Annual premium\tS$1,234.50", "S$1,234.50", null), ["S$1,234.50"]));
test("a sum in thousands with cents and no sign stays left out", () => assert.deepEqual(amounts([["Currency: SGD", ...SCALED, "Surgery\t1,234.50"]], "Surgery\t1,234.50", "S$1,234.50", null), []));

// A scale printed after the sum, in any capitals: "S$150K" was S$150, "S$1.5 Million" S$1.50 (chat loop probe, 26 Dec).
for (const [printed, full] of [["S$150K", "S$150,000"], ["S$150 K", "S$150,000"], ["S$150k", "S$150,000"], ["S$1.5M", "S$1,500,000"], ["S$1.5 M", "S$1,500,000"], ["S$2 M", "S$2,000,000"], ["S$1.5 Million", "S$1,500,000"], ["S$1.5 MILLION", "S$1,500,000"], ["S$1.5-million", "S$1,500,000"], ["S$1.5 Mio", "S$1,500,000"], ["S$1.5 mn", "S$1,500,000"], ["S$5 Thousand", "S$5,000"], ["S$2 hundred thousand", "S$200,000"], ["S$5 lakh", "S$500,000"], ["SGD 150K", "S$150,000"]]) {
  const row = `Surgery\t${printed}`, bare = /^\D*[\d.]+/.exec(printed)![0];
  test(`${printed} is ${full}`, () => assert.deepEqual(amounts([[row]], row, full, null), [full]));
  test(`${printed} as printed`, () => assert.deepEqual(amounts([[row]], row, printed, null), [full]));
  test(`${printed} is never ${bare}`, () => assert.deepEqual(amounts([[row]], row, bare, null), []));
}
for (const row of ["Fee\tS$50 M 35", "Fee\tS$50 M/F"]) test(row, () => assert.deepEqual(amounts([[row]], row, "S$50,000,000", null), []));
// "M" glued to its figure is millions whatever comes next (Critic, PR 1550).
for (const cell of ["S$2M/S$3M", "S$2M (rider S$1M)", "S$2M 35 days", "S$2M & S$3M"]) { const row = `Surgery\t${cell}`; test(`${cell} is never S$2`, () => assert.deepEqual(amounts([[row]], row, "S$2", null), [])); }
test("S$1 Hundred Thousand", () => assert.deepEqual(amounts([["Surgery\tS$1 Hundred Thousand"]], "Surgery\tS$1 Hundred Thousand", "S$100", null), []));
// "M" for a man, or a word that starts with the letter, is no scale.
for (const row of ["Surgery\tS$5,000\tM", "Surgery\tS$5,000 M", "Surgery\tS$5,000 Maximum", "Surgery\tS$5,000 Minor claims"]) test(row, () => assert.deepEqual(amounts([[row]], row, "S$5,000", null), ["S$5,000"]));

// With the currency printed once, over the column or the page.
for (const [cell, full] of [["150K", "S$150,000"], ["1.5 million", "S$1,500,000"], ["1.5 Million", "S$1,500,000"], ["150 thousand", "S$150,000"]]) for (const head of [["Currency: SGD", "Benefit\tLimit"], ["Benefit\tLimit (S$)"]]) {
  const lines = [...head, "Medical expenses\t5,000", `Surgery\t${cell}`], row = lines.at(-1)!;
  test(`${cell} under ${head[0]}`, () => assert.deepEqual(amounts([lines], row, full, null), [full]));
  test(`${cell} under ${head[0]} is not the bare figure`, () => assert.deepEqual(amounts([lines], row, `S$${parseFloat(cell)}`, null), []));
}
for (const [name, lines] of [["a count", ["Currency: SGD", "Benefit\tLimit", "Reward points\t1.5 million"]], ["a row in ringgit", ["Currency: SGD", "Benefit\tLimit", "Surgery (RM)\t1.5 million"]], ["a page in thousands", ["Currency: SGD", "Figures in S$'000", "Benefit\tLimit", "Surgery\t1.5 million"]], ["no currency", ["Benefit\tLimit", "Surgery\t1.5 million"]], ["a premium by sex", ["Currency: SGD", "Premium by sex", "Surgery\t1.5M"]], ["people", ["Currency: SGD", "Item\tNumber", "Members insured\t1.5 million"]], ["a second figure", ["Currency: SGD", "Benefit\tLimit\tPoints", "Surgery\t5\t1.5 million"]]] as [string, string[]][])
  test(`1.5 million: ${name}`, () => assert.deepEqual(amounts([lines], lines.at(-1)!, "S$1,500,000", null), []));
// A letter that is a man, a month, a size, a plan's name or a code multiplies nothing (Test engineer, PR 1550).
for (const [lines, amount, never] of [
  [["Monthly premium by age and sex", "Age\tMale\tFemale", "35\tS$85M\tS$90F"], "S$85", "S$85,000,000"], [["Age 35\tS$120M/S$130F"], "S$120", "S$120,000,000"], [["Age 35\tS$50M or F"], "S$50", "S$50,000,000"], [["Rate\tS$85M non-smoker"], "S$85", "S$85,000,000"],
  [["Monthly premium", "Basic plan\tS$99.90M"], "S$99.90", "S$99,900,000"], [["Premium per month (M = male, F = female)", "35\tS$85M"], "S$85", "S$85,000,000"], [["Age\tSex\tPremium", "35\tMale\tS$85M"], "S$85", "S$85,000,000"], [["Shirt\tS$20S\tS$25M\tS$30L"], "S$25", "S$25,000,000"],
  [["Age band\tRate", "35-39\tS$85M"], "S$85", "S$85,000,000"], [["Daily cash\tS$50 K-Plan"], "S$50", "S$50,000"], [["Fee\tS$20 K"], "S$20", "S$20,000"], [["Fee\tS$5 MN 12345"], "S$5", "S$5,000,000"], [["Surgery\tS$150,000 K"], "S$150,000", "S$150,000,000"], [["Surgery\tS$150,000K"], "S$150,000", "S$150,000,000"], [["Clinic\tS$5 Hundred Road branch"], "S$5", "S$500"],
] as [string[], string, string][]) {
  const row = lines.at(-1)!;
  test(`${lines.join(" / ")} is ${amount}`, () => assert.deepEqual(amounts([lines], row, amount, null), [amount]));
  test(`${lines.join(" / ")} is never ${never}`, () => assert.deepEqual(amounts([lines], row, never, null), []));
}
// The cover's own millions stay, beside a premium row too.
for (const [lines, amount] of [[["Public liability\tS$50M"], "S$50,000,000"], [["Benefit\tLimit", "Annual premium\tS$850", "Public liability\tS$50M"], "S$50,000,000"], [["Premiums and benefits", "Public liability\tS$50M"], "S$50,000,000"], [["Death (age 18 to 70)\tS$10M"], "S$10,000,000"], [["Section 4A Public liability\tS$50M"], "S$50,000,000"], [["Plan 1A\tS$2M"], "S$2,000,000"], [["12\tPublic liability\tS$50M"], "S$50,000,000"], [["Single premium\tS$1.5M"], "S$1,500,000"], [["Death\tS$2M/S$3M"], "S$2,000,000"], [["Death\tS$150K-S$200K"], "S$150,000"], [["Death\tS$2 M for an accident"], "S$2,000,000"], [["Death\tS$1,500K"], "S$1,500,000"]] as [string[], string][])
  test(`${lines.join(" / ")} is ${amount}`, () => assert.deepEqual(amounts([lines], lines.at(-1)!, amount, null), [amount]));

// "Annual limit | S$1.50M" was S$1.50: the line names a sum of cover, so its M is millions (chat loop probe, 26 Dec).
for (const row of ["Annual limit\tS$1.50M", "Overall annual limit (per policy year): S$1.50M", "Sum assured: S$1.50M per life", "Your annual limit is S$1.50M.", "Lifetime limit\tS$1.50M\tS$2.00M"]) for (const quote of [row, "S$1.50M"]) {
  for (const given of ["S$1.50M", "S$1,500,000", "S$1.5 million"]) test(`${row}, quoted ${quote}, given ${given}`, () => assert.deepEqual(amounts([["Benefit\tLimit", row]], quote, given, null), ["S$1,500,000"]));
  test(`${row}, quoted ${quote}, is never S$1.50`, () => assert.deepEqual(amounts([["Benefit\tLimit", row]], quote, "S$1.50", null), []));
}
for (const [row, quote] of [["Premium for sum assured\tS$8.50M", "sum assured\tS$8.50M"], ["Monthly premium per sum assured | S$8.50M", "sum assured | S$8.50M"], ["Sum assured\tS$8.50M\tS$9.60F", "Sum assured\tS$8.50M"], ["Annual limit | S$8.50M per month", "Annual limit | S$8.50M"]]) for (const given of ["S$8.50M", "S$8,500,000"])
  test(`${quote} cut from ${row}, given ${given}, is no sum in millions`, () => assert.ok(!amounts([[row]], quote, given, null).includes("S$8,500,000")));
for (const [lines, quote, price, sum] of [[["Monthly premium per S$1,000", "sum assured S$8.50M"], "sum assured S$8.50M", "S$8.50", "S$8,500,000"], [["Premium for", "sum assured S$8.50M"], "sum assured S$8.50M", "S$8.50", "S$8,500,000"], [["Premium for", "sum assured S$8.50M"], "Premium for\nsum assured S$8.50M", "S$8.50", "S$8,500,000"], [["Annual limit S$1.50M", "per month"], "Annual limit S$1.50M", "S$1.50", "S$1,500,000"], [["Annual limit S$1.50M", "per month"], "Annual limit S$1.50M\nper month", "S$1.50", "S$1,500,000"], [["Sum insured S$8.50M", "a month"], "Sum insured S$8.50M", "S$8.50", "S$8,500,000"]] as [string[], string, string, string][]) {
  test(`${lines.join(" / ")}, quoted ${quote}, is a price`, () => assert.deepEqual(amounts([lines], quote, price + "M", null), [price]));
  test(`${lines.join(" / ")}, quoted ${quote}, is never millions`, () => assert.ok(!amounts([lines], quote, sum, null).includes(sum)));
}
// A man's price or millions: neither is shown (Critic, PR 1578).
for (const [line, quote] of [["Sum assured S$85M (premium)", "Sum assured S$85M"], ["Male\tSum assured\tS$85M", "Sum assured\tS$85M"]]) for (const given of ["S$85M", "S$85", "S$85,000,000"]) test(`${line}, given ${given}, shows no sum`, () => assert.deepEqual(amounts([[line]], quote, given, null), []));
for (const [line, quote, sum] of [["Sum assured S$2M | Annual premium S$1,200", "Sum assured S$2M", "S$2,000,000"], ["Sum assured\tS$20M\tAnnual premium\tS$1,200", "Sum assured\tS$20M", "S$20,000,000"], ["Sex: Male | Sum assured: S$1M", "Sum assured: S$1M", "S$1,000,000"], ["Sum assured S$1.5M (non-smoker rates apply)", "Sum assured S$1.5M", "S$1,500,000"]]) for (const given of [quote.slice(quote.indexOf("S$")), sum]) test(`${line}, given ${given}, is ${sum}`, () => assert.deepEqual(amounts([[line]], quote, given, null), [sum]));
for (const above of ["Premium", "Premiums", "Charges"]) for (const given of ["S$1.50M", "S$1.50", "S$1,500,000"]) test(`a limit under the bare title ${above}, given ${given}, shows no sum`, () => assert.deepEqual(amounts([[above, "Annual limit | S$1.50M"]], "Annual limit | S$1.50M", given, null), []));
for (const line of ["Cost of sum assured S$8.50M", "Yearly charge on sum assured S$8.50M"]) test(`${line}, cut to its cover, is a price`, () => assert.deepEqual(amounts([[line]], "sum assured S$8.50M", "S$8.50M", null), ["S$8.50"]));
test("a sum cut before its month is a price", () => assert.deepEqual(amounts([["Annual limit | S$1.50M a month"]], "Annual limit | S$1.50M", "S$1.50M", null), ["S$1.50"]));
// A cover no list holds, with no word of a price near it: no sum rather than a few dollars (Critic, PR 1591).
for (const [line, small] of [["Death benefit S$1.50M", "S$1.50"], ["Accidental death | S$2.00M", "S$2"], ["Personal liability\tRM1.20M", "RM1.20"]]) for (const quote of [line, line.replace(/^.*?(S\$|RM)/, "$1")]) for (const given of [quote.replace(/^.*?(S\$|RM)/, "$1"), small])
  test(`${line}, quoted ${quote}, given ${given}, shows no few dollars`, () => assert.deepEqual(amounts([["Benefits", line]], quote, given, null), []));
for (const lines of [["Monthly premium", "Critical illness rider\tS$8.50M"], ["Rider\tMale\tFemale", "Critical illness\tS$8.50M"], ["Cost of cover", "Death\tS$8.50M"], ["Death S$8.50M a month"], ["Death S$8.50M", "per month"], ["Your fee S$8.50M"]]) test(`${lines.join(" / ")} is the price it prints`, () => assert.deepEqual(amounts([lines], lines.find((l) => l.includes("8.50"))!, "S$8.50M", null), ["S$8.50"]));
for (const after of ["Premium term 20 years", "Premium payment period: 25 yrs", "Premium waived", "Premium term to age 65"]) test(`Sum assured S$1.50M | ${after}`, () => assert.deepEqual(amounts([[`Sum assured S$1.50M | ${after}`]], `Sum assured S$1.50M | ${after}`, "S$1.50M", null), ["S$1,500,000"]));
// The premium in its own cell after the cover.
for (const [line, given, sum] of [["Sum assured S$1.50M | Annual premium S$2,000", "S$1.50M", "S$1,500,000"], ["Sum assured\tS$10M\tAnnual premium\tS$12,000", "S$10M", "S$10,000,000"], ["Sum insured: S$2.00M, monthly premium S$85.50", "S$2.00M", "S$2,000,000"], ["Annual limit | S$1.50M | Premium | S$2,000 per year", "S$1.50M", "S$1,500,000"]]) for (const quote of [line, line.slice(0, line.indexOf("M") + 1), given]) {
  for (const say of [given, sum]) test(`${line}, quoted ${quote}, given ${say}`, () => assert.deepEqual(amounts([[line]], quote, say, null), [sum]));
  test(`${line}, quoted ${quote}, is never a few dollars`, () => assert.deepEqual(amounts([[line]], quote, given.replace("M", ""), null), []));
}
for (const line of ["Sum assured S$8.50M | Annual premium S$9.60F", "Sum assured S$8.50M | Female premium S$9.60", "Annual premium S$1.50M | Sum assured S$200,000"]) test(`${line} is not read as millions`, () => assert.ok(!amounts([[line]], line, line.match(/S\$[\d.]+M/)![0], null).some((x) => /,\d{3},000/.test(x))));
for (const above of ["Monthly premium per S$1,000 of", "Monthly premium per S$1,000 of the", "PREMIUM PER S$1,000", "PREMIUM FOR EACH S$1,000", "Monthly Premium Per S$1,000", "Annual Premium", "ANNUAL PREMIUM", "Cost of Insurance on"]) for (const label of ["Sum assured", "SUM ASSURED"]) for (const quote of [`${label} S$8.50M`, `${above}\n${label} S$8.50M`]) {
  test(`${quote} under ${above} is a price`, () => assert.deepEqual(amounts([[above, `${label} S$8.50M`]], quote, "S$8.50M", null), ["S$8.50"]));
  test(`${quote} under ${above} is never millions`, () => assert.ok(!amounts([[above, `${label} S$8.50M`]], quote, "S$8,500,000", null).includes("S$8,500,000")));
}
for (const above of ["Premiums and benefits", "Premium Details", "Hospital charges"]) test(`a limit under the title ${above} is millions`, () => assert.deepEqual(amounts([[above, "Annual limit\tS$1.50M"]], "Annual limit\tS$1.50M", "S$1.50M", null), ["S$1,500,000"]));
for (const under of ["Monthly premium\tS$8.50M", "Monthly premium | S$8.50", "Per disability\tS$5,000", "per policy year"]) test(`a limit over ${under} is still millions`, () => assert.deepEqual(amounts([["Annual limit\tS$1.50M", under]], "Annual limit\tS$1.50M", "S$1.50M", null), ["S$1,500,000"]));
test("a limit between a title and another row is still millions", () => assert.deepEqual(amounts([["Benefits", "Annual limit\tS$1.50M", "Personal accident\tS$5,000"]], "Annual limit\tS$1.50M", "S$1.50M", null), ["S$1,500,000"]));
for (const [row, quote, small] of [["The annual limit is S$1.50M for each person insured.", "The annual limit is S$1.50M", "S$1.50"], ["Annual limit | RM1.20M for each life", "Annual limit | RM1.20M", "RM1.20"], ["Aggregate limit | S$100 M for all insured persons", "Aggregate limit | S$100 M", "S$100"]])
  for (const given of [quote.replace(/^.*?(S\$|RM)/, "$1"), small]) test(`${quote} cut from ${row}, given ${given}, shows no small sum`, () => assert.deepEqual(amounts([[row]], quote, given, null), []));
for (const [row, quote] of [["Premium for sum assured\tS$8.50M", "sum assured\tS$8.50M"], ["Sum assured\tS$8.50M\tS$9.60F", "Sum assured\tS$8.50M"], ["Annual limit | S$8.50M per month", "Annual limit | S$8.50M"]]) test(`${quote} cut from ${row} is the price it prints`, () => assert.deepEqual(amounts([[row]], quote, "S$8.50M", null), ["S$8.50"]));
test("a cover of a few dollars is not read in a quote of two lines, whatever the other line says", () => {
  for (const other of ["Annual limit\tS$1.50M", "Annual limit\tS$2.50M"]) for (const rows of [[other, "Death benefit\tS$1.50M"], ["Death benefit\tS$1.50M", other]]) assert.deepEqual(amounts([rows], rows.join("\n"), "S$1.50", null), [], rows.join(" / "));
});
test("a cover of tens of dollars is not read either", () => {
  for (const sum of ["S$10.00", "S$25.00"]) { assert.deepEqual(amounts([[`Death benefit\t${sum}M`]], `Death benefit\t${sum}M`, sum, null), [], sum); assert.deepEqual(amounts([["Monthly premium", `Male, 35\t${sum}M`]], `Male, 35\t${sum}M`, sum, null), [sum.replace(".00", "")], `${sum} is a price there`); }
});
test("a whole sum beside its currency's name, or before its code, is read", () => {
  for (const [printed, sum] of [["Singapore Dollars 150,000", "S$150,000"], ["SINGAPORE DOLLARS 150,000 per year", "S$150,000"], ["US Dollars 150,000", "US$150,000"], ["150K SGD", "S$150,000"], ["150,000 (SGD)", "S$150,000"], ["150,000 (RM)", "RM150,000"]])
    for (const given of [printed, sum]) assert.deepEqual(amounts([["Policy schedule", `Surgical benefit\t${printed}`]], `Surgical benefit\t${printed}`, given, null), [sum], `${printed} given ${given}`);
  for (const [row, sum] of [["Hospital cash per day\t1,500 (SGD)", "S$1,500"], ["Major surgery each day 150K SGD", "S$150,000"]]) assert.deepEqual(amounts([["Policy schedule", row]], row, sum, null), [sum], row);
  assert.deepEqual(figuresIn("NZD 5,000 (SGD)").map((f) => f.currency), ["NZD"]);
  assert.deepEqual(amounts([["Policy schedule", "Surgical benefit\tUS Dollars 150,000"]], "Surgical benefit\tUS Dollars 150,000", "S$150,000", null), ["US$150,000"], "the page's own currency, never the one said");
});
for (const text of ["Benefits in Singapore Dollars 2026", "All amounts in Singapore Dollars 1", "Singapore Dollars 2026", "Singapore Dollars 1.5 million", "Singapore Dollars 90 days", "Singapore Dollars 50%", "Rate per 1,000 (SGD)", "Units of 1,000 (SGD)", "Plan 150K SGD", "Plan 150,000 (SGD)", "Currency: Singapore Dollars 1. Hospital benefits", "Singapore Dollars 2) Surgery", "Currency Singapore Dollars 3 - Maternity", "Rate / 1,000 (SGD)", "Rate for 1,000 (SGD) sum assured", "Limit x 1,000 (SGD)", "Multiples of 1,000 (SGD)", "Policy 123,456 (SGD)", "a 401K USD plan", "Non-US Dollars 300", "150,000 (SGD) thousand"]) test(`${text} prints no sum`, () => assert.deepEqual(figuresIn(text), []));
test("one sum has one currency", () => { assert.deepEqual(figuresIn("US$ 150K SGD").map((f) => f.currency), ["USD"]); assert.deepEqual(figuresIn("Singapore Dollars 150,000. This is paid once.").map((f) => f.value), [150000]); assert.deepEqual(figuresIn("Singapore Dollars 50").map((f) => f.value), [50]); });
for (const [text, want] of [["Limit per policy\t150,000 (SGD)", 1], ["Limit per certificate 150K SGD", 1], ["Policy 123,456 (SGD)", 0], ["Certificate\t123,456 (SGD)", 0]] as const) test(`${text}: ${want ? "a sum" : "a number of the paper"}`, () => assert.equal(figuresIn(text).length, want));
// Forms Ask left out, or read as a part of the sum: "S$ 150 000" was S$150 (chat loop probe, 26 Dec).
for (const [text, currency, value] of [["SGD$1,500", "SGD", 1500], ["SGD $1,500", "SGD", 1500], ["USD$1,500 per year", "USD", 1500], ["HKD$1.5 million", "HKD", 1500000], ["SGD$150K", "SGD", 150000], ["Sing$1,500", "SGD", 1500],
  ["(S$) 1,500", "SGD", 1500], ["S$: 1,500", "SGD", 1500], ["S$ 5 000", "SGD", 5000], ["S$150 000 per year", "SGD", 150000], ["RM 1 250 000", "MYR", 1250000], ["S$1'500'000", "SGD", 1500000], ["CHF 1'500.00", "CHF", 1500]] as const)
  test(`${text} is the whole sum`, () => assert.deepEqual(moneyFiguresIn(text).map((f) => [f.currency, f.value]), [[currency, value]]));
test("other currencies set apart are read as before", () => assert.deepEqual([figuresIn("(RM) 1,500.00"), figuresIn("Total RM: 250,000.00")], [[], []]));
test("a currency named on the line above is not the next line's", () => assert.deepEqual(moneyFiguresIn("SGD, USD\n$150,000, $100,000").map((f) => f.currency), ["$", "$"]));
// Two numbers side by side, a code, or a rate stay as they were.
for (const [text, want] of [["S$50 100", [50]], ["S$300 365 days", [300]], ["S$5 200 visits", [5]], ["S$500 000-111-222", [500]], ["S$100 000 123", [100]], ["S$1,500 000", [1500]], ["Rate per (S$) 1,000", []], ["1,000 (SGD) 1,500", []], ["SGD: 2026", []], ["Amounts (S$) 1", []], ["1,500 SGD $2,000", [1500, 2000]]] as const)
  test(`${text} is read as before`, () => assert.deepEqual(moneyFiguresIn(text).map((f) => f.value), [...want]));
for (const text of ["SGD 150,000 (SGD)", "S$ 150K SGD", "Singapore Dollars 150,000 SGD", "Singapore Dollars 150,000.00 (S$)"]) test(`${text} is one sum`, () => assert.deepEqual(figuresIn(text).map((f) => [f.currency, f.value]), [["SGD", 150000]]));
test("a death benefit of millions is never a few dollars because the paper speaks of costs somewhere", () => {
  const row = "Death benefit\tS$1.50M";
  for (const page of [["This plan helps with the costs of a serious accident.", "Benefits", row], ["We pay hospital charges and fees in full.", row], ["There is no fee for this certificate.", ...Array.from({ length: 12 }, (_, i) => `Clause ${i + 1} applies`), row],
    ["Contributions are made by your employer.", row], [row, "Medical costs are paid as charged."], [row, "Clinic visit co-pay fee S$10.00"], ["Claim fee S$50.00", row], ["Fees and charges: see page 4", row], ["Premium: S$45.00 a month", "Schedule of benefits", row], ["Sex: M", "Your cover at a glance", row]])
    assert.deepEqual(amounts([page], row, "S$1.50", null), [], page.join(" / "));
  for (const page of [["Benefits and premiums", "Cost per month", row], ["Monthly premium", row]]) assert.deepEqual(amounts([page], row, "S$1.50", null), ["S$1.50"], page.join(" / "));
});
test("a few dollars stay a price where the table says it is one, however far up or underneath", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => `Rider ${String.fromCharCode(65 + i)}\tS$2.00M`), row = "Fracture rider\tS$1.50M";
  for (const page of [["Monthly premium", ...rows(12), row], ["Cost per month", ...rows(12), row], ["Charges per S$1,000", row], ["Charges from S$1.20 each month", row], ["Payment mode: M", row], [row, "Hospital rider\tS$3.00M", "Total monthly premium S$5.00"], [row, "(M = monthly)"]])
    assert.deepEqual(amounts([page], row, "S$1.50", null), ["S$1.50"], page.join(" / "));
  assert.deepEqual(amounts([["Deductible\tS$2.00M\tS$24.00Y"]], "Deductible\tS$2.00M\tS$24.00Y", "S$2.00", null), ["S$2"]);
  for (const page of [["Annual premium\tS$2,000", ...Array.from({ length: 9 }, (_, i) => `Clause ${i + 1} applies`), row], [row, "Annual premium\tS$2,000"]]) assert.deepEqual(amounts([page], row, "S$1.50", null), [], `${page[0]}: a premium of its own says nothing of it`);
});
test("the particulars of a policy make no price of a cover", () => {
  const row = "Death benefit\tS$1.50M", far = Array.from({ length: 12 }, (_, i) => `Clause ${i + 1} applies`);
  for (const line of ["Sex: M", "Sex: Male", "Sex / Age\tM / 40", "Gender\tMale", "Smoker status: Non-smoker", "Premium payment mode: Monthly", "Mode of payment: Monthly", "Premium term: 20 years", "Premium term 20 years", "Total premium: S$85.50", "Annual premium\tS$2,000", "Premium: S$85.50 per month", "Room charges\tAs charged", "Reasonable and customary charges apply", "Premium includes GST"])
    for (const page of [[line, ...far, row], [line, row], [row, line]]) assert.deepEqual(amounts([page], row, "S$1.50", null), [], page.join(" / "));
  for (const line of ["We waive your premium", "There is a grace period for premiums", "See the table of rates", "You can stop paying premiums at any time and we waive the cost", "How we set our prices"]) assert.deepEqual(amounts([[line, row]], row, "S$1.50", null), [], line);
  const rider = "Fracture rider\tS$1.50M";
  for (const line of ["Payment mode: M", "Rider\tMonthly premium", "Rider\tMale\tFemale", "Sex\tMale\tFemale", "Premium term (M = monthly)", "Our monthly premium rates", "Monthly premium", "Monthly premium\tPlan A"]) assert.deepEqual(amounts([[line, rider]], rider, "S$1.50", null), ["S$1.50"], line);
  for (const line of ["Premium rates (includes GST)", "Monthly premium rates, includes GST"]) assert.deepEqual(amounts([[line, rider]], rider, "S$1.50", null), ["S$1.50"], line);
  // A note about tax is no heading of a table of prices.
  for (const line of ["Premium includes GST", "The premium rates include tax and the premium includes GST"]) assert.deepEqual(amounts([[line, "Death benefit\tS$1.50M"]], "Death benefit\tS$1.50M", "S$1.50", null), [], line);
});
test("another row's own fee makes no price of a cover", () => {
  for (const above of ["Surgeon's fees\tS$5,000", "Hospital charges\tS$500"]) assert.deepEqual(amounts([[above, "Death benefit\tS$1.50M"]], "Death benefit\tS$1.50M", "S$1.50", null), [], above);
  assert.deepEqual(amounts([["Death benefit\tS$1.50M", "Hospital cash\tS$200"]], "Death benefit\tS$1.50M\nHospital cash\tS$200", "S$200", null), ["S$200"]);
});
test("a second line cut short is read by its own whole line", () => assert.ok(!amounts([["Annual limit\tS$1.50M", "Annual limit\tS$8.50M per month"]], "Annual limit\tS$1.50M\nAnnual limit\tS$8.50M", "S$8,500,000", null).length));
for (const [under, given, not] of [["Premium\tS$85.50M", "S$85.50M", "S$85,500,000"], ["Male, 35\tS$85M", "S$85M", "S$85,000,000"]]) for (const say of [given, not]) test(`${under} quoted with the limit above it, given ${say}, is no sum in millions`, () => { const got = amounts([[`Annual limit\tS$1.50M`, under]], `Annual limit\tS$1.50M\n${under}`, say, null); assert.ok(!got.includes(not), got.join()); });
for (const row of ["Annual limit premium\tS$1.50M", "Premium for sum assured\tS$1.50M", "Annual limit\tS$1.50M\tS$1.60F", "Annual limit\tS$12.50M", "Annual premium\tS$1.50M", "35\tS$1.50M"]) test(`${row} is not read as millions`, () => assert.deepEqual(amounts([[row]], row, `S$${row.includes("12.50") ? "12,500,000" : "1,500,000"}`, null), []));
test("a premium under Male is no million", () => assert.deepEqual(amounts([["Currency: SGD", "Benefit\tMale", "Premium\t85M"]], "Premium\t85M", "S$85M", null), []));
// A rate table's row far from its heading, or on its second page, with any space between its cells (Test engineer, PR 1550).
for (const row of ["Age 35\tS$85M", "Age 35 S$85M", "Age 35 | S$85M", "35\tS$85M", "35 S$85M", "35-39 | S$85M", "35 to 39\tS$85M", "Aged 65 and over\tS$85M", "35\tS$85 M"]) {
  test(`${row} is S$85`, () => assert.deepEqual(amounts([[row]], row, "S$85", null), ["S$85"]));
  test(`${row} is never millions`, () => assert.deepEqual(amounts([[row]], row, "S$85,000,000", null), []));
}
test("a cell quoted from an age row", () => assert.deepEqual(amounts([["Age 35\tS$85M"]], "S$85M", "S$85,000,000", null), []));
test("a child's row", () => assert.deepEqual(amounts([["Age 5\tS$9M"]], "Age 5\tS$9M", "S$9,000,000", null), []));
test("a child's true premium", () => assert.deepEqual(amounts([["Age 5\tS$9M"]], "Age 5\tS$9M", "S$9", null), ["S$9"]));
for (const row of ["35\tS$1.5M", "35\tS$1.25M"]) test(`${row} is still millions`, () => assert.equal(amounts([[row]], row, `S$${row.includes("5M") && row.includes("1.5") ? "1,500,000" : "1,250,000"}`, null).length, 1));
for (const row of ["1. Public liability S$50M", "35 days after an accident S$50M", "Death (age 18 to 70)\tS$50M"]) test(`${row} is still millions`, () => assert.deepEqual(amounts([[row]], row, "S$50,000,000", null), ["S$50,000,000"]));
for (const [head, row] of [["Rates per month", "Basic\tS$85M"], ["Schedule", "Total due\tS$85M"], ["Schedule", "Instalment\tS$85M"]]) test(`${head} / ${row}`, () => assert.deepEqual(amounts([[head, row]], row, "S$85,000,000", null), []));

for (const [printed, full, small] of [["S$2M", "S$2,000,000", "S$2"], ["S$20M", "S$20,000,000", "S$20"]]) {
  const row = `35\t${printed}`;
  test(`a sum assured of ${printed} by age`, () => assert.deepEqual(amounts([["Age\tSum assured", row]], row, full, null), [full]));
  test(`a sum assured of ${printed} by age is never ${small}`, () => assert.deepEqual(amounts([["Age\tSum assured", row]], row, small, null), []));
}
test("a premium beside a sum assured, by age", () => assert.deepEqual(amounts([["Age\tPremium per S$1,000 sum assured", "35\tS$85M"]], "35\tS$85M", "S$85,000,000", null), []));

for (const row of ["35\tNon-tobacco\tS$85M", "35\tM\tS$85M", "35-39\tM\tPreferred\tS$85M", "35 Standard S$85M"]) {
  test(`${row} is S$85`, () => assert.deepEqual(amounts([[row]], row, "S$85", null), ["S$85"]));
  test(`${row} is never millions`, () => assert.deepEqual(amounts([[row]], row, "S$85,000,000", null), []));
}
test("a numbered cover is no age row", () => assert.deepEqual(amounts([["12\tPublic liability\tS$50M"]], "12\tPublic liability\tS$50M", "S$50,000,000", null), ["S$50,000,000"]));

for (const f of failures) console.error("FAIL", f);
console.log(`printed scale: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
