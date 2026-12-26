/** Amounts in "TT$", "J$", "KSh" or "GH₵" keep their own currency. The sign was not known, so a benefit table gave no
 * amounts, "EC$900" was taken for Canadian dollars and "AUS$500" for US dollars, and a policy's sum in Kenyan shillings was
 * never confirmed. Made-up lines. No model.
 *   npm run -s format:lettered-signs-test */
import assert from "node:assert/strict";
import { benefitRowsFromText } from "@/lib/documents/layout";
import { factCheckExtraction, moneyPrinted } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";
import { formatMoney, letteredSignCurrency, normalizeCurrencyCode } from "@/lib/format/currency";
import { validateCatalogFormula } from "@/lib/policies/benefit-catalog";
import { parseBenefitValue, statedCurrencyCode } from "@/lib/policies/benefit-rows";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : e); } };
const SIGNS: [string, string][] = [["TT$", "TTD"], ["J$", "JMD"], ["JM$", "JMD"], ["BDS$", "BBD"], ["EC$", "XCD"], ["FJ$", "FJD"], ["BZ$", "BZD"], ["GY$", "GYD"], ["N$", "NAD"], ["AUS$", "AUD"], ["SGD$", "SGD"], ["USD$", "USD"], ["TTD$", "TTD"],
  ["KSh ", "KES"], ["Kshs. ", "KES"], ["KES ", "KES"], ["TSh ", "TZS"], ["USh ", "UGX"], ["GH₵", "GHS"], ["₵", "GHS"], ["Dhs ", "AED"], ["XCD ", "XCD"], ["ZMW ", "ZMW"],
  // Read before, and the same now.
  ["S$", "SGD"], ["US$", "USD"], ["A$", "AUD"], ["C$", "CAD"], ["NZ$", "NZD"], ["HK$", "HKD"], ["NT$", "TWD"], ["R$", "BRL"], ["RM", "MYR"], ["£", "GBP"], ["₦", "NGN"]];

