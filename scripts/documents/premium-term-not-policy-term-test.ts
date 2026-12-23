/** TE2 round 82 #1: a limited-pay endowment printed "Premium Term: 12 years" and "Maturity Date: 2 January 2034" (policy
 * date 2 January 2019, 15 years). The premium term was taken as the policy term, so the maturity date was dropped as "not
 * matching the policy term", and Home said "End date not printed". A premium or payment term is how long premiums are
 * paid, never how long the policy runs. A real policy term still checks the maturity date.
 *   node --import tsx scripts/documents/premium-term-not-policy-term-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction, printedTermYears } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

const reading = (startDate: string, renewalOrExpiryDate: string) => PolicyExtractionSchema.parse({
  documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Harbour Life (fictitious)", productName: "Harbour Saver 15", productsMentioned: ["Harbour Saver 15"],
  policyNumber: "HS-551203", groupPolicyNumber: null, policyType: "Life", policyholder: null, personalCoverageConfirmed: true, startDate, renewalOrExpiryDate,
  insuredPeople: [], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const page = (termLine: string) => [{ pageNumber: 1, text: `Harbour Life (fictitious)\nHarbour Saver - Policy schedule\nPolicy number HS-551203\nPolicy Date: 2 January 2019\n${termLine}\nMaturity Date: 2 January 2034\nAnnual premium S$2,400.00` }];
const end = (termLine: string) => factCheckExtraction(reading("2019-01-02", "2034-01-02"), page(termLine)).extraction.renewalOrExpiryDate;

let n = 0;
for (const line of ["Premium Term: 12 years", "Premium Payment Term: 12 years", "Payment term: 10 years", "Premium paying term 10 years", "Contribution term: 12 years", "Policy Term: 15 years\nPremium Term: 10 years", "Premium Term: 10 years\nPolicy Term: 15 years", ""]) {
  assert.equal(end(line), "2034-01-02", `kept with ${JSON.stringify(line)}`); n++;
}
for (const line of ["Premium Term: 12 years", "Premium Payment Term: 12 years", "Payment term: 10 years"]) { assert.equal(printedTermYears(line), null, line); n++; }
// The check still works: a printed policy term that the date does not fit drops it.
assert.equal(end("Policy Term: 25 years"), null, "a 15-year date against a printed 25-year policy term"); n++;
assert.equal(printedTermYears("Premium Term: 10 years\nTerm: 15 years"), 15); n++;
// Critic LOWs on #1205: a plan called "Premium …" and a line labelling both terms keep their policy term; a premium word on
// the line above is not this term's.
for (const [text, years] of [["Premium Plan Term: 20 years", 20], ["Premium Plan\nTerm: 20 years", 20], ["Policy term and premium payment term: 20 years", 20], ["Policy term / premium term: 20 years", 20], ["Policy term: 30 years | Premium payment term: 20 years", 30]] as const) { assert.equal(printedTermYears(text), years, text); n++; }
// A policy term printed with its own words earlier on the line never lends its label to the premium term (Critic #1210).
for (const text of ["Policy term: To age 99 | Premium payment term: 20 years", "Coverage term: whole life. Premium paying term: 10 years"]) { assert.equal(printedTermYears(text), null, text); n++; }
console.log(`premium-term-not-policy-term-test: ${n} passed`);
