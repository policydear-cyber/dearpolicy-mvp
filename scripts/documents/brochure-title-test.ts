/**
 * TE2 round 140 #1: a brochure titled "Product Brochure - Bloom Maternity Plan" that points to "the policy wording for the
 * full terms and conditions" was filed as the policy wording, and its card was titled from the file name. A brochure titled
 * as one in its opening lines is now a brochure, named after the plan its title prints. Schedules, certificates and pages
 * with an insured person's particulars keep their roles. Made-up documents, no database, no network, no model.
 */
import assert from "node:assert/strict";
import { brochureProductName, buildDeterministicReferenceExtraction, detectHighConfidenceReferenceRole } from "@/lib/ai/extract-policy";
import { deterministicDocumentRole, printedDocumentRole } from "@/lib/documents/intelligence";
import { plausibleRole } from "@/lib/documents/fact-check";

let n = 0;
const pages = (text: string) => [{ pageNumber: 1, text, extractionMethod: "text", legibility: "good" }] as never;
const BROCHURE = "Example Life\nProduct Brochure - Bloom Maternity Plan\nProtect you and your baby.\nPregnancy complications: up to S$20,000\n"
  + "This brochure is for general information only. Please refer to the policy wording for the full terms and conditions.";

for (const text of [BROCHURE, BROCHURE.replace("Product Brochure - Bloom Maternity Plan", "Bloom Maternity Plan Brochure"),
  BROCHURE.replace("Product Brochure - Bloom Maternity Plan", "BLOOM MATERNITY PLAN | PRODUCT BROCHURE")]) {
  assert.equal(detectHighConfidenceReferenceRole(pages(text)), "brochure", text.split("\n")[1]); n++;
  assert.equal(deterministicDocumentRole(pages(text), null), "brochure", text.split("\n")[1]); n++;
  // The printed role overrides the reader's whatever it said, so a brochure title never makes one there (Critic on PR 1343).
  assert.equal(printedDocumentRole(pages(text)), null, text.split("\n")[1]); n++;
  const raw = buildDeterministicReferenceExtraction(pages(text), "brochure");
  assert.equal(raw.productName?.toLowerCase(), "bloom maternity plan", text.split("\n")[1]); n++;
}
// No plan name in the title: nothing made up.
assert.equal(brochureProductName("Brochure"), null); n++;
assert.equal(brochureProductName("Our brochure explains everything you need to know about our wide range of plans"), null); n++;

// Controls: a schedule, a certificate or particulars of an insured person keep their roles, whatever a line says about a brochure.
const SCHEDULE = "POLICY SCHEDULE\nSee our brochure for the plan's highlights\nPolicy Number: EX-1234567\nLife Assured: Member A\nSum Assured: S$100,000";
assert.notEqual(deterministicDocumentRole(pages(SCHEDULE), null), "brochure"); n++;
const CERT = "Certificate of Insurance\nBrochure reference EX-12\nInsured Person: Member A\nSum Insured: S$50,000\nEffective date: 1 January 2026";
assert.notEqual(deterministicDocumentRole(pages(CERT), null), "brochure"); n++;
// A wording that names a brochure only in its body (not its opening lines) stays the wording.
const WORDING = "POLICY WORDING\nDefinitions\nIn this policy, words have these meanings.\n\n\n\n\nThe product brochure does not form part of this contract.\nTerms and conditions apply.";
assert.equal(deterministicDocumentRole(pages(WORDING), null), "policy_wording"); n++;

// TE2 round 140 (as stored): a brochure and a benefit illustration printing fields with no value ("Policy Number: None",
// "Policyholder: None") lost their kind in the fact check, which took the empty fields for one person's particulars.
const R140_BROCHURE = "Product Brochure - Bloom Maternity Plan\nExample Life. Bloom Maternity Plan.\nPolicy Number: None\nPolicyholder: None\n"
  + "Protect you and your baby from 13 weeks of pregnancy.\nPregnancy complications: up to S$20,000\nPremium from S$350 a year. Terms apply.";
