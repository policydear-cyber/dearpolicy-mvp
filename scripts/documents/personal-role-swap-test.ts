/** TE2 round 85 #1: a group "Benefit Statement", "Confirmation of Cover", "Member Benefit Statement" or "Enrolment
 * Confirmation" the reader called a certificate, and a "Certificate of Insurance" it called a schedule, failed that kind,
 * so the document lost its role and every cover (a group life of 36 x salary got no tile). When one personal kind fails and
 * the other personal kind's own wording supports it, the other is kept. Never a payment or reference kind, and never when
 * neither personal kind fits. Made-up text; pure.
 *   node --import tsx scripts/documents/personal-role-swap-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

const reading = (role: "certificate" | "personal_schedule") => PolicyExtractionSchema.parse({
  documentType: null, documentRole: role, documentNotes: [], insurer: "Harbourline Insurance (fictitious)", productName: null, productsMentioned: [],
  policyNumber: "GTL-22071", groupPolicyNumber: null, policyType: "Life", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const BODY = "\nPolicy No: GTL-22071\nInsured Person: Benjamin Wong\nDeath benefit: 36 x monthly salary, capped at S$500,000";
const role = (title: string, read: "certificate" | "personal_schedule") => {
  const out = factCheckExtraction(reading(read), [{ pageNumber: 1, text: "Harbourline Insurance (fictitious)\n" + title + BODY }], { roleFromReader: true });
  return [out.extraction.documentRole, out.dropped.includes("a document type its own wording does not support")];
};
let n = 0;
for (const title of ["Group Term Life - Benefit Statement", "Confirmation of Cover", "Member Benefit Statement", "Flexible Benefits - Enrolment Confirmation"]) {
  assert.deepEqual(role(title, "certificate"), ["personal_schedule", false], title); n++;
}
assert.deepEqual(role("Group Term Life - Certificate of Insurance", "personal_schedule"), ["certificate", false]); n++;
// TE2 round 112 #1: an annual multi-trip certificate, and a certificate titled by its kind of insurance, read as a schedule.
for (const title of ["Certificate of Insurance - Annual Travel", "Travel Insurance Certificate", "Annual Multi-Trip Travel Insurance Certificate"]) {
  assert.deepEqual(role(title, "personal_schedule"), ["certificate", false], title); n++;
}
// (A "Certificate of Travel Insurance" the reader called a schedule already keeps that personal kind: its cover stays.)
assert.notEqual(role("Certificate of Travel Insurance", "personal_schedule")[0], null); n++;
// Critic LOW on PR 1291: a paper about a certificate is not one.
for (const title of ["Certificate of Insurance Request Form", "Insurance Certificate Checklist", "Certificate of Insurance Template", "Certificate of Cover Endorsement",
  "Life Insurance Certificate Replacement Request", "Insurance Certificate Reissue Fee", "How to get your insurance certificate", "Insurance Certificate Terms"]) {
  assert.deepEqual(role(title, "personal_schedule"), [null, true], title); n++;
}
// ...but a yearly statement, a sentence or a sample still swaps nothing.
for (const title of ["Certificate of Insurance - Annual Statement", "Annual Benefit Summary - Certificate of Insurance", "Your Travel Insurance Certificate is attached", "Sample Travel Insurance Certificate"]) {
  assert.deepEqual(role(title, "personal_schedule"), [null, true], title); n++;
}
// Unchanged: a kind that fits stays; a receipt or a guide never becomes a personal kind.
assert.deepEqual(role("Group Term Life - Certificate of Insurance", "certificate"), ["certificate", false]); n++;
assert.deepEqual(role("Group Term Life - Premium Receipt", "certificate"), [null, true]); n++;
assert.deepEqual(role("Employee Benefits Guide", "certificate"), [null, true]); n++;
assert.deepEqual(role("Employee Benefits Guide", "personal_schedule"), [null, true]); n++;
// Critic, PR 1215: a paper whose heading names neither kind outright, or that is not cover in force, keeps no personal kind.
for (const title of ["Quotation", "Proposal Form", "Application Form", "Underwriting Decision", "Letter of Declinature", "Notice of Cancellation", "Claim Outcome Letter",
  "Statement of Account", "Medical Report", "Welcome Letter", "Group Master Policy", "Terms of Cover", "Coverage Summary", "Your Benefits at a Glance", "Sample Benefit Statement",
  "Annual Benefit Statement", "Benefit Statement (specimen)"]) { assert.deepEqual(role(title, "certificate"), [null, true], title); n++; }
assert.deepEqual(role("Specimen Certificate of Insurance (sample only)", "personal_schedule"), [null, true]); n++;
assert.deepEqual(role("Draft Certificate of Insurance", "personal_schedule"), [null, true]); n++;
// Critic LOWs on PR 1215: a sentence naming the kind under a letter's heading, and a pension statement, swap nothing.
assert.deepEqual(role("Welcome Letter\nYour Confirmation of Cover is enclosed", "certificate"), [null, true]); n++;
assert.deepEqual(role("Retirement Benefit Statement", "certificate"), [null, true]); n++;
assert.deepEqual(role("Provident Fund - Member Benefit Statement", "certificate"), [null, true]); n++;
// Critic LOWs on PR 1227: "Your Benefit Statement" is a title, and a retirement age in the body is no pension statement.
assert.deepEqual(role("Your Benefit Statement", "certificate"), ["personal_schedule", false]); n++;
assert.deepEqual(role("Harbourline Group Hospital & Surgical Insurance - Benefit Statement", "certificate"), ["personal_schedule", false]); n++;
{ const out = factCheckExtraction(reading("certificate"), [{ pageNumber: 1, text: "Harbourline Insurance (fictitious)\nGroup Term Life - Benefit Statement" + BODY + "\nCover ceases at the normal retirement age of 65." }], { roleFromReader: true });
  assert.equal(out.extraction.documentRole, "personal_schedule"); n++; }
// With no particulars printed, neither personal kind fits.
const bare = factCheckExtraction(reading("certificate"), [{ pageNumber: 1, text: "Harbourline Insurance (fictitious)\nConfirmation of Cover\nDeath benefit: 36 x monthly salary" }], { roleFromReader: true });
assert.equal(bare.extraction.documentRole, null); n++;
console.log(`personal-role-swap-test: ${n} passed`);
