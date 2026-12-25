/** Scripted tests (no model, no spend): the details a schedule prints in a grid above its table ("Policy No | A123 | Plan
 * | Gold") are not the table's heading, so every amount keeps its own plan; a heading printed again is not a row.
 * Every document here is made up. Run: node --import tsx scripts/documents/detail-rows-test.ts */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";

let passed = 0, failed = 0;
const test = (name: string, run: () => void) => { try { run(); passed++; console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n${(e as Error).message}`); } };
const rows = (lines: string[]) => benefitRowsFromText(lines.join("\n")).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);
const PLANS = ["Benefit\tPlan A\tPlan B", "Dental\tS$500\tS$900", "Surgery\tS$60,000\tS$80,000"];
const PLAN_ROWS = ["Dental|S$500|Plan A", "Dental|S$900|Plan B", "Surgery|S$60,000|Plan A", "Surgery|S$80,000|Plan B"];
const TWO = ["Benefit\tSum assured", "Death\tRM100,000", "Accident\tRM50,000", "Hospital cash\tRM150"];
const TWO_ROWS = ["Death|RM100,000|", "Accident|RM50,000|", "Hospital cash|RM150|"];

const DETAILS = [["Policy No\tA123\tPlan\tGold"], ["Policy number:\tHX-22-B\tStatus:\tIn force"], ["Issue date\t1 Jan 2026\tExpiry date\t1 Jan 2046"], ["Currency\tSGD\tPolicy term\t20 years"], ["Name\tMei Okafor\tGender\tFemale"],
  ["Life assured\tMei Okafor\tPayment mode\tMonthly", "Policy No\tA123\tPlan\tGold"], ["Policy No\tA123\tPlan\tGold", "Life assured\tMei Okafor\tAge\t34"], ["Policyholder\tMei Okafor\tDate of birth\t2 May 1991\tOccupation\tNurse"]];
test("G1 a table of plans under a grid of policy details keeps its plans", () => { for (const above of DETAILS) assert.deepEqual(rows([...above, ...PLANS]), PLAN_ROWS, above.join(" / ")); });
test("G2 a two-column table under a grid of policy details gives its amounts under no plan", () => { for (const above of DETAILS) assert.deepEqual(rows([...above, ...TWO]), TWO_ROWS, above.join(" / ")); });
test("G3 a real heading row of plans, people or measures is still the heading", () => {
  assert.deepEqual(rows(["Plan type\tSilver\tGold\tPlatinum", "Dental\tS$500\tS$900\tS$1,000"]), ["Dental|S$500|Silver", "Dental|S$900|Gold", "Dental|S$1,000|Platinum"]);
  assert.deepEqual(rows(["Name of insured\tMei Okafor\tJon Okafor\tAda Okafor", "Death\tS$1,000\tS$2,000\tS$3,000"]).length, 3);
  assert.ok(rows(["Cover\tBasic\tPlan\tExtra", "Dental\tS$500\tS$900\tS$1,000"]).includes("Dental|S$500|Basic"));
});
test("G4 a grid with amounts straight under it is left as it was", () => {
  assert.equal(rows(["Plan\tSilver\tPlan\tGold", "Dental\tS$500\tDental\tS$900", "Surgery\tS$600\tSurgery\tS$950"]).filter((row) => /S\$/.test(row)).length > 0, true);
});
test("G6 two people or two plans side by side keep whose amount is whose", () => {
  assert.deepEqual(rows(["Name\tMei\tName\tJon", "Benefit\tSum assured\tPremium\tSum assured", "Death\tS$1,000\tS$20\tS$2,000"]).filter((row) => row.startsWith("Death")).map((row) => row.split("|").slice(1).join("|")).filter((row) => /1,000|2,000/.test(row)), ["S$1,000|Mei", "S$2,000|Jon"]);
  const plans = rows(["Plan\tSilver\tPlan\tGold", "Benefit\tLimit\tBenefit\tLimit", "Dental\tS$500\tDental\tS$900"]);
  assert.ok(plans.includes("Dental|S$500|Silver") && plans.includes("Dental|S$900|Gold"), plans.join("\n"));
});
test("G5 the heading printed again is not a benefit, with or without \"(continued)\"", () => {
  assert.deepEqual(rows([...TWO, "Benefit\tSum assured", "Critical illness\tRM70,000"]), [...TWO_ROWS, "Critical illness|RM70,000|"]);
  assert.deepEqual(rows([...TWO, "Benefit (continued)\tSum assured", "Critical illness\tRM70,000"]), [...TWO_ROWS, "Critical illness|RM70,000|"]);
  assert.deepEqual(rows([...PLANS, "Benefit (cont'd)\tPlan A\tPlan B", "Maternity\tS$700\tS$800"]), [...PLAN_ROWS, "Maternity|S$700|Plan A", "Maternity|S$800|Plan B"]);
});

console.log(`detail rows: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