const R140_ILLUSTRATION = "Benefit Illustration - Little Steps Education Saver\nExample Life. Little Steps Education Saver.\nPolicy Number: None\n"
  + "Policyholder: Parent A\nProposed life assured: Child A\nThis is an illustration only and does not form a contract.\n"
  + "Illustrated premium: S$2,400.00 a year for 15 years\nIllustrated maturity value at age 18: S$41,200 (not guaranteed)";
const kept = (role: string, text: string) => plausibleRole(role as never, text, [{ pageNumber: 1, text }] as never, ["Example Life"], []);
assert.equal(kept("brochure", R140_BROCHURE), "brochure"); n++;
assert.equal(deterministicDocumentRole(pages(R140_BROCHURE), null), "brochure"); n++;
assert.equal(kept("policy_illustration", R140_ILLUSTRATION), "policy_illustration"); n++;
for (const empty of ["N/A", "To be assigned", "TBA", "Not yet issued"]) {
  assert.equal(kept("brochure", R140_BROCHURE.replace("Policy Number: None", `Policy Number: ${empty}`)), "brochure", empty); n++;
}
// Controls: a real number keeps the reference kinds refused (one person's particulars), and keeps a brochure-headed schedule out.
assert.equal(kept("policy_illustration", R140_ILLUSTRATION.replace("Policy Number: None", "Policy Number: EX-20261234")), null); n++;
assert.equal(kept("brochure", R140_BROCHURE.replace("Policy Number: None\nPolicyholder: None", "Policy Number: EX-20261234\nPolicyholder: Member A")), null); n++;
assert.notEqual(deterministicDocumentRole(pages(R140_BROCHURE.replace("Policy Number: None\nPolicyholder: None", "Policy Number: EX 20261234\nLife assured: Member A")), null), "brochure"); n++;
// A value that merely starts with an unassigned word is still a value.
assert.equal(kept("brochure", R140_BROCHURE.replace("Policy Number: None\nPolicyholder: None", "Policy Number: NA-20261234\nPolicyholder: Nil Ahmad")), null); n++;

// Critic on PR 1343: a "brochure" mention is not a title; a title never overrides a personal paper or a wording the
// reader chose; a page with a number, an insured person, or a wording's definitions is not a brochure.
const NOT_TITLES = [
  "Your plan details (see product brochure)\nPolicy Number 77001234\nInsured Name: Member A\nSum Insured S$100,000",
  "Refer to your product brochure for benefits\nPolicy No 77001234\nInsured: Member A",
  "Brochure reference BR-22\nCertificate No 5588123\nInsured Person Member A",
  "Renewal Certificate\nSee brochure\nPolicy Number 7700 1234\nInsured: Member A",
  "Bloom Maternity Plan\nPolicy Wording\nread with the Product Brochure\nExclusions\n1. Definitions",
  "Product Brochure and Policy Wording\nDefinitions\nGeneral Exclusions\nWaiting period: 90 days",
  "Brochure and Terms & Conditions\nExclusions apply\nWaiting period: 90 days",
  "Employee Benefits Guide\nSee brochure for details\nOutpatient: S$50 a visit",
  "Claim Form\nPlease attach brochure\nName of claimant: ____",
];
for (const text of NOT_TITLES) for (const model of [null, "personal_schedule", "policy_wording", "certificate"] as const) {
  assert.notEqual(deterministicDocumentRole(pages(text), model as never), "brochure", `${model}: ${text.split("\n")[0]}`); n++;
}
for (const text of NOT_TITLES) { assert.notEqual(detectHighConfidenceReferenceRole(pages(text)), "brochure", text.split("\n")[0]); n++; }
// A real brochure title never overrides a personal paper or a wording the reader chose.
for (const model of ["personal_schedule", "certificate", "policy_wording"] as const) {
  assert.notEqual(deterministicDocumentRole(pages(BROCHURE), model), "brochure", model); n++;
}
// Titles that name no plan give no name; doubt gives null.
for (const t of ["Product Brochure", "Brochure - Plan", "Please read this brochure", "Brochure: see the policy wording for full terms",
  "Brochure | Terms and Conditions of the policy apply", "Product Brochure - Terms and Conditions", "Brochure - Premium Rates",
  "Brochure - Singapore 2026"]) { assert.equal(brochureProductName(`${t}\nBody text.`), null, t); n++; }
console.log(`brochure-title-test: ${n} passed`);
