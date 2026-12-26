/** Benefit tables printed in a currency outside the first list (AED, ZAR, KRW, NT$, ...). The rows were kept with their
 * amounts as printed, but "AED 100,000" was not read as an amount, and a table with no heading gave no rows at all.
 * Made-up tables. No model.
 *   npm run -s policies:more-currencies-test */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "../../lib/documents/layout";
import { parseBenefitValue } from "../../lib/policies/benefit-rows";
import { validateCatalogFormula } from "../../lib/policies/benefit-catalog";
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
T("C6 a sentence's amount is read with the currency it prints", () => {
  const of = (quote: string, currency: string | null, value: number, kind = "fixed", factKey: string | null = null) => { const f = validateCatalogFormula({ kind, value, currency, quote, factKey, offsetDays: null, maximumDays: null, benefitName: "Funeral benefit" }); return [f.formulaKind, f.formulaValue, f.currency]; };
  for (const [sign, code] of [["S$", "SGD"], ["A$", "AUD"], ["HK$", "HKD"], ["NZ$", "NZD"], ["NT$", "TWD"], ["AED ", "AED"], ["HKD ", "HKD"], ["AUD ", "AUD"], ["ZAR ", "ZAR"], ["\u20a9", "KRW"], ["RM", "MYR"]]) {
    assert.deepEqual(of(`We will pay a funeral benefit of ${sign}5,000.`, code, 5000), ["fixed", 5000, code], sign);
    assert.deepEqual(of(`We will reimburse ambulance costs up to ${sign}250 per accident.`, code, 250, "expense_cap", "ambulanceBill"), ["expense_cap", 250, code], sign);
    assert.equal(of(`We will pay a funeral benefit of ${sign}5,000.`, code, 500)[0], "none", "another figure: " + sign);
    assert.equal(of(`We will pay a funeral benefit of ${sign}5,000.`, code === "SGD" ? "USD" : "SGD", 5000)[0], "none", "another currency: " + sign);
  }
  assert.deepEqual(of("We will pay a funeral benefit of $5,000.", null, 5000), ["fixed", 5000, null], "a bare sign is still no currency");
  assert.equal(of("We will pay a funeral benefit under form SAR 123456.", "SAR", 123456)[0], "none");
  // Two sums in one sentence: each figure keeps its own currency, and a bare "$" takes none from the sum beside it.
  for (const [sums, code] of [["HK$5,000 (S$850)", "HKD"], ["A$5,000 or S$4,500", "AUD"], ["S$5,000 or A$5,500", "SGD"], ["NZ$5,000 (A$4,600)", "NZD"], ["\u20ac5,000 (CHF 4,800)", "EUR"], ["AED 5,000 or SAR 5,100", "AED"], ["$5,000 (AED 18,000)", null], ["AED 18,000 ($5,000)", null], ["\u20a95,000,000 or $5,000", null], ["$5,000 (all sums in SGD)", "SGD"]] as const)
    assert.deepEqual(of(`We will pay a funeral benefit of ${sums}.`, null, 5000), ["fixed", 5000, code], sums);
  assert.equal(of("We will pay a funeral benefit of Rs 5,000.", "INR", 5000)[0], "none", "rupees of several countries");
});
T("C6b a sentence that prints two currencies keeps each figure's own (Test engineer)", () => {
  for (const [quote, value, code] of [["We will pay S$500 (US$370) for burns.", 500, "SGD"], ["We will pay A$400 (about US$260) for burns.", 400, "AUD"], ["We will pay HK$5,000 (US$640) for burns.", 5000, "HKD"],
    ["We will pay \u20ac900 (S$1,300) for burns.", 900, "EUR"], ["We will pay NZ$750 for burns. Claims are paid in S$.", 750, "NZD"], ["We will pay S$500 (US$370) for burns.", 370, "USD"]] as [string, number, string][])
    for (const said of [null, code]) { const f = validateCatalogFormula({ kind: "fixed", value, currency: said, quote, factKey: null, offsetDays: null, maximumDays: null, benefitName: "Burns benefit" }); assert.ok(f.formulaKind === "none" ? value === 370 : f.currency === code && f.formulaValue === value, quote + JSON.stringify(f)); }
});
T("C6c a figure with a sign of its own is never in the currency the passage states (Critic)", () => {
  for (const [sum, value, kind, code] of [["AED 50", 50, "fixed", "AED"], ["TT$750", 750, "fixed", "TTD"], ["J$5,000", 5000, "fixed", "JMD"], ["B$750", 750, "fixed", null], ["Z$5,000", 5000, "fixed", null], ["NZ $750", 750, "fixed", "NZD"], ["Rs 5,000", 5000, "none", null], ["PKR 50", 50, "fixed", "PKR"], ["$750", 750, "fixed", "SGD"]] as const) {
    const f = validateCatalogFormula({ kind: "fixed", value, currency: null, quote: `We will pay ${sum} for burns. Claims are paid in S$.`, factKey: null, offsetDays: null, maximumDays: null, benefitName: "Burns benefit" });
    assert.deepEqual([f.formulaKind, f.currency], [kind, code], sum);
  }
});
T("C7 a monthly sum is said to be a month's in these currencies too, never one lump sum", () => {
  for (const c of ["S$", "AED ", "ZAR ", "NT$", "\u20a9"]) { assert.equal(paidMonthly("Income benefit", `Income benefit ${c}2,000 per month`), true, c); assert.equal(paidMonthly("Income benefit", `Income benefit ${c}2,000 per month, up to ${c}48,000`), false, "two figures: " + c); }
});
T("C8 a heading's own initials in brackets are no currency", () => {
  for (const h of ["Group Hospital & Surgical (GHS)\tLimit", "Group Hospital & Surgical (GHS)\tPlan 1", "Hong Kong (SAR)\tLimit", "Search and Rescue (SAR)\tLimit"]) assert.deepEqual(benefitRowsFromText(`${h}\nRoom and board\t500\nSurgery\t20,000`), [], h);
  for (const [h, c] of [["Benefit\tLimit (GHS)", "GHS"], ["Benefit\tLimit in Saudi Arabian Riyals (SAR)", "SAR"], ["Schedule of Benefits (GHS)\tLimit", "GHS"]]) assert.deepEqual(benefitRowsFromText(`${h}\nRoom and board\t500\nSurgery\t20,000`).map((r) => r.value), [`${c}500`, `${c}20,000`], h);
});
console.log(`more currencies: ${failed} failed`);
if (failed) process.exit(1);
