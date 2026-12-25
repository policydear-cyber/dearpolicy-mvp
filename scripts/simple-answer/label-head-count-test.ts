/** Scripted tests: a money word in a row's label makes its figure money only where the label's own head ends at it.
 * On a page that states its currency ("(S$)" over a table, "Currency: SGD"), "Hospital benefit days 90", "Benefit rate
 * 3.50", "Income benefit period (months) 24" and "Daily hospital income - days payable 60" were shown as S$90, S$3.50,
 * S$24 and S$60 (Test engineer, PR 1391 parity note). Sums whose labels also name a time or an age ("First year
 * premium", "Death benefit up to age 75", "Premium for the period ...") are shown as before. Made-up insurers, people and
 * documents. No model, database or network.
 *   npm run -s simple:label-head-count-test */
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
function ask(lines: string[], quote: string, amount: string) {
  const doc = { policyId: "p", name: "p.pdf", insurer: "Made-up Insurer", productName: "Made-up Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Chidi Okonkwo", linkedPeople: ["Chidi Okonkwo"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: lines.join("\n") }] };
  const house = { accountId: "61616161-6161-4616-8616-616161616161", currency: null, members: [{ name: "Chidi Okonkwo", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here is what it prints.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "What the schedule prints.", person: "Chidi Okonkwo", document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, ["How much is the cover?"]);
  const statements = (answer.statements ?? []) as Card[];
  return { cards: statements.filter((s) => s.amount).map((s) => s.amount!.text), leftOut: statements.some((s) => s.text === LEFT_OUT_AMOUNT) };
}
const shown = (r: ReturnType<typeof ask>, text: string) => { assert.deepEqual(r.cards, [text], JSON.stringify(r)); assert.equal(r.leftOut, false); };
const hidden = (r: ReturnType<typeof ask>) => { assert.deepEqual(r.cards, [], JSON.stringify(r)); assert.equal(r.leftOut, true); };
const PAGES: [string, (row: string) => string[]][] = [["a (S$) line", (row) => ["Cedar Mutual", "Benefit\tAmount", "(S$)", row]], ["a currency field", (row) => ["Cedar Mutual", "Currency: SGD", "Benefit\tAmount", row]]];
const COUNTS = ["Hospital benefit days\t90", "Benefit rate\t3.50", "Income benefit period (months)\t24", "Daily hospital income - days payable\t60", "Benefit (years)\t10", "Benefit age\t99", "Benefit units\t1,250.00",
  "Premium payment period\t10", "Benefit waiting days\t30", "Sum assured multiplier factor\t3", "Benefit no. of visits\t12", "Premium years\t20", "Benefit (%)\t50", "Sum assured (units)\t2,000", "Weeks payable\t52"];
const SUMS: [string, string][] = [["First year premium\t1,200.00", "S$1,200"], ["Premium for the period 01/01/2026 to 31/12/2026\t1,200.00", "S$1,200"], ["Death benefit up to age 75\t100,000", "S$100,000"], ["Sum assured at age 65\t100,000", "S$100,000"],
  ["Annual premium (20 years)\t1,200.00", "S$1,200"], ["Benefit per policy year\t50,000", "S$50,000"], ["Monthly benefit\t2,000", "S$2,000"], ["Policy year 3 benefit\t5,000", "S$5,000"], ["Total premium payable\t1,200.00", "S$1,200"],
  ["Term Life sum assured\t250,000", "S$250,000"], ["Survival benefit\t10,000", "S$10,000"], ["Maturity benefit (end of term)\t50,000", "S$50,000"], ["Yearly renewable term premium\t480.00", "S$480"], ["Waiting period benefit\t1,000", "S$1,000"],
  ["Premium (yearly)\t1,200.00", "S$1,200"], ["Benefit payable for 12 months\t1,000", "S$1,000"], ["Age 65 benefit\t100,000", "S$100,000"], ["Death benefit - before age 70\t100,000", "S$100,000"],
  ["Critical illness benefit (waiting period 90 days)\t50,000", "S$50,000"], ["Premium payable (months 1-12)\t100.00", "S$100"]];
for (const [name, page] of PAGES) {
  for (const row of COUNTS) test(`under ${name}, a count or a rate is left out: ${row.replace("\t", " | ")}`, () => hidden(ask(page(row), row, `S$${row.match(/\t([\d,.]+)/)![1]}`)));
  for (const [row, amount] of SUMS) test(`under ${name}, a sum is shown: ${row.replace("\t", " | ")}`, () => shown(ask(page(row), row, amount), amount));
}
test("under plan columns, the row's own label decides for every column", () => {
  const row = "Hospital benefit days\t90\t120";
  hidden(ask(["Cedar Mutual", "Benefit\tPlan A\tPlan B", "(S$)", row], row, "S$120"));
});
for (const [row, amount] of [["Family Income Benefit Plan\t100,000", "S$100,000"], ["Premium Waiver Benefit Term Rider\t250.00", "S$250"]])
  test(`a cover's own name with "plan" or "term" after its money word is a sum: ${row.replace("\t", " | ")}`, () => shown(ask(["Cedar Mutual", "Currency: SGD", "Benefit\tAmount", row], row, amount), amount));
for (const row of ["Cash benefit (nights)\t60 per year", "Income benefit (months)\t24 per year"])
  test(`a unit in the label's bracket stops a figure printed with its period: ${row.replace("\t", " | ")}`, () => hidden(ask(["Cedar Mutual", "Benefit\tAmount", "(S$)", row], row, `S$${row.match(/\t(\d+)/)![1]}`)));
test("a plain bracket does not", () => { const row = "Weekly income (temporary total disablement)\t500 per week, up to 52 weeks"; shown(ask(["Cedar Mutual", "Benefit\tAmount", "(S$)", row], row, "S$500"), "S$500"); });
for (const row of ["Physiotherapy per week\t3", "Home nursing per day\t8", "TCM per month\t4", "Dialysis per week\t3", "Limit per day\t6", "Maximum per stay\t30"])
  test(`a small figure for a period with no money word in its label is a count: ${row.replace("\t", " | ")}`, () => hidden(ask(["Cedar Mutual", "Benefit\tAmount", "(S$)", row], row, `S$${row.match(/\t(\d+)/)![1]}`)));
for (const [row, amount] of [["Hospital cash per day\t80", "S$80"], ["Daily allowance per day\t50", "S$50"], ["Room and board per day\t350", "S$350"], ["Benefit per day\t60", "S$60"], ["Recuperation allowance per stay\t300", "S$300"]])
  test(`a sum for a period is shown: ${row.replace("\t", " | ")}`, () => shown(ask(["Cedar Mutual", "Benefit\tAmount", "(S$)", row], row, amount), amount));
test("a schedule line of fields: the figure's own field decides, not the fields before it", () => {
  const line = "Plan Type: Harbour Flexi Plan  Benefit Term: 20  Sum Assured: 100,000.00";
  shown(ask(["Cedar Mutual", "Currency: SGD", "POLICY SCHEDULE", line], line, "S$100,000"), "S$100,000");
});
test("the same line's count field is left out", () => { const line = "Sum Assured: 100,000.00  Benefit Days: 90.00"; hidden(ask(["Cedar Mutual", "Currency: SGD", "POLICY SCHEDULE", line], line, "S$90")); });

// Words that say when or for whom a sum applies are not its unit (Test engineer, PR 1406: each was newly hidden).
for (const [row, amount] of [["Total premium this year\t1,200.00", "S$1,200"], ["Premium due this year\t1,200.00", "S$1,200"], ["Premium year 1\t1,200.00", "S$1,200"], ["Benefit during waiting period\t1,000", "S$1,000"],
  ["Juvenile benefit below age 5\t20,000", "S$20,000"]])
  for (const head of [["(S$)"], ["Currency: SGD"]]) test(`a sum with a time or age after its money word is shown under ${head[0]}: ${row.replace("\t", " | ")}`, () => shown(ask(["Cedar Mutual", ...head, "Benefit\tAmount", row], row, amount), amount));
for (const row of ["Benefit payout years\t10", "Premium term years\t20", "Benefit period\t24", "Benefit age\t85"])
  test(`a count after the money word is still left out: ${row.replace("\t", " | ")}`, () => hidden(ask(["Cedar Mutual", "(S$)", "Benefit\tAmount", row], row, `S$${row.match(/\t(\d+)/)![1]}`)));

// Real small sums on a "per day" row are money again (Test engineer, PR 1434: 34 of 59 were hidden); counts stay out.
const SMALL = (row: string) => ["Cedar Mutual", "Benefit\tAmount", "(S$)", row];
for (const [row, amount] of [["Room and board per day\t80", "S$80"], ["Ward charges per day\t90", "S$90"], ["Limit per day\t80", "S$80"], ["Companion bed per night\t60", "S$60"], ["Home nursing per day\t8.00", "S$8"], ["Physiotherapy fees per week\t20", "S$20"], ["Payout per month\t80", "S$80"], ["Travel delay per day\t20", "S$20"], ["Cover per day\t50", "S$50"]]) test(`a small sum per day is shown: ${row.replace("\t", " | ")}`, () => shown(ask(SMALL(row), row, amount), amount));
for (const row of ["Therapy hours per week\t40", "Meals per day\t3", "Counselling per month\t4", "Companion bed per night\t1", "Psychiatric treatment per stay\t30"]) test(`a count per day is left out: ${row.replace("\t", " | ")}`, () => hidden(ask(SMALL(row), row, `S$${row.split("\t")[1]}`)));

// A class, a type or a number of payments is no sum (review of PR 1434).
for (const row of ["Ward class per day\t1", "Room type per day\t2", "Room sharing per night\t2", "Ward beds per night\t4", "Minimum hours in ward per day\t6", "Payments per month\t12", "Instalments per month\t1", "Persons per night\t30", "Outpatient treatments per month\t20", "Maximum treatments per month\t20", "Hospital staff per day\t20"]) test(`a count beside a place or payment word is left out: ${row.replace("\t", " | ")}`, () => hidden(ask(SMALL(row), row, `S$${row.split("\t")[1]}`)));

// A sum of S$15 to S$24 a day under a limit's or a cover's own name (Test engineer, PR 1434 retest).
for (const row of ["Limit per day\t20", "Sublimit per day\t20", "Companion bed per night\t20", "Subsidy per day\t20", "Car rental per day\t20", "Medicine per month\t20", "ICU per day\t20", "Outpatient per month\t20", "Overseas hospital per day\t20", "Quarantine per day\t20", "Cover per day\t20"]) test(`a sum under S$25 a day is shown: ${row.replace("\t", " | ")}`, () => shown(ask(SMALL(row), row, "S$20"), "S$20"));

// A label headed by a thing one counts gives no sum, whatever money word follows it (chat loop probe, 25 Dec: each was shown as S$).
for (const row of ["Benefit: days\t90", "Days of benefit\t90", "Number of claims payable\t2", "Sessions payable per year\t20", "Hours of nursing benefit\t8", "Treatments covered\t6", "Trips insured\t4", "Persons insured\t3", "Adults insured\t2", "Children covered\t2",
  "Maximum age insured\t75", "Co-payment %\t10", "Units insured\t5", "Tablets per claim\t30", "Consultations payable\t5", "Weeks of income benefit\t104", "Discount % on premium\t5", "Hospital nights insured\t30"]) test(`a counted thing is left out: ${row.replace("\t", " | ")}`, () => hidden(ask(SMALL(row), row, `S$${row.split("\t")[1]}`)));
for (const row of ["Children\t500", "Children\t50", "Children covered\t500", "Children covered\t5,000", "Accidents insured\t500", "Outpatient visits benefit\t500", "Cash benefit payable\t90", "Medical expenses covered\t900", "Old age benefit\t500", "Claims excess\t50", "Benefits payable\t90", "Ambulance trips cost\t90", "Persons insured\t20.00", "Dental: children\t500"])
  test(`a sum is shown: ${row.replace("\t", " | ")}`, () => { const n = row.split("\t")[1].replace(".00", ""); shown(ask(SMALL(row), row, `S$${n}`), `S$${n}`); });

// A bare whole figure on a page that declares its currency ("Currency: SGD") was always left out as "not printed": it is
// shown where its row names money and its column is headed by a money word, and nowhere else (chat loop probe, 25 Dec).
const FIELD = (row: string, head = "Benefit\tAmount", extra: string[] = []) => ["Cedar Mutual", "Currency: SGD", ...extra, head, "Accidental death\t80,000", row];
for (const [row, n] of [["Hospital cash per day\t90", "90"], ["Daily hospital income\t100", "100"], ["Sum insured\t5000", "5,000"], ["Deductible\t500", "500"], ["Ambulance fee\t80", "80"], ["Death benefit per child\t5000", "5,000"]]) test(`a bare sum is shown: ${row.replace("\t", " | ")}`, () => shown(ask(FIELD(row), row, `S$${n}`), `S$${n}`));
for (const row of ["Hospital cash days\t90", "Persons insured\t3", "Number of claims\t2", "Policy no\t48213", "Renewal premium\t2027", "Sum insured\t2030", "Benefit percentage\t80", "Postal code\t48583", "Overseas hospital cash (RM)\t500"]) test(`not a sum: ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row), row, `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`)));
for (const head of ["Benefit\tDays", "Benefit\tLimit (days)", "Benefit\tUnits", "Benefit\tCo-pay %", "Benefit\tPoints", "Benefit\tClass", "Benefit\tPriority"]) test(`under "${head.replace("\t", " | ")}" a bare figure is no sum`, () => hidden(ask(FIELD("Hospital cash\t90", head), "Hospital cash\t90", "S$90")));
test("nor on a page that prints a scale", () => hidden(ask(FIELD("Sum insured\t500", "Benefit\tAmount", ["Figures in thousands"]), "Sum insured\t500", "S$500")));
test("nor with a second figure on its row", () => hidden(ask(FIELD("Hospital cash\t90\t365", "Benefit\tAmount\tDays"), "Hospital cash\t90\t365", "S$365")));
test("nor with its unit in the next cell", () => hidden(ask(FIELD("Hospital cash\t90\tdays"), "Hospital cash\t90\tdays", "S$90")));
test("nor with no heading above it", () => hidden(ask(["Cedar Mutual", "Currency: SGD", "Hospital cash\t90"], "Hospital cash\t90", "S$90")));
test("nor past a line that ends the table", () => hidden(ask(FIELD("Hospital cash\t90", "Benefit\tAmount\nAccidental death\t80,000\nHOW MANY DAYS ARE COVERED"), "Hospital cash\t90", "S$90")));

// Under an "Amount" column a few whole labels are sums at any size; under any other column, or with a count in the label, not.
const SMALL_SUMS = ["Daily benefit\t60", "Daily hospital benefit\t80", "Benefit amount\t90", "Premium per month\t45", "Taxi fare per trip\t30", "Medicine per visit limit\t30", "Physiotherapy limit per visit\t60"];
for (const row of SMALL_SUMS) {
  const sum = `S$${row.split("\t")[1]}`;
  test(`a small sum is shown: ${row.replace("\t", " | ")}`, () => shown(ask(FIELD(row), row, sum), sum));
  for (const head of ["Benefit\tLimit", "Benefit\tCover", "Benefit\tAmount of days", "Benefit\tVisits"]) test(`but not under "${head.replace("\t", " | ")}": ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row, head), row, sum)));
  test(`nor where the page prints a scale: ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row, "Benefit\tAmount", ["Figures in thousands"]), row, sum)));
}
for (const row of ["Limit per day\t10", "Co-payment\t10", "Daily benefit days\t60", "Daily benefit (days)\t60", "Daily benefit period\t60", "Premium term\t20", "Premium per month (RM)\t45", "Doctor visits\t12", "Doctor visit limit\t50", "Doctor visit limit per year\t12", "Physiotherapy limit\t10", "Medicine per month\t30", "Benefit amount multiple\t24", "Premium payable until age\t65"]) test(`still no sum: ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row), row, `S$${row.split("\t")[1]}`)));

