/**
 * The Coverage card prints a premium in the currency its own line settles ("Premium paid : S$73.17" on a travel summary
 * whose cover prints no currency), never a bare "$" (live check on f58a289). Made-up household; no database, no network,
 * no model.
 */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { paymentOnlyRow } from "@/lib/benefit-table/payment-row";
import { readFileSync } from "node:fs";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

const source = { documentId: "00000000-0000-4000-8000-000000000001", document: "Travel summary", page: 1, excerpt: "Premium paid : S$73.17" };
const page = (premiumCurrency: string | null | undefined, currency: string | null, premium = 73.17) => {
  const cover = { personId: "p1", coverKey: "travel|single trip|gold", product: "Example Travel Summary", cover: "Single Trip", plan: "Gold", riderOf: null,
    policyNumber: null, sumInsured: null, premium, premiumFrequency: null, startDate: null, endDate: null, currency, source,
    ...(premiumCurrency === undefined ? {} : { premiumCurrency }) };
  const data = { enabled: true, people: [{ id: "p1", name: "Ada Example", covers: [cover], rows: [] }], documents: [], unmatchedCovers: [],
    illustrationCovers: [], unlinkedSections: [] } as unknown as BenefitTableData;
  return renderToStaticMarkup(createElement(BenefitTableCoverage, { data }));
};
// The premium line's own currency, when the cover prints none.
assert.match(page("SGD", null), /Premium S\$73\.17/);
assert.match(page("MYR", "SGD"), /Premium MYR 73\.17/);
// Unset: the cover's currency. Set to none: no currency is claimed.
assert.match(page(undefined, "SGD"), /Premium S\$73\.17/);
assert.match(page(null, "SGD"), /Premium 73\.17 \(currency not stated\)/);
assert.doesNotMatch(page(null, "SGD"), /Premium \$/);
assert.match(page(undefined, null), /Premium 73\.17 \(currency not stated\)/);
// One fixed format whatever the viewer's locale.
assert.match(page(null, null, 1234.5), /Premium 1,234\.50 \(currency not stated\)/);

// Live tester 12 Dec: premium and cost lines were listed on Coverage as if the policy paid them. A row whose label is only
// what the policy costs is left off Coverage; a benefit that names a premium stays.
let checks = 7;
for (const label of ["Premium (monthly)", "Total Premium Payable", "Total Distribution Cost", "Annual Premium", "Premium", "PREMIUM PAYABLE:", "Modal premium (per month)", "Total  Annualised Premium", "Instalment Premium", "Single Premium", "First Year Premium", "Premium Due",
  // TE2 round 38 #2: one premium for every life on a family plan.
  "Annual premium for all insured persons", "Annual Premium Payable for all insured persons", "Premium for the policy", "Total premium for all lives insured", "Premium for both insured persons combined", "Annual premium for each insured person (yearly)"]) {
  assert.equal(paymentOnlyRow(label), true, label); checks++;
}
for (const label of ["Waiver of Premium", "Premium Refund", "Refund of Premiums", "Premium Waiver Benefit", "ReadyBuilder - Regular Premium: Sum Insured / Monthly Benefit", "Basic Sum Insured", "Death", "Total and Permanent Disability", "Total Permanent Disability", "Monthly Benefit", "Premium Holiday Benefit", "Return of Premium", "Payer Premium Waiver", "Regular Income", "Cost of repairs", "Distribution", "Total", "", null, undefined,
  "Annual premium for Wei Lim", "Premium for all insured persons waived", "Waiver of premium for all insured persons", "Premium refund for all insured persons", "Annual premium for all insured persons and hospital cash", "Premium for the policy year limit"]) {
  assert.equal(paymentOnlyRow(label), false, String(label)); checks++;
}
const rowOf = (benefit: string, amount: number) => ({ coverKey: "life|basic|", benefit, section: null, pays: "amount", figure: { kind: "printed", amount, currency: "SGD", unit: "lump_sum" },
  qualifier: null, fromDay: null, maxDays: null, conditions: [], source: { ...source, page: 3 } });
const withRows = (rows: unknown[]) => {
  const cover = { personId: "p1", coverKey: "life|basic|", product: "Example Life Plan", cover: "Basic", plan: null, riderOf: null, policyNumber: null, sumInsured: null,
    premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "SGD", source };
  const data = { enabled: true, people: [{ id: "p1", name: "Ada Example", covers: [cover], rows }], documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] } as unknown as BenefitTableData;
  return renderToStaticMarkup(createElement(BenefitTableCoverage, { data }));
};
const mixed = withRows([rowOf("Death", 100000), rowOf("Total Premium Payable", 399.24), rowOf("Total Distribution Cost", 3030), rowOf("Waiver of Premium", 5000)]);
assert.match(mixed, /Death/); assert.match(mixed, /Waiver of Premium/);
assert.doesNotMatch(mixed, /Total Premium Payable|Total Distribution Cost|399\.24|3,030/);
assert.match(mixed, /2 benefits/);
// A cover whose only rows were cost lines says no benefits are listed yet, never an empty list.
const onlyCost = withRows([rowOf("Premium (monthly)", 399.24)]);
assert.doesNotMatch(onlyCost, /Premium \(monthly\)|399\.24/);
assert.match(onlyCost, /No benefits are listed for it yet/);
checks += 7;
// TE2 round 38 #2: a family plan's one premium, its figure not given to either life, showed "no figure printed" on each card.
const familyPremium = withRows([rowOf("Hospital and Surgical: policy year limit", 1000000), { ...rowOf("Annual premium for all insured persons", 0), pays: "words", figure: { kind: "none", why: "no figure printed" } }]);
assert.doesNotMatch(familyPremium, /Annual premium for all insured persons|no figure printed/);
assert.match(familyPremium, /1 benefit\b/);
checks += 2;
// TE2 round 39 #3: a hospital plan's premium split by how it is paid is not cover.
for (const label of ["Payable in cash", "Payable by MediSave", "Payable by MediSave:", "Premium payable via CPF MediSave", "Premium payable in cash", "Annual premium payable by MediSave (yearly)", "Paid from CPF MediSave Account", "MediSave portion", "CPF MediSave component", "Premium paid by GIRO", "Payable by SRS"]) {
  assert.equal(paymentOnlyRow(label), true, label); checks++;
}
for (const label of ["Lump sum payable in cash", "Amount payable by MediSave", "Hospital cash", "Daily hospital cash payment", "Cash payment", "Cash benefit", "MediSave claimable limit", "Payable in cash to the insured on diagnosis", "Payable by MediSave for Arjun", "Benefit payable in cash", "Death benefit", "Cash portion", "Cash component", "Total cash component", "Cash portion of maturity benefit"]) {
  assert.equal(paymentOnlyRow(label), false, label); checks++;
}
const split = withRows([rowOf("Hospital and Surgical: policy year limit", 2000000), rowOf("Payable in cash", 660), rowOf("Payable by MediSave", 600), rowOf("Hospital cash", 100)]);
assert.doesNotMatch(split, /Payable in cash|Payable by MediSave|>660|>600|S\$660|S\$600/);
assert.match(split, /Hospital cash/); assert.match(split, /2 benefits/);
checks += 3;
// The helper has no imports, so the page component can use it.
assert.doesNotMatch(readFileSync("lib/benefit-table/payment-row.ts", "utf8"), /^\s*import\s/m); checks++;
console.log(`coverage-premium-test: ${checks} checks passed`);
