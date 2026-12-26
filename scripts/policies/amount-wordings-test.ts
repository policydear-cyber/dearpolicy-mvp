/** The same amount printed another way ("Lump sum S$1,000", "S$200 daily", "Max. S$5,000", "S$5,000 maximum") is the same
 * rule. Each was kept only as text, so nothing could be worked out from it. Made-up cells. No model.
 *   npm run -s policies:amount-wordings-test */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";
import { paidMonthly } from "../../lib/policies/paid-monthly";
import { validateCatalogFormula } from "../../lib/policies/benefit-catalog";
import { isOwnShare, parseBenefitValue } from "../../lib/policies/benefit-rows";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : e); } };
const read = (cell: string) => { const p = parseBenefitValue(cell); return p ? [p.kind, p.value, p.currency, p.period ?? null] : null; };
/** As the whole table is read: the row is there and its cell is the one printed. */
const inTable = (cell: string) => { const r = benefitRowsFromText(`Schedule of Benefits\nBenefit\tLimit\nAccidental death\tS$100,000\nDental\t${cell}\nHospital cash\tS$100 per day`).find((x) => x.label === "Dental"); assert.equal(r?.value, cell); return read(r!.value); };

T("A1 one fixed sum", () => { for (const c of ["Lump sum S$1,000", "S$1,000 lump sum", "S$1,000 (lump sum)", "Lump-sum of S$1,000", "S$1,000 one-time", "S$1,000 only", "S$1,000/-"]) assert.deepEqual(inTable(c), ["fixed", 1000, "SGD", null], c); });
T("A2 a rate", () => {
  assert.deepEqual(inTable("S$200 daily"), read("S$200 per day"));
  for (const c of ["S$1,000 monthly", "S$1,000/mth", "S$1,000 / mth"]) assert.deepEqual(inTable(c), read("S$1,000 per month"), c);
  assert.ok(read("S$200 per day") && read("S$1,000 per month"));
  for (const c of ["S$1,000 monthly", "S$1,000/mth", "AED 1,000 per month", "AED 1,000 monthly"]) assert.equal(paidMonthly("Income benefit", "Income benefit " + c), true, "said to be a month's: " + c);
  for (const c of ["S$10,000 p.a.", "S$10,000 per annum", "S$10,000 yearly"]) assert.equal(read(c), null, "a yearly sum is no lump sum: " + c);
});
T("A3 a ceiling", () => {
  for (const c of ["Max. S$5,000", "Limit: S$5,000", "Not more than S$5,000", "S$5,000 maximum", "S$5,000 max", "S$5,000 (max)", "S$5,000 limit", "Reimbursement up to S$5,000", "Actual cost up to S$5,000", "As charged, up to S$5,000",
    "Up to S$5,000 p.a.", "Maximum S$5,000 per annum", "Max. S$5,000 per policy year", "S$5,000 maximum per accident"]) assert.deepEqual(inTable(c), ["expense_cap", 5000, "SGD", null], c);
  assert.deepEqual(read("Max. AED 5,000"), ["expense_cap", 5000, "AED", null]); assert.deepEqual(read("US$750 daily"), ["daily", 750, "USD", "day"]);
});
T("A4 a word more, a rate under a ceiling, a choice, a multiplier or a footnote is still only shown as printed", () => {
  for (const c of ["S$5,000 maximum for children", "S$1,000 monthly for 12 months", "Max. S$50 per day", "S$50 maximum per visit per day", "S$50 max per day", "Limit: S$50 daily", "S$1,000 / S$2,000", "S$1,000 or S$2,000 lump sum", "S$5,000*", "S$5,000 (1)", "Lump sum S$1.5 million",
    "S$1 million maximum", "2x sum assured", "From S$100", "S$250 for each 6 hours", "S$5,000 minimum", "Not less than S$5,000", "S$5,000 daily limit", "S$5,000 deductible", "Excess: max. S$5,000", "S$5,000 only if hospitalised", "S$1O0 daily"]) assert.equal(read(c), null, c);
});
T("A5 what was read before reads the same", () => {
  assert.deepEqual(read("Up to S$500 per incident"), ["expense_cap", 500, "SGD", null]); assert.deepEqual(read("S$30 per day"), ["daily", 30, "SGD", "day"]); assert.deepEqual(read("S$1,000 per claim"), ["fixed", 1000, "SGD", null]);
  assert.equal(read("$5,000 maximum")?.[2] ?? null, null, "a bare sign is no currency");
});
T("A6 a model's reading of a weekly or yearly sum is no one payment either", () => {
  const of = (quote: string, value: number) => validateCatalogFormula({ kind: "fixed", value, currency: "SGD", quote, factKey: null, offsetDays: null, maximumDays: null, benefitName: "Temporary disablement" }).formulaKind;
  for (const q of ["Temporary disablement benefit\tS$500 per week", "We will pay a benefit of S$500 a week.", "Weekly benefit S$500", "Benefit S$500 yearly", "We pay a benefit of S$500 each year."]) assert.equal(of(q, 500), "none", q);
  for (const q of ["We will pay a benefit of S$500.", "We will pay a benefit of S$500 a month.", "We will pay S$500 once. The policy is renewed each year."]) assert.equal(of(q, 500), "fixed", q);
});
T("A7 what the household pays itself is no payout, however worded; a cover that pays an excess is (Test engineer)", () => {
  for (const l of ["Excess", "Excess per claim", "Policy excess", "Your share", "Your share of the bill", "Compulsory excess (young driver):", "3. Own damage excess", "Young and inexperienced driver excess", "Excess for each and every claim", "Excess payable", "You pay", "Amount you pay per visit", "Excess, per claim", "Excess - each claim", "Theft excess", "Excess per vehicle"]) {
    assert.equal(isOwnShare(l), true, l);
    assert.equal(validateCatalogFormula({ kind: "expense_cap", value: 100, currency: "SGD", quote: `${l}: we reimburse up to S$100`, factKey: "eligible_medical_expense", offsetDays: null, maximumDays: null, benefitName: l }).formulaKind, "none", l);
  }
  for (const l of ["Rental car excess", "Rental vehicle excess", "Excess (rental car)", "Excess per claim (hire car)", "Policy excess (reimbursed)", "Excess cover", "Waiver of claim excess", "Excess protection", "Car hire excess per claim", "Excess baggage", "Excess baggage per trip", "Excess of loss", "Share accident benefit", "Your hospital benefit", "Medical expenses", "Total and permanent disability"]) assert.equal(isOwnShare(l), false, l);
});
console.log(`amount wordings: ${failed} failed`);
if (failed) process.exit(1);
