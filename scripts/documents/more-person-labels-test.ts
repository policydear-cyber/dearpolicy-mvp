/** Policies name the person they are for in many words: "Main driver", "Traveler", "Who's covered", "Policy holder",
 * "Certificate holder". Only a few were known, so a schedule using another lost its kind, and with it the person's cover on
 * Home and Coverage. Each label counts only over a name the reading itself gives as insured. Made-up papers and names.
 *   npm run -s documents:more-person-labels-test */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";
import type { PolicyExtraction } from "@/lib/ai/extract-policy";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : String(e)); } };
const kind = (text: string, role: PolicyExtraction["documentRole"] = "personal_schedule", names = ["Tobias Quill"]) => plausibleRole(role, text, [{ pageNumber: 1, text }], [], names);
const paper = (line: string, number = "Policy number: AB-20931") => `Harbour Mutual\nYour insurance\n${number}\n${line}\nCover: S$50,000`;

T("P1 the person beside the label, in the words policies use", () => {
  for (const l of ["Main driver: Mr Tobias Quill", "Named drivers: Tobias Quill", "Driver 1: Tobias Quill", "Traveler: Tobias Quill", "Lead traveller: Tobias Quill", "Travellers: Tobias Quill", "Who's covered: Tobias Quill", "Who is covered: Tobias Quill",
    "Persons covered: Tobias Quill", "Policy holder: Tobias Quill", "Policy Holder Tobias Quill", "Policyholder's name: Tobias Quill", "Certificate holder: Tobias Quill", "Assured: Tobias Quill", "Insured name: Tobias Quill", "Insured(s): Tobias Quill",
    "Insured 1: Tobias Quill", "Subscriber: Tobias Quill", "Annuitant: Tobias Quill", "Cardholder: Tobias Quill", "Student: Tobias Quill", "Proposer: Tobias Quill", "Issued to: Tobias Quill", "Name: Tobias Quill", "Full name\tTobias Quill"])
    assert.equal(kind(paper(l)), "personal_schedule", l);
});
T("P2 on the next line, in a column, and beside another person", () => {
  for (const l of ["Main driver\nTobias Quill", "Reg: AB12 CDE\tMain driver: Tobias Quill", "Plan: Gold   Traveller: Tobias Quill", "Travellers: Oriel Quill & Tobias Quill", "Travellers: Tobias Quill and Oriel Quill", "Who's covered: Tobias Quill, Oriel Quill"])
    assert.equal(kind(paper(l)), "personal_schedule", l);
});
T("P3 only over the insured the reading gives, never a payer, an adviser, a beneficiary or a sentence", () => {
  for (const l of ["Main driver: Oriel Quill", "Traveller: Any person under 70", "Who's covered: You and your family", "Beneficiary: Tobias Quill", "Payer: Tobias Quill", "Your adviser: Tobias Quill", "Prepared for: Tobias Quill", "Company name: Tobias Quill",
    "We wrote to the driver Tobias Quill last week", "Main driver: Tobias Quillfeather", "Tobias Quill"]) assert.equal(kind(paper(l)), null, l);
  assert.equal(kind(paper("Main driver: Tobias Quill"), "personal_schedule", []), null, "no insured was read");
});
T("P4 a number is still needed, and a quotation, a sample or a guide stays what it is", () => {
  assert.equal(kind(paper("Main driver: Tobias Quill", "Vehicle: AB12 CDE")), null);
  for (const t of ["Motor Insurance Quotation", "Sample Policy Schedule", "Product Summary"]) assert.equal(kind(`${t}\nPolicy number: AB-20931\nMain driver: Tobias Quill`), null, t);
  assert.equal(kind(paper("Main driver: Tobias Quill"), "benefit_guide"), null);
});
T("P5 a trip's certificate numbered by its confirmation is a certificate; a booking is not", () => {
  const trip = (title: string, n: string) => `Blue Heron Assistance\n${title}\n${n}\nTraveler: Tobias Quill\nTrip dates: 5 Feb 2026 - 19 Feb 2026`;
  for (const n of ["Confirmation #: TCG-8831-A", "Confirmation number TCG-8831", "Cover note no. CN88231"]) assert.equal(kind(trip("Certificate of Insurance", n), "certificate"), "certificate", n);
  for (const n of ["Confirmation #: pending", "Booking reference TCG-8831"]) assert.equal(kind(trip("Certificate of Insurance", n), "certificate"), null, n);
});
T("P6 a bill, booking, claim paper, form or report beside a policy number is not that person's cover", () => {
  for (const [title, line, more] of [["Final Bill", "Name: Tobias Quill", "Balance due S$300.00"], ["Motor Accident Report", "Driver: Tobias Quill", ""], ["Claim Settlement Advice", "Assured: Tobias Quill", "Amount paid: S$500"], ["Application Form", "Proposer: Tobias Quill", ""],
    ["Proposal for Life Assurance", "Proposer: Tobias Quill", ""], ["Financial Planning Report", "Name: Tobias Quill", ""], ["Booking Confirmation", "Lead traveller: Tobias Quill", "Travel insurance: S$45.00"], ["GIRO Form", "Name: Tobias Quill", ""], ["School Invoice", "Student: Tobias Quill", ""],
    ["Credit Card Statement", "Cardholder: Tobias Quill", "Complimentary travel insurance S$500,000"], ["Kestrel House", "Insured name: Tobias Quill", "We have approved your claim for S$500."], ["Kestrel House", "Proposer: Tobias Quill", "We are unable to accept your application."]])
    assert.equal(kind(`Harbour Mutual\n${title}\nPolicy number: AB-20931\n${line}\n${more}`), null, title);
  assert.equal(kind("Heron Hotel\nConfirmation number 8831\nName: Tobias Quill\nStay 5 February 2027"), null, "no insurance");
  assert.equal(kind("Harbour Mutual\nStatement of Insurance\nPolicy number: AB-20931\nMain driver: Tobias Quill"), "personal_schedule");
});
T("P7 a page with long runs of spaces is read at once", () => {
  const t = Date.now(); kind(`Harbour Mutual\nPolicy number: AB-20931\nDriver${" ".repeat(20000)}x`); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});