// Under 1,000 a "Limit" or "Cover" column may hold days or a share: only a cost, or cash by the day or week, is a sum there.
for (const head of ["Benefit\tLimit", "Item\tCover", "Benefit\tBenefit"]) {
  for (const row of ["Accident cover\t365", "Overseas cover\t180", "Cover per trip\t180", "Daily limit\t180", "Cover per week\t168", "Income benefit\t75", "Monthly income\t60", "Survival benefit\t100", "Premiums paid\t120", "Benefit payout\t120"]) test(`under "${head.replace("\t", " | ")}" no sum: ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row, head), row, `S$${row.split("\t")[1]}`)));
  for (const row of ["Hospital cash per day\t90", "Daily hospital income\t150", "Weekly income\t250", "Ambulance fee\t80", "Policy excess\t100", "Dental expenses\t300", "Surgical benefit\t7500"]) test(`under "${head.replace("\t", " | ")}" a sum: ${row.replace("\t", " | ")}`, () => shown(ask(FIELD(row, head), row, `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`), `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`));
}
for (const row of ["Fracture benefit\t8000", "Death benefit per child\t5000"]) test(`under "Sum insured" a sum: ${row.replace("\t", " | ")}`, () => shown(ask(FIELD(row, "Benefit\tSum insured"), row, `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`), `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`));

// Counts, months, shares and areas under an "Amount" column (review of PR 1479).
for (const row of ["Lives insured\t150", "Building area insured\t900", "Income benefit\t24", "Disability income\t60", "TPD benefit\t100", "Sum insured\t100", "Hospital cash limit\t365", "Hospital cash per disability\t730", "Disability income\t180", "Accident cover\t365", "Overseas cover\t180", "Cover per trip\t180"]) test(`under "Amount" no sum: ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row), row, `S$${row.split("\t")[1]}`)));
for (const row of ["Weekly income\t100", "Specialist fee\t45", "Fracture benefit\t8000", "Daily hospital income\t150", "Accidental death\t20000"]) { const sum = `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`; test(`under "Amount" a sum: ${row.replace("\t", " | ")}`, () => shown(ask(FIELD(row), row, sum), sum)); }
test("under a premium column a small premium is shown", () => shown(ask(FIELD("Hospital premium\t240", "Plan\tPremium"), "Hospital premium\t240", "S$240"), "S$240"));

