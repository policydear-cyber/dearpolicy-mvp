/** Receipts, deduction advices and renewal letters headed by a sentence ("Thank you for your payment") lost their type, and a
 * deduction advice lost its payment. Made-up papers; pure, no database or model.   npm run -s documents:said-titles-test */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message.split("\n")[0]); } };
type Paid = { premium?: number; paid?: number; date?: string };
const read = (role: string, text: string, o: Paid = {}) => factCheckExtraction(PolicyExtractionSchema.parse({
  documentType: null, documentRole: role, documentNotes: [], insurer: "Merlion Reef Insurance", productName: null, productsMentioned: [], policyNumber: "MR-552010", groupPolicyNumber: null, policyType: null, policyholder: null,
  personalCoverageConfirmed: false, startDate: null, renewalOrExpiryDate: null, insuredPeople: [], referenceCoverages: [],
  premium: { amount: o.premium ?? null, currency: o.premium ? "SGD" : null, frequency: null },
  paymentRecords: o.paid ? [{ insuredPersonName: null, insurer: null, notes: null, policyNumber: "MR-552010", productName: null, amount: o.paid, currency: "SGD", paymentDate: o.date ?? null, periodStart: null, periodEnd: null, frequency: null, evidenceText: text.split("\n").find((l) => l.includes("S$")) ?? "", sourcePage: 1 }] : [],
  keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
}), [{ pageNumber: 1, text }], { roleFromReader: true }).extraction;
const R = "premium_receipt", W = "renewal_statement", D = "2026-03-01", NO = "\nPolicy number: MR-552010\n";

const RECEIVED = "We have received your premium of S$420.50 on 1 March 2026.";
for (const title of ["Thank you for your payment", "Thank you for your premium payment!", "Payment successful", "Your payment was successful", "Payment completed"])
  T(`S1 a receipt headed "${title}"`, () => { const x = read(R, title + NO + RECEIVED, { paid: 420.5, date: D }); assert.equal(x.documentRole, R); assert.deepEqual([x.paymentRecords[0]?.amount, x.paymentRecords[0]?.paymentDate], [420.5, D]); });
for (const [name, text] of [
  ["a claim payment", "Payment successful" + NO + "Claim number C-9912\nWe have paid S$420.50 to your account on 1 March 2026."],
  ["a refund", "Payment successful" + NO + "Premium refund of S$420.50 credited to your account on 1 March 2026."],
  ["a payment that failed", "Thank you for your payment" + NO + "Your premium payment of S$420.50 was not successful."],
  ["a payment for nothing named", "Payment successful" + NO + "S$420.50"],
  ["a loan repayment", "Thank you for your payment" + NO + "Loan repayment received S$420.50"],
  ["a payment without a policy", "Thank you for your payment\n" + RECEIVED],
  ["a payment request", "Thank you for your payment request" + NO + RECEIVED.replace("have received", "will collect")],
  ["an unpaid premium", "Payment unsuccessful" + NO + "Premium S$420.50"],
] as const) T(`S2 ${name} is no receipt`, () => assert.equal(read(R, text).documentRole, null));

for (const line of ["We have deducted S$35.04 from your account on 01/03/2026", "We've debited S$35.04 from your bank account on 01/03/2026.", "S$35.04 has been deducted from your account on 01/03/2026", "Amount deducted: S$35.04 on 01/03/2026"])
  T(`S3 "${line}" on a deduction advice is the payment`, () => { const x = read(R, "GIRO DEDUCTION ADVICE" + NO + line, { paid: 35.04, date: D }); assert.deepEqual([x.documentRole, x.paymentRecords[0]?.amount, x.paymentRecords[0]?.paymentDate], [R, 35.04, D]); });