T("P8 a name under somebody else's heading, an application and a rental agreement are not the person's cover", () => {
  for (const h of ["Emergency contact\nName: Tobias Quill", "Nominee\nRelationship: Brother\nName: Tobias Quill", "Beneficiary details:\nFull name: Tobias Quill", "Your adviser\nName: Tobias Quill", "Nominee   Name: Tobias Quill"]) assert.equal(kind(paper(h)), null, h);
  assert.equal(kind(paper("Insured person\nName: Tobias Quill\nEmergency contact\nName: Oriel Quill")), "personal_schedule");
  assert.equal(kind(paper("Emergency contact\nName: Oriel Quill\nPerson insured\nName: Tobias Quill")), "personal_schedule");
  for (const t of ["Application for Insurance", "Vehicle Rental Agreement", "Extended Warranty Certificate", "Insurance Recommendation", "Membership Agreement"]) assert.equal(kind(`${t}\nContract no. AB-20931\nDriver: Tobias Quill\nName: Tobias Quill\nCollision cover: S$2,000`), null, t);
});
T("P9 a policy numbered by the word alone, and a life covered or an insured student", () => {
  for (const n of ["Policy: CM26-PC-0033", "Your policy: 8823-1190-7", "Policy\tCM26-PC-0033", "Policy schedule no. 0091-22334", "Schedule number: HX-88120", "Agreement number: 5512099"]) assert.equal(kind(paper("Insured: Tobias Quill", n)), "personal_schedule", n);
  for (const n of ["Policy: Gold 2026", "Policy: 2026", "Policy: 01/02/2026", "Policy: S$50,000", "Our policy 2024/2025 applies", "Policy: Plan-A", "Your policy: 12", "Reference: CM26-0033", "Account number 5512099", "Policy: see page 1234"]) assert.equal(kind(paper("Insured: Tobias Quill", n)), null, n);
  // A wording's or a bill's own document number, and another kind of agreement's, are no policy's.
  for (const t of ["Harbour Mutual\nTerms\nDocument no. 0045512\nThe Life Assured. Sum Assured. Policyholder. Date of birth.", "Harbour Mutual\nHospital Plan\nDocument number: HPW-2024118\nInsured person: Tobias Quill", "Fern Road Hospital\nDocument no. 10023344\nInsured: Tobias Quill\nTotal amount due S$900.00",
    "Harbour Bank\nLoan Agreement\nAgreement number: 5512099\nInsured: Tobias Quill\nLoan S$50,000", "Swift Cars\nAgreement no. 5512099\nDriver: Tobias Quill\nCollision damage cover, excess S$2,000", "Wave Mobile\nAgreement number: 5512099\nInsured: Tobias Quill\nDevice insurance S$1,200"]) assert.equal(kind(t), null, t);
  for (const l of ["Life covered: Tobias Quill", "Lives covered\nTobias Quill", "Insured student: Tobias Quill"]) assert.equal(kind(paper(l)), "personal_schedule", l);
  for (const t of ["Policy Wording", "General Conditions"]) assert.equal(kind(`${t}\nPolicy: HPW-2024-001\nLife covered: the person named`, "policy_wording"), "policy_wording", t);
});
console.log(`more person labels: ${failed} failed`);
if (failed) process.exit(1);
