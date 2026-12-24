/** Two tables printed one straight under the other. Rows of the second were read as rows of the first, so a person's
 * sum insured took a plan name printed nowhere near it. Made-up documents, any insurer and currency. [scripted] */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";

let passed = 0, failed = 0;
function test(name: string, run: () => void) {
  try { run(); passed++; console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${(error as Error).message}`); }
}
const rows = (lines: string[]) => benefitRowsFromText(lines.join("\n")).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);
const PLANS = ["Benefit\tPlan A\tPlan B", "Accidental death\tS$100,000\tS$200,000", "Medical expenses\tS$2,000\tS$4,000"];
const PLAN_ROWS = ["Accidental death|S$100,000|Plan A", "Accidental death|S$200,000|Plan B", "Medical expenses|S$2,000|Plan A", "Medical expenses|S$4,000|Plan B"];

test("S1 a people table under a plan table takes no plan name", () => {
  const got = rows([...PLANS, "Insured person\tCover\tSum insured", "Tan Wei Ming\tPersonal accident\tS$100,000", "Lim Mei Ling\tPersonal accident\tS$200,000"]);
  assert.deepEqual(got.slice(0, 4), PLAN_ROWS);
  assert.ok(got.length > 4, "the second table is still read");
  for (const row of got.slice(4)) assert.doesNotMatch(row, /Plan [AB]/, row);
  assert.ok(got.every((row) => !row.startsWith("Insured person|")), "the second heading is not a benefit row");
});
test("S2 a plan table under a people table: plan names only on its own rows", () => {
  const got = rows(["Name\tRelationship\tSum insured", "Aroha Ngata\tSpouse\tNZ$50,000", "Kiri Ngata\tChild\tNZ$10,000", "Benefit\tSilver\tGold", "Hospital cash\tNZ$100\tNZ$200", "Dental\tNZ$500\tNZ$900"]);
  assert.ok(got.includes("Hospital cash|NZ$100|Silver") && got.includes("Dental|NZ$900|Gold"), got.join("\n"));
  for (const row of got.filter((r) => /Ngata/.test(r))) assert.doesNotMatch(row, /Silver|Gold/, row);
  assert.ok(got.every((row) => !row.startsWith("Benefit|")), "the second heading is not a benefit row");
});
test("S3 a repeated heading with other columns starts its own table", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Accidental death\tUS$100,000\tUS$200,000", "Benefit\tPer trip\tPer year", "Baggage delay\tUS$200\tUS$1,000"]);
  assert.deepEqual(got, ["Accidental death|US$100,000|Plan A", "Accidental death|US$200,000|Plan B", "Baggage delay|US$200|Per trip", "Baggage delay|US$1,000|Per year"]);
});
test("S4 the same heading printed again (a table carried over a page) keeps its plans and adds no row", () => {
  const got = rows([...PLANS, "Benefit\tPlan A\tPlan B", "Dental\tS$500\tS$900"]);
  assert.deepEqual(got, [...PLAN_ROWS, "Dental|S$500|Plan A", "Dental|S$900|Plan B"]);
});
test("S5 a row of words inside one table changes nothing", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Accidental death\tS$100,000\tS$200,000", "Ward type\tPrivate\tClass A", "Dental\tS$500\tS$900", "Optical\t-\tS$300"]);
  assert.ok(got.includes("Dental|S$500|Plan A") && got.includes("Dental|S$900|Plan B") && got.includes("Optical|S$300|Plan B"), got.join("\n"));
  assert.ok(got.every((row) => !/\|(?:Private|Class A)$/.test(row)), "no plan is renamed by a row of words");
});
test("S6 worded rows at the foot of a table stay in it", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Accidental death\tS$100,000\tS$200,000", "Medical expenses\tS$2,000\tS$4,000", "Dental\tS$500\tS$900", "Ward type\tPrivate\tClass A", "Room\tSingle\tShared"]);
  assert.ok(got.includes("Room|Single|Plan A") && got.includes("Ward type|Class A|Plan B"), got.join("\n"));
});
test("S7 one plan with dashes below a worded row is still the same table", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Death\tRM100,000\tRM200,000", "Area of cover\tMalaysia\tWorldwide", "Evacuation\t-\tRM50,000", "Repatriation\t-\tRM20,000"]);
  assert.ok(got.includes("Evacuation|RM50,000|Plan B") && got.includes("Repatriation|RM20,000|Plan B"), got.join("\n"));
});
test("S9 a row of words, then rows where one plan has words and another an amount, is one table (Critic 2)", () => {
  for (const none of ["Not available", "Optional"]) {
    const got = rows(["Benefit\tPlan A\tPlan B", "Death\tS$100,000\tS$200,000", "Medical\tS$2,000\tS$4,000", "Ward type\tPrivate\tClass A", `Dental\t${none}\tS$500`, `Optical\t${none}\tS$300`]);
    assert.ok(got.includes("Dental|S$500|Plan B") && got.includes("Optical|S$300|Plan B") && got.includes(`Dental|${none}|Plan A`), got.join("\n"));
    assert.ok(got.every((row) => !/\|(?:Private|Class A)$/.test(row)), got.join("\n"));
  }
});
test("S10 four plans: a worded row never renames a plan (Critic 2)", () => {
  const got = rows(["Benefit\tBasic\tPlus\tPremier", "Death\tS$50,000\tS$100,000\tS$200,000", "Region\tAsia\tAsia\tWorldwide", "Evacuation\tExcluded\tExcluded\tS$1,000,000"]);
  assert.ok(got.includes("Evacuation|S$1,000,000|Premier"), got.join("\n"));
  assert.ok(got.every((row) => !/\|(?:Asia|Worldwide)$/.test(row)), got.join("\n"));
});
test("S11 a worded row whose name could head a column is still a row", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Death\t€100,000\t€200,000", "Medical\t€2,000\t€4,000", "Coverage\tEurope\tWorldwide", "Evacuation\tExcluded\t€50,000", "Repatriation\tExcluded\t€20,000"]);
  assert.ok(got.includes("Evacuation|€50,000|Plan B") && got.includes("Repatriation|€20,000|Plan B"), got.join("\n"));
});
test("S12 a plan or ward called Premium, and a Member row, never start a table (Critic 2)", () => {
  for (const middle of ["Ward type\tStandard\tPremium", "Member\tEmployee only\tEmployee and family", "Name of plan\tEssential\tPremier", "Rider\tIncluded\tIncluded", "Entry age\tMaximum 65\tMaximum 70"]) {
    const got = rows(["Benefit\tPlan A\tPlan B", "Death\tS$100,000\tS$200,000", "Medical\tS$2,000\tS$4,000", middle, "Dental\tNot available\tS$500", "Optical\tNot available\tS$300"]);
    assert.ok(got.includes("Dental|S$500|Plan B") && got.includes("Optical|S$300|Plan B"), `${middle}\n${got.join("\n")}`);
  }
});
test("S13 a riders table under a plan table keeps its own headings", () => {
  const got = rows([...PLANS, "Rider\tAnnual limit\tAnnual premium", "Dental care\tS$500\tS$120"]);
  assert.deepEqual(got.slice(0, 4), PLAN_ROWS);
  assert.ok(got.includes("Dental care|S$500|Annual limit"), got.join("\n"));
});
test("S14 a table that opens with rows of words keeps its plan names", () => {
  for (const words of [["Ward type\tPrivate\tClass A"], ["Ward type\tPrivate\tClass A", "Area of cover\tAsia\tWorldwide"]]) {
    const got = rows(["Benefit\tPlan A\tPlan B", ...words, "Death\tS$100,000\tS$200,000"]);
    assert.ok(got.includes("Death|S$100,000|Plan A") && got.includes("Death|S$200,000|Plan B"), got.join("\n"));
    assert.ok(got.every((row) => !/\|(?:Private|Class A|Asia|Worldwide)$/.test(row)), got.join("\n"));
  }
});
test("S15 sentences laid out in columns over one amount are still not a table", () => {
  const got = rows(["Monthly payouts\tYear that new payouts start\tFixed monthly payout", "Your payouts are worked out each year.\tThe year is the calendar year in which\tThe amount shown is before any bonus.", "They depend on the options you chose.\tyou reach the payout age you selected.\tIt may be lower if you withdraw early.", "Payout\t2026\t$689"]);
  assert.ok(got.every((row) => !/\|(?:Year that new payouts start|Fixed monthly payout)$/.test(row)), got.join("\n"));
});
test("S16 a rider sub-heading inside a plan table keeps the plans (Test engineer)", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Death\tS$100,000\tS$200,000", "Rider\tSum insured\tSum insured", "Critical illness\tS$50,000\tS$80,000"]);
  assert.ok(got.includes("Critical illness|S$50,000|Plan A") && got.includes("Critical illness|S$80,000|Plan B"), got.join("\n"));
  for (const middle of ["Description\tStandard\tEnhanced", "Item\tCovered\tCovered", "Benefit period\t365 days\t730 days", "Insured person\tAdult\tAdult and child", "Particulars of cover\tAs charged\tAs charged"]) {
    const one = rows(["Benefit\tPlan A\tPlan B", "Death\tS$100,000\tS$200,000", middle, "Critical illness\tS$50,000\tS$80,000"]);
    assert.ok(one.includes("Critical illness|S$50,000|Plan A") && one.includes("Critical illness|S$80,000|Plan B"), `${middle}\n${one.join("\n")}`);
  }
});
test("S8 a single table reads as before", () => assert.deepEqual(rows(PLANS), PLAN_ROWS));

console.log(`stacked tables: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
