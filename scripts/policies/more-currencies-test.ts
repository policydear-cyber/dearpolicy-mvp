/** Benefit tables printed in a currency outside the first list (AED, ZAR, KRW, NT$, ...). The rows were kept with their
 * amounts as printed, but "AED 100,000" was not read as an amount, and a table with no heading gave no rows at all.
 * Made-up tables. No model.
 *   npm run -s policies:more-currencies-test */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";
import { parseBenefitValue } from "../../lib/policies/benefit-rows";
import { paidMonthly } from "../../lib/policies/paid-monthly";
import { statesAPrice } from "../../lib/policies/model-row-shape";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : e); } };
const table = (c: string) => `Schedule of Benefits\nBenefit\tSum insured\nAccidental death\t${c}100,000\nHospital cash\t${c}50 per day\nMedical expenses\tUp to ${c}5,000`;
const read = (text: string) => benefitRowsFromText(text).map((r) => { const p = parseBenefitValue(r.value); return p ? [r.label, p.kind, p.value, p.currency] : [r.label, r.value]; });

T("C1 a table in another market's currency is read in that currency", () => {
  for (const [c, code] of [["AED ", "AED"], ["ZAR ", "ZAR"], ["KES ", "KES"], ["LKR ", "LKR"], ["BND ", "BND"], ["SEK ", "SEK"], ["KRW ", "KRW"], ["\u20a9", "KRW"], ["NT$", "TWD"], ["R$", "BRL"], ["\u20a6", "NGN"], ["VND ", "VND"], ["S$", "SGD"], ["RM", "MYR"]])
    assert.deepEqual(read(table(c)), [["Accidental death", "fixed", 100000, code], ["Hospital cash", "daily", 50, code], ["Medical expenses", "expense_cap", 5000, code]], c);
});
T("C2 a list with no heading gives its rows, in these currencies too", () => {
  for (const c of ["S$", "AED ", "NT$", "KRW "]) assert.equal(benefitRowsFromText(`Accidental death\t${c}100,000\nHospital cash\t${c}50 per day`).length, 2, c);
});
T("C3 a currency of several countries, or of three decimals, is still not guessed", () => {
  for (const c of ["R", "Rs. ", "KWD ", "kr "]) assert.ok(read(table(c)).every((r) => r.length === 2), c);
  assert.equal(parseBenefitValue("KWD 1.500"), null); assert.equal(parseBenefitValue("$100,000")?.currency ?? null, null);
});
T("C4 a code beside a reference number, a rate or a count is no amount", () => {
  assert.deepEqual(benefitRowsFromText("Policy number\tSAR 123456\nReference\tPLN 2024"), []);
  for (const v of ["SAR 1.5x", "SAR 123456", "PLN 100", "ALL 3 plans", "TRY 3 times", "NOK 1", "MOP 2", "SAR 3"]) assert.equal(parseBenefitValue(v), null, v);
  assert.equal(parseBenefitValue("SAR 5 per day")?.value, 5); assert.equal(parseBenefitValue("AED 50")?.value, 50);
});
T("C5 a premium in these currencies is refused as one in S$ is", () => {
  for (const c of ["S$", "AED ", "NT$"]) { assert.deepEqual(benefitRowsFromText(`Benefit\tAnnual premium\nDeath\t${c}420.00\nHospital cash\t${c}36.00`), [], c); assert.equal(statesAPrice(`Annual premium ${c}420`), true, c); }
});
T("C7 a monthly sum is said to be a month's in these currencies too, never one lump sum", () => {
  for (const c of ["S$", "AED ", "ZAR ", "NT$", "\u20a9"]) { assert.equal(paidMonthly("Income benefit", `Income benefit ${c}2,000 per month`), true, c); assert.equal(paidMonthly("Income benefit", `Income benefit ${c}2,000 per month, up to ${c}48,000`), false, "two figures: " + c); }
});
console.log(`more currencies: ${failed} failed`);
if (failed) process.exit(1);
