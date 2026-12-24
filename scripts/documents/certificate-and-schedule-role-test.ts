/** TE2 round 124 #1: a private-car "Certificate and Schedule" read as a policy schedule lost its kind (role null), and with
 * it its Motor cover and its S$1,386.50 premium, because the title was read as a certificate only. A combined certificate
 * and schedule names both personal kinds; other kinds in its title still decide. Made-up text; pure.
 *   node --import tsx scripts/documents/certificate-and-schedule-role-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction, titleRoles } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

type Role = "certificate" | "personal_schedule" | "premium_receipt" | "renewal_statement" | "policy_wording";
const reading = (role: Role) => PolicyExtractionSchema.parse({
  documentType: null, documentRole: role, documentNotes: [], insurer: "Northgate General (fictitious)", productName: null, productsMentioned: [],
  policyNumber: "MC-77310452", groupPolicyNumber: null, policyType: "Motor", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [{ name: "Daniel Koh Wei Ming", relationshipHint: null, coverages: [] }], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const BODY = "\nPolicyholder: Daniel Koh Wei Ming\nPolicy No: MC-77310452\nVehicle No: SKX 4821 P\nPeriod of Insurance: 1 Feb 2026 to 31 Jan 2027\nCover: Comprehensive\nTotal Premium payable (incl. GST): S$1,386.50";
const page = (title: string, body = BODY) => [{ pageNumber: 1, text: "Northgate General (fictitious)\n" + title + body }];
const role = (title: string, read: Role, body = BODY) => factCheckExtraction(reading(read), page(title, body), { roleFromReader: true }).extraction.documentRole;
let n = 0;
for (const title of ["Certificate and Schedule - Private Car", "MOTOR INSURANCE CERTIFICATE AND SCHEDULE", "Private Car Policy: Certificate and Schedule", "Certificate of Insurance and Policy Schedule"]) {
  assert.equal(role(title, "personal_schedule"), "personal_schedule", title + " (read as schedule)"); n++;
  assert.equal(role(title, "certificate"), "certificate", title + " (read as certificate)"); n++;
  assert.ok(titleRoles(page(title)).has("certificate") && titleRoles(page(title)).has("personal_schedule"), title + " names both"); n++;
}
// CONTROLS: a title naming one kind still decides; a payment or wording title is never a personal document.
assert.equal(role("Policy Schedule - Private Car", "certificate"), null, "a schedule title is no certificate"); n++;
assert.notEqual(role("Certificate of Insurance - Private Car", "personal_schedule"), "personal_schedule", "a certificate title alone is no schedule"); n++;
assert.equal(role("Certificate and Schedule - Renewal Notice", "personal_schedule"), null, "a renewal title still decides"); n++;
assert.equal(role("Certificate and Schedule - Premium Receipt", "personal_schedule"), null, "a receipt title still decides"); n++;
assert.equal(role("Certificate and Schedule of Benefits", "personal_schedule"), null, "a schedule of benefits is not a policy schedule"); n++;
const BLANK = "\nThis certificate and schedule form part of your policy. Keep them with your policy wording.";
assert.equal(role("Certificate and Schedule - Private Car", "personal_schedule", BLANK), null, "no particulars: no personal kind"); n++;
console.log(`certificate-and-schedule-role-test: ${n} passed`);
