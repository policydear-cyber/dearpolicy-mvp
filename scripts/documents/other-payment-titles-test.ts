/** Renewal, receipt, statement and policy change papers the reader named right lost their type when the title was not one of
 * a few words. Made-up papers; pure, no database or model.
 *   node --import tsx scripts/documents/other-payment-titles-test.ts */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const kind = (role: string, text: string) => plausibleRole(role as never, text, [{ pageNumber: 1, text }] as never, [], ["Ada Lim"]);
const OWN = "\nHarbour Life Insurance\nPolicy number: HL-20418\nPolicyholder: Ada Lim\nInsured person: Ada Lim\nPremium: S$300.00\nIf you have a claim, call us.";
const T: Record<string, string[]> = {
  renewal_statement: ["Your Renewal", "Time to Renew", "Renewal Reminder", "Renewal Offer", "Renewal of Your Policy", "Renewal Letter", "Policy Renewal", "Home Insurance Renewal", "Renewal of your car insurance"],
  premium_receipt: ["Payment Confirmation", "Confirmation of Payment", "Acknowledgement of Payment", "Payment Received", "Proof of Premium Payment"],
  annual_statement: ["Policy Anniversary Statement", "Policy Value Statement", "Bonus Statement", "Annual Bonus Notice", "Annual Policy Review"],
  endorsement: ["Policy Alteration", "Notice of Change", "Confirmation of Policy Change", "Policy Variation", "Changes to your travel insurance", "Addendum"],
};
check("P1 the type the reader read right is kept", () => {
  for (const [role, titles] of Object.entries(T)) for (const t of titles) for (const title of [t, t.toUpperCase()]) assert.equal(kind(role, title + OWN), role, `${role}: ${title}`);
});
check("P2 a paper that is not that payment, renewal or change is not", () => {
  for (const [role, title] of [["premium_receipt", "Claim Payment Confirmation"], ["premium_receipt", "Refund Payment Confirmation"], ["premium_receipt", "Payment Confirmation - Unsuccessful"], ["premium_receipt", "Loan Payment Confirmation"],
    ["premium_receipt", "Invoice"], ["premium_receipt", "Debit Note"], ["renewal_statement", "Renewal Offer Declined"], ["renewal_statement", "Notice of Non-Renewal"], ["endorsement", "Policy Change Request"], ["endorsement", "Proposed Policy Change"], ["annual_statement", "Sample Bonus Statement"], ["renewal_statement", "Renewal Offer Expired"], ["renewal_statement", "Documents Enclosed\nRenewal Letter"]])
    assert.equal(kind(role, title + OWN), null, `${role}: ${title}`);
});
check("P3 the number, the person and the premium are still needed", () => {
  assert.equal(kind("renewal_statement", "Renewal Offer\nHarbour Life Insurance\nPremium: S$300.00"), null, "no policy number");
  assert.equal(kind("endorsement", "Notice of Change\nHarbour Life Insurance\nWe changed our address."), null);
  assert.equal(kind("endorsement", "Notice of Change" + OWN + "\nWe have declined your request."), null, "a change not made");
  assert.equal(kind("premium_receipt", "Payment Confirmation\nPolicy number: HL-20418\nAmount paid: S$300.00"), null, "a payment for what");
});
check("P4 a title naming another kind decides, and a sentence is no title", () => {
  assert.equal(kind("renewal_statement", "Policy Renewal\nPolicy Schedule" + OWN), null);
  assert.equal(kind("premium_receipt", "Certificate of Insurance\nPayment Confirmation" + OWN), null);
  assert.equal(kind("renewal_statement", "It is time to renew your policy and we have enclosed your papers" + OWN), null);
});
check("P5 a sample, quotation, application, draft or cancelled paper is nobody's cover, whatever personal type was read", () => {
  for (const t of ["Sample Cover Note", "Cover Note Quotation", "Application for Cover Note", "Cancelled Cover Note", "Cover Note\nSpecimen", "Draft Cover Note", "Sample Policy Schedule", "Policy Schedule\nDRAFT", "Request for Certificate of Insurance", "Draft Travel Insurance Certificate"])
    for (const role of ["personal_schedule", "certificate", "endorsement"]) for (const title of [t, t.toUpperCase()]) assert.equal(kind(role, title + OWN), null, `${role}: ${title}`);
  for (const [role, title] of [["personal_schedule", "Policy Schedule"], ["personal_schedule", "Policy Schedule\nApplication for Insurance Policy"], ["certificate", "Certificate of Insurance"], ["personal_schedule", "Policy Schedule - Voidable Clauses Included"], ["personal_schedule", "Policy Schedule\nSample Medical Clinic"], ["personal_schedule", "Policy Schedule\nCancellation: 30 days' notice"]])
    assert.equal(kind(role, title + OWN), role, title);
});
check("P6 what the paper says can undo the kind its title gives (Critic)", () => {
  for (const line of ["We have paid S$2,000.00 to your bank account.", "S$2,000.00 has been credited to your account.", "We have refunded your premium of S$300.00.", "Your payment was not successful.", "Your premium payment failed.", "Claim number: C-1", "Your cash payout of S$5,000 was paid.", "Maturity benefit paid: S$45,000", "We are still waiting for your payment.", "Loan repayment received: S$500", "Your premium payment of S$300.00 was reversed by your bank.", "Claim payment: S$2,000.00"])
    assert.equal(kind("premium_receipt", "Payment Confirmation" + OWN + "\n" + line), null, line);
  for (const line of ["We have received your payment of S$300.00.", "Paid to Harbour Life on 1 Dec 2026.", "Premiums are not refunded if you cancel.", "If your payment is not successful, we will tell you.", "We have sent you this receipt by email."]) assert.equal(kind("premium_receipt", "Payment Confirmation" + OWN + "\n" + line), "premium_receipt", line);
  for (const line of ["We cannot renew your policy.", "Your policy will not be renewed."]) assert.equal(kind("renewal_statement", "Renewal Letter" + OWN + "\n" + line), null, line);
  assert.equal(kind("renewal_statement", "Renewal Letter" + OWN + "\nIf you do nothing, your policy will not be renewed."), "renewal_statement");
  for (const line of ["Our claims address is changing.", "We have updated our privacy policy.", "Your request is being processed."]) assert.equal(kind("endorsement", "Notice of Change" + OWN + "\n" + line), null, line);
  assert.equal(kind("endorsement", "Notice of Change" + OWN + "\nYour address was updated."), "endorsement");
});
check("P7 a policy issued with its application in front is still that policy (Critic)", () => {
  const pack = (role: string, ...pages: string[]) => plausibleRole(role as never, pages.join("\n"), pages.map((text, i) => ({ pageNumber: i + 1, text })) as never, [], ["Ada Lim"]);
  for (const first of ["Application for Insurance Policy", "Policy Application", "Life Insurance Policy Proposal"]) assert.equal(pack("personal_schedule", first + OWN, "Policy Schedule" + OWN), "personal_schedule", first);
  assert.equal(pack("certificate", "Request for Certificate" + OWN, "Certificate of Insurance" + OWN), "certificate");
  for (const first of ["Sample Policy Schedule", "Policy Quotation", "Draft Policy", "Cancelled Policy"]) assert.equal(pack("personal_schedule", first + OWN, "Policy Schedule" + OWN), null, first);
  assert.equal(pack("personal_schedule", "Policy Application" + OWN, "Proposed Policy Schedule" + OWN), null);
  assert.equal(pack("personal_schedule", "Policy Application" + OWN, "Health questions"), null);
});
check("P8 a receipt says the premium was paid (Test engineer)", () => {
  const own = OWN.replace("Premium: S$300.00\n", "");
  for (const line of ["Your payment did not go through. Please pay your premium of S$210.00 again.", "Your premium of S$210.00 will be taken on 01/02/2027.", "You paid the hospital S$1,200.00. Send this with your claim. Premiums are not included.", "We have paid your cash benefit of S$5,000.00. No premium is due.", "Amount paid: S$210.00"])
    for (const title of ["Payment Confirmation", "Proof of Payment"]) assert.equal(kind("premium_receipt", title + own + "\n" + line), null, line);
  for (const line of ["We have received your premium of S$210.00 on 01/12/2026.", "Premium paid    S$210.00", "Annual premium: S$210.00", "Premium S$210.00 paid by card. Do not send cash.", "Thank you for your premium payment of S$210.00."])
    assert.equal(kind("premium_receipt", "Payment Confirmation" + own + "\n" + line), "premium_receipt", line);
  assert.equal(kind("endorsement", "Notice of Change" + OWN + "\nWe could not make this change."), null);
  for (const title of ["Insurance Quotation", "Insurance Proposal"]) assert.equal(kind("personal_schedule", title + OWN), null, title);
  assert.equal(kind("personal_schedule", "Policy Schedule\nTrip delay\nCancelled" + OWN), "personal_schedule", "a table's heading");
});
check("P9 a policy issued with its quotation in front is still that policy, whatever its short title (Critic)", () => {
  const pack = (...pages: string[]) => plausibleRole("personal_schedule", pages.join("\n"), pages.map((text, i) => ({ pageNumber: i + 1, text })) as never, [], ["Ada Lim"]);
  for (const front of ["Insurance Quotation", "Insurance Proposal"]) {
    for (const title of ["Schedule", "Certificate", "Policy Document", "Your Insurance Policy", "Policy Schedule"]) assert.equal(pack(front + OWN, title + OWN), "personal_schedule", `${front}, ${title}`);
    for (const back of ["About your policy" + OWN, "Policy Document\nGeneral terms", "Schedule\nDRAFT" + OWN, "Policy Wording" + OWN]) assert.equal(pack(front + OWN, back), null, `${front}, ${back}`);
  }
  assert.equal(kind("premium_receipt", "Payment Confirmation" + OWN + "\nWe did not receive this payment."), null);
});
console.log(`other payment titles: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
