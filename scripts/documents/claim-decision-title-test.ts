/** TE2 round 127 #2: a claim decision with no letter salutation and no amount ("Claim Decision", "Claim No.: …", "We regret
 * that this claim is not payable.") was filed as a plain insurer letter, so nothing marked it as a claim decision. A
 * first-lines title naming the claim's decision now counts as the letter or amount the rule needed. Made-up text; pure.
 *   node --import tsx scripts/documents/claim-decision-title-test.ts */
import assert from "node:assert/strict";
import { correspondenceRole } from "@/lib/documents/messy";

const page = (text: string) => [{ text }];
const BODY = "\nHarbourline Health (fictitious). Example Shield Plan.\nPolicy Number: HH-77120031\nLife Assured: Ana Lim\nClaim No.: CL-2026-000123\nAdmission: 03/10/2026 to 06/10/2026\nWe regret that this claim is not payable.\nThis decision applies to this claim only. Your policy remains in force.";
let n = 0;
for (const title of ["Claim Decision", "CLAIM DECISION LETTER", "Claim Outcome", "Notice of Claim Rejection", "Decision on your claim", "Claim Settlement Advice"]) {
  assert.equal(correspondenceRole(page(title + BODY)), "claim_decision", title); n++;
}
assert.equal(correspondenceRole(page("Claim Approval\nPolicy Number: HH-1\nClaim reference: CR-9\nYour claim has been approved and paid.")), "claim_decision"); n++;
// CONTROLS: no claim number, no decision words, or the title inside a sentence: not a claim decision on this rule.
assert.notEqual(correspondenceRole(page("Claim Decision" + BODY.replace("Claim No.: CL-2026-000123\n", ""))), "claim_decision", "no claim number"); n++;
assert.notEqual(correspondenceRole(page("Claim Decision\nPolicy Number: HH-1\nClaim No.: CL-1\nWe have received your documents and are reviewing them.")), "claim_decision", "no decision yet"); n++;
assert.notEqual(correspondenceRole(page("How to make a claim\nThis guide explains how we reach a claim decision.\nClaim No.: quote it when you call.\nClaims are not payable for pre-existing conditions.")), "claim_decision", "a guide's sentence is no title"); n++;
// Critic, PR 1312: a wording's contents list, a brochure heading, a title further down the page, a claim-number label with
// no value: none of them is a claim decision.
assert.equal(correspondenceRole([{ text: "Harbour Shield Policy Wording\nContents\nDefinitions\nWhat is covered\nExclusions\nClaim Settlement\nGeneral Conditions\nPolicy Schedule" }, { text: "Claim No. 1\nLosses from war are not covered." }]), null, "contents list"); n++;
assert.equal(correspondenceRole(page("Claim Approval\nHow we approve your claim\nClaim Number: ____\nDeclined claims may be appealed within 30 days.")), null, "brochure heading"); n++;
assert.equal(correspondenceRole(page("Harbourline Health\nYour guide to claims\nOur service promise\nClaim Decision\nClaim No.: CL-2026-000123\nWe regret that some claims are not payable.")), null, "title not at the top"); n++;
assert.equal(correspondenceRole(page("Claim Outcome\nTerms and Conditions apply\nClaim No.: CL-2026-000123\nWe regret that this claim is not payable.")), null, "terms marker on the page"); n++;
console.log(`claim-decision-title-test: ${n} passed`);
