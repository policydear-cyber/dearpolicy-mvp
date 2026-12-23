/** TE2 round 121 #1: an employer's "Flexible Benefits Summary 2026" printing one person's particulars, a policy number and
 * their S$100,000 personal accident cover lost its kind (certificate or schedule), and with it the person's accident cover
 * on Home, because "Benefits Summary" in its title read as a benefits guide. A benefits summary with a person's particulars
 * is that person's statement of cover; a guide with no particulars stays a guide, and other title kinds still decide.
 * Made-up text; pure.
 *   node --import tsx scripts/documents/benefits-summary-role-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

type Role = "certificate" | "personal_schedule" | "benefit_guide";
const reading = (role: Role) => PolicyExtractionSchema.parse({
  documentType: null, documentRole: role, documentNotes: [], insurer: "Harbourline Insurance (fictitious)", productName: null, productsMentioned: [],
  policyNumber: "FB-2026-0042", groupPolicyNumber: null, policyType: "Personal Accident", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [{ name: "Rachel Lim Hui Ying", relationshipHint: null, coverages: [] }], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const BODY = "\nEmployee: Rachel Lim Hui Ying\nPolicy No: FB-2026-0042\nYour selections for 2026\nPersonal Accident: S$100,000\nHospital & Surgical: Plan B";
const role = (title: string, read: Role = "certificate", body = BODY) =>
  factCheckExtraction(reading(read), [{ pageNumber: 1, text: "Harbourline Insurance (fictitious)\n" + title + body }], { roleFromReader: true }).extraction.documentRole;
let n = 0;
for (const title of ["Flexible Benefits Summary 2026", "Employee Benefits Summary", "Flexi Benefits Summary", "Benefits Summary 2026", "Summary of Benefits"]) {
  assert.equal(role(title), "certificate", title); n++;
  assert.equal(role(title, "personal_schedule"), "personal_schedule", title + " (schedule)"); n++;
}
assert.equal(role("Flexible Benefits - Certificate of Insurance"), "certificate"); n++;
// CONTROLS: a guide with no particulars stays a guide, never a personal document; other title kinds still decide.
const GUIDE = "\nYour flexible benefits explained\nPersonal Accident: up to S$100,000 depending on the plan you choose";
assert.equal(role("Flexible Benefits Summary 2026", "certificate", GUIDE), "benefit_guide", "no particulars: no certificate, the guide its title names"); n++;
assert.equal(role("Flexible Benefits Summary 2026", "benefit_guide", GUIDE), "benefit_guide", "a guide stays a guide"); n++;
// TE2 round 85 #1 pin: a guide, booklet or highlights title with particulars keeps no personal kind.
for (const title of ["Employee Benefits Guide", "Flexible Benefits Booklet", "Benefits Highlights 2026", "Benefits Summary Guide", "Annual Benefit Summary", "Annual Benefits Summary 2025", "Group Policy Benefits Summary"]) { assert.ok(!["certificate", "personal_schedule"].includes(String(role(title))), title); n++; }
for (const title of ["Benefits Summary - Premium Receipt", "Benefits Summary - Renewal Notice", "Benefits Summary - Endorsement"]) { assert.equal(role(title), null, title); n++; }
console.log(`benefits-summary-role-test: ${n} passed`);