for (const [name, text] of [
  ["one still to come", "GIRO DEDUCTION ADVICE" + NO + "We will have S$35.04 deducted from your account on 01/03/2026"],
  ["one that failed", "GIRO DEDUCTION ADVICE" + NO + "S$35.04 was deducted from your account but was unsuccessful on 01/03/2026"],
  ["a fee", "GIRO DEDUCTION ADVICE" + NO + "We have deducted S$35.04 from your account as an administration fee on 01/03/2026"],
  ["a loan", "GIRO DEDUCTION ADVICE" + NO + "Loan account 5512\nWe have deducted S$35.04 from your account on 01/03/2026"],
  ["a hospital stay from MediSave", "GIRO DEDUCTION ADVICE" + NO + "We have deducted S$35.04 from your MediSave account for your hospital stay on 01/03/2026"],
  ["a late payment charge", "GIRO DEDUCTION ADVICE" + NO + "We have deducted S$35.04 from your account for a late payment charge on 01/03/2026"],
  ["an excess, said below", "GIRO DEDUCTION ADVICE" + NO + "We have deducted S$35.04 from your account on 01/03/2026\nPurpose: excess on your motor repair"],
  ["one taken from a payout", "GIRO DEDUCTION ADVICE" + NO + "S$35.04 was deducted from your payout on 01/03/2026"],
  ["the policy's own value", "GIRO DEDUCTION ADVICE" + NO + "We have deducted S$35.04 from your policy value on 01/03/2026"],
  ["another paper", "CLAIM LETTER" + NO + "We have deducted S$35.04 from your settlement on 01/03/2026"],
] as const) T(`S4 ${name} is no payment`, () => assert.equal(read(R, text, { paid: 35.04, date: D }).paymentRecords.length, 0));

for (const title of ["Your renewal is ready", "Your car insurance is due for renewal", "Your home insurance renewal is due", "Your policy is ready to renew", "Your travel cover renews soon"])
  T(`S5 a renewal headed "${title}"`, () => { const x = read(W, title + NO + "Your new price is S$420.50 for the year\nRenews on 1 March 2026", { premium: 420.5 }); assert.deepEqual([x.documentRole, x.premium.amount], [W, 420.5]); });
for (const line of ["Your new price is S$420.50 a year.", "Renewal price: S$420.50 for the next year", "New price: S$420.50 per month"])
  T(`S6 "${line}" is the premium`, () => assert.equal(read(W, "Renewal notice" + NO + line, { premium: 420.5 }).premium.amount, 420.5));
for (const line of ["Your new price is S$420.50", "New price of your phone: S$420.50 a year", "Your new price limit is S$420.50 a year", "Last year's price S$420.50"])
  T(`S7 "${line}" is not`, () => assert.equal(read(W, "Renewal notice" + NO + line, { premium: 420.5 }).premium.amount, null));
for (const [name, text] of [
  ["a renewal refused", "Your renewal is due" + NO + "We are unable to offer renewal of this policy. Premium S$420.50"],
  ["a sample", "Your renewal is ready" + NO + "SAMPLE\nPremium S$420.50"],
] as const) T(`S8 ${name} is no renewal`, () => assert.equal(read(W, text).documentRole, null));
for (const more of ["A charge may apply if a deduction fails.", "This is for your Hospital Cash Plan.", "For your medical insurance, March 2026"])
  T(`S10 "${more}" leaves a deduction advice its payment`, () => assert.equal(read(R, "GIRO DEDUCTION ADVICE" + NO + "We have deducted S$35.04 from your MediSave account on 01/03/2026\n" + more, { paid: 35.04, date: D }).paymentRecords[0]?.amount, 35.04));
T("S11 a gym's renewal is no insurance paper", () => assert.equal(read(W, "Your membership renews soon\nMembership number: MR-552010\nRenewal price: S$420.50 a year").documentRole, null));
const GOT = "We received your premium of S$420.50 on 1 March 2026.";
for (const said of ["Your bank returned this payment.", "This payment was later reversed.", "The payment has been declined by your card issuer.", "Your cheque was dishonoured.", "Your bank has rejected your GIRO payment.", "This payment did not go through.", "It was later returned."])
  for (const title of ["Premium receipt", "GIRO DEDUCTION ADVICE"]) T(`S12 "${said}" under a ${title} is no payment`, () => {
    assert.equal(read(R, title + NO + GOT + "\n" + said, { paid: 420.5, date: D }).paymentRecords.length, 0);
    assert.equal(read(R, title + NO + GOT + " " + said, { paid: 420.5, date: D }).paymentRecords.length, 0, "on the same line"); });
