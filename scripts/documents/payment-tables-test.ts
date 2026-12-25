/** A table of payments is not a table of benefits. "Due date | Amount | Method" rows were read as benefits named by a
 * date ("01/01/2027: S$140.00"), and "Year | Premium paid | Cash value" rows as benefits named by a year.
 * Made-up documents, any insurer and currency. [scripted] */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";

let passed = 0, failed = 0;
function test(name: string, run: () => void) {
  try { run(); passed++; console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${(error as Error).message}`); }
}
const rows = (lines: string[]) => benefitRowsFromText(lines.join("\n")).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);

test("P1 a table headed by a payment date gives no benefit", () => {
  for (const table of [
    ["Due date\tAmount\tMethod", "01/01/2027\tS$140.00\tGIRO", "1 Feb 2027\tS$140.00\tGIRO"],
    ["Payment date\tAmount paid\tReceipt no.", "12 January 2027\t£45.00\tR-10021", "2027-02-12\t£45.00\tR-10388"],
    ["Date of deduction\tSource\tAmount", "05/03/2027\tMediSave\tS$300.00", "05/03/2027\tCash\tS$52.40"],
    ["Transaction date\tDescription\tDebit\tBalance", "03/01/2027\tPremium\tRM120.00\tRM0.00"],
  ]) assert.deepEqual(rows(table), [], table[0]);
});
test("P2 a table that counts years beside what was paid gives no benefit", () => {
  for (const table of [
    ["Year\tPremium paid\tCash value", "2027\tUS$1,200\tUS$0", "2028\tUS$2,400\tUS$900"],
    ["Policy year\tTotal premiums paid\tSurrender value", "Year 5\tS$6,000\tS$3,100", "Year 10\tS$12,000\tS$9,800"],
    ["Instalment\tAmount due\tPayment method", "First\tA$90.00\tDirect debit", "Second\tA$90.00\tDirect debit"],
  ]) assert.deepEqual(rows(table), [], table[0]);
});
test("P3 a benefit table that also prints each benefit's premium keeps every benefit", () => {
  const got = rows(["Benefit\tSum assured\tPremium payable", "Death\tS$100,000\tS$420.00", "Critical illness\tS$50,000\tS$310.00"]);
  assert.ok(got.includes("Death|S$100,000|Sum assured") && got.includes("Critical illness|S$50,000|Sum assured"), got.join("\n"));
  const riders = rows(["Rider\tSum insured\tAmount payable", "Hospital cash\tHK$500\tHK$120.00"]);
  assert.ok(riders.includes("Hospital cash|HK$500|Sum insured"), riders.join("\n"));
});
test("P4 a benefit paid by year is still read: years beside payouts, with no payment column", () => {
  const got = rows(["Policy year\tGuaranteed payout\tBonus payout", "Year 10\tS$5,000\tS$1,000", "Year 15\tS$8,000\tS$2,500"]);
  assert.ok(got.includes("Year 10|S$5,000|Guaranteed payout") && got.includes("Year 15|S$2,500|Bonus payout"), got.join("\n"));
});
test("P5 a payments table under a plan table: the plan rows stay, the payments give nothing", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Death\tS$100,000\tS$200,000", "Dental\tS$500\tS$900", "Due date\tAmount\tMethod", "01/01/2027\tS$140.00\tGIRO"]);
  assert.ok(got.includes("Death|S$100,000|Plan A") && got.includes("Dental|S$900|Plan B"), got.join("\n"));
  assert.ok(got.every((row) => !/2027|GIRO|140/.test(row)), got.join("\n"));
});
test("P6 a premium waiver in a benefit table is still a benefit", () => {
  const got = rows(["Benefit\tPlan A\tPlan B", "Waiver of premium on disability\tS$1,200\tS$2,400", "Death\tS$100,000\tS$200,000"]);
  assert.ok(got.includes("Waiver of premium on disability|S$1,200|Plan A"), got.join("\n"));
});
test("P7 benefit tables laid out by number, period or year keep every row (Critic 2)", () => {
  const kept: [string[], string][] = [
    [["No.\tBenefit\tAmount payable", "1\tDeath\tS$100,000", "2\tTPD\tS$100,000"], "S$100,000"],
    [["Period\tAmount payable\tConditions", "First 12 months\tS$2,000 per month\tWhile totally disabled", "After 12 months\tS$1,000 per month\tWhile totally disabled"], "S$2,000 per month"],
    [["Period\tBenefit\tAmount due", "Hospital stay\tDaily cash\tS$150", "Recovery at home\tDaily cash\tS$50"], "S$150"],
    [["Months\tDeath benefit\tTotal premiums paid", "First 24 months\tS$50,000\tS$4,800", "After 24 months\tS$100,000\tS$9,600"], "S$50,000"],
    [["Year\tAmount payable\tPaid by", "From age 65\tS$1,200 per month\tBank transfer", "From age 75\tS$1,500 per month\tBank transfer"], "S$1,200 per month"],
  ];
  for (const [table, amount] of kept) assert.ok(rows(table).some((row) => row.includes(`|${amount}|`)), `${table[0]}\n${rows(table).join("\n")}`);
});
test("P8 what the insurer pays, printed by date or as 'amount paid', is still read (Test engineer)", () => {
  const income = rows(["Payment date\tMonthly income\tPaid to", "01/01/2027\tS$1,200.00\tBank account", "01/02/2027\tS$1,200.00\tBank account"]);
  assert.ok(income.some((row) => row.includes("|S$1,200.00|Monthly income")), income.join("\n"));
  const paid = rows(["No.\tItem\tAmount paid", "1\tDeath\tS$100,000", "2\tTotal and permanent disability\tS$100,000"]);
  assert.ok(paid.some((row) => row.startsWith("Death|S$100,000|")) && paid.length === 2, paid.join("\n"));
  const coupon = rows(["Paid on\tGuaranteed cash coupon\tBonus", "01/06/2030\t€2,000\t€150"]);
  assert.ok(coupon.some((row) => row.includes("|€2,000|Guaranteed cash coupon")), coupon.join("\n"));
});

test("P9 a short list of payments that is not found as a table gives no benefit", () => {
  for (const list of [
    ["Month\tAmount deducted", "January 2027\tS$140.00", "February 2027\tS$140.00"],
    ["Paid on\tRefund of premium", "03/02/2027\tRM88.00", "03/03/2027\tRM88.00"],
    ["Month\tPremium", "Jan 2027\t£45.00", "Feb 2027\t£45.00"],
    ["Year\tAnnual premium (US$)", "2027\tUS$1,200", "2028\tUS$1,260"],
    ["Instalment\tDue date\tAmount", "1\t01/01/2027\tHK$700", "2\t01/04/2027\tHK$700"],
    ["Period\tContributions deducted", "Jan to Mar 2027\tNZ$210.00", "Apr to Jun 2027\tNZ$210.00"],
  ]) assert.deepEqual(rows(list), [], list[0]);
});
test("P10 under a heading for the household's own payments, a dated list gives no benefit, table or not", () => {
  for (const list of [
    ["Premium payment history", "Date\tAmount\tStatus", "01/01/2027\tA$90.00\tPaid", "01/02/2027\tA$90.00\tPaid"],
    ["Record of contributions", "Date\tAmount", "05/01/2027\tKSh 4,500", "05/02/2027\tKSh 4,500"],
    ["Premiums paid to date:", "Year\tAmount", "2026\t€1,020", "2027\t€1,020"],
  ]) assert.deepEqual(rows(list), [], list[0]);
});
test("P11 a benefit paid by date or by year keeps every row; claims already settled and a dated list that names nothing do not", () => {
  const income = rows(["Year\tGuaranteed income", "2040\tS$6,000", "2041\tS$6,000"]);
  assert.equal(income.filter((row) => /S\$6,000/.test(row)).length, 2, income.join("\n"));
  const claims = rows(["Claims payment history", "Date\tAmount\tStatus", "01/03/2027\tS$2,400\tPaid", "09/05/2027\tS$310\tPaid"]);
  // Corrected on #1436: a settled claim was kept as a benefit ("01/03/2027: S$2,400"), which is a wrong benefit amount.
  assert.deepEqual(claims.filter((row) => /S\$2,400|S\$310/.test(row)), []);
  const payouts = rows(["Benefit payment history", "Date\tAmount", "01/03/2027\t£2,400", "09/05/2027\t£310"]);
  assert.equal(payouts.length, 2, payouts.join("\n"));
  const bare = rows(["Date\tAmount", "01/01/2027\tS$140.00", "01/02/2027\tS$140.00"]);
  // Corrected on #1436: a sum named by nothing but its date is not a benefit, whoever pays it.
  assert.deepEqual(bare, []);
  assert.equal(rows(["Maturity payouts", "Date\tAmount", "01/01/2037\tS$10,000", "01/01/2038\tS$10,000"]).length, 2, "unless the line above names the benefit");
});
test("P12 the payments list ends at the first named row: the benefit printed under it is read", () => {
  const got = rows(["Month\tPremium", "Jan 2027\t£45.00", "Feb 2027\t£45.00", "Death benefit\t£100,000", "2028\t£99"]);
  assert.deepEqual(got, ["Death benefit|£100,000|", "2028|£99|"]);
  const after = rows(["Month\tAmount deducted", "January 2027\tS$140.00", "Schedule of benefits", "Hospital cash\tS$200 per day"]);
  assert.deepEqual(after, ["Hospital cash|S$200 per day|"]);
});

test("P13 a column of what each benefit costs is never a benefit amount", () => {
  for (const list of [
    ["Benefit\tAnnual premium", "Death\tS$420.00", "Critical illness\tS$310.00"],
    ["Cover\tMonthly premium", "Life cover\t£12.40", "Income protection\t£21.75"],
    ["Plan\tPremium (incl. GST)", "Basic plan\tS$300.00", "Rider\tS$152.40"],
    ["Benefit\tContribution payable", "Death\tRM420.00", "Total and permanent disability\tRM96.00"],
  ]) assert.deepEqual(rows(list), [], list[0]);
});
test("P14 beside the premium column, each benefit keeps its own amount and loses only the premium", () => {
  assert.deepEqual(rows(["Benefit\tSum assured\tAnnual premium", "Death\tS$100,000\tS$420.00", "Critical illness\tS$50,000\tS$310.00"]),
    ["Death|S$100,000|Sum assured", "Critical illness|S$50,000|Sum assured"]);
  assert.deepEqual(rows(["Coverage\tPremium\tSum insured", "Fire\tA$210\tA$400,000", "Theft\tA$90\tA$20,000"]),
    ["Fire|A$400,000|Sum insured", "Theft|A$20,000|Sum insured"]);
});
test("P15 a plan that is called Premium is a plan: its column keeps every amount", () => {
  assert.deepEqual(rows(["Benefit\tBasic\tPremium", "Dental\tS$300\tS$900", "Optical\tS$100\tS$250"]),
    ["Dental|S$300|Basic", "Dental|S$900|Premium", "Optical|S$100|Basic", "Optical|S$250|Premium"]);
});
test("P16 the premium list ends at the next heading, not at a wrapped name; a premium the policy waives stays a benefit", () => {
  const got = rows(["Benefit\tPremium payable", "Death\tUS$420.00", "(basic plan)", "Accidental death\tUS$60.00", "Schedule of benefits", "Hospital cash\tUS$200 per day"]);
  assert.deepEqual(got, ["Hospital cash|US$200 per day|"]);
  assert.deepEqual(rows(["Benefit\tAmount", "Death\tS$100,000", "Waiver of premium\tS$1,450 per year"]), ["Death|S$100,000|", "Waiver of premium|S$1,450 per year|"]);
});

test("P17 a plan called Premium keeps its column beside any plainly named plan, bracket or not", () => {
  assert.deepEqual(rows(["Benefit\tClassic (per year)\tPremium (per year)", "Dental\tS$300\tS$600", "Optical\tS$100\tS$250"]),
    ["Dental|S$300|Classic (per year)", "Dental|S$600|Premium (per year)", "Optical|S$100|Classic (per year)", "Optical|S$250|Premium (per year)"]);
  const limit = rows(["Benefit\tStandard\tPremium\tAnnual limit", "Outpatient\tS$500\tS$1,000\tS$5,000"]);
  assert.deepEqual(limit, ["Outpatient|S$500|Standard", "Outpatient|S$1,000|Premium", "Outpatient|S$5,000|Annual limit"]);
  const marked = rows(["Benefit\tBasic (S$)\tPremium (S$)", "Dental\tS$300\tS$900"]);
  assert.deepEqual(marked, ["Dental|S$300|Basic (S$)", "Dental|S$900|Premium (S$)"]);
});
test("P18 the bare word is the cost only when every other column of figures is the cover's own amount or a premium", () => {
  assert.deepEqual(rows(["Coverage\tPremium (S$)\tSum insured (S$)", "Fire\tS$210\tS$400,000", "Theft\tS$90\tS$20,000"]),
    ["Fire|S$400,000|Sum insured (S$)", "Theft|S$20,000|Sum insured (S$)"]);
  assert.deepEqual(rows(["Benefit\tSum assured\tPremium\tAnnual premium", "Death\tHK$800,000\tHK$350\tHK$4,200"]), ["Death|HK$800,000|Sum assured"]);
});
test("P19 under a premium heading, a benefit worded by the premiums is kept; only a plain figure is the premium", () => {
  const got = rows(["Benefit\tTotal premiums paid", "Death before age 70\t105% of total premiums paid", "Death\tS$420.00"]);
  assert.deepEqual(got, ["Death before age 70|105% of total premiums paid|"]);
  const table = rows(["Benefit\tSum assured\tAnnual premium", "Death\tS$100,000\tS$420.00 per year", "Maturity\tS$50,000\t101% of premiums paid"]);
  assert.ok(table.includes("Maturity|101% of premiums paid|Annual premium") && !table.some((row) => /420/.test(row)), table.join("\n"));
});

test("P20 a premium with a footnote mark, a tax note or other words after its figure is still the premium", () => {
  const marked = ["Death\tS$420.00*", "TPD\tS$80.00 (incl. GST)", "CI\tS$90.00 incl. GST", "Rider B\t$12.00 + GST", "Rider A\tS$10.00 (waived in year 1)", "Rider C\tSGD 50.00", "Rider D\t35.00", "Rider E\tS$1,200 / year"];
  assert.deepEqual(rows(["Benefit\tAnnual premium", ...marked]), []);
  const table = rows(["Benefit\tSum assured\tAnnual premium", ...marked.map((row) => row.replace("\t", "\tS$100,000\t"))]);
  assert.equal(table.length, marked.length, table.join("\n"));
  assert.ok(table.every((row) => /\|S\$100,000\|Sum assured$/.test(row)), table.join("\n"));
});
test("P21 under a premium heading, a percentage or words stay the row's benefit", () => {
  const got = rows(["Benefit\tTotal premiums paid", "Death before age 70\t105% of total premiums paid", "Maturity\tRefund of all premiums paid", "Death\tS$420.00"]);
  assert.ok(got.includes("Death before age 70|105% of total premiums paid|") && !got.some((row) => /420/.test(row)), got.join("\n"));
});

test("P22 a two-column premium list printed straight under a two-column benefit list is its own list", () => {
  const got = rows(["Benefit\tSum assured", "Death\t£150,000", "Terminal illness\t£150,000", "Benefit\tMonthly premium", "Death\t£18.40", "Terminal illness\t£0.00"]);
  assert.deepEqual(got, ["Death|£150,000|", "Terminal illness|£150,000|"]);
  const twoBenefitLists = rows(["Benefit\tLimit", "Dental\tS$500", "Benefit\tAmount", "Optical\tS$150"]);
  assert.deepEqual(twoBenefitLists, ["Dental|S$500|", "Optical|S$150|"]);
});
test("P23 a premium heading with words after it is still the premium", () => {
  for (const heading of ["Annual premium payable including all riders", "Monthly premium incl. GST", "Premium payable for this policy year", "Total contribution payable excluding stamp duty"])
    assert.deepEqual(rows([`Benefit\t${heading}`, "Death\tS$420.00", "Critical illness\tS$310.00"]), [], heading);
});
test("P24 a premium heading wrapped over two lines is read whole", () => {
  assert.deepEqual(rows(["Benefit\tMonthly", "contribution", "Hospital cash\tRM 45.00", "Surgery\tRM 12.00"]), []);
  assert.deepEqual(rows(["Benefit\tMaximum", "per year", "Hospital cash\tRM 4,500", "Surgery\tRM 12,000"]), ["Hospital cash|RM 4,500|", "Surgery|RM 12,000|"]);
});

test("P25 under a one-line premium heading, the rows that add up to the list's Total are the premium's parts", () => {
  const got = rows(["Premium payable", "Basic plan\tS$420.00", "Critical illness rider\tS$152.40", "Total\tS$572.40", "Schedule of benefits", "Death\tS$100,000"]);
  assert.deepEqual(got, ["Death|S$100,000|"]);
  for (const heading of ["Premium details", "Your premium", "Annual contribution", "Total premium payable:"])
    assert.deepEqual(rows([heading, "Basic plan\t£18.40", "Accident rider\t£2.10", "Total\t£20.50"]), [], heading);
  assert.deepEqual(rows(["Premium payable", "Death benefit\tS$420.00", "Critical illness benefit\tS$152.40", "Total premium\tS$572.40"]), [], "named by benefit, the parts still add up");
});
test("P26 a section headed by a plan called Premium keeps its benefits", () => {
  assert.deepEqual(rows(["Premium", "Dental\tS$600", "Optical\tS$250"]), ["Dental|S$600|", "Optical|S$250|"]);
  assert.deepEqual(rows(["Premium Plan", "Dental\tS$600", "Optical\tS$250"]), ["Dental|S$600|", "Optical|S$250|"]);
  assert.deepEqual(rows(["Premium waiver benefit", "Waiver on disability\tS$1,450 per year"]), ["Waiver on disability|S$1,450 per year|"]);
});
test("P27 a motor or home schedule's premium column is the cost; its excess column is not a plan", () => {
  const got = rows(["Section\tSum insured\tPremium\tExcess", "Buildings\tA$400,000\tA$210\tA$500", "Contents\tA$60,000\tA$90\tA$250"]);
  assert.ok(got.includes("Buildings|A$400,000|Sum insured") && got.includes("Contents|A$60,000|Sum insured") && !got.some((row) => /\|A\$(?:210|90)\|/.test(row)), got.join("\n"));
  const tier = rows(["Benefit\tStandard\tPremium\tExcess", "Outpatient\tS$500\tS$1,000\tS$50"]);
  assert.ok(tier.includes("Outpatient|S$1,000|Premium"), tier.join("\n"));
});
test("P28 a column headed as the cost of the insurance is the cost", () => {
  assert.deepEqual(rows(["Benefit\tCost of insurance", "Death\tUS$42.00", "TPD\tUS$8.00"]), []);
  assert.deepEqual(rows(["Benefit\tSum assured\tMonthly cost of cover", "Death\tUS$100,000\tUS$42.00"]), ["Death|US$100,000|Sum assured"]);
});

test("P29 under a one-line premium heading with no total that adds up, nothing is taken for a premium by its place", () => {
  const keep = (lines: string[], want: string[]) => { const got = rows(lines); for (const row of want) assert.ok(got.includes(row), `${row}\n${got.join("\n")}`); };
  keep(["Premium payable", "Single premium\tS$50,000", "Guaranteed maturity value\tS$61,000"], ["Guaranteed maturity value|S$61,000|"]);
  keep(["Premium payable", "Annual premium\tS$1,200.00", "Maturity benefit\tS$48,300", "Death benefit\tS$100,000"], ["Maturity benefit|S$48,300|", "Death benefit|S$100,000|"]);
  keep(["Your premium", "Annual premium\tS$420.00", "Death benefit\tS$100,000", "Hospital cash\tS$100 a day"], ["Death benefit|S$100,000|", "Hospital cash|S$100 a day|"]);
  keep(["Premium payable", "Yearly\tS$420.00", "Personal accident\tS$20,000", "Medical expenses\tS$3,000"], ["Personal accident|S$20,000|", "Medical expenses|S$3,000|"]);
  keep(["Premium payable", "Total\tS$572.40", "Sum insured\tS$300,000", "Accidental death benefit\tS$50,000"], ["Accidental death benefit|S$50,000|"]);
  // A total that the rows above do not add up to proves nothing.
  keep(["Premium payable", "Death benefit\tS$100,000", "Accident benefit\tS$50,000", "Total\tS$572.40"], ["Death benefit|S$100,000|", "Accident benefit|S$50,000|"]);
  assert.deepEqual(rows(["Benefit\tAnnual premium", "Death benefit\tS$420.00", "Hospital cash benefit\tS$31.00"]), [], "a column heading still holds for every row");
});
test("P30 claims, loans, withdrawals and receipts are money that has moved, never a benefit, alone or under a schedule", () => {
  const S = (text: string) => text.replace(/\t(\d[\d,]*\.\d\d)(?=\t|$)/g, "\tS$$$1");
  for (const [heading, ...body] of [["Claim date\tClaim paid", "3 Mar 2026\t1,250.00", "4 Mar 2026\t950.00"], ["Claim no\tDate of claim\tAmount paid", "C-1\t1 Jan 2026\t4,200.00", "C-2\t1 Feb 2026\t1,420.00"], ["Date\tClaim\tAmount paid", "1 Jan 2026\tHospital stay\t4,200.00", "1 Feb 2026\tDental\t1,420.00"], ["Date\tTreatment\tAmount paid", "1 Jan 2026\tScan\t4,200.00", "1 Feb 2026\tDental\t1,420.00"], ["Claim\tAmount paid", "Hospital stay\t4,200.00", "Dental\t1,420.00"],
    ["Treatment\tAmount claimed\tAmount paid", "Surgery\t4,200.00\t4,000.00", "Dental\t1,420.00\t1,000.00"], ["Benefit claimed\tDate\tAmount paid", "Hospital cash\t1 Jan 2026\t4,200.00", "Dental\t1 Feb 2026\t1,420.00"], ["Loan date\tLoan amount", "3 Mar 2026\t5,000.00", "4 Mar 2026\t950.00"],
    ["Loan type\tLoan amount\tOutstanding balance", "Policy loan\t5,000.00\t5,100.00", "Premium loan\t2,000.00\t2,100.00"], ["Loan\tAmount", "Policy loan\t5,000.00", "Automatic premium loan\t2,000.00"], ["Withdrawal date\tAmount", "1 Jan 2026\t5,000.00", "1 Feb 2026\t2,000.00"],
    ["Date received\tReceipt no\tAmount", "1 Jan 2026\t88213\t420.00", "1 Feb 2026\t88214\t420.00"], ["Instalment\tDue\tAmount", "First\t1 Jan 2026\t420.00", "Second\t1 Feb 2026\t420.00"], ["Item\tAmount", "Policy loan outstanding\t5,000.00", "Automatic premium loan\t950.00"]])
    for (const print of [(text: string) => text, S]) {
      const list = [heading, ...body].map(print), note = "All amounts are in Singapore dollars (S$).";
      assert.deepEqual(rows([note, ...list]).filter((row) => /S\$/.test(row)), [], `alone: ${heading}`);
      assert.deepEqual(rows([note, "Benefit\tSum assured", "Death\tS$100,000", "Funeral\tS$5,000", ...list]).filter((row) => /S\$/.test(row)), ["Death|S$100,000|", "Funeral|S$5,000|"], `under a schedule: ${heading}`);
      assert.deepEqual(rows([note, "Benefit\tPlan A\tPlan B", "Dental\tS$500\tS$900", ...list]).filter((row) => /S\$/.test(row)), ["Dental|S$500|Plan A", "Dental|S$900|Plan B"], `under plans: ${heading}`);
    }
});
test("P31 a benefit table that also shows what was claimed keeps its limits, and covers named like loans or claims are kept", () => {
  assert.deepEqual(rows(["Benefit\tAnnual limit\tAmount claimed", "Dental\tS$500\tS$120", "Optical\tS$300\tS$90"]).map((row) => row.split("|").slice(0, 2).join("|")), ["Dental|S$500", "Optical|S$300"]);
  assert.deepEqual(rows(["Benefit\tSum assured", "Mortgage loan cover\tS$300,000", "Outstanding loan balance cover\tS$200,000", "Waiver of claim excess\tS$500"]), ["Mortgage loan cover|S$300,000|", "Outstanding loan balance cover|S$200,000|", "Waiver of claim excess|S$500|"]);
  assert.deepEqual(rows(["Claim type\tMaximum limit", "Hospital stay\tS$5,000", "Surgery\tS$9,000"]).length, 2);
});
test("P32 a schedule straight under a table of plans is a list of its own, never the first plan's", () => {
  assert.deepEqual(rows(["Benefit\tPlan A\tPlan B", "Dental\tS$500\tS$900", "Benefit\tSum assured", "Death\tS$100,000", "Funeral\tS$5,000"]), ["Dental|S$500|Plan A", "Dental|S$900|Plan B", "Death|S$100,000|", "Funeral|S$5,000|"]);
});
test("P33 one column of what was claimed does not take the whole benefit table with it (Critic 2 on #1436)", () => {
  for (const heading of ["Benefit\tAmount\tAmount claimed", "Benefit\tMaximum\tPaid to date", "Cover\tWe pay\tClaims paid", "Item\tEntitlement\tAmount used", "Loan\tInsured amount\tOutstanding loan"]) {
    const got = rows([heading, "Dental\tS$500\tS$120", "Optical\tS$300\tS$90"]);
    assert.ok(got.some((row) => row.startsWith("Dental|S$500")) && got.some((row) => row.startsWith("Optical|S$300")) && !got.some((row) => /S\$120|S\$90/.test(row)), `${heading}\n${got.join("\n")}`);
  }
  assert.deepEqual(rows(["Benefit\tClassic\tDeluxe\tAmount claimed", "Dental\tS$500\tS$900\tS$120", "Optical\tS$300\tS$400\tS$90"]), ["Dental|S$500|Classic", "Dental|S$900|Deluxe", "Optical|S$300|Classic", "Optical|S$400|Deluxe"]);
});
test("P37 a column headed only \"Claimed\" or \"Used\" is not an amount of cover (Test engineer)", () => {
  for (const word of ["Claimed", "Used", "Utilised"]) {
    const got = rows([`Benefit\tAnnual limit\t${word}\tBalance`, "Dental\tS$500\tS$120\tS$380", "Optical\tS$300\tS$90\tS$210"]);
    assert.ok(got.some((row) => row.startsWith("Dental|S$500")) && !got.some((row) => /S\$120|S\$90/.test(row)), got.join("\n"));
  }
});
test("P34 a detail row about a claim or a withdrawal hides nothing under it, and a moved list ends at the next heading", () => {
  for (const detail of ["Claim no\tC-1", "Withdrawals\tNot allowed", "Loan type\tNone"]) assert.ok(rows([detail, "Death\tS$100,000", "Funeral\tS$5,000"]).includes("Death|S$100,000|"), detail);
  for (const heading of ["Section\tLimit", "Protection\tHow much", "Benefit\tSum assured"]) {
    const got = rows(["Loan type\tAmount", "Policy loan\tS$120.00", heading, "Death\tS$100,000", "Funeral\tS$5,000"]);
    assert.ok(got.includes("Death|S$100,000|") && !got.some((row) => /S\$120/.test(row)), `${heading}\n${got.join("\n")}`);
  }
});
test("P35 a heading that says what will be paid is a limit, not a settled claim", () => {
  for (const heading of ["Claim type\tMaximum amount paid", "Claim type\tWhat is paid", "Claim\tAmount paid per day", "Loan type\tMaximum we pay"]) {
    const got = rows([heading, "Hospital stay\tS$5,000", "Surgery\tS$9,000"]);
    assert.ok(got.some((row) => row.startsWith("Hospital stay|S$5,000")) && got.some((row) => row.startsWith("Surgery|S$9,000")), `${heading}\n${got.join("\n")}`);
  }
});
test("P36 dated sums under a title that names a payout are kept, also with a sentence between", () => {
  for (const title of [["Cash back schedule"], ["Cashback"], ["Guaranteed cash payments"], ["Anticipated endowment"], ["Lump sums we pay"], ["Payments to you"], ["Survival benefit", "We pay these sums while the life insured is living."]])
    assert.equal(rows([...title, "Date\tAmount", "01/01/2037\tS$10,000", "01/01/2038\tS$10,000"]).filter((row) => /10,000/.test(row)).length, 2, title[0]);
});

console.log(`payment tables: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
