/** The same amount printed another way ("Lump sum S$1,000", "S$200 daily", "Max. S$5,000", "S$5,000 maximum") is the same
 * rule. Each was kept only as text, so nothing could be worked out from it. Made-up cells. No model.
 *   npm run -s policies:amount-wordings-test */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";
import { paidMonthly } from "../../lib/policies/paid-monthly";
import { validateCatalogFormula } from "../../lib/policies/benefit-catalog";
import { isOwnShare, parseBenefitValue } from "../../lib/policies/benefit-rows";
import { rowKind } from "../../lib/policies/catalog-builder";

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
T("A8 an excess, a deductible or a co-payment said with the part it is for is no payout either", () => {
  for (const l of ["Excess on dental", "Excess: windscreen", "Excess - windscreen claims", "Excess for outpatient treatment", "Dental excess", "Medical expenses excess", "Excess applicable to each claim", "Excess under section 1", "Home contents excess", "Water damage excess", "Excess for drivers under 25", "Excess applies to dental",
    "Annual deductible", "Deductible per policy year", "Deductible (ward class A)", "In-patient deductible", "Deductible, private hospital", "Co-payment per visit", "Copay per GP visit", "Co-insurance", "You must pay first", "First amount of each claim you pay", "Amount deducted from each claim", "Member pays", "Insured person pays", "Cost sharing", "Out-of-pocket maximum"]) assert.equal(isOwnShare(l), true, l);
  for (const l of ["Baggage", "Excess luggage charges", "Excess: baggage", "Excess for hired car", "Excess on rental vehicle", "Deductible waiver", "Hospital deductible benefit", "Co-payment support", "Reimbursement of deductible", "Cover for policy excess", "Deductible assistance", "Motor vehicle excess cover", "Excess liability", "Collision damage excess (hire car)", "Medical expenses after deductible", "Surgery (no co-payment)", "Outpatient care (deductible S$100)", "Hospital cash without deductible", "Out-of-pocket expenses", "Rider pays your co-payment", "We pay your excess", "Medical expenses in excess of basic plan"]) assert.equal(isOwnShare(l), false, l);
});
T("A9 a cover that pays the deductible, or a benefit paid after it, is never shown as what the household pays first", () => {
  for (const [l, v] of [["Deductible waiver", "S$3,500"], ["Hospital deductible benefit", "S$3,000"], ["Reimbursement of co-payment", "S$500"], ["Reimbursement of deductible and co-insurance", "S$6,000"], ["Medical expenses after deductible", "S$100,000"], ["Surgery (no co-payment)", "S$20,000"], ["Outpatient care (deductible S$100)", "S$5,000"], ["Hospital care, subject to co-insurance", "S$50,000"]]) assert.equal(rowKind(l, v), "benefit", l);
  for (const [l, v, k] of [["Deductible", "S$3,500", "deductible"], ["Annual deductible (ward B1)", "S$2,500", "deductible"], ["Deductible (waived for accidents)", "S$2,500", "deductible"], ["Deductible per benefit year", "S$500", "deductible"], ["Deductible for basic cover", "S$500", "deductible"], ["Deductible (no co-payment)", "S$500", "deductible"], ["Co-insurance after deductible", "10%", "co_insurance"], ["Co-insurance", "10%", "co_insurance"], ["Co-payment per visit", "S$10", "co_payment"], ["Copay per GP visit", "S$10", "co_payment"], ["Co-payment cap", "S$3,000", "co_payment_cap"]]) assert.equal(rowKind(l, v), k, l);
});
T("A11 a benefit year, a cover letter or what you pay after the deductible is no payout (Critic 2)", () => {
  for (const l of ["Deductible benefit year", "Deductible per benefit period", "Deductible coverage A", "Payment of deductible", "Deductible"]) assert.equal(rowKind(l, "S$500"), "deductible", l);
  for (const l of ["You pay after deductible", "What you pay after the deductible", "Your cost after deductible", "Your share (after deductible)", "You will pay after deductible"]) assert.equal(isOwnShare(l), true, l);
  for (const l of ["Plan pays after deductible", "We pay after deductible", "Hospital deductible benefit", "Deductible cover"]) { assert.equal(isOwnShare(l), false, l); assert.equal(rowKind(l, "S$500"), "benefit", l); }
});
T("A12 what the papers say you bear is no payout, and what the insurer bears is no share of yours (Test engineer 2)", () => {
  for (const l of ["Section 1 excess", "Vet fees: excess", "Excess payable by you", "Amount payable by you", "First loss you bear", "Franchise", "Excess you pay", "You pay the first", "Your contribution", "Own damage excess", "Policy excess", "Compulsory excess", "Voluntary excess", "Young driver excess", "Excess (each claim)", "Deductible payable by you", "Amount you pay per claim", "Insured's share", "Member pays", "Deductible to be borne by the insured", "Excess per claim payable by the policyholder", "First part of each claim you pay", "Section 2 excess per claim", "Franchise per claim", "Travel delay: excess", "Co-pay for specialist", "Co-pay per visit"]) assert.equal(isOwnShare(l), true, l);
  for (const l of ["Excess waiver", "Car hire excess cover", "Rental vehicle excess", "Excess protection", "Covers deductible", "Deductible payable by us", "Amount payable by us", "Excess waived if repaired at our workshop", "Reimbursement of excess", "Franchise holiday cover", "Contribution to funeral costs", "In excess of 30 days hospital cash", "Excess baggage", "Excess mileage", "Loss of excess", "Amount payable by the insurer", "Amount payable on death", "Excess paid by your employer", "Franchise fees for business interruption", "First diagnosis of cancer", "First hospital visit", "Pays your deductible", "Covers co-payment", "Excess luggage: charges", "Loss of 1 bag", "Vet fees: after excess", "Hospital cash paid by you card", "Benefit payable by us", "Bills paid by the insured abroad", "Medical expenses paid by you overseas", "Coverage A: no excess"]) assert.equal(isOwnShare(l), false, l);
  for (const l of ["Covers deductible", "Deductible payable by us", "Covers co-payment"]) assert.equal(rowKind(l, "S$500"), "benefit", l);
  for (const l of ["Deductible payable by you", "Deductible set by your policy", "Deductible required by the plan"]) assert.equal(rowKind(l, "S$500"), "deductible", l);
});
T("A13 a cover for what comes above the deductible is a benefit, not the household's share", () => {
  for (const l of ["Hospital expenses in excess of deductible", "Bills beyond the deductible", "Charges exceeding the deductible", "Limit in excess of co-payment", "Section 2: cover in excess of the deductible"]) { assert.equal(isOwnShare(l), false, l); assert.equal(rowKind(l, "S$100,000"), "benefit", l); }
  for (const l of ["Excess of the annual deductible payable by you", "Excess", "Annual deductible"]) assert.equal(isOwnShare(l), true, l);
});
T("A10 a very long label is read quickly", () => { const at = Date.now(); for (const l of ["a ".repeat(4000) + "excess", "(".repeat(3000), "no ".repeat(3000) + "deductible", " ".repeat(8000), "waiver of " + "x ".repeat(3000)]) { isOwnShare(l); rowKind(l, "S$5"); } assert.ok(Date.now() - at < 500, String(Date.now() - at)); });
console.log(`amount wordings: ${failed} failed`);
if (failed) process.exit(1);