T("L1 a benefit table in the sign's own currency", () => {
  for (const [sign, code] of SIGNS) {
    const rows = benefitRowsFromText(`Schedule of Benefits\nBenefit\tLimit\nAccidental death\t${sign}100,000\nDental\t${sign}750\nHospital cash\t${sign}5,000 per day`);
    assert.equal(rows.length, 3, sign);
    assert.deepEqual(rows.map((r) => { const p = parseBenefitValue(r.value); return [p?.kind, p?.value, p?.currency]; }), [["fixed", 100000, code], ["fixed", 750, code], ["daily", 5000, code]], sign);
  }
});
T("L2 a sentence: the sign's own currency, and a reading in another is refused", () => {
  const of = (sign: string, currency: string | null) => { const v = validateCatalogFormula({ kind: "fixed", value: 900, currency, quote: `We will pay a benefit of ${sign}900 for burns.`, factKey: null, offsetDays: null, maximumDays: null }); return [v.formulaKind, v.currency]; };
  for (const [sign, code] of SIGNS) assert.deepEqual(of(sign, null), ["fixed", code], sign);
  for (const [sign, wrong] of [["EC$", "CAD"], ["AUS$", "USD"], ["TT$", "SGD"], ["KSh ", "SGD"]]) assert.equal(of(sign, wrong)[0], "none", sign + wrong);
});
T("L3 the policy's own sum is money in that sign", () => { for (const [sign] of SIGNS) for (const line of [`Sum insured: ${sign}500,000`, `Sum insured\t${sign}500,000.00`]) assert.equal(moneyPrinted(line, 500000), true, line); });
T("L4 no sign: letters of a word, a plan, a count, or a sign several countries print", () => {
  for (const t of ["B$1,500", "Rs 5,000", "Critical illness CI$50,000", "Plan N 500", "The bush 500", "Rush 5,000", "Push 200", "$5,000", "Wash 300", "Class J 5,000", "DHS", "KSH"]) { assert.equal(letteredSignCurrency(t), null, t); assert.equal(statedCurrencyCode(t), null, t); }
  for (const l of ["B$", "Z$", "TPD$", "PLN2", "MED$"]) assert.equal(normalizeCurrencyCode(l, ""), "", l);
  assert.equal(statedCurrencyCode("TT$750 (US$110)"), "USD", "a line with two currencies is read as before");
});
const cover = (sum: string, currency: string | null) => {
  const evidence = `Death benefit: ${sum}`, text = `Harbour Mutual\nPolicy Schedule\nPolicy number: AB-20931\nLife assured: Tobias Quill\n${evidence}`;
  const raw = PolicyExtractionSchema.parse({ documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Harbour Mutual", productName: null, productsMentioned: [], policyNumber: "AB-20931", groupPolicyNumber: null,
    policyType: "Life", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null, referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
    insuredPeople: [{ name: "Tobias Quill", relationshipHint: null, coverages: [{ category: "Death", productName: null, policyNumber: null, amount: 500000, currency, notes: null, sourcePage: 1, evidenceText: evidence, evidenceVerified: true }] }] });
  const c = factCheckExtraction(raw, [{ pageNumber: 1, text }]).extraction.insuredPeople[0]?.coverages[0];
  return c?.evidenceVerified ? [c.amount, c.currency] : null;
};
T("L6 a cover is confirmed in the sign its line prints, never in another currency", () => {
  for (const [sum, code] of [["TT$500,000", "TTD"], ["KSh 500,000", "KES"], ["GH₵500,000", "GHS"], ["S$500,000", "SGD"], ["AUS$500,000", "AUD"], ["NZ$500,000", "NZD"]]) assert.deepEqual(cover(sum, code), [500000, code], sum);
  for (const [sum, wrong] of [["TT$500,000", "SGD"], ["KSh 500,000", "SGD"], ["KSh 500,000", "USD"], ["NZ$500,000", "SGD"], ["AUS$500,000", "USD"]]) assert.equal(cover(sum, wrong), null, sum + wrong);
});
T("L7 the figure's own sign decides: a glued column title or a conversion beside it never hides a printed cover (Critic 2)", () => {
  for (const [sum, code] of [["TPD$500,000", "SGD"], ["CI$500,000", "SGD"], ["$500,000 (KSh 49,000,000)", "SGD"], ["₹500,000 (KSh 780,000)", "INR"], ["฿500,000 (Dhs 50,000)", "THB"], ["NT$500,000 (AUS$25,000)", "TWD"], ["500,000 S$ (TT$2,500,000)", "SGD"]]) assert.deepEqual(cover(sum, code), [500000, code], sum);
  for (const [sum, wrong] of [["TT$500,000 (US$73,000)", "USD"], ["KSh 500,000 ($5,000)", "SGD"], ["C$500,000", "SGD"]]) assert.equal(cover(sum, wrong), null, sum + wrong);
});
T("L8 a code that is also medical shorthand is money only beside a money-shaped figure (Critic 2)", () => {
  for (const [line, value] of [["TTD 104 weeks", 104], ["TTD benefit: TTD 500 per week", 500], ["TSH 500", 500], ["Reviewed, NAD 120 days", 120], ["USH 200", 200], ["DHS 123456", 123456]] as const) assert.equal(moneyPrinted(line, value), false, line);
  for (const [line, value] of [["Sum insured: TTD 500,000", 500000], ["Limit DHS 5,000.00", 5000], ["Limit KSh 500", 500]] as const) assert.equal(moneyPrinted(line, value), true, line);
});
T("L5 it is shown with its currency", () => { for (const [sign, code] of [["TT$", "TTD"], ["KSh", "KES"], ["EC$", "XCD|EC\\$"]]) assert.match(formatMoney(5000, sign), new RegExp(code), sign); });
T("L9 a sign in small letters names its currency or gives no amount, never an amount with no currency (Test engineer 2)", () => {
  for (const [cell, code] of [["ksh 100,000", "KES"], ["dhs 750", "AED"], ["ec$5,000", "XCD"], ["tt$750", "TTD"], ["xcd 5,000", "XCD"], ["j$5,000", "JMD"], ["aus$500", "AUD"], ["ksh 5,000 per day", "KES"]]) {
    const p = parseBenefitValue(cell); assert.ok(p === null || p.currency === code, `${cell}: ${JSON.stringify(p)}`);
    for (const r of benefitRowsFromText(`Schedule of Benefits\nBenefit\tLimit\nAccidental death\tS$100,000\nDental\t${cell}\nHospital cash\tS$100 per day`).filter((x) => x.label === "Dental")) { const q = parseBenefitValue(r.value); assert.ok(q === null || q.currency === code, cell); }
  }
  assert.equal(parseBenefitValue("ksh 100,000")?.currency, "KES");
});
console.log(`lettered signs: ${failed} failed`);
if (failed) process.exit(1);
