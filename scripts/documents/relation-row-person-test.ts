/** TE2 on PR 1215: a flex enrolment whose only insured line is "Ethan Wong (Child) - Accidental Death & Disablement:
 * S$50,000" named its person with no label, so no personal kind passed and the child's cover vanished. A row that opens
 * with one of the document's own insured people and their relationship in brackets, then a dash or colon and the cover,
 * now names that person. Never another name, a relationship band with no name ("Child (aged 1-18)"), or a cover line alone.
 * Made-up text; pure.
 *   node --import tsx scripts/documents/relation-row-person-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

const reading = (people: string[]) => PolicyExtractionSchema.parse({ documentType: null, documentRole: "personal_schedule", documentNotes: [], insurer: "Harbourline Insurance (fictitious)",
  productName: null, productsMentioned: [], policyNumber: "FB-22071", groupPolicyNumber: null, policyType: "Accident", policyholder: null, personalCoverageConfirmed: true, startDate: null,
  renewalOrExpiryDate: null, insuredPeople: people.map((name) => ({ name, relationshipHint: "child", coverages: [] })), referenceCoverages: [], premium: { amount: null, currency: null, frequency: null },
  paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [] });
const role = (line: string, people = ["Ethan Wong"]) => factCheckExtraction(reading(people), [{ pageNumber: 1,
  text: "Harbourline Insurance (fictitious)\nFlexible Benefits - Enrolment Confirmation\nPolicy No: FB-22071\nEmployee: Benjamin Wong\n" + line + "\nCost: 120 flex points" }], { roleFromReader: true }).extraction.documentRole;
let n = 0;
for (const line of ["Ethan Wong (Child) - Accidental Death & Disablement: S$50,000", "Ethan Wong (child): Accidental Death & Disablement S$50,000",
  "ETHAN WONG (CHILD) \u2013 Accidental Death & Disablement: S$50,000", "  Ethan Wong (Dependant) - Personal Accident: S$50,000"]) { assert.equal(role(line), "personal_schedule", line); n++; }
for (const [line, people] of [
  ["Ethan Wong (Child) - Accidental Death & Disablement: S$50,000", ["Mia Wong"]],
  ["Ethan Lim (Child) - Accidental Death & Disablement: S$50,000", ["Ethan Wong"]],
  ["Ethan Wong Junior (Child) - Accidental Death & Disablement: S$50,000", ["Ethan Wong"]],
  ["Child (aged 1-18) - Accidental Death & Disablement: S$50,000", ["Ethan Wong"]],
  ["Accidental Death & Disablement: S$50,000", ["Ethan Wong"]],
  ["Ethan Wong (Child) - 50,000", ["Ethan Wong"]],
  ["See Ethan Wong (Child) - Accidental Death & Disablement: S$50,000", ["Ethan Wong"]],
] as const) { assert.equal(role(line, [...people]), null, line); n++; }
console.log(`relation-row-person-test: ${n} passed`);
