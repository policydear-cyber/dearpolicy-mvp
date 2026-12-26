/** An exclusion outside DearPolicy's fixed causes is headed by what the policy prints it leaves out ("does not pay for
 * cosmetic or plastic surgery"), never by "a cause the policy names", which tells a household nothing (TE2 r55 #3). Words
 * cut from the line are marked "…"; a quote that is not the thing left out keeps the general line. A wording, summary or
 * blank form is not asked "Whose policy is this?". Made-up conditions; no database, no network, no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { describeCondition, printedExclusion, type CoverCondition } from "@/lib/insurance/cover-conditions";
import { deterministicConditions } from "@/lib/policies/condition-catalog";

const c = (quote: string, cause: string | null = "other", carveOut: string | null = null): CoverCondition => ({
  id: "c", policyId: "p", productName: "Harbour Care Plus", kind: "exclusion", cause, appliesToEvents: [], conditionNames: [],
  days: null, amount: null, amountBasis: null, scope: null, carveOut, sourcePage: 4, quote, needsReview: false } as CoverCondition);

test("the printed thing left out heads the line, its opening taken off", () => {
  const cases: [string, string][] = [
    ["We will not pay for any claim arising from cosmetic or plastic surgery.", "cosmetic or plastic surgery"],
    ["Cosmetic treatment", "cosmetic treatment"],
    ["Exclusions: 3. Cosmetic treatment", "cosmetic treatment"],
    ["No benefit is payable for dental treatment.", "dental treatment"],
    ["This policy does not cover losses caused by wear and tear or gradual deterioration", "wear and tear or gradual deterioration"],
    ["The insurer shall not be liable in respect of any expenses incurred for spectacles and contact lenses.", "spectacles and contact lenses"],
    ["The policy excludes experimental treatment", "experimental treatment"],
    ["Not covered: (b) Treatment of HIV-related illness", "treatment of HIV-related illness"],
    ["• HIV or AIDS", "HIV or AIDS"],
  ];
  for (const [quote, want] of cases) {
    assert.equal(printedExclusion(quote), want, quote);
    assert.equal(describeCondition(c(quote)), "Harbour Care Plus: does not pay for " + want, quote);
  }
  // A cause DearPolicy stores with no cause at all reads the same way.
  assert.equal(describeCondition(c("Cosmetic treatment", null)), "Harbour Care Plus: does not pay for cosmetic treatment");
});

test("an unless, except or second sentence is kept or marked, never silently cut", () => {
  assert.equal(printedExclusion("Cosmetic treatment, unless needed after an accident."), "cosmetic treatment, unless needed after an accident");
  assert.equal(printedExclusion("No benefit is payable for dental treatment; except as stated in Section 4."), "dental treatment; except as stated in Section 4");
  assert.equal(printedExclusion("Cosmetic treatment. This does not apply to reconstructive surgery after an accident."), "cosmetic treatment\u2026");
  const long = printedExclusion("Any loss directly or indirectly caused by riot, strike or civil commotion occurring in any country or territory where the government has advised against all travel for any reason at the time of the trip");
  assert.ok(long!.endsWith("\u2026") && long!.length <= 141, long!);
  // A decimal point is not a sentence end.
  assert.equal(printedExclusion("Treatment costing more than 1.5 times the usual fee"), "treatment costing more than 1.5 times the usual fee");
  // The stored carve-out still follows.
  assert.equal(describeCondition(c("Cosmetic treatment", "other", "after an accident")), "Harbour Care Plus: does not pay for cosmetic treatment \u2014 except: after an accident");
});

test("a quote that is not the thing left out keeps the general line", () => {
  for (const quote of ["We will not pay for:", "", "We pay for cosmetic surgery after an accident", "If the insured travels against medical advice",
    "Unless agreed in writing", "The insured must tell us within 30 days", "(c)", "Exclusions:"]) {
    assert.equal(printedExclusion(quote), null, quote);
    assert.equal(describeCondition(c(quote)), "Harbour Care Plus: does not pay when the cause is a cause the policy names", quote);
  }
});

test("a fixed cause keeps its own words, whatever the quote", () => {
  assert.equal(describeCondition(c("We will not pay for any claim arising from war", "war")), "Harbour Care Plus: does not pay when the cause is war");
});

test("a reference document is not asked whose policy it is", () => {
  const route = readFileSync("app/api/benefits/route.ts", "utf8");
  assert.match(route, /row\.document_role&&REFERENCE_ROLES\.has\(row\.document_role\)\?\{reference:true as const\}/);
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /condition\.owners&&!condition\.reference\?<> · \{canManageList/);
});

test("a bare not-pay verb is taken off; an abbreviation's point is not a sentence end (Critic #1073 LOWs)", () => {
  assert.equal(printedExclusion("does not pay for treatment of snoring"), "treatment of snoring");
  assert.equal(printedExclusion("Cosmetic surgery, e.g. nose reshaping"), "cosmetic surgery, e.g. nose reshaping");
  assert.equal(printedExclusion("Treatment by Harbour Clinic Pte. Ltd. or its agents"), "treatment by Harbour Clinic Pte. Ltd. or its agents");
  assert.equal(printedExclusion("Cosmetic treatment. Dental treatment."), "cosmetic treatment\u2026");
});

test("e.g., i.e., a.m./p.m. never end the line; the colon after an opening goes; treatment stays named (TE2 #1073)", () => {
  assert.equal(printedExclusion("Treatment by a medical practitioner who is a relative, e.g. a family member."), "treatment by a medical practitioner who is a relative, e.g. a family member");
  assert.equal(printedExclusion("Treatment abroad, i.e. outside the country of residence, unless pre-approved."), "treatment abroad, i.e. outside the country of residence, unless pre-approved");
  assert.equal(printedExclusion("Loss of baggage left unattended between 9 p.m. and 7 a.m. in a vehicle."), "loss of baggage left unattended between 9 p.m. and 7 a.m. in a vehicle");
  assert.equal(printedExclusion("We will not pay for: (a) cosmetic treatment"), "cosmetic treatment");
  assert.equal(printedExclusion("This policy does not cover treatment for obesity"), "treatment for obesity");
});

test("Dr., St., Mrs. and Mt. are not sentence ends (TE2 #1073 LOW)", () => {
  assert.equal(printedExclusion("Treatment by Dr. Lim or any relative"), "treatment by Dr. Lim or any relative");
  assert.equal(printedExclusion("Treatment at St. Luke's Hospital"), "treatment at St. Luke's Hospital");
  assert.equal(printedExclusion("Climbing above Mt. Ophir summit"), "climbing above Mt. Ophir summit");
  assert.equal(printedExclusion("Care given by Mrs. Tan"), "care given by Mrs. Tan");
});

test("a sentence of its own, a list's opening or a clause filed as an exclusion keeps the general line (Live #1073)", () => {
  for (const quote of [
    "The 30-day Grace Period for premium payment expires",
    "All attached optional riders will be terminated.",
    "Non-disclosure or misrepresentation or fraudulent acts by the Policyholder shall entitle the Company to terminate the Policy.",
    "We will not pay for liability arising directly or indirectly from any of the following:",
    "Liability arising from the following: (a) war",
    "for which no compensation is payable",
    "Circumstances that are not covered",
    "Any claim arising during the waiting period",
    "Within 30 days of the start date",
  ]) assert.equal(printedExclusion(quote), null, quote);
  assert.equal(printedExclusion("Kidney donation is excluded."), "kidney donation");
  assert.equal(printedExclusion("On-duty military service"), "on-duty military service");
  // Only "than what was/is" is a comparison's verb; any other verb after "as", "than" or "what" still counts (TE2 #1078).
  for (const quote of ["Cover, as stated in the schedule, ends at age 65.", "All riders, as attached, will be terminated on lapse.",
    "Grace period as defined expires after 30 days.", "Non-payment, as notified, shall entitle the Company to terminate.",
    "Any amount more than the limit is payable by you.", "Organ donation as a donor is excluded unless the recipient is the Insured Person."])
    assert.equal(printedExclusion(quote), null, quote);
  // A verb inside a "than what …" comparison is part of the thing left out (Live #1076: trip diversion).
  assert.equal(printedExclusion("Other additional expenses you incur to extend your trip longer than what was originally scheduled"),
    "other additional expenses you incur to extend your trip longer than what was originally scheduled");
  assert.equal(printedExclusion("Rest cures are specifically excluded from cover"), "rest cures");
  assert.equal(printedExclusion("Fractures of toe and foot are not covered."), "fractures of toe and foot");
  assert.equal(printedExclusion("Partial removal of the small intestine is excluded in this benefit."), "partial removal of the small intestine");
  assert.equal(printedExclusion("Treatment relating to teeth and cosmetic nose surgery are all excluded"), "treatment relating to teeth and cosmetic nose surgery");
  // A thing left out that itself says "is excluded" inside a list keeps the general line, never half of it.
  assert.equal(printedExclusion("Tumours from the following organs are excluded from this benefit: skin, prostate and thyroid"), null);
  // A verb inside a "which …" or "unless …" clause is part of the thing left out.
  assert.equal(printedExclusion("Treatment which is not medically necessary"), "treatment which is not medically necessary");
  assert.equal(printedExclusion("Cosmetic surgery, unless it is needed after an accident"), "cosmetic surgery, unless it is needed after an accident");
});
test("an exclusions line that only says none, or where they are, is no exclusion (TE2 round 187)", () => {
  const read = (text: string) => deterministicConditions({ page_number: 1, text }, "Harbour Care Plus").conditions.map((x) => x.quote);
  for (const line of ["Exclusions: see page 3", "Exclusions: please refer to the policy wording", "Exclusions: none", "Exclusions: N/A", "Exclusions: as stated in your policy", "General exclusions: Section 4", "Exclusions - refer to General Conditions", "Specific exclusions: Nil", "Exclusions: see section 4 of the policy wording for details", "Exclusions: as per policy"]) assert.deepEqual(read(line), [], line);
  assert.deepEqual(read("Exclusions: war; see page 3; self-inflicted injury"), ["war", "self-inflicted injury"]);
  for (const what of ["pre-existing conditions", "sea sickness", "seeds", "part-time racing", "section of the bowel", "none-medical treatment", "Check-ups", "check-ups, dental, cosmetic surgery", "those in the armed forces", "See endorsement: pre-existing back pain", "Refer to policy wording for full list, which includes war and suicide"]) assert.deepEqual(read(`Exclusions: ${what}`), [what]);
});
