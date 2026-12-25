/** Scripted tests (no model, no spend): a schedule that states its currency once, in words, and prints bare figures under
 * "Sum assured" or "Plan A" gives its benefits in that currency; anything that leaves the currency open gives none.
 * Every document here is made up. Run: node --import tsx scripts/documents/said-currency-test.ts */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";

let passed = 0, failed = 0;
const test = (name: string, run: () => void) => { try { run(); passed++; console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n${(e as Error).message}`); } };
const rows = (lines: string[]) => benefitRowsFromText(lines.join("\n")).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);
const TABLE = ["Benefit\tSum assured", "Death\t100,000", "Accidental death\t50,000", "Hospital cash\t150"];
const read = (sign: string) => [`Death|${sign}100,000|`, `Accidental death|${sign}50,000|`, `Hospital cash|${sign}150|`];

test("Y1 the currency stated in a line above the table, below it or inside a paragraph", () => {
  for (const [line, sign] of [["All amounts are in Singapore dollars", "S$"], ["All amounts shown are in Singapore Dollars (S$).", "S$"], ["All figures in HK$", "HK$"], ["All sums insured are stated in Ringgit Malaysia (RM)", "RM"],
    ["Please read this with your policy. All amounts are in US dollars. Terms apply.", "US$"], ["All benefit amounts are in GBP", "£"], ["All limits are expressed in euros", "€"], ["All amounts are in Swiss francs", "CHF "]] as const) {
    assert.deepEqual(rows([line, ...TABLE]), read(sign), `above: ${line}`);
    assert.deepEqual(rows([...TABLE, line]), read(sign), `below: ${line}`);
  }
});
test("Y2 a currency field, in one cell or two", () => {
  for (const line of ["Currency: USD", "Policy currency\tUSD", "Policy Currency:\tUS Dollars", "Currency : US$"]) assert.deepEqual(rows(["Policy No\tA-123-X", line, ...TABLE]), read("US$"), line);
});
test("Y3 the table's own title, by words or by a bracket, for that table only", () => {
  for (const line of ["SCHEDULE OF BENEFITS (amounts in S$)", "Schedule of Benefits (S$)", "Benefits (SGD)", "Amounts shown in S$", "Schedule (amounts in S$, for each insured person)"]) assert.deepEqual(rows([line, ...TABLE]), read("S$"), line);
  assert.deepEqual(rows(["Schedule of Benefits (S$)", "Benefit\tSum assured", "Death\t100,000", "Rider summary", "Rider\tSum assured", "Income rider\t40,000"]), ["Death|S$100,000|"]);
});
test("Y4 every plan column is read, each under its own plan", () => {
  assert.deepEqual(rows(["All amounts are in S$", "Benefit\tPlan A\tPlan B", "Dental\t500\t900", "Surgery\t60,000\t80,000"]), ["Dental|S$500|Plan A", "Dental|S$900|Plan B", "Surgery|S$60,000|Plan A", "Surgery|S$80,000|Plan B"]);
});
test("Y5 nothing is read when the page leaves the currency open", () => {
  for (const line of ["", "All amounts in $", "All amounts are in dollars", "All amounts are in S$ unless stated otherwise", "All amounts are in S$ or the equivalent in local currency", "Currency options: SGD, USD", "All premiums are in S$",
    "Claims are paid in S$", "Amounts are not in S$", "Premiums (S$)"]) assert.deepEqual(rows([line, ...TABLE]), [], line);
});
test("Y6 nor when another currency is printed or named anywhere on it", () => {
  for (const line of ["Overseas limit (US$)\t5,000", "Overseas limit KES\t5,000", "Overseas limit\tRM5,000", "Overseas limit\t5,000 baht", "Emergency cover is paid in Australian dollars", "Limit abroad\t€5,000", "Payable in rupees"])
    assert.ok(!rows(["All amounts are in S$", ...TABLE, line]).some((row) => /S\$/.test(row)), line);
  assert.equal(rows(["All amounts are in S$", ...TABLE, "Coronary artery disease (CAD)\t20,000"]).at(-1), "Coronary artery disease (CAD)|20,000|", "an illness's initials are not a currency");
});
test("Y7 nor when the figures are scaled; a sum written in millions scales nothing", () => {
  for (const line of ["All amounts are in S$'000", "All amounts are in thousands of S$", "All amounts are in S$ (000)", "Figures are in units of S$1,000. All amounts are in S$"]) assert.deepEqual(rows([line, ...TABLE]), [], line);
  assert.deepEqual(rows(["All amounts are in S$", "Liability is covered up to S$1 million.", ...TABLE]), read("S$"));
});
test("Y8 only a money or plan column is priced: ages, units and what the household pays are not", () => {
  assert.deepEqual(rows(["All amounts are in S$", "Fund\tUnits", "Growth fund\t1,234"]), []);
  assert.deepEqual(rows(["All amounts are in S$", "Benefit\tPremium", "Death\t420"]), []);
  assert.deepEqual(rows(["Currency: USD", "Policy year\tDeath benefit", "1\t100,000", "2\t100,000"]), []);
  const got = rows(["All amounts are in S$", "Benefit\tExpiry age\tSum assured", "Death\t99\t100,000"]);
  assert.ok(got.includes("Death|S$100,000|Sum assured") && !got.some((row) => row.includes("S$99")), got.join("\n"));
});
test("Y9 a premium beside a sum assured and an age or term column is the premium, never a benefit", () => {
  for (const term of ["Expiry age", "Cover ceases at age", "Policy term", "Term (years)", "Expiry date", "Benefit period"]) {
    const got = rows([`Benefit\t${term}\tSum assured\tPremium`, "Death\t99\tS$100,000\tS$420.00", "TPD\t70\tS$50,000\tS$20.00"]);
    assert.ok(got.includes("Death|S$100,000|Sum assured") && !got.some((row) => /420|S\$20/.test(row)), `${term}\n${got.join("\n")}`);
  }
  assert.ok(rows(["Benefit\tClassic\tPremium", "Dental\tS$500\tS$900"]).includes("Dental|S$900|Premium"), "a plan called Premium stays a plan");
});
test("Y10 the line kept as evidence is the line as printed", () => {
  assert.equal(benefitRowsFromText(["All amounts are in S$", ...TABLE].join("\n"))[0].line, "Death\t100,000");
});
test("Y11 another section or column in another currency, however it is said, leaves the page's figures unpriced", () => {
  for (const line of ["Section B (HK dollars)", "Section B - Taiwan dollars", "Overseas section (pounds)", "Section B: figures are in Hong Kong currency", "Section B in US currency", "Amounts in this section are in the policy's original currency",
    "Overseas plan: AUD", "Overseas plan - amounts AUD", "The overseas plan is priced in Hong Kong $"])
    assert.ok(!rows(["All amounts are in S$", ...TABLE, line, "Benefit\tLimit", "Surgery\t60,000"]).some((row) => /S\$/.test(row)), line);
  for (const column of ["Limit in Brunei dollars", "Limit, AUD"]) assert.ok(!rows(["All amounts are in S$", `Benefit\t${column}`, "Surgery\t60,000", "Dental\t1,000"]).some((row) => /S\$/.test(row)), column);
});
test("Y12 a doubted or conditional statement, or a bank account's currency, states nothing", () => {
  for (const line of ["Not all amounts are in S$", "If all amounts are in S$ the total is shown", "Where all amounts are in S$"]) assert.deepEqual(rows([line, ...TABLE]), [], line);
  assert.deepEqual(rows(["Payment details", "Bank\tHarbour Bank", "Currency\tSGD", "Notes", ...TABLE]), []);
});
test("Y13 a list of payments, funds or yearly values straight under a schedule is its own table, with or without printed signs (Test engineer on #1436)", () => {
  const signed = (lines: string[]) => lines.map((line) => line.replace(/\t(\d[\d,.]*)(?=\t|$)/g, "\tS$$$1"));
  const paid = ["Due date\tAmount paid", "1 Jan 2026\t420.00", "1 Feb 2026\t420.00"];
  const plans = ["Benefit\tPlan A\tPlan B", "Death\t100,000\t200,000", "Accident\t50,000\t60,000"];
  const years = ["Policy year\tPremiums paid\tSurrender value", "1\t1,200\t500", "2\t2,400\t900"];
  const funds = ["Fund\tUnits\tPrice", "Growth\t1,234\t1.20", "Bond\t500\t1.10"];
  const note = "All amounts are in Singapore dollars (S$).";
  for (const list of [paid, ["Payment date\tPremium", ...paid.slice(1)], ["Month\tAmount deducted", "January\t420.00", "February\t420.00"]]) for (const print of [(l: string[]) => l, signed]) {
    assert.deepEqual(rows([note, ...print([...TABLE, ...list])]), read("S$"), list[0]);
    assert.deepEqual(rows([note, ...print([...plans, ...list])]), ["Death|S$100,000|Plan A", "Death|S$200,000|Plan B", "Accident|S$50,000|Plan A", "Accident|S$60,000|Plan B"], list[0]);
    assert.ok(!rows([note, ...print([...years, ...list])]).some((row) => /420/.test(row)), `years, then ${list[0]}`);
    assert.ok(!rows([note, ...print([...funds, ...list])]).some((row) => /420/.test(row)), `funds, then ${list[0]}`);
  }
  for (const first of [years, funds]) assert.deepEqual(rows([note, ...first, ...TABLE]), read("S$"), `a schedule under ${first[0]}`);
});
test("Y14 a list of receipts gives no benefits", () => {
  for (const heading of ["Receipt no\tDate\tAmount", "Official receipt number\tPayment date\tAmount", "Invoice no.\tDate\tAmount"]) assert.deepEqual(rows([heading, "R-101\t1 Jan 2026\tS$420.00", "R-102\t1 Feb 2026\tS$420.00"]), [], heading);
});
test("Y15 a list of covers with no heading row is read in the page's stated currency", () => {
  const note = "All amounts are in Singapore dollars.";
  assert.deepEqual(rows([note, "Your cover", "Death\t100,000", "Critical illness benefit\t50,000.00"]), ["Death|S$100,000|", "Critical illness benefit|S$50,000.00|"]);
  assert.deepEqual(rows(["Policy no\tP-1234", "Policy currency\tUSD", "Life assured\tAda Cole", "Death benefit\t250,000", "TPD\t250,000"]), ["Death benefit|US$250,000|", "TPD|US$250,000|"]);
  for (const above of ["What you are covered for", "Your benefits at a glance", "Benefits payable", "Sum insured (S$)", "Life assured: Ada Cole"]) assert.deepEqual(rows([note, above, "Death\t100,000"]), ["Death|S$100,000|"], above);
  // Only a label that is a cover's own name: an income, a loan or a count in the same list is not one.
  assert.deepEqual(rows([note, "Your cover", "Death\t100,000", "Annual income\t80,000", "Death claims paid\t20,000", "Children\t2", "Total and permanent disability\t60,000"]), ["Death|S$100,000|", "Total and permanent disability|S$60,000|"]);
});
test("Y16 such a list gives nothing when what stands above it says its figures are something else, or the currency is open", () => {
  const note = "All amounts are in Singapore dollars.", list = ["Death\t1,200", "Critical illness\t2,300"];
  for (const above of ["Benefit\tPremium", "Policy type\tCost of cover", "Benefit\tCash value", "Your annual premiums", "Claims", "Surrender value by cover", "Loans outstanding", "Previous cover", "Covers not included", "Price of each cover", "Annual amount for each cover", "Deductions", "We do not cover", "No longer covered", "Benefits removed", "Your protection gap", "Recommended cover", "Outstanding", "Premium (S$)", "What you are not covered for", "Premium payable", "Payable by you", "Payable", "Sums payable", "Premium type: Level"]) assert.deepEqual(rows([note, above, ...list]), [], above);
  // The heading is found above a note, and a title over several lines is not read by its last line alone.
  assert.deepEqual(rows(["Benefit\tPremium (S$)", note, ...list]), [], "a note between a premium heading and its rows");
  assert.deepEqual(rows([note, "Your annual premiums", "for 2026", "by cover", ...list]), [], "a title over three lines");
  assert.deepEqual(rows(["Your annual premiums", note, ...list]), [], "a note between a premium title and its rows");
  for (const below of ["These are the yearly premiums.", "This cover was declined."]) assert.deepEqual(rows([note, "Your cover", ...list, below]), [], below);
  assert.deepEqual(rows([note, "Your cover", ...list, "This policy is issued in Singapore."]).length, 2, "an ordinary sentence below");
  assert.deepEqual(rows(["Your cover", ...list]), [], "no currency stated");
  assert.deepEqual(rows([note, "Limits abroad are in euros", ...list]), [], "two currencies");
  assert.deepEqual(rows([note, "Your cover", "Death\t2049", "Critical illness\t90"]), [], "a year and an age");
});

console.log(`said currency: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
