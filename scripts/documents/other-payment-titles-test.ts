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
console.log(`other payment titles: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
