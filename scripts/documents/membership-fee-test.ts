/** An HMO or health plan prints its premium as a membership or subscription fee, or dues (TE2 round 56 #1: "Annual
 * membership fee: ₱18,500.00" was dropped and Premiums said no premium was printed). A bare fee (doctor's, admin,
 * surgeon's) is never the premium. Made-up documents; no database, network or model.
 *   node --import tsx scripts/documents/membership-fee-test.ts */
import assert from "node:assert/strict";
import { test } from "node:test";
import { factCheckExtraction, frequencyContradicted } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

const PERSON = "Lia Santos Reyes";
const extraction = (amount: number, currency = "PHP") => PolicyExtractionSchema.parse({
  documentType: "Membership certificate", documentRole: "certificate", documentNotes: [], insurer: "Isla Health Plans (fictitious)", productName: "Isla Care Gold", productsMentioned: ["Isla Care Gold"],
  policyNumber: "IHP-450021", groupPolicyNumber: null, policyType: "Health", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [{ name: PERSON, relationshipHint: "self", coverages: [] }],
  referenceCoverages: [], premium: { amount, currency, frequency: "yearly" }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const kept = (line: string, amount = 18500) => factCheckExtraction(extraction(amount), [{ pageNumber: 1, text: `CERTIFICATE OF MEMBERSHIP (fictitious)\nMember name: ${PERSON}\nCertificate number IHP-450021\n${line}` }]).extraction.premium.amount;

test("a membership or subscription fee, or dues, is the premium", () => {
  assert.equal(kept("Annual membership fee: ₱18,500.00"), 18500);
  assert.equal(kept("Membership fee (annual) PHP 18,500.00"), 18500);
  assert.equal(kept("Subscription fee: PHP 18,500.00 a year"), 18500);
  assert.equal(kept("Annual dues ₱18,500.00"), 18500);
});
test("a bare fee is never the premium", () => {
  assert.equal(kept("Doctor's fee covered up to ₱18,500.00"), null);
  assert.equal(kept("Professional fees: ₱18,500.00 per confinement"), null);
  assert.equal(kept("Admin fee ₱18,500.00"), null);
  assert.equal(kept("Annual limit ₱18,500.00"), null, "control: a limit");
});
test("a fee the plan pays back, limits or waives is never the premium (TE2 on PR 1074)", () => {
  assert.equal(kept("Gym membership fees: reimbursed up to ₱5,000 a year", 5000), null);
  assert.equal(kept("Wellness benefit: club subscription fees up to ₱3,000", 3000), null);
  assert.equal(kept("Membership fee waived for the first year; plan limit ₱200,000", 200000), null);
  assert.equal(kept("Membership fee refund up to ₱18,500.00"), null);
  // TE2 on PR 1074: pins the benefit guard on its own (the figure right after the label, paid back).
  assert.equal(kept("Annual membership fee: ₱5,000 reimbursed for gym use", 5000), null);
  // Critic on PR 1074: only the figure right after the fee label is the fee.
  assert.equal(kept("Annual membership fee: ₱18,500.00; gym fee ₱5,000", 5000), null);
  assert.equal(kept("Annual membership fee: ₱18,500.00; gym fee ₱5,000"), 18500);
  assert.equal(kept("Membership fee ₱18,500 per year"), 18500);
  assert.equal(kept("Annual membership fee 18,500.00 PHP"), 18500);
});
test("a fee line's frequency counts", () => {
  assert.equal(frequencyContradicted("Monthly membership fee: ₱1,550.00", "yearly"), true);
  assert.equal(frequencyContradicted("Annual membership fee: ₱18,500.00", "yearly"), false);
});
