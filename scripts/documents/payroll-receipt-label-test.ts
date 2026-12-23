/** English Singapore wordings that hid a documented premium, payment or cover (TE2 rounds 82 and 83). Made-up text;
 * pure functions, no model.
 * - A group certificate's person lines with no colon ("Employee Michelle Ong - Room & Board: S$200 per day") keep the
 *   certificate's kind, when the name is one of the document's own insured people.
 * - A premium paid by salary deduction ("S$32.00 per month, deducted from salary") is a premium line.
 * - A receipt's "Amount received", "Received with thanks", "Amount collected" or "Amount charged to your card" keeps its
 *   premium and payment; never on a claim letter, and never a claim or refund line.
 *   node --import tsx scripts/documents/payroll-receipt-label-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction, plausibleRole } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

let n = 0;
const ok = (fn: () => void) => { fn(); n++; };

// 1. Person labels with no colon.
const cert = (lines: string) => `Harbourline Insurance (fictitious)\nGroup Hospital & Surgical - Certificate of Insurance\nPolicy No: GHS-2207-118\n${lines}\nPeriod of insurance: 01/01/2026 to 31/12/2026`;
const people = ["Michelle Ong", "Daniel Tan Kok Wei"];
const BARE = cert("Employee Michelle Ong - Room & Board: S$200 per day\nDependant Daniel Tan Kok Wei (Spouse) - Room & Board: S$200 per day");
ok(() => assert.equal(plausibleRole("certificate", BARE, undefined, [], people), "certificate"));
ok(() => assert.equal(plausibleRole("certificate", cert("EMPLOYEE MICHELLE ONG - Room & Board: S$200 per day"), undefined, [], ["Michelle Ong"]), "certificate"));
ok(() => assert.equal(plausibleRole("certificate", cert("Insured Michelle Ong - Room & Board: S$200 per day"), undefined, [], ["Michelle Ong"]), "certificate"));
// Never a class of staff, a person the document does not name, or a lower-case phrase.
ok(() => assert.equal(plausibleRole("certificate", cert("Employee Full Time Staff - Room & Board: S$200 per day"), undefined, [], ["Michelle Ong"]), null));
ok(() => assert.equal(plausibleRole("certificate", BARE, undefined, [], ["Rachel Lim"]), null));
ok(() => assert.equal(plausibleRole("certificate", cert("employee michelle ong - Room & Board: S$200 per day"), undefined, [], ["Michelle Ong"]), null));

// 2 and 3. Premiums and payments.
const reading = (role: "certificate" | "premium_receipt" | "insurer_letter", amount: number, paid = false) => PolicyExtractionSchema.parse({
  documentType: null, documentRole: role, documentNotes: [], insurer: "Harbourline Insurance (fictitious)", productName: null, productsMentioned: [],
  policyNumber: "GHS-2207-118", groupPolicyNumber: null, policyType: "Health", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [], referenceCoverages: [], premium: { amount, currency: "SGD", frequency: null },
  paymentRecords: paid ? [{ insuredPersonName: null, insurer: null, productName: null, policyNumber: null, amount, currency: "SGD", frequency: null, paymentDate: null, periodStart: null, periodEnd: null, sourcePage: 1, notes: null, evidenceText: null }] : [],
  keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const kept = (role: "certificate" | "premium_receipt" | "insurer_letter", text: string, amount: number) => {
  const out = factCheckExtraction(reading(role, amount, true), [{ pageNumber: 1, text }]).extraction;
  return [out.premium.amount, out.paymentRecords.length];
};
for (const line of ["Dependant cover: S$32.00 per month, deducted from salary", "Salary deduction for dependants: S$32.00 per month", "Payroll deduction: S$32.00 per month"])
  ok(() => assert.deepEqual(kept("certificate", cert(line), 32), [32, 1], line));
ok(() => assert.deepEqual(kept("certificate", cert("Daily room & board S$32.00"), 32), [null, 0], "a cover figure is still not a premium"));
const receipt = (line: string) => `Harbourline Insurance (fictitious)\nOFFICIAL RECEIPT\nPolicy No: GHS-2207-118\n${line}\nThank you.`;
for (const line of ["Amount received: S$98.00 on 20 November 2026", "Received with thanks: S$98.00", "Amount: S$98.00 (received 20 November 2026)", "Amount collected: S$98.00", "Amount charged to your card: S$98.00"])
  ok(() => assert.deepEqual(kept("premium_receipt", receipt(line), 98), [98, 1], line));
// TE2 round 103: a receipt that starts with the taking, or names the money taken, keeps its payment.
for (const line of ["Received S$98.00 on 02/03/2026 for 01/03/2026 to 28/02/2027", "We have received S$98.00 for your policy.", "Received from Marcus Ong the sum of S$98.00",
  "Sum received: S$98.00", "S$98.00 received on 02/03/2026", "SGD 98.00 was received on 02/03/2026"])
  ok(() => assert.deepEqual(kept("premium_receipt", receipt(line), 98), [98, 1], line));
// The same wording about a claim, a refund, a bill, a fee or a sum insured is still never the premium.
for (const [line, v] of [["Received your claim for S$98.00", 98], ["Received refund of S$98.00", 98], ["S$4,200.00 hospital bill received", 4200],
  ["Received: sum assured S$100,000", 100000], ["We have received the admin fee of S$25.00", 25], ["Received S$500.00 excess", 500],
  ["Received S$5,000.00 on maturity from the insurer", 5000], ["Received S$98.00 as a deposit towards a future policy", 98], ["Received S$98.00 top-up of cash value", 98],
  ["Received from Marcus Ong the sum of S$100,000.00 assured", 100000], ["Received S$98.00 cheque returned", 98], ["Received S$98.00 bounced", 98], ["Received S$98.00 cheque dishonoured", 98],
  ["Received S$5,000.00 partial withdrawal", 5000], ["Received S$1,200.00 towards policy loan", 1200], ["Received S$300.00 reinstatement interest", 300]] as const)
  ok(() => assert.deepEqual(kept("premium_receipt", receipt(line), v), [null, 0], line));
// Never on a claim letter, never a claim or refund line, even on a receipt.
ok(() => assert.deepEqual(kept("insurer_letter", "Harbourline Insurance (fictitious)\nClaim outcome\nClaim amount received: S$98.00", 98), [null, 0]));
ok(() => assert.deepEqual(kept("premium_receipt", receipt("Refund received: S$98.00"), 98), [null, 0]));
ok(() => assert.deepEqual(kept("premium_receipt", receipt("Claim payout received: S$98.00"), 98), [null, 0]));
// Critic on #1209: a fee, a tax, an excess, a bill or a cover on a receipt is never the premium, and a sentence starting
// "Receipt of this certificate" does not make a document a receipt.
for (const [line, v] of [["GST charged: S$8.00", 8], ["Excess charged: S$500.00", 500], ["Sum assured: S$100,000 received", 100000], ["Hospital bill received: S$4,200.00", 4200],
  ["Hospital charges charged to patient: S$4,200.00", 4200], ["Amount of GST charged: S$8.00", 8]] as const)
  ok(() => assert.deepEqual(kept("premium_receipt", receipt(line), v), [null, 0], line));
ok(() => assert.deepEqual(kept("certificate", "Harbourline Insurance (fictitious)\nReceipt of this certificate confirms your enrolment.\nAdmin fee charged: S$25.00", 25), [null, 0]));
ok(() => assert.deepEqual(kept("certificate", "Harbourline Insurance (fictitious)\nReceipt of this certificate confirms your enrolment.\nAmount received: S$98.00", 98), [null, 0]));
// TE2 on #1272: "payment" and "paid" are words. A loan repayment is not a premium; a payment returned, dishonoured, bounced
// or unpaid is never stored as a payment, while the premium it names still is; a paid premium is kept as before.
ok(() => assert.deepEqual(kept("certificate", cert("Policy loan repayment: S$1,200.00"), 1200), [null, 0]));
ok(() => assert.deepEqual(kept("certificate", cert("Amount unpaid: S$98.00"), 98), [null, 0]));
for (const line of ["Premium cheque returned unpaid: S$98.00", "Premium payment of S$98.00 was dishonoured", "Premium S$98.00 GIRO payment rejected"])
  ok(() => assert.deepEqual(kept("certificate", cert(line), 98), [98, 0], line));
for (const line of ["Premium paid: S$98.00", "Payment: S$98.00 on 2 March 2026", "Amount paid S$98.00", "Prepaid: S$98.00", "Payments received: S$98.00"])
  ok(() => assert.deepEqual(kept("certificate", cert(line), 98), [98, 1], line));
console.log(`payroll-receipt-label-test: ${n} passed`);
