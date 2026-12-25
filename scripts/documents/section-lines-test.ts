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
  for (const line of ["Section A", "Section 2 Travel inconvenience", "Part B - Hospital", "Outpatient benefits", "Accident cover", "Medical expenses overseas", "Hospital benefits (continued)", "Section B (cont'd)", "Hospital benefits cont.", "Table of benefits (Cont.)", "(continued)", "Schedule of benefits (continued)"]) {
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
  for (const line of ["Annual premiums", "Premium for outpatient benefits", "Claims paid", "Medical claims paid", "Surrender values", "Accident plan C", "Deductibles", "Benefits not covered", "Mei Okafor", "Schedule of benefits", "Annual premiums (continued)", "Table of premiums (cont.)", "Claims paid cont."])
    assert.deepEqual(rows([HEAD, ...ONE, line, ...TWO]).filter((row) => /Surgery.*Plan|Scans.*Plan/.test(row)), [], line);
  assert.ok(!rows(["Benefit\tSum assured (S$)", "Death\t100,000", "Fund values", "Growth\t1,234"]).some((row) => /1,234/.test(row)));
  assert.ok(!rows(["Benefit\tSum assured (S$)", "Death\t100,000", "Accident details", "Report\t1,234"]).some((row) => /1,234/.test(row)), "two cells a row: only a line that calls itself a section");
});
test("L4 a new heading after a section line sets its own plans", () => {
  assert.deepEqual(rows([HEAD, ...ONE, "Section B", "Benefit\tSilver\tGold", "Surgery\tS$5,000\tS$6,000"]), [...FIRST, "Surgery|S$5,000|Silver", "Surgery|S$6,000|Gold"]);
});
test("L5 a line with a bracket, a currency, a unit or a scale ends the table: nothing under it takes the heading's currency (Critic 2)", () => {
  for (const heading of ["Benefit\tPlan A (S$)\tPlan B (S$)", "Benefit\tLimit (S$)"]) for (const line of ["Overseas medical expenses (US$)", "Section 2 Overseas (US$)", "Hospital benefit (days)", "Accident cover (in thousands)", "Accident cover, times salary"]) {
    const two = heading.split("\t").length === 3, row = (label: string, a: string, b: string) => [label, a, ...(two ? [b] : [])].join("\t");
    const got = rows([heading, row("Dental", "500", "900"), line, row("Medical", "9,000", "8,000"), row("Death", "120", "200")]);
    assert.ok(got.some((r) => r.startsWith("Dental|S$500")) && !got.some((r) => /9,000|8,000|\$120|\$200/.test(r)), `${heading}, ${line}\n${got.join("\n")}`);
  }
});
test("L6 the title of another table does not put its rows under this table's plans (Critic 2)", () => {
  for (const line of ["Section C: Discounts", "Section D Limits used", "Section E - What you pay", "Your share of medical expenses", "Co-insurance for medical treatment", "Treatment prices", "Hospital services price list", "Dental expenses you incurred",
    "Your medical expenses this year", "Medical history", "Previous cover", "Projected death benefit", "Benefits of a competitor", "Benefits under Kestrel Gold", "Medical cover for Jon Okafor", "Cover for spouse"])
    assert.deepEqual(rows([HEAD, ...ONE, line, ...TWO]).filter((row) => /\|Plan [AB]$/.test(row)), FIRST, line);
});

console.log(`section lines: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