for (const said of ["If your bank returns this payment, your cover ends.", "A fee applies when a payment is returned.", "Your previous payment was returned.", "This payment has not been refunded.", "Premium S$35.04\nThis payment was returned.", "Thank you.\nKeep this receipt.\nIt was printed by a computer.", "Any payment that is declined will be charged again."])
  T(`S13 "${said.split("\n")[0]}" leaves the payment`, () => assert.equal(read(R, "Premium receipt" + NO + GOT + "\n" + said, { paid: 420.5, date: D }).paymentRecords[0]?.amount, 420.5));
const receipt = (said: string) => read(R, "Premium receipt" + NO + GOT + said, { paid: 420.5, date: D }).paymentRecords.length;
for (const said of ["Your bank returned this payment, so your cover will end on 31 March 2026.", "This payment was returned on 05.03.2026.", "Your bank returned this payment, and a fee may apply.", "Your bank returned this payment.\nTotal premium paid to date", "Your bank returned this payment. It has not been paid since.", "Your bank returned this payment.\nPlease make sure your premium is paid by 31 March 2026.", "This payment was declined on 5 March 2026. We received a notice from your bank."])
  for (const by of ["\n", " "]) T(`S14 "${said.split("\n")[0]}" is no payment${by === " " ? ", on the same line" : ""}`, () => assert.equal(receipt(by + said), 0));
for (const said of ["This payment was declined at first and then collected on 5 March 2026.", "Your bank returned this payment. We collected it again on 5 March 2026.", "The payment was declined on 28 February 2026 but went through on 1 March 2026.", "You asked for a travel add-on.\nIt was declined.", "The premium is refunded if you cancel within 14 days.", "This premium could be refunded.", "Premium S$35\nThis payment was returned."])
  T(`S15 "${said.split("\n")[0]}" leaves the payment`, () => assert.equal(receipt("\n" + said), 1));
T("S9 long runs of spaces are read quickly", () => { const at = Date.now(); for (const l of ["We have deducted " + "1 ".repeat(8000), "Thank you for your" + " ".repeat(20000) + "x", "Your " + "a ".repeat(8000) + "renewal", "Your new price" + " ".repeat(20000) + "x"]) read(R, "DEBIT ADVICE\n" + l + NO, { paid: 5 }); assert.ok(Date.now() - at < 3000, String(Date.now() - at)); });
// A payment that failed, or is not made yet, was stored as paid: the words "premium payment" and the amount were enough.
for (const said of ["We could not collect this payment of S$420.50.",
  "We were unable to collect your premium of S$420.50.",
  "We were unable to deduct your premium of S$420.50 on 1 March 2026.",
  "We tried to collect your premium of S$420.50 on 1 March 2026.",
  "We have not received your premium of S$420.50.",
  "Your premium of S$420.50 was not collected.",
  "Your premium payment of S$420.50 has bounced.",
  "Your cheque for the premium of S$420.50 was dishonoured.",
  "We attempted to charge your premium of S$420.50 to your card.",
  "Premium payment of S$420.50 is pending.",
  "Your premium of S$420.50 is still outstanding.",
  "Your premium of S$420.50 is being processed.",
  "Premium payment S$420.50 on hold.",
  "Premium payment S$420.50 - Status: Failed",
  "Premium payment S$420.50 (rejected)",
  "Your premium payment of S$420.50 did not go through.",
  "Your premium of S$420.50 has been waived.",
  "Premium S$420.50 written off",
  "Your premium of S$420.50 was charged back.",
  "We have received your premium of S$420.50.\nWe could not collect this payment.",
  "Premium payment: S$420.50\nStatus: Unsuccessful",
  "Premium payment: S$420.50\nPayment status: Pending",
  "Premium payment: S$420.50\nPayment status: Declined",
  "Insufficient funds: premium S$420.50"])
  T(`S16 "${said.replace("\n", " / ")}" is no payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 0));
for (const said of ["Your overdue premium of S$420.50 was paid on 1 March 2026.",
  "Outstanding premium of S$420.50 received on 1 March 2026.",
  "We have received your premium of S$420.50, and nothing is outstanding.",
  "Premium paid S$420.50. If your payment has not been received by 1 April, your cover may stop.",
  "Premium payment S$420.50\nPolicy status: Pending",
  "Premium payment S$420.50\nNext premium S$420.50\nPayment status: Pending",
  "We could not collect your premium of S$420.50 on 1 March, but received it on 3 March 2026.",
  "If we could not collect your premium of S$420.50, your cover stops.\nPremium received S$420.50",
  "Premium received S$420.50\nWe could not collect your next payment.",
  "Premium payment S$420.50 with no pending amount",
  "Premium payment S$420.50, late fee waived",
  "We have received your premium of S$420.50 on 1 March 2026.",
  "Premium payment: S$420.50\nStatus: Successful",
  "Premium payment: S$420.50\nPayment status: Paid",
  "Premium paid S$420.50. No amount is outstanding.",
  "Premium payment S$420.50 received. Nothing is due now.",
  "Premium paid S$420.50\nNext premium due 1 April 2026",
  "Premium S$420.50 collected on 1 March 2026 after our first attempt could not go through.",
  "Premium S$420.50 was processed on 1 March 2026."])
  T(`S17 "${said.replace("\n", " / ")}" is a payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 1));
