/** Scripted tests (no model, no spend): a row that prints its currency apart from its figure is read as an amount in that
 * currency: a "Currency" column, a sign in a narrow cell of its own, a code after the figure, or the signs on a line of
 * their own under the headings. Every document here is made up. Run: node --import tsx scripts/documents/row-currency-test.ts */
import assert from "node:assert/strict";
import { benefitRowsFromText, costSharingRowsFromText } from "../../lib/documents/layout";

let passed = 0, failed = 0;
const test = (name: string, run: () => void) => { try { run(); passed++; console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n${(e as Error).message}`); } };
const read = (lines: string[]) => benefitRowsFromText(lines.join("\n"));
const rows = (lines: string[]) => read(lines).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);

test("C1 a currency column, before or after the figures, gives each row its own currency", () => {
  assert.deepEqual(rows(["Benefit\tCurrency\tSum assured", "Death\tSGD\t100,000", "Overseas emergency\tUSD\t50,000", "Ambulance\tSGD\tAs charged"]), ["Death|SGD 100,000|", "Overseas emergency|USD 50,000|", "Ambulance|As charged|"]);
  assert.deepEqual(rows(["Benefit\tSum assured\tCcy", "Death\t100,000\tMYR", "Accident\t50,000\tMYR"]), ["Death|MYR 100,000|", "Accident|MYR 50,000|"]);
});
test("C2 the currency goes to the money column, never to an age or a premium beside it", () => {
  const got = rows(["Benefit\tCurrency\tExpiry age\tSum assured\tPremium", "Death\tSGD\t99\t100,000\t420.00", "Disability\tSGD\t70\t50,000\t20.00"]);
  assert.ok(got.includes("Death|SGD 100,000|Sum assured") && got.includes("Disability|SGD 50,000|Sum assured"), got.join("\n"));
  assert.ok(!got.some((row) => /SGD (?:99|70)|420|20\.00|Currency/.test(row)), got.join("\n"));
});
test("C3 a row of that table with no currency printed is given none", () => {
  assert.deepEqual(rows(["Benefit\tCurrency\tSum assured", "Death\tSGD\t100,000", "Disability\t\t50,000"]), ["Death|SGD 100,000|", "Disability|50,000|"]);
});
test("C4 a sign in a narrow cell of its own belongs to the figure after it, under each plan", () => {
  assert.deepEqual(rows(["Benefit\tSum assured", "Death\tS$\t100,000", "Accident\tS$\t50,000"]), ["Death|S$100,000|", "Accident|S$50,000|"]);
  assert.deepEqual(rows(["Benefit\tPlan A\tPlan B", "Dental\tRM\t500\tRM\t900", "Surgery\tRM\t60,000\tRM\t80,000"]), ["Dental|RM500|Plan A", "Dental|RM900|Plan B", "Surgery|RM60,000|Plan A", "Surgery|RM80,000|Plan B"]);
  assert.ok(!rows(["Benefit\tLimit", "Co-insurance\tS$\t10%"]).some((row) => /S\$10/.test(row)), "a percentage is not money");
});
test("C5 a code after the figure, with what follows it kept", () => {
  assert.deepEqual(rows(["Benefit\tLimit", "Room\t300 SGD per day", "Surgery\t20,000 EUR", "Dental\t500 USD*"]), ["Room|SGD 300 per day|", "Surgery|EUR 20,000|", "Dental|USD 500*|"]);
});
test("C6 the signs on a line of their own under the headings, and in the first column's heading", () => {
  const want = ["Dental|S$500|Classic", "Dental|S$900|Deluxe", "Surgery|S$60,000|Classic", "Surgery|S$80,000|Deluxe"];
  assert.deepEqual(rows(["Benefit\tClassic\tDeluxe", "\tS$\tS$", "Dental\t500\t900", "Surgery\t60,000\t80,000"]), want);
  assert.deepEqual(rows(["Benefits (S$)\tClassic\tDeluxe", "Dental\t500\t900", "Surgery\t60,000\t80,000"]), want);
  assert.deepEqual(rows(["Benefits (S$)\tUnits\tClass", "Dental\t500\t900", "Surgery\t60,000\t80,000"]).filter((row) => /S\$/.test(row)), [], "columns not named as money or a plan stay unpriced");
});
test("C7 plan names that do not say \"plan\", where the page states its currency", () => {
  assert.deepEqual(rows(["All amounts are in S$", "Benefit\tClassic\tDeluxe\tPremier", "Dental\t500\t900\t1,000", "Surgery\t60,000\t80,000\t90,000"]).slice(0, 3), ["Dental|S$500|Classic", "Dental|S$900|Deluxe", "Dental|S$1,000|Premier"]);
});
test("C8 the line kept as evidence is the line as printed", () => {
  assert.equal(read(["Benefit\tCurrency\tSum assured", "Death\tSGD\t100,000", "Accident\tSGD\t50,000"])[0].line, "Death\tSGD\t100,000");
  assert.equal(read(["Benefit\tLimit", "Surgery\t20,000 EUR", "Dental\t500 EUR"])[0].line, "Surgery\t20,000 EUR");
});
test("C9 a payment, premium or deductible stays what it was", () => {
  assert.deepEqual(rows(["Due date\tCurrency\tAmount paid", "1 Jan 2026\tSGD\t420.00", "1 Feb 2026\tSGD\t420.00"]), []);
  assert.deepEqual(rows(["Benefit\tCurrency\tPremium", "Death\tSGD\t420.00", "Accident\tSGD\t20.00"]).filter((row) => /SGD/.test(row)), []);
  for (const row of [["Death\tS$\t420.00", "Accident\tS$\t20.00"], ["Death\t420.00 SGD", "Accident\t20.00 SGD"]]) assert.deepEqual(rows(["Benefit\tPremium", ...row]).filter((r) => /S\$|SGD/.test(r)), [], row[0]);
  assert.deepEqual(costSharingRowsFromText(["Annual deductible\t3,500 SGD", "Deductible per claim\t500 SGD"].join("\n")).map((r) => `${r.label}|${r.value}`), ["Annual deductible|SGD 3,500", "Deductible per claim|SGD 500"]);
});
test("C10 a column of signs is known by its cells, whatever its heading, and never marks an age, a term or a date", () => {
  for (const heading of ["Policy currency", "Benefit currency", "Cur", "Unit"]) for (const [term, value] of [["Expiry age", "99"], ["Policy term", "20 years"], ["Expiry date", "1 Jan 2046"]]) {
    const got = rows([`Benefit\t${heading}\t${term}\tSum assured`, `Death\tSGD\t${value}\t100,000`, `Accident\tSGD\t${value}\t50,000`]);
    assert.ok(got.includes("Death|SGD 100,000|Sum assured") && !got.some((row) => row.includes(`SGD ${value}`)), `${heading}, ${term}\n${got.join("\n")}`);
  }
  const blank = rows(["Benefit\t\tExpiry age\tSum assured", "Death\tSGD\t99\t100,000", "Accident\tSGD\t70\t50,000"]);
  assert.ok(!blank.some((row) => /SGD ?(?:99|70)|100,000\|Expiry/.test(row)), blank.join("\n"));
});
test("C11 a premium beside the sum assured, each with its own sign, is never the sum assured", () => {
  for (const lines of [["Benefit\t\tSum assured\t\tPremium", "Death\tS$\t100,000\tS$\t420.00", "Accident\tS$\t50,000\tS$\t20.00"], ["Benefit\tSum assured\t\tPremium\t", "Death\t100,000\tS$\t420.00\tS$", "Accident\t50,000\tS$\t20.00\tS$"],
    ["Benefit\tSum assured\tPremium", "Death\tS$\t100,000\tS$\t420.00", "Accident\tS$\t50,000\tS$\t20.00"]]) {
    const got = rows(lines);
    assert.ok(got.some((row) => row.startsWith("Death|S$100,000|")) && !got.some((row) => /420|20\.00/.test(row)), `${lines[0]}\n${got.join("\n")}`);
  }
});
test("C12 signs after the figures join backwards, each under its own plan; one that could go either way is left", () => {
  const want = ["Dental|RM500|Plan A", "Dental|RM900|Plan B", "Surgery|RM60,000|Plan A", "Surgery|RM80,000|Plan B"];
  assert.deepEqual(rows(["Benefit\tPlan A\t\tPlan B\t", "Dental\t500\tRM\t900\tRM", "Surgery\t60,000\tRM\t80,000\tRM"]), want);
  assert.deepEqual(rows(["Benefit\tPlan A\tPlan B", "Dental\t500\tRM\t900\tRM", "Surgery\t60,000\tRM\t80,000\tRM"]), want);
  assert.ok(!rows(["Benefit\tPlan A\t\tPlan B", "Dental\t500\tRM\t900", "Surgery\t60,000\tRM\t80,000"]).some((row) => /RM\d/.test(row)));
});
test("C13 a first heading that names a premium or a fee, a scaled table and a count give no amounts", () => {
  for (const first of ["Annual premium (S$)", "Fees payable (S$)", "Contribution (S$)"]) assert.deepEqual(rows([`${first}\tClassic\tDeluxe`, "Age 30\t500\t900", "Adult\t600\t950"]).filter((row) => /S\$/.test(row)), [], first);
  assert.ok(!rows(["Amounts in thousands", "Benefit\tCurrency\tSum assured", "Death\tSGD\t100", "Accident\tSGD\t50"]).some((row) => /SGD/.test(row)));
  assert.ok(!rows(["Benefit\tCurrency\tSum assured", "Death\tSGD\t100,000", "Hospital days\tSGD\t30"]).some((row) => /SGD 30/.test(row)));
  assert.ok(!rows(["Benefit\tLimit", "Surgery\t20,000 RM", "Rooms\t4 RM"]).some((row) => /RM4/.test(row)));
});
test("C14 narrow sign columns are matched to the plans by order, whichever heading cell is blank or missing (Test engineer)", () => {
  const body = ["Dental\tS$\t500\tS$\t900", "Surgery\tS$\t60,000\tS$\t80,000"];
  const want = ["Dental|S$500|Plan A", "Dental|S$900|Plan B", "Surgery|S$60,000|Plan A", "Surgery|S$80,000|Plan B"];
  for (const heading of ["Benefit\tPlan A\tPlan B", "Benefit\t\tPlan A\t\tPlan B", "Benefit\tPlan A\t\tPlan B", "Benefit\tPlan A\t\tPlan B\t"]) {
    assert.deepEqual(rows([heading, ...body]), want, heading);
    assert.deepEqual(rows([heading, ...body, "Maternity\t\t\tS$\t5,000"]), [...want, "Maternity|S$5,000|Plan B"], `an empty plan: ${heading}`);
  }
});

console.log(`row currency: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