// Only a label on the closed list is a sum, at any size and under any money column (Test engineer, PR 1479).
const bare = (row: string) => `S$${Number(row.split("\t")[1]).toLocaleString("en-US")}`;
for (const head of ["Benefit\tAmount", "Benefit\tSum insured", "Benefit\tLimit"]) for (const row of ["Workers insured\t3000", "Persons covered\t1500", "Students covered\t2400", "Group policy\t7001", "Land size\t5000", "Property size\t1250", "Vehicles insured\t150", "Workers insured\t120", "Maturity benefit\t105", "Hospital cover\t120", "Sum insured\t2049", "Hospital cash limit\t500"]) test(`under "${head.split("\t")[1]}" no sum: ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row, head), row, bare(row))));
for (const row of ["Deductible\t3", "Daily cash\t365", "Outpatient expenses\t12"]) test(`may be days under "Limit": ${row.replace("\t", " | ")}`, () => hidden(ask(FIELD(row, "Benefit\tLimit"), row, bare(row))));
for (const row of ["Deductible\t20", "Annual limit\t50000", "Medical expenses\t1500", "Critical illness benefit\t30000", "Cash benefit each day\t50", "Annual premium\t420"]) test(`a sum under "Amount": ${row.replace("\t", " | ")}`, () => shown(ask(FIELD(row), row, bare(row)), bare(row)));
// The page around the row can say its figure is something else.
const SUM_ROW = "Sum insured\t5000";
for (const line of ["All figures are in units of cover; one unit is S$1,000.", "All benefits are shown as a percentage of the salary.", "Deductibles are expressed in days.", "Amounts are per S$1,000 sum insured.", "Section B - Waiting periods (days)", "Section B - Malaysia (amounts in RM)", "Figures below are numbers of days."]) test(`not beside "${line}"`, () => hidden(ask(["Cedar Mutual", "Currency: SGD", line, "Benefit\tAmount", SUM_ROW], SUM_ROW, "S$5,000")));
const page = (...rows: string[]) => ["Cedar Mutual", "Currency: SGD", ...rows];
test("the control is shown", () => shown(ask(page("Benefit\tAmount", SUM_ROW), SUM_ROW, "S$5,000"), "S$5,000"));
test("not where the row is printed twice", () => hidden(ask(page("Benefit\tAmount", SUM_ROW, "Plan B\tAmount", SUM_ROW), SUM_ROW, "S$5,000")));
test("not with a third cell", () => hidden(ask(page("Benefit\tAmount\tUnit", "Sum insured\t5000\tpoints"), "Sum insured\t5000\tpoints", "S$5,000")));
test("not with a third cell under a heading of two", () => hidden(ask(page("Benefit\tAmount", "Sum insured\t5000\tdays"), "Sum insured\t5000\tdays", "S$5,000")));
test("not under a heading of three cells", () => hidden(ask(page("Benefit\tAmount\tUnit", SUM_ROW), SUM_ROW, "S$5,000")));
test("not under a sub-heading that holds a digit", () => hidden(ask(page("Benefit\tAmount", "Waiting periods in days\tsee clause 4", SUM_ROW), SUM_ROW, "S$5,000")));
for (const column of ["Value", "Code", "Amount (points)", "Limit (days)", "Number"]) test(`not under a column headed "${column}"`, () => hidden(ask(page(`Benefit\t${column}`, SUM_ROW), SUM_ROW, "S$5,000")));
test("not on a page that states no currency", () => hidden(ask(["Cedar Mutual", "Benefit\tAmount", SUM_ROW], SUM_ROW, "S$5,000")));
test("not as a code with a leading zero", () => hidden(ask(page("Benefit\tAmount", "Sum insured\t05000"), "Sum insured\t05000", "S$5,000")));

// The same said in a row of cells, above the table or below it (review of PR 1479).
for (const line of ["Section B\tAmounts in RM", "Unit value\tS$10"]) {
  test(`not below the row "${line.replace("\t", " | ")}"`, () => hidden(ask(page(line, "Benefit\tAmount", SUM_ROW), SUM_ROW, "S$5,000")));
  test(`nor above it: "${line.replace("\t", " | ")}"`, () => hidden(ask(page("Benefit\tAmount", SUM_ROW, line), SUM_ROW, "S$5,000")));
}
test("a rider's row in cells changes nothing", () => shown(ask(page("Section B\tPersonal accident", "Benefit\tAmount", SUM_ROW), SUM_ROW, "S$5,000"), "S$5,000"));

// A note that explains the figures counts in a row of cells as well as on a line (Test engineer, PR 1479).
for (const [row, amount] of [[SUM_ROW, "S$5,000"], ["Deductible\t20", "S$20"]] as const) for (const note of ["*\tDeductible is 20% of each claim", "Note\tAll benefits are a percentage of the sum insured", "Basis\t% of sum insured", "One unit\tS$1,000",
  "Basis\tUnits of S$1,000", "Figures\tin days", "Deductible type\tDays", "Sums insured are times annual salary.", "The excess is the first 14 days of each claim."]) {
  test(`${row.replace("\t", " | ")}, not above "${note.replace("\t", " | ")}"`, () => hidden(ask(page("Benefit\tAmount", row, note), row, amount)));
  test(`${row.replace("\t", " | ")}, nor below it: "${note.replace("\t", " | ")}"`, () => hidden(ask(page(note, "Benefit\tAmount", row), row, amount)));
}
test("a deductible beside plain rows is still a sum", () => shown(ask(page("Section B\tPersonal accident", "Benefit\tAmount", "Deductible\t20"), "Deductible\t20", "S$20"), "S$20"));

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`label-head-count: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
