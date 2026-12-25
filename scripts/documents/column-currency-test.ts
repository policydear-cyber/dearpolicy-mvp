/** A column whose heading prints its currency states it for the bare figures under it. "Benefit | Sum assured (S$)"
 * over "Death | 100,000" gave no benefit at all: a figure with no currency of its own was never read as an amount.
 * Made-up documents, any insurer and currency. [scripted] */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";

let passed = 0, failed = 0;
function test(name: string, run: () => void) {
  try { run(); passed++; console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${(error as Error).message}`); }
}
const read = (lines: string[]) => benefitRowsFromText(lines.join("\n"));
const rows = (lines: string[]) => read(lines).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);

test("H1 a two-column schedule with the currency in its heading reads every benefit in that currency", () => {
  assert.deepEqual(rows(["Benefit\tSum assured (S$)", "Death\t100,000", "Total and permanent disability\t100,000.00"]),
    ["Death|S$100,000|", "Total and permanent disability|S$100,000.00|"]);
  assert.deepEqual(rows(["Benefit\tAmount (RM)", "Hospital room and board\t250", "Surgical fees\t20,000"]),
    ["Hospital room and board|RM250|", "Surgical fees|RM20,000|"]);
  assert.deepEqual(rows(["Cover\tLimit (in £)", "Dental\t500", "Optical\t150"]), ["Dental|£500|", "Optical|£150|"]);
});
test("H2 each plan column takes its own heading's currency", () => {
  assert.deepEqual(rows(["Benefit\tPlan A (US$)\tPlan B (US$)", "Dental\t500\t900", "Optical\t150\t300"]),
    ["Dental|US$500|Plan A (US$)", "Dental|US$900|Plan B (US$)", "Optical|US$150|Plan A (US$)", "Optical|US$300|Plan B (US$)"]);
  const mixed = rows(["Benefit\tLocal plan (HK$)\tWorldwide plan (US$)", "Hospital cash\t800\t100", "Surgery\t60,000\t8,000"]);
  assert.deepEqual(mixed, ["Hospital cash|HK$800|Local plan (HK$)", "Hospital cash|US$100|Worldwide plan (US$)", "Surgery|HK$60,000|Local plan (HK$)", "Surgery|US$8,000|Worldwide plan (US$)"]);
});
test("H3 the line kept as evidence is the line as printed, with no currency added", () => {
  const [death] = read(["Benefit\tSum assured (S$)", "Death\t100,000"]);
  assert.equal(death.line, "Death\t100,000");
});
test("H4 a heading that scales its figures is not read: the figure is never taken at face value", () => {
  for (const heading of ["Sum assured (S$'000)", "Sum assured (S$ million)", "Sum assured (in thousands of S$)", "Sum assured (S$000)"])
    assert.deepEqual(rows([`Benefit\t${heading}`, "Death\t100", "Total and permanent disability\t100"]), [], heading);
});
test("H5 a column with no currency in its heading is left as it was, beside one that has it", () => {
  const got = rows(["Benefit\tLimit (€)\tWaiting period", "Dental\t500\t90 days", "Optical\t150\tNone"]);
  assert.ok(got.includes("Dental|€500|Limit (€)") && got.includes("Optical|€150|Limit (€)"), got.join("\n"));
  assert.ok(!got.some((row) => /\|€90|\|€None/.test(row)), got.join("\n"));
  assert.deepEqual(rows(["Benefit\tSum insured", "Death\t100,000.00", "TPD\t100,000.00"]), []);
});
test("H6 a figure that prints its own currency keeps it, whatever the heading says", () => {
  assert.deepEqual(rows(["Benefit\tSum assured (S$)", "Death\tUS$100,000", "Accidental death\t50,000"]), ["Death|US$100,000|", "Accidental death|S$50,000|"]);
});
test("H7 the heading's currency ends with its table: the next heading row sets its own", () => {
  assert.deepEqual(rows(["Benefit\tSum assured (S$)", "Death\t100,000", "Benefit\tLimit (US$)", "Dental\t500"]), ["Death|S$100,000|", "Dental|US$500|"]);
  assert.deepEqual(rows(["Benefit\tSum assured (A$)", "Death\t100,000", "Notes to the schedule", "Reference\t20,417"]), ["Death|A$100,000|"]);
});
test("H8 what the household pays stays out, with its currency in the heading too", () => {
  assert.deepEqual(rows(["Benefit\tPremium payable (S$)\tSum assured (S$)", "Death\t420.00\t100,000", "Critical illness\t310.00\t50,000"]),
    ["Death|S$100,000|Sum assured (S$)", "Critical illness|S$50,000|Sum assured (S$)"]);
  assert.deepEqual(rows(["Year\tPremium paid (S$)\tCash value (S$)", "2027\t1,200\t0", "2028\t2,400\t900"]), []);
});
test("H9 words and percentages under a currency heading stay as printed", () => {
  const got = rows(["Benefit\tAmount (NZ$)", "Hospital stay\tAs charged", "Co-insurance\t10%", "Ambulance\t300"]);
  assert.ok(got.includes("Ambulance|NZ$300|"), got.join("\n"));
  assert.ok(!got.some((row) => /NZ\$As|NZ\$10%/.test(row)), got.join("\n"));
});

test("H10 a row that is not money gets no currency, and the money row beside it still does", () => {
  const notMoney = ["Hospital benefit days\t90", "Waiting period (days)\t30", "Entry age\t65", "Cover to age\t99", "Policy term (years)\t20", "Number of units\t3",
    "Maximum number of claims\t3", "Benefit multiple\t5", "Plan code\t2041", "Policy year\t2027", "Children benefit\t2"];
  const got = rows(["Benefit\tSum assured (S$)", "Death\t100,000", ...notMoney, "Accidental death\t50,000", "Daily cash\t80"]);
  assert.deepEqual(got, ["Death|S$100,000|", "Accidental death|S$50,000|", "Daily cash|S$80|"]);
});
test("H11 the heading's currency does not reach the next table's rows", () => {
  assert.deepEqual(rows(["Benefit\tSum assured (S$)", "Death\t100,000", "Rider\tUnits", "CI rider\t2", "Accident rider\t1,500"]), ["Death|S$100,000|"]);
  const worded = rows(["Benefit\tAmount (NZ$)", "Hospital stay\tAs charged", "Ambulance\t300"]);
  assert.ok(worded.includes("Ambulance|NZ$300|"), "a worded value is a row of the same table\n" + worded.join("\n"));
});
test("H12 a table that says its figures are scaled, in its heading or just above it, is left unread", () => {
  for (const above of ["All amounts in thousands", "Figures in S$'000", "Amounts shown in millions", "Sums assured are in units of S$1,000"])
    assert.deepEqual(rows([above, "Benefit\tSum assured (S$)", "Death\t100", "Total and permanent disability\t250"]), [], above);
  assert.deepEqual(rows(["Benefit\tSum assured in thousands (S$)", "Death\t100,000"]), []);
  assert.deepEqual(rows(["Schedule of benefits", "Benefit\tSum assured (S$)", "Death\t100,000"]), ["Death|S$100,000|"]);
});
test("H13 a premium or contribution column gets no currency, alone or beside the sum assured", () => {
  assert.deepEqual(rows(["Benefit\tPremium (S$)", "Death\t420.00", "Critical illness\t310.00"]), []);
  assert.deepEqual(rows(["Benefit\tContribution (RM)\tSum covered (RM)", "Death\t420.00\t100,000"]), ["Death|RM100,000|Sum covered (RM)"]);
});

console.log(`column currency: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
