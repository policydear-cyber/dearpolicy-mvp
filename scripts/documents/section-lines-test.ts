/** Scripted tests (no model, no spend): a table whose rows are grouped by section lines ("Section A", "Outpatient
 * benefits") goes on under its own heading, so every plan's amount is read under its plan. A line that starts something
 * else ends it. Every document here is made up. Run: node --import tsx scripts/documents/section-lines-test.ts */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";

let passed = 0, failed = 0;
const test = (name: string, run: () => void) => { try { run(); passed++; console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n${(e as Error).message}`); } };
const rows = (lines: string[]) => benefitRowsFromText(lines.join("\n")).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);
const HEAD = "Benefit\tPlan A\tPlan B", ONE = ["Dental\tS$500\tS$900", "Optical\tS$300\tS$400"], TWO = ["Surgery\tS$5,000\tS$6,000", "Scans\tS$700\tS$800"];
const FIRST = ["Dental|S$500|Plan A", "Dental|S$900|Plan B", "Optical|S$300|Plan A", "Optical|S$400|Plan B"], SECOND = ["Surgery|S$5,000|Plan A", "Surgery|S$6,000|Plan B", "Scans|S$700|Plan A", "Scans|S$800|Plan B"];

test("L1 section lines straight under the heading and between the rows keep every plan", () => {
  for (const line of ["Section A", "Section 2 Travel inconvenience", "Part B - Hospital", "Outpatient benefits", "Accident cover", "Medical expenses overseas"]) {
    assert.deepEqual(rows([HEAD, line, ...ONE, ...TWO]), [...FIRST, ...SECOND], `under the heading: ${line}`);
    assert.deepEqual(rows([HEAD, ...ONE, line, ...TWO]), [...FIRST, ...SECOND], `between rows: ${line}`);
  }
});
test("L2 the currency of a heading, a column or the page reaches past a section line", () => {
  assert.deepEqual(rows(["Benefit\tSum assured (RM)", "Section A", "Dental\t500", "Section B", "Surgery\t5,000"]), ["Dental|RM500|", "Surgery|RM5,000|"]);
  assert.deepEqual(rows(["Benefit\tLimit", "Section A", "Dental\t£\t500", "Optical\t£\t300", "Section B: Accident", "Surgery\t£\t5,000"]), ["Dental|£500|", "Optical|£300|", "Surgery|£5,000|"]);
  assert.deepEqual(rows(["All amounts are in S$", "Benefit\tClassic\tDeluxe", "Main benefits", "Dental\t500\t900", "Section B", "Surgery\t5,000\t6,000"]), ["Dental|S$500|Classic", "Dental|S$900|Deluxe", "Surgery|S$5,000|Classic", "Surgery|S$6,000|Deluxe"]);
});
test("L3 a line that heads other money, a plan or a person does not carry the plans on", () => {
  for (const line of ["Annual premiums", "Premium for outpatient benefits", "Claims paid", "Medical claims paid", "Surrender values", "Accident plan C", "Deductibles", "Benefits not covered", "Mei Okafor"])
    assert.deepEqual(rows([HEAD, ...ONE, line, ...TWO]).filter((row) => /Surgery.*Plan|Scans.*Plan/.test(row)), [], line);
  assert.ok(!rows(["Benefit\tSum assured (S$)", "Death\t100,000", "Fund values", "Growth\t1,234"]).some((row) => /1,234/.test(row)));
  assert.ok(!rows(["Benefit\tSum assured (S$)", "Death\t100,000", "Accident details", "Report\t1,234"]).some((row) => /1,234/.test(row)), "two cells a row: only a line that calls itself a section");
});
test("L4 a new heading after a section line sets its own plans", () => {
  assert.deepEqual(rows([HEAD, ...ONE, "Section B", "Benefit\tSilver\tGold", "Surgery\tS$5,000\tS$6,000"]), [...FIRST, "Surgery|S$5,000|Silver", "Surgery|S$6,000|Gold"]);
});

console.log(`section lines: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
