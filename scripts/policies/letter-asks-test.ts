/** Papers an insurer's letter asks for by a date (Home), and the day a letter prints as its own (Documents) (TE2 round 158
 * #1 and #3). Made-up letters and names; the database part runs only against a disposable local PostgreSQL. No model call.
 *   npm run -s policies:letter-asks-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { approvalUntil, letterChangesApproval, letterAnswersAsk, letterEndsReview, letterAsksOf, letterAsksFor, letterGreets } from "@/lib/policies/letter-asks";
import { maturityNoticesFor, numbersOfDocuments } from "@/lib/policies/maturity-notice";
import { approvalUntilLine, letterAskLine } from "@/lib/policies/lapse-notice-line";
import { letterDateText } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const TODAY = dayOf("2026-12-25")!;
const asks = (text: string) => letterAsksOf([{ page: 1, text }], TODAY).map((a) => a.sentence);
const CLAIM = "Harbour Life\nPolicy Number: HL-5501278\nDate: 24/11/2026\nDear Nadia Haddad,\nWe have received your death claim.\nPlease send us the death certificate and your bank details by 31/01/2027.\nWe will write to you once the claim has been assessed.";

async function main() {
  await test("a letter's request for papers by a day still ahead is its own sentence", () => {
    assert.deepEqual(asks(CLAIM), ["Please send us the death certificate and your bank details by 31/01/2027."]);
    for (const s of ["We need your medical report by 15 January 2027.", "The completed claim form must reach us by 15 Jan 2027.", "Kindly submit the original hospital bills no later than 2027-01-15.",
      "Please complete and return the enclosed form on or before 15/01/2027.", "Please send us the documents by 25/12/2026.", "The signed form should be returned by the 15 January 2027."]) assert.deepEqual(asks(s), [s], s);
    assert.deepEqual(asks("Please send us the claim form and a copy of your\npassport by 31/01/2027."), ["Please send us the claim form and a copy of your passport by 31/01/2027."]);
  });
  await test("a bill to send, and a day given in the next sentence (TE2 round 174 #1)", () => {
    for (const s of ["Please send us the final hospital bill by 10/01/2027.", "We need the itemised bill by 10/01/2027.", "We need your medical report by 10/01/2027 so that we can pay your claim."]) assert.deepEqual(asks(s), [s], s);
    for (const [a, b] of [["We need the final hospital bill before we can assess it.", "Please send it by 10/01/2027."], ["We need your discharge summary before we can pay your claim.", "Please send it to us by 10/01/2027."], ["We are still waiting for your medical report.", "It must reach us by 10/01/2027."],
      ["We have not received your claim form.", "We must receive it by 10/01/2027."], ["Please send us the original receipts.", "You must send them by 10/01/2027."],
      ["We need the final bill from the hospital before we can assess it.", "Please send it by 10/01/2027."], ["We need two documents: the hospital bill and the referral letter.", "Please send them by 10/01/2027."], ["We need further information about your claim.", "Please send it by 10/01/2027."]]) assert.deepEqual(asks(`We have received your claim.\n${a}\n${b}`), [`${a} ${b}`], a);
    for (const l of [["We need the final hospital bill before we can assess it.", "Please send it by 10/12/2026."], ["We need your premium payment receipt.", "Please send it by 10/01/2027."], ["We need two weeks to review your documents.", "Please send them by 10/01/2027 to pay less."], ["We need some time to read your documents."], ["We do not need your receipts.", "Please send them by 10/01/2027."], ["We need your report before we can assess it.", "Please pay it by 10/01/2027."],
      ["If you wish to claim, we need your medical report.", "Please send it by 10/01/2027."], ["We need your medical report.", "Our office is closed.", "Please send it by 10/01/2027."], ["We have sent the hospital bill to your bank.", "Please pay it by 10/01/2027."], ["Please pay your hospital bill by 10/01/2027."], ["We need your medical report.", "Please send it to your doctor by 10/01/2027."],
      ["We will pay the hospital bill by 10/01/2027."]]) assert.deepEqual(asks(l.join("\n")), [], l.join(" / "));
    const bill = "We need the final hospital bill before we can assess it. Please send it by 10/01/2027.", came = (text: string, ask?: string) => letterAnswersAsk([{ page: 1, text }], ask);
    assert.equal(came("We have received your hospital bill.", bill), true); assert.equal(came("We have now received the final bill.", bill), true);
    assert.equal(came("We have received your hospital bill and medical report.", "Please send us the hospital bill and medical report by 10/01/2027."), true);
    // One paper answers no request for another, nor the rest of a list, nor an approval's day (Critic).
    for (const [text, ask] of [["We have received your medical report.", bill], ["We have received your police report.", "We need your medical report by 10/01/2027."], ["We have received your medical report.", "Please send us the hospital bill and medical report by 10/01/2027."], ["We have received your hospital bill.", undefined]] as const) assert.equal(came(text, ask), false, text);
    for (const s of ["We need the receipts so we can pay you by 10/01/2027.", "We need the hospital bill before we can pay your claim of S$500.00 by 10/01/2027."]) assert.deepEqual(asks(s), [], s);
    assert.equal(letterAnswersAsk([{ page: 1, text: "We have received your claim." }]), false);
  });
  await test("thanks for a paper is word that it came", () => {
    const came = (text: string) => letterAnswersAsk([{ page: 1, text }], "Please send us the final hospital bill by 10/01/2027.");
    for (const t of ["Thank you for your hospital bill, which we received on 20/12/2026.", "Thank you for sending us the hospital bill."]) assert.equal(came(t), true, t);
    assert.equal(came("Thank you for your claim and hospital bill."), true);
    for (const t of ["Thank you for your claim for hospital bills.", "Thank you for your query about hospital bills.", "Thank you for your patience regarding hospital bills.", "Thank you for the hospital bill enquiry.", "Thank you for your interim hospital bill.", "We have received your interim hospital bill."]) assert.equal(came(t), false, t);
    for (const t of ["Thank you for your dental bill.", "Thank you for your claim.", "Thank you for your hospital bill. We still need your discharge summary."]) assert.equal(came(t), false, t);
  });
  await test("nothing is said for a day that has passed, a premium, an offer, a rule or two different days", () => {
    for (const s of ["Please send us the documents by 24/12/2026.", "Please pay your premium of S$120.00 by 31/01/2027.", "Please send proof of your premium payment by 31/01/2027.",
      "If you wish to convert, please send us the form by 31/01/2027.", "Please complete our survey form by 31/01/2027.", "Please send us the documents by 31/01/2027 or by 28/02/2027.",
      "Please send us the documents within 30 days.", "Claims documents are kept by us.", "We require 30 days to process the documents.", "Your policy ends by 31/01/2027.", "Your documents were sent by 31/01/2027."]) assert.deepEqual(asks(s), [], s);
  });
  await test("more ways a letter asks, and sentences that only look like a request (Critic)", () => {
    for (const s of ["You must submit the form by 31/01/2027.", "Please let us have your bank details by 31/01/2027.", "Please sign and return the claim form by 31/01/2027.", "Could you please send us the medical report by 31/01/2027."]) assert.deepEqual(asks(s), [s], s);
    assert.deepEqual(asks("Please send us the Death Certificate and\nBank Details by 31/01/2027."), ["Please send us the Death Certificate and Bank Details by 31/01/2027."]);
    for (const s of ["We require all insurers to submit reports by 31/01/2027.", "We need to update our records by 31/01/2027.", "Please return the form by 31/01/2027 to switch to our new plan.",
      "Please send us receipts for treatment received before 31 January 2027.", "Please send the outstanding amount with this statement by 31/01/2027."]) assert.deepEqual(asks(s), [], s);
  });
  await test("the day first, a deadline line, a list of papers (TE2 on #1476)", () => {
    for (const s of ["You have until 31/01/2027 to send us the medical report.", "Deadline to submit your claim documents: 31/01/2027", "All claim documents should be submitted by 31/01/2027.", "Please reply with your NRIC copy by 31/01/2027."]) assert.deepEqual(asks(s), [s], s);
    for (const list of ["We need the following by 31/01/2027:\n- Death certificate\n- Bank details\nYours sincerely,", "We need the following by 31/01/2027:\n\n1. Death certificate;\n2. Bank details.\n\nWe will write again."]) assert.deepEqual(asks(list), ["We need the following by 31/01/2027: Death certificate; Bank details"], list);
    for (const s of ["You have until 31/01/2027 to pay your premium.", "You have until 24/12/2026 to send us the medical report.", "All claims must be submitted by 31/01/2027.", "Deadline to opt out of marketing forms: 31/01/2027", "We offer the following by 31/01/2027:\n- Free information pack"]) assert.deepEqual(asks(s), [], s);
    assert.equal(letterDateText("Harbour Life\nSeptember 2, 2026\nDear Nadia,"), "2 Sep 2026");
    assert.equal(letterDateText("Date: September 2, 2026"), "2 Sep 2026");
    assert.equal(letterDateText("Harbour Life\nSingapore, 2 September 2026"), "2 Sep 2026");
    for (const s of ["Born, 2 September 1980", "Expires, 2 September 2030"]) assert.equal(letterDateText(s), null, s);
  });
  await test("the day until which a decision may be reviewed (TE2 round 164 #3)", () => {
    for (const s of ["You may ask us to review this decision by 28/02/2027.", "If you disagree with our decision, you may appeal in writing by 28 February 2027.", "You have until 28/02/2027 to appeal.", "You have the right to request a review of the claim decision by 28/02/2027.",
      "Any appeal must reach us by 28/02/2027.", "Should you wish to appeal, please write to us by 28/02/2027.", "You can ask us to reconsider your claim no later than 28/02/2027."]) assert.deepEqual(asks(s), [s], s);
    assert.deepEqual(asks("You may ask us to review this decision. Your request must reach us by 28/02/2027."), ["You may ask us to review this decision. Your request must reach us by 28/02/2027."]);
    for (const s of ["You may ask us to review this decision by 24/12/2026.", "You may ask us to review this decision within 60 days.", "We will review our decision by 28/02/2027.", "You may ask for a free policy review by 28/02/2027.", "You may not appeal this decision after review by 28/02/2027.",
      "You can ask us to review your cover by 28/02/2027.", "You may ask us to review your premium by 28/02/2027.", "You may appeal by 28/02/2027 or by 31/03/2027.", "You may ask us to review this decision. We are open by 28/02/2027.", "Please support our charity appeal by 28/02/2027."]) assert.deepEqual(asks(s), [], s);
  });
  await test("what happens if it is not sent takes nothing from the request (TE2 round 184 #1)", () => {
    const D = "15/01/2027";
    for (const t of [`Please send us a new medical report by ${D}, or your payments will stop.`, `Please send us a new medical report by ${D} or your monthly benefit may be suspended.`, `You must send us your completed claim form by ${D}, otherwise we will close your claim.`, `Please send us the medical report by ${D}, or we may have to stop paying you.`,
      `We need your latest medical report by ${D}, or we cannot continue your payments.`, `Please return the signed form by ${D}, or your cover will end.`,
      `If we do not receive your medical report by ${D}, your payments will stop.`, `If you do not send us a new medical report by ${D}, we will stop your payments.`, `Unless we receive your completed claim form by ${D}, your claim will be closed.`, `Your payments will stop unless you send us a new medical report by ${D}.`, `We will close your claim if we do not receive your hospital bill by ${D}.`,
      `Please send your latest tax statement by ${D}.`, `Please send us a copy of your latest tax return by ${D}.`, `We need your notice of assessment by ${D}.`, `You must submit your tax records to us by ${D}.`, `If you do not send your tax statement by ${D}, your payments will stop.`]) assert.deepEqual(asks(t), [t], t);
    const two = `We need your medical report. Please send it by ${D}, or your payments will stop.`;
    assert.deepEqual(asks(two), [two]);
    for (const t of [`Please send us your payment by ${D}, or your cover will end.`, `Please send us the premium receipt and payment by ${D}, or your payments will stop.`, `If we do not receive your premium by ${D}, your policy will lapse.`, `If we receive your medical report by ${D}, your payments will continue.`, `If your doctor does not send the report by ${D}, your payments will stop.`,
      `Your payments will stop on ${D}.`, `Please send us a medical report, or your payments will stop by ${D}.`, `Please send us a new medical report by ${D}, or your payments will stop on 31/01/2027.`, `Please send us a medical report by 15/01/2025, or your payments will stop.`, `If we do not receive it by ${D}, your payments will stop.`,
      `Please submit your tax documents by ${D}.`, `You must submit your tax documents by ${D}.`, `Please submit this tax certificate by ${D}.`, `Please send this tax certificate by ${D}.`, `Please complete your tax assessment by ${D}.`, `Please submit your notice of assessment by ${D}.`,
      `Please submit your tax return by ${D}.`, `Please send your tax statement to your accountant by ${D}.`, `Please send this tax statement with your tax return by ${D}.`]) assert.deepEqual(asks(t), [], t);
  });
  await test("a review right is the household's own, by its own day (Critic, #1497)", () => {
    const D = "28/02/2027";
    for (const s of [`Appeals must be lodged by ${D}.`, `The deadline to appeal is ${D}.`, `Appeals should be received on or before ${D}.`, `If you wish to appeal, we must receive your letter by ${D}.`, `You may appeal against this decision. To do so, write to us by ${D}.`,
      `You may appeal by ${D} and we will look at your claim again.`, `You may ask us to review this decision and we will look at it again. Your appeal must reach us by ${D}.`]) assert.deepEqual(asks(s), [s], s);
    for (const s of [`You may ask us to review the decision made by ${D}.`, `You may ask us to review your claim for treatment before ${D}.`, `You may ask us to review this decision, and we will reply by ${D}.`, `You may appeal this decision. Your appeal will be decided by ${D}.`,
      `You may appeal this decision. You will receive our letter by ${D}.`, `You may appeal. This letter is valid if signed by ${D}.`, `Please ask your doctor to review the assessment by ${D}.`, `You must submit a claim and attend a medical review by ${D}.`]) assert.deepEqual(asks(s), [], s);
    // Papers asked for so that the insurer can review the claim are papers to send, and end when they arrive.
    const papers = letterAsksOf([{ page: 1, text: `Please send us the medical report so we can review your claim by ${D}.` }], TODAY);
    assert.equal(papers.length, 1); assert.equal(papers[0]!.review, undefined);
    assert.deepEqual(asks(`You may appeal this decision. Please return the claim form by ${D}.`), [`Please return the claim form by ${D}.`]);
  });
  await test("only a letter about the review ends the right to one (Critic, #1497)", () => {
    for (const s of ["We have reviewed your claim and are unable to pay it.", "We have now reviewed your claim for the clinic visit and approved it.", "You have 60 days to appeal.", "See overleaf for how to appeal.", "If you wish to appeal, call us.", "We have reviewed your policy.", "You may ask us to reconsider this decision."]) assert.equal(letterEndsReview([{ text: s }]), false, s);
    for (const s of ["We have received your appeal.", "We have reviewed our decision and it stays the same.", "We have completed our review of the decision.", "Following your request for a review, our decision is unchanged.", "We received your request to review our decision.", "Your appeal was unsuccessful."]) assert.equal(letterEndsReview([{ text: s }]), true, s);
  });
  await test("a doctor's assessment asked for to keep a benefit paid (TE2 round 165 #6)", () => {
    for (const s of ["Please send us a new doctor's assessment by 31/10/2027 to keep the payments going.", "Please send us a new medical report by 31/10/2027 so that your monthly payments can continue.", "Please send us an updated doctor’s letter by 31/10/2027 to continue receiving your benefit."]) assert.deepEqual(asks(s), [s], s);
    for (const s of ["Please send us your premium payment by 31/10/2027 to keep the payments going.", "Please send proof of your payment by 31/10/2027 to keep your cover."]) assert.deepEqual(asks(s), [], s);
  });
  await test("a list is read whole or said to go on, never cut short (Critic)", () => {
    const lead = "We need the following by 31/01/2027:";
    const one = (text: string) => { const a = asks(text); assert.equal(a.length, 1, text + " -> " + JSON.stringify(a)); return a[0]; };
    assert.equal(one(`${lead}\n- Death certificate\n- NRIC of the claimant\n- Bank details\nYours sincerely,`), `${lead} Death certificate; NRIC of the claimant; Bank details`);
    assert.match(one(`${lead}\n- Death certificate\n- Dr. Lim's report\n- Bank details\n\nThank you.`), /Death certificate; Dr\. Lim's report; Bank details$/);
    assert.doesNotMatch(one(`${lead}\nDeath certificate\nBank details\nYour claim documents are safe with us\nYours sincerely,`), /safe with us/);
    assert.match(one(`${lead}\n- Premium receipts\n- Bank details\n\nThank you.`), /Premium receipts; Bank details$/);
    assert.match(one("Please send us by 31/01/2027:\n- Death certificate\n- Bank details\n\nThank you."), /Death certificate; Bank details$/);
    assert.deepEqual(asks("You have until 31/01/2027 to return the policy documents for a refund."), []);
    for (const s of ["Admitted, 2 September 2026", "Discharged, 2 September 2026", "Birthday, 2 September 1980", "Maturity, 2 September 2040"]) assert.equal(letterDateText(s), null, s);
  });
  await test("the soonest comes first, and the same sentence is said once", () => {
    const text = "Please send us the police report by 28/02/2027.\nPlease send us the claim form by 31/01/2027.\nPlease send us the claim form by 31/01/2027.";
    assert.deepEqual(asks(text), ["Please send us the claim form by 31/01/2027.", "Please send us the police report by 28/02/2027."]);
  });
  await test("a letter answers an earlier one only when it says the papers came or the claim was decided", () => {
    const answers = (text: string) => letterAnswersAsk([{ page: 1, text }]);
    for (const s of ["We have received your documents.", "Your claim has been approved.", "We paid S$1,000 to your bank account.", "No further documents are needed.", "We have settled your claim."]) assert.equal(answers(s), true, s);
    for (const s of ["We have received your death claim.", "Once we have received your documents we will write again.", "We will write to you once the claim has been assessed.", "Your annual statement is enclosed.",
      "We have received your documents but still need the bank details by 31/01/2027.", "We have paid your annual bonus into your policy.", "We have accepted your change of address."]) assert.equal(answers(s), false, s);
  });
  await test("Home says it in the letter's words", () => {
    assert.equal(letterAskLine("Harbour Joint Life", "Please send us the form by 31/01/2027."), "The insurer’s letter about Harbour Joint Life says: “Please send us the form by 31/01/2027.”");
    assert.equal(letterAskLine(null, "Please send us the form by 31/01/2027."), "The insurer’s letter says: “Please send us the form by 31/01/2027.”");
    assert.match(readFileSync("app/page.tsx", "utf8"), /data-testid="home-letter-asks"/);
  });
  await test("the day a letter prints as its own", () => {
    assert.equal(letterDateText(CLAIM), "24 Nov 2026");
    assert.equal(letterDateText("Harbour Life\n2 September 2026\nDear Nadia,"), "2 Sep 2026");
    assert.equal(letterDateText("Date:\n02/09/2026\nDate of birth\n12/03/1980"), "2 Sep 2026");
    assert.equal(letterDateText("Date of letter: 2nd September 2026\nDue date: 01/10/2026"), "2 Sep 2026");
    for (const s of ["Date of birth: 01/02/1980", "Due date: 01/10/2026", "01/10/2026\n02/11/2026", "Date of birth\n12/03/1980", "Date of loss:\n12/11/2026", "Policy start date\n01/03/2015", "Your policy lapsed on 01/09/2026.", "", null]) assert.equal(letterDateText(s), null, String(s));
    const page = readFileSync("app/policies/page.tsx", "utf8");
    assert.ok(page.includes("readAsPolicyDocument(policy) ? null : policy.letter_date, authorityLabel(policy, !canManage)"));
  });

  await test("\"if you disagree\" in a letter that turns a claim down (TE2 round 170 #1)", () => {
    const no = ["Date: 09/12/2026", "We have reviewed your claim for a skin condition.", "We are unable to pay it, as the condition is not one the policy covers."];
    for (const s of ["If you disagree, please write to us by 31/01/2027.", "If you do not agree with this decision, you may write to us no later than 31 January 2027.", "Should you disagree with our decision, please contact us in writing before 31/01/2027."]) assert.deepEqual(asks([...no, s].join("\n")), [s], s);
    for (const s of ["If you disagree, please write to us.", "If you disagree, please write to us by 31/01/2026.", "If you disagree, please ask your doctor to write to us by 31/01/2027.", "If you disagree, please write to us by 31/01/2027 or by 28/02/2027.", "If you disagree with the new premium, please write to us by 31/01/2027."]) assert.deepEqual(asks([...no, s].join("\n")), [], s);
    assert.deepEqual(asks("Your address has changed.\nIf you disagree, please write to us by 31/01/2027."), [], "no claim turned down");
    const D = "If you disagree, please write to us by 31/01/2027.";
    for (const l of ["Your application to increase your cover has been declined.\nClaims hotline: 6123 4567", "We are unable to accept your request to add your son.\nFor claims, call us.", "Your renewal terms have changed.\nClaims for pre-existing conditions are not payable.", "Your claim has been paid.\nYour request to add a rider was rejected.", "Your claim was not declined."]) assert.deepEqual(asks(`${l}\n${D}`), [], l);
    for (const l of ["We are unable to pay your claim.", "Claim number C-1\nWe have declined it.", "Hospital claim: stay on 03/12/2026\nThis is not payable."]) assert.deepEqual(asks(`${l}\n${D}`), [D], l);
    assert.equal(letterAskLine("Harbour Care", "If you disagree, please write to us by 31/01/2027.", null, true), "The insurer’s letter about a claim on Harbour Care says: “If you disagree, please write to us by 31/01/2027.”");
  });
  await test("until when an approval of treatment is valid (TE2 round 168 #3)", () => {
    const until = (...lines: string[]) => approvalUntil([{ page: 1, text: ["Date: 01/12/2026", ...lines].join("\n") }], TODAY);
    const yes = "We have approved your surgery at Finch Hospital.";
    for (const s of ["This approval covers up to S$18,000.00 and is valid until 31/01/2027.", "This approval is valid until 31/01/2027.", "The approval is valid from 15/12/2026 to 31/01/2027.", "This letter of guarantee expires on 31/01/2027.", "Approval valid until: 31/01/2027", "This pre-authorisation is valid up to 31/01/2027.",
      "This approval is not a guarantee of payment and is valid until 31/01/2027.", "Please note this approval will be valid until 31/01/2027."]) assert.equal(until(yes, s), "31/01/2027", s);
    assert.equal(until("Your knee operation has been approved.", "The approval is valid until 31 January 2027."), "31 January 2027");
    for (const s of ["This approval was valid until 31/01/2027.", "This approval is no longer valid until 31/01/2027.", "This approval is valid until 01/11/2026.", "This offer is valid until 31/01/2027.", "Your policy is valid until 31/01/2027.", "Approval of your application is valid until 31/01/2027.",
      "If we give approval, it is valid until 31/01/2027.", "Your premium rate approval is valid until 31/01/2027.", "This approval covers your stay.", "This approval is valid until discharge."]) assert.equal(until(yes, s), null, s);
    assert.equal(until(yes, "This approval is valid until 31/01/2027.", "This approval is valid until 28/02/2027."), null, "two days");
    assert.equal(until("We have not approved your surgery.", "This approval is valid until 31/01/2027."), null);
    assert.equal(until("We are unable to approve your surgery.", "An approval is valid until 31/01/2027."), null);
    assert.equal(until("We have approved your loan.", "This approval is valid until 31/01/2027."), null, "no treatment");
    // The day is the policy's or another thing's, or what is approved is no treatment (Critic).
    for (const s of ["This approval is valid for 30 days, and your policy is valid until 31/01/2027.", "This approval covers your policy, which expires on 31/01/2027.", "This approval is subject to your policy being valid until 31/01/2027.", "This approval letter must be shown before your cover expires on 31/01/2027.", "The approval of your policy is valid until 31/01/2027.", "Hospital approval of your doctor is valid until 31/01/2027."]) assert.equal(until(yes, s), null, s);
    for (const s of ["We have approved your GIRO application.", "Your application for Hospital Shield has been approved.", "We have approved your reinstatement of the hospital plan.", "We have approved your change to a higher hospital plan.", "Your claim for surgery has been approved.", "We have authorised Finch Bank to debit your account for hospital cover.", "Your doctor has been approved as a panel surgeon for surgery."])
      assert.equal(until(s, "You asked about hospital admission.", "This approval is valid until 31/01/2027."), null, s);
    for (const lines of [["We have approved your surgery under your Harbour Shield policy.", "This approval is valid until 31/01/2027."], ["Your request has been approved.", "Procedure: Cataract surgery", "This approval is valid until 31/01/2027."], ["We confirm approval for your admission to Finch Hospital.", "This approval will expire on 31/01/2027."], [yes, "This approval ends on 31/01/2027."], [yes, "The approval is valid for 60 days, until 31/01/2027."]])
      assert.equal(until(...lines), "31/01/2027", lines.join(" / "));
    for (const s of ["The approval given on 01/12/2026 is void.", "This letter of guarantee supersedes our letter of 01/12/2026.", "Your approval is now valid until 28/02/2027.", "We have declined your surgery.", "We can no longer cover your surgery.", "Your policy lapsed on 20/12/2026.", "Our approval is suspended."]) assert.equal(letterChangesApproval([{ text: s }]), true, s);
    for (const s of ["We have approved your eye scan. This approval is valid until 28/02/2027.", "This approval is not a guarantee of payment.", "Your annual statement is enclosed."]) assert.equal(letterChangesApproval([{ text: s }]), false, s);
    assert.equal(approvalUntilLine("Harbour Shield", "31/01/2027"), "The insurer’s approval of treatment under Harbour Shield is valid until 31 Jan 2027, as printed in its letter.");
    assert.equal(approvalUntilLine(null, "31 January 2027"), "The insurer’s approval of treatment is valid until 31 Jan 2027, as printed in its letter.");
    assert.match(readFileSync("app/page.tsx", "utf8"), /a\.approval\?approvalUntilLine\(a\.title,a\.byText\):letterAskLine\(a\.title,a\.sentence,a\.to,a\.declined,a\.paper\)/);
  });

  const url = process.env.DATABASE_URL ?? "";
  const db = process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url);
  await test("whose letter it is, when it greets another family member (TE2 round 178 #2)", () => {
    const family = [{ id: "a", display_name: "Nadia Haddad" }, { id: "b", display_name: "Omar Haddad" }, { id: "c", display_name: "Lina Haddad" }];
    const to = (text: string, who = "a") => letterGreets([{ text }], who, family);
    for (const g of ["Dear Omar Haddad,", "Harbour Life\nDear Mr Omar Haddad", "Dear HADDAD OMAR,"]) { assert.equal(to(g), "Omar Haddad", g); assert.equal(to(g, "b"), null, g); }
    for (const g of ["Dear Nadia and Omar Haddad,", "Dear Nadia Haddad and Omar Haddad,", "Dear Customer,", "Dear Mr Haddad,", "Dear Omar,", "Dear Sam Haddad,", "Omar Haddad", ""]) assert.equal(to(g), null, g);
  });
  if (db) {
    const { query } = await import("@/lib/db/client");
    const account = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household letters')", [account]);
    const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [account, name, rel])).rows[0].id;
    const nadia = await person("Nadia Haddad", "self"), omar = await person("Omar Haddad", "spouse"), lina = await person("Lina Haddad", "child");
    const doc = async (role: string, product: string, number: string, text: string, people: string[], insurer = "Harbour Life") => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,file_hash)
        VALUES($1,$2,$3,$4,$5,$6,$7,$7,'ready','scan_clean',true,$8,$9)`, [id, account, people[0], product, insurer, number, `${id}.pdf`, role, "sha256:" + id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
      for (const p of people) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, p, account]);
      return id;
    };
    try {
      await doc("personal_schedule", "Harbour Joint Life", "HL-5501278", "Policy Schedule", [nadia, omar]);
      const letter = await doc("insurer_letter", "Harbour Joint Life", "HL-5501278", CLAIM, [omar]);
      await test("shown for the person the letter is linked to and for the other person on that policy, never for others", async () => {
        // It greets Nadia: on Omar's page it is said to be hers (TE2 round 178 #2).
        for (const who of [omar, nadia]) assert.deepEqual(await letterAsksFor(account, who, TODAY), [{ documentId: letter, title: "Harbour Joint Life", byText: "31/01/2027", sentence: "Please send us the death certificate and your bank details by 31/01/2027.", ...(who === omar ? { to: "Nadia Haddad" } : {}) }]);
        assert.deepEqual(await letterAsksFor(account, lina, TODAY), []);
      });
      await test("an ordinary later letter leaves it; a later one that says the papers came ends it", async () => {
        await doc("insurer_letter", "Harbour Joint Life", "HL-5501278", "Date: 01/12/2026\nYour annual statement is enclosed.", [omar]);
        assert.equal((await letterAsksFor(account, nadia, TODAY)).length, 1);
        await doc("insurer_letter", "Harbour Joint Life", "HL-5501278", "Date: 01/11/2026\nWe have received your documents.", [omar]);
        assert.equal((await letterAsksFor(account, nadia, TODAY)).length, 1, "printed before the request");
        await doc("insurer_letter", "Bayleaf Plan", "HL-5501278", "Date: 10/12/2026\nWe have received your documents.", [omar], "Bayleaf Assurance");
        assert.equal((await letterAsksFor(account, nadia, TODAY)).length, 1, "another insurer's");
        await doc("insurer_letter", "Harbour Joint Life", "HL-5501278", "Date: 10/12/2026\nWe have received your documents.", [omar]);
        assert.deepEqual(await letterAsksFor(account, nadia, TODAY), []);
      });
      await test("a review right stays after another claim's later decision, and ends with a letter about the review (TE2 round 164 #3)", async () => {
        const linasAsks = async () => (await letterAsksFor(account, lina, TODAY)).map((a) => a.sentence);
        await doc("claim_decision", "Harbour Care", "HC-3301", "Date: 01/12/2026\nWe are unable to pay your claim of S$4,200.00.\nYou may ask us to review this decision by 28/02/2027.", [lina]);
        assert.deepEqual(await linasAsks(), ["You may ask us to review this decision by 28/02/2027."]);
        await doc("claim_decision", "Harbour Care", "HC-3301", "Date: 15/12/2026\nWe have reviewed your claim for your clinic visit. Your claim has been approved.", [lina]);
        assert.equal((await linasAsks()).length, 1);
        await doc("claim_decision", "Harbour Care", "HC-3301", "Date: 20/12/2026\nWe have reviewed our decision and it stays the same.", [lina]);
        assert.deepEqual(await linasAsks(), []);
      });
      await test("an approval's last day is said for its person, once, and ends with a later letter that changes it (TE2 round 168 #3)", async () => {
        const text = "Date: 01/12/2026\nWe have approved your surgery at Finch Hospital.\nThis approval covers up to S$18,000.00 and is valid until 31/01/2027.\nPlease show this letter when you are admitted.";
        const first = await doc("insurer_letter", "Harbour Shield", "HS-9004", text, [lina]);
        const said = async (who: string) => (await letterAsksFor(account, who, TODAY)).filter((a) => a.approval);
        const got = await said(lina);
        assert.deepEqual(got, [{ documentId: first, title: "Harbour Shield", sentence: "", byText: "31/01/2027", approval: true }]);
        assert.doesNotMatch(JSON.stringify(got), /18,000/);
        assert.deepEqual(await said(omar), []);
        await doc("insurer_letter", "Harbour Shield", "HS-9004", text, [lina]);
        assert.equal((await said(lina)).length, 1, "uploaded twice");
        await doc("insurer_letter", "Harbour Shield", "HS-9004", "Date: 10/12/2026\nWe have cancelled our approval of 01/12/2026.", [lina]);
        assert.deepEqual(await said(lina), []);
      });
      await test("a maturity notice addressed to the parent reaches the child whose policy it is, and nobody else (TE2 round 161 #1)", async () => {
        const text = "Harbour Life\nPolicy Number: HL-7702208\nDear Nadia Haddad,\nYour policy matures on 31/01/2027.\nThe maturity amount is S$26,310.00, including bonuses of S$1,310.00.";
        const schedule = await doc("personal_schedule", "Harbour Junior Saver", "HL-7702208", "Policy Schedule", [lina]);
        await doc("insurer_letter", "Harbour Junior Saver", "HL-7702208", text, [nadia]);
        for (const who of [lina, nadia]) assert.deepEqual((await maturityNoticesFor(account, who, TODAY)).map((x) => [x.on, x.payout]), [["2027-01-31", ["The maturity amount is S$26,310.00, including bonuses of S$1,310.00."]]]);
        assert.deepEqual(await maturityNoticesFor(account, omar, TODAY), []);
        assert.deepEqual([...await numbersOfDocuments(account, [schedule])], [[schedule, "HL-7702208"]]);
        assert.equal((await numbersOfDocuments(randomUUID(), [schedule])).size, 0);
        await doc("insurer_letter", "Bayleaf Saver", "HL-7702208", text, [omar], "Bayleaf Assurance");
        assert.equal((await maturityNoticesFor(account, lina, TODAY)).length, 1, "another insurer's notice of that number");
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [account]); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`letter asks: ${passed} passed, ${failures.length} failed${db ? "; database part ran" : "; database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)"}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
