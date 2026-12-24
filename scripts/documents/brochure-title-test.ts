/**
 * TE2 round 140 #1: a brochure titled "Product Brochure - Bloom Maternity Plan" that points to "the policy wording for the
 * full terms and conditions" was filed as the policy wording, and its card was titled from the file name. A brochure titled
 * as one in its opening lines is now a brochure, named after the plan its title prints. Schedules, certificates and pages
 * with an insured person's particulars keep their roles. Made-up documents, no database, no network, no model.
 */
import assert from "node:assert/strict";
import { brochureProductName, buildDeterministicReferenceExtraction, detectHighConfidenceReferenceRole } from "@/lib/ai/extract-policy";
import { deterministicDocumentRole, printedDocumentRole } from "@/lib/documents/intelligence";

let n = 0;
const pages = (text: string) => [{ pageNumber: 1, text, extractionMethod: "text", legibility: "good" }] as never;
const BROCHURE = "Example Life\nProduct Brochure - Bloom Maternity Plan\nProtect you and your baby.\nPregnancy complications: up to S$20,000\n"
  + "This brochure is for general information only. Please refer to the policy wording for the full terms and conditions.";

for (const text of [BROCHURE, BROCHURE.replace("Product Brochure - Bloom Maternity Plan", "Bloom Maternity Plan Brochure"),
  BROCHURE.replace("Product Brochure - Bloom Maternity Plan", "BLOOM MATERNITY PLAN | PRODUCT BROCHURE")]) {
  assert.equal(detectHighConfidenceReferenceRole(pages(text)), "brochure", text.split("\n")[1]); n++;
  assert.equal(deterministicDocumentRole(pages(text), null), "brochure", text.split("\n")[1]); n++;
  assert.equal(printedDocumentRole(pages(text)), "brochure", text.split("\n")[1]); n++;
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
console.log(`brochure-title-test: ${n} passed`);