// Real payments of money that was late or tried before, and more ways to say one was not made (Critic on PR 1632).
for (const said of ["Overdue premium S$420.50 debited from your account on 3 March 2026", "Overdue premium of S$420.50 charged to your Visa card on 3 March 2026",
  "Payment of overdue premium S$420.50 by PayNow on 3 March 2026", "Thank you for your payment of S$420.50 for your overdue premium.", "Thank you for paying the outstanding premium of S$420.50.",
  "Your premium of S$420.50 was deducted on 3 March 2026 after our first attempt failed.", "After a failed deduction on 1 March, we deducted your premium of S$420.50 on 3 March 2026.",
  "We tried to collect your premium of S$420.50 on 1 March and succeeded on 3 March 2026.", "Premium payment S$420.50 Outstanding balance S$0.00", "Premium S$420.50 debited, outstanding premium nil", "Premium payment S$420.50 (rider premium waived)"])
  T(`S18 "${said}" is a payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 1));
for (const said of ["Your premium of S$420.50 was not collected on 5 May 2026.", "Your premium of S$420.50 hasn't been received.", "We weren't able to collect your premium of S$420.50.", "Your premium payment of S$420.50 could not be processed.",
  "We will collect your premium payment of S$420.50 on 1 April 2026.", "Premium payment S$420.50 scheduled for 1 April 2026", "Premium payment S$420.50\nPayment declined", "Premium payment S$420.50\nReason: insufficient funds", "Outstanding premium S$420.50", "Your payment for the overdue premium of S$420.50 is required."])
  T(`S19 "${said.replace("\n", " / ")}" is no payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 0));

// A payment that was cancelled or given back was stored as paid too.
for (const said of ["Your premium payment of S$420.50 was cancelled.",
  "Payment of S$420.50 on 1 March 2026 was cancelled.",
  "Your premium payment of S$420.50 has been refunded to your card.",
  "Premium S$420.50 refunded on 5 March 2026.",
  "The payment of S$420.50 was voided.",
  "Your premium of S$420.50 has been credited back to your account.",
  "Premium payment S$420.50 (refunded)",
  "Premium payment S$420.50 (cancelled)",
  "We have cancelled your premium payment of S$420.50.",
  "We have refunded your premium of S$420.50.",
  "Premium refund S$420.50", "We are refunding your premium of S$420.50.", "We have credited your premium of S$420.50 back to your card.", "We received your premium of S$420.50 and refunded it on 5 March 2026.",
  "Premium payment S$420.50\nThis payment has been refunded.",
  "We have collected S$420.50 from your bank account as a repayment of your policy loan.",
  "We have collected S$420.50 from your bank account for your hospital bill.",
  "We will collect S$420.50 from your bank account on 1 March 2026."])
  T(`S20 "${said.replace("\n", " / ")}" is no payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 0));
for (const said of ["Premium S$420.50 paid, of which S$20.00 was refunded.",
  "Premium paid S$420.50. Your old rider was cancelled.",
  "Premium paid S$420.50 for the policy that was cancelled and reinstated.",
  "Premium payment S$420.50 received. It can be refunded within 14 days.",
  "Premium S$420.50 paid (non-refundable)", "Premium payment S$420.50 may be refunded within 14 days.", "Premium payment S$420.50 (GIRO arrangement cancelled)", "We have credited your premium of S$420.50 to your policy.",
  "Premium paid S$420.50 No-claim refund S$20.00", "You paid your premium of S$420.50 twice, so we have refunded S$420.50.",
  "Your premium of S$420.50 can be refunded within the free-look period.",
  "We have collected S$420.50 from your bank account on 1 March 2026.",
  "We have charged S$420.50 to your card ending 4412 on 1 March 2026.",
  "S$420.50 was collected from your account on 1 March 2026.",
  "If your policy is cancelled, your premium of S$420.50 is refunded in part.\nPremium received S$420.50",
  "1 Feb 2026 S$420.50 Paid\n1 Mar 2026 S$420.50 Paid"])
  T(`S21 "${said.replace("\n", " / ")}" is a payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 1));

// What was cancelled or returned is an earlier payment, and this one arrived (Test engineer on PR 1637).
for (const said of ["Premium of S$420.50 received on 1 March 2026 for the cancelled February deduction.", "Payment of S$420.50 received after your cancelled GIRO was set up again.", "Premium of S$420.50 received on 1 March 2026 after a returned GIRO deduction.", "Premium S$420.50 paid on 1 March 2026 to replace the returned cheque.", "Payment of S$420.50 received on 1 March 2026.\nWe have refunded the payment for your old rider."])
  T(`S24 "${said.replace("\n", " / ")}" is a payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 1));
for (const said of ["Premium of S$420.50 received on 1 March 2026 for the cancelled February deduction, and later returned by the bank.", "Premium of S$420.50 received after a returned GIRO deduction but it was also returned.", "Premium S$420.50 deducted after a failed attempt was rejected again.",
  "Premium of S$420.50 to be paid for the returned GIRO deduction.", "Please make sure S$420.50 premium is paid after the returned deduction.", "Premium of S$420.50 must be received for the cancelled February deduction.", "Refund of S$420.50 paid on 1 March 2026 for the cancelled February premium.", "S$420.50 paid to you for the cancelled premium deduction."])
  T(`S26 "${said}" is no payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 0));
for (const said of ["Your returned premium payment of S$420.50 is due again.", "We charge a fee for your returned premium payment of S$420.50.", "Premium of S$420.50 not received after the returned GIRO deduction.", "Your premium of S$420.50 was received and then returned.", "Payment of S$420.50 received on 1 March 2026.\nWe have refunded this payment in full."])
  T(`S25 "${said.replace("\n", " / ")}" is no payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 0));
for (const said of ["Premium of S$420.50 paid by card because your GIRO was cancelled.", "Premium of S$420.50 paid by bank transfer on 1 March 2026 as your standing order was rejected.", "We received S$420.50 on 1 March 2026 in place of the payment that was returned."])
  T(`S27 "${said}" is a payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 1));
for (const said of ["Payment of S$420.50 received on 1 March 2026.\nWe returned the full amount on 5 March 2026.", "Payment of S$420.50 received on 1 March 2026.\nWe have refunded the whole premium to your card.", "Premium of S$420.50 paid by card was returned because your GIRO was cancelled.", "Premium of S$420.50 must be paid by card because your GIRO was cancelled.", "Premium of S$420.50 paid by card because your GIRO was cancelled was later refunded."])
  T(`S28 "${said.replace("\n", " / ")}" is no payment`, () => assert.equal(read(R, "Premium receipt" + NO + said, { paid: 420.5, date: D }).paymentRecords.length, 0));

console.log(`said titles: ${failed} failed`);
if (failed) process.exit(1);
