/** Pure cases for printedPolicyEnd (lib/policies/printed-ended.ts): an insurer's page stating, as a fact, that the policy
 * itself has ended or matured (TE2 round 107 #2), and the wordings that must never be read so.
 *   npm run -s policies:printed-ended-test */
import assert from "node:assert/strict";
import { maturityDay, maturityDayCame, printedPolicyEnd } from "@/lib/policies/printed-ended";

const one = (text: string) => printedPolicyEnd([{ page: 1, text }]);
let passed = 0;
const failures: string[] = [];
const check = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };

check("maturity letter: payout paid and policy ended", () => {
  const r = one("Maturity Letter\nPolicy Number: OLA-GE-0412207\nDear Lim Boon Huat,\nThe maturity payout of S$38,450.00 was paid to you on 01/03/2016. The policy has now ended.\nNo further premiums are due and no cover continues.");
  assert.deepEqual(r, { sentences: ["The maturity payout of S$38,450.00 was paid to you on 01/03/2016.", "The policy has now ended."], matured: true, maturedOn: "01/03/2016" });
  // The maturity's own date is carried only when one date is printed for it (two different dates say nothing sure).
  assert.equal(one("Dear Member,\nYour policy matured on 1 December 2026.")?.maturedOn, "1 December 2026");
  assert.equal(one("Dear Member,\nYour policy has matured.")?.maturedOn, undefined);
  assert.equal(one("Dear Member,\nYour policy matured on 01/12/2026.\nThe maturity payout was paid to you on 05/12/2026.")?.maturedOn, undefined);
  assert.equal(one("Dear Member,\nThe policy has ended on 01/12/2026.")?.maturedOn, undefined);
  // Has the maturity day come? A day/month-ambiguous numeric date needs both readings to have come.
  const on = (d: string) => maturityDay(d)!;
  assert.equal(maturityDayCame("01/12/2026", on("24 December 2026")), true);
  assert.equal(maturityDayCame("1 December 2026", on("24 December 2026")), true);
  assert.equal(maturityDayCame("05/03/2026", on("1 April 2026")), false, "5 March or 3 May: one reading is still to come");
  assert.equal(maturityDayCame("05/03/2026", on("4 May 2026")), true);
  assert.equal(maturityDayCame("25/03/2026", on("1 April 2026")), true, "only one reading");
  assert.equal(maturityDayCame("05/05/2026", on("6 May 2026")), true);
  assert.equal(maturityDayCame("01/12/2030", on("24 December 2026")), false);
  assert.equal(maturityDayCame("December 2026", on("24 December 2026")), false);
  assert.equal(maturityDayCame(undefined, on("24 December 2026")), false);
});
check("plan matured on a date", () => assert.equal(one("We are pleased to confirm that your plan matured on 1 July 2024.")?.matured, true));
check("payout credited on a date, any currency", () => assert.ok(one("Your maturity benefit of RM 12,000.00 has been credited into your bank account on 3 June 2025.")));
check("guaranteed maturity value paid on a date", () => assert.ok(one("The guaranteed maturity value of S$30,000 was paid on 01/03/2016.")));
check("the policy ended on a date", () => assert.ok(one("This policy ended on 31 Dec 2020.")));
// TE2 round 128: a policy cancelled in its free-look period, from the start, whatever end date its schedule prints.
check("cancelled from the start, not in force", () => {
  const r = one("Free-look cancellation\nPolicy No: PT-30-118842\nDear Mr Lim,\nYour policy was cancelled from the start on 05/12/2026 and is not in force. We have refunded the premium of S$1,036.80.");
  assert.deepEqual(r, { sentences: ["Your policy was cancelled from the start on 05/12/2026 and is not in force."], matured: false, cancelled: true });
});
// TE2 round 144 A1/A2: a whole life surrendered on a date ends, said as a surrender; its whole-life name keeps nothing on.
check("surrendered on a date, whole-life name", () => {
  const r = one("CONFIRMATION OF SURRENDER\nPolicy: Example Whole Life Classic, Policy No: EX-55012345\nDear Member A,\nYour policy was surrendered on 02/11/2026.\nCash value paid: S$7,812.40\nAll cover under this policy has ended. No further premiums are payable.");
  assert.deepEqual(r, { sentences: ["Your policy was surrendered on 02/11/2026."], matured: false, cancelled: true, surrendered: true });
});
check("surrendered and cancelled with effect from a date, then paid", () => assert.equal(one("The plan has been surrendered and cancelled with effect from 1 July 2026, and the cash value was paid to you.")?.surrendered, true));
// A whole-life name still keeps a maturity or "has ended" sentence from ending it (only a surrender or cancellation).
check("whole life page, has ended: not an end", () => assert.equal(one("Example Whole Life Plan\nYour policy has ended its premium term.\nThe policy has ended."), null));
check("cancelled with effect from a date", () => assert.equal(one("The policy has been cancelled with effect from 1 March 2026.")?.cancelled, true));
check("voided from inception", () => assert.equal(one("This contract was voided from inception.")?.cancelled, true));
for (const [name, text] of [
  ["partial surrender", "Your policy was partially surrendered on 02/11/2026."],
  ["future surrender", "Your policy will be surrendered on 02/11/2026."],
  ["surrender if", "If your policy was surrendered on 02/11/2026, the cash value is paid within 14 days."],
  ["rider surrendered", "The rider was surrendered on 02/11/2026."],
  ["surrender then reinstated", "Your policy was surrendered on 02/11/2026. It was reinstated with effect from 1 Dec 2026."],
  ["surrender value quoted", "The surrender value of your policy on 02/11/2026 is S$7,812.40."],
  ["surrender request", "Your policy has been surrendered on request on 02/11/2026 once we receive the signed form."],
  ["future cancellation", "Your policy will be cancelled on 1 March 2027."],
  ["conditional cancellation", "If you return it within 14 days, the policy is cancelled from the start."],
  ["cancelled with a reason after it", "Your policy has been cancelled due to non-payment of premium."],
  ["rider cancelled", "The Critical Illness Rider has been cancelled. Your basic plan remains in force."],
  ["cancellation then reinstated", "Your policy was cancelled on 1 May 2026. It was reinstated with effect from 1 June 2026."],
  ["someone else's", "Your daughter's plan under this policy was cancelled from the start."],
  ["request only", "We have received your request. The policy is cancelled once we receive the signed form."],
  // Critic, PR 1311: a terms page's standing rule, a bare present "is cancelled/voided", and a cancel then a restore.
  ["free-look terms", "Free look period: You may cancel. The policy is cancelled from the start. We will refund premiums less costs."],
  ["unpaid premiums rule", "Where premiums are unpaid, the policy is cancelled."],
  ["free-look label", "Free-look: the policy is cancelled"],
  ["bare voided", "The policy is voided."],
  ["in case of a rule", "In case of fraud, the policy has been voided from inception."],
  ["provided rule", "Provided the plan is returned, the policy has been cancelled from the start."],
  ["cancel then restored", "The policy was cancelled on 05/12/2026 and is not in force.\nCover restored from 1 Jan 2027."],
  ["no longer cancelled", "Your policy was cancelled on 1 May 2026.\nYour policy is no longer cancelled, and cover is reinstated."],
  ["reactivated", "Your policy was cancelled on 1 May 2026. It was reactivated on 3 June 2026."],
  ["revived", "This contract was voided from inception.\nThe contract has since been revived."],
] as const) check(`CONTROL ${name}`, () => assert.equal(one(text), null, text));
// Critic on PR 1351: a condition, a part or someone else's surrender after the date never ends the policy.
for (const text of ["Your policy has been surrendered on 02/11/2026 subject to receipt of the original policy document.",
  "Your policy was surrendered on 02/11/2026 for 3 units.", "Your policy was surrendered on 02/11/2026, pending the return of the policy contract.",
  "The policy was surrendered on 1 Jan 2020 by the previous owner and later transferred to you."])
  check(`surrender not whole: ${text}`, () => assert.equal(one(text), null, text));
check("surrender then the cash value was paid still ends", () => assert.equal(one("Your policy was surrendered on 02/11/2026 and the cash value of S$7,812.40 was paid to you.")?.surrendered, true));
check("terminated wording without ended/matured is left to the lapse notice", () => assert.equal(one("Your policy was terminated on 1 May 2026."), null));
for (const [name, text] of [
  // TE2 on #1384: the letter goes on to say the policy carries on.
  ["reinvested, continues", "Your policy matured on 01/12/2026. The proceeds were reinvested in the same policy, which continues."],
  ["policy continues", "Your policy matured on 01/12/2026. Your policy continues for a further 10 years."],
  ["reinvested in this policy", "Your policy matured on 01/12/2026. The maturity proceeds have been reinvested in this policy."],
  ["policy continues on the same terms", "Your policy matured on 01/12/2026. Your policy continues on the same terms."],
  ["plan continues", "The policy has now ended its first term. The plan continues until 2040."],
  ["future", "The policy will end on 1 March 2036."],
  ["conditional", "If the policy has matured, the maturity value will be paid to you."],
  ["upon maturity", "Upon maturity the maturity benefit has been paid in full to the policyholder."],
  ["projection", "The maturity value may be paid at the end of the term."],
  ["rider", "The Critical Illness Rider has ended. Your basic plan is unaffected."],
  ["rider in sentence", "The plan's rider has matured."],
  ["rider heading", "Supplementary Benefit Notice\nThe policy has now ended."],
  ["someone else's", "Your son's plan under this policy has ended."],
  ["still in force", "The policy has now ended its premium term. The policy remains in force until 2040."],
  ["reinstated", "The policy has ended. It was reinstated with effect from 1 June 2026."],
  ["schedule term", "Maturity date: 29/02/2016\nSum assured: S$30,000"],
  ["question", "Has the policy matured? Call us to find out"],
  ["still active", "Your plan has matured. Your Term Life policy remains active."],
  ["will renew", "The policy has ended. Your plan will renew automatically."],
  ["condition with a lead-in", "If you surrender it before 2030, the policy has ended."],
  // Critic on #1284: something else ending, a value, a rollover, an illustration.
  ["premium term", "Your policy has ended its premium payment term."],
  ["premium term, coverage continues", "Your policy has ended its premium payment term; coverage continues for life."],
  ["lock-in", "This policy has ended its lock-in period of 3 years."],
  ["first year", "The policy has ended its first policy year; the second year premium is S$1,200."],
  ["current term", "Your policy has ended its current term. Premium for the next term is S$900."],
  ["waiting period", "Your policy has ended the waiting period."],
  ["value", "Your plan matured in value to S$12,000 as at 01/03/2026."],
  ["ended and reinstated", "Your policy was ended on 5 Jan 2025 and reinstated on 20 Feb 2025."],
  ["rollover", "The policy has matured. A new policy PL-77 has been issued with effect from 01/03/2026."],
  ["whole life", "This plan has matured\nCover: Whole life"],
  ["payout under the old plan", "The maturity benefit was paid to the policyholder in 2016 under the old plan."],
  ["illustration", "Illustration: The policy matured at age 65 and the maturity value was paid."],
  ["illustration, dated", "Illustration: the maturity value was paid on 1 March 2040."],
  ["payout with no date", "The maturity payout of S$38,450.00 was paid to you."],
  // TE2 on #1284: one person off a family plan.
  ["for one person", "We confirm that the policy has ended for Imran bin Yusof. Cover for the other insured persons continues."],
  ["in respect of one person", "The policy has ended in respect of the second life assured."],
] as const) check(`not an end: ${name}`, () => assert.equal(one(text), null, text));

// Still an end: "continues" that is not the policy carrying on.
for (const text of ["Your policy matured on 01/12/2026. No further premiums are due and no cover continues.", "The policy has been cancelled with effect from 1 March 2026. The policy continues to be void.",
  // Critic on #1399: where the money went, another policy, a negation or a condition is not this policy carrying on.
  "Your policy was surrendered on 01/12/2026. The surrender value was reinvested in unit trusts.",
  "Your policy matured on 01/12/2026. The proceeds were reinvested in a fixed deposit with our bank.",
  "Your policy matured on 01/12/2026. The proceeds may be reinvested with us.",
  "Your policy matured on 01/12/2026. The proceeds may be reinvested in the same policy.",
  "Your policy was surrendered on 01/12/2026. The policy no longer continues.",
  "Your policy was cancelled from the start on 01/12/2026. The plan continues only if you pay.",
  "Your policy matured on 01/12/2026. Your other policy P-222 continues.",
  "Your policy was cancelled from the start on 01/12/2026. Your spouse's policy continues unchanged.",
  "Your policy matured on 01/12/2026. The proceeds were paid to your bank account, which continues to receive your payouts.",
  "Your policy matured on 01/12/2026. Please tell us whether the proceeds should be reinvested in your policy.",
  "Your policy was cancelled from the start on 01/12/2026. Your policy continues in our records as cancelled.",
  "Your policy was cancelled from the start on 01/12/2026. The policy continues without cover.",
  "Your policy matured on 01/12/2026. Your policy continues, however, to have no value.",
  "Your policy was cancelled from the start on 01/12/2026. The policy continues for 30 days as a grace period and then ends.",
  "Your policy was cancelled from the start on 01/12/2026. Unless you pay, the policy continues lapsed.",
  "Your policy matured on 01/12/2026. The proceeds were reinvested in your plan with our bank, Savings Plan 2.",
  "Your policy matured on 01/12/2026. Your husband's premium was reinvested in this policy before it ended."])
  check(`still an end: ${text}`, () => assert.ok(one(text), text));

// Ordinary closing sentences that hold a "still on" word and say nothing of this policy going on (a surrendered policy
// stayed "Covered" for any of them); the same words about this policy, or with anything more in them, keep it on.
for (const head of ["Your policy was surrendered on 01/12/2026.", "Your policy matured on 01/12/2026.", "Your policy was cancelled from the start on 01/12/2026."]) {
  for (const tail of ["Your other policies remain in force.", "Cover under your other policy EX-9901 continues in force.", "A surrendered policy cannot be reinstated.", "Your policy cannot be reinstated once surrendered.",
    "Please note that the policy can no longer be reinstated.", "Cover does not continue after this date.", "Coverage under this policy no longer continues.", "You may apply for a new policy at any time.",
    "If you wish to take up a new policy, please contact your financial adviser.", "The policy cannot be\nreinstated."])
    check(`still an end: ${head} ${tail}`, () => assert.ok(one(head + "\n" + tail), tail));
  for (const tail of ["Your policy remains in force.", "The policy has been reinstated.", "Your new policy starts on 02/12/2026.", "The proceeds were moved to a new policy.", "If your policy cannot be reinstated, cover continues under the old terms.",
    "Your other policy and this policy remain in force.", "Cover does not continue for the rider but continues for the policy.", "The policy cannot be reinstated online but was reinstated by our staff.", "You may apply for a new policy, or your cover continues.", "Your cover continues."])
    check(`not an end: ${head} ${tail}`, () => assert.equal(one(head + "\n" + tail), null, tail));
}
// TE2 round 151: the insurer's letter says the policy was not renewed.
for (const text of ["We confirm your no-claim discount was 30% when your policy ended on 19/11/2026.\nYour policy was not renewed.", "Your policy was not renewed and ended on 19/11/2026.", "Your policy expired on 19/11/2026 and was not renewed.",
  "Your policy was not renewed when it expired on 19/11/2026.", "We confirm that your motor policy was not renewed after 19 November 2026."]) check(`not renewed is an end: ${text}`, () => { const r = one(text); assert.ok(r, text); assert.equal(r!.cancelled, undefined); assert.equal(r!.matured, false); });
for (const text of ["If your policy was not renewed, please ignore this letter.", "If you have moved, your policy was not renewed.", "Your policy will end on 19/11/2027 if it is not renewed.", "Your policy was not renewed yet.", "Your rider was not renewed.",
  "Your policy was not renewed for the rider.", "Your spouse's policy was not renewed.", "Your policy was not renewed automatically, so please pay by 1 January 2027.", "Your policy was not renewed when it expired on 19/11/2026.\nIt has been reinstated."])
  check(`not renewed says nothing: ${text}`, () => assert.equal(one(text), null, text));
// TE2 on #1435: a later sentence that takes the end back, or an offer still open, never leaves live cover hidden.
for (const head of ["Your policy was not renewed.", "Your policy was surrendered on 01/12/2026.", "The policy has now ended."])
  for (const tail of ["It is now in force again from 01/12/2026.", "Your policy is back in force.", "We have since renewed it.", "Your policy has since been renewed."]) check(`taken back: ${head} ${tail}`, () => assert.equal(one(head + "\n" + tail), null));
// Critic on #1446: a condition, a denial, another policy, an earlier statement or a request not met never takes it back.
const S = "Your policy was surrendered on 01/12/2025.", N = "Your policy was not renewed.";
for (const text of [S + "\nIf we have since renewed it, please ignore this letter.", S + "\nWe cannot confirm that it has since been renewed.", S + "\nPlease ignore this letter if your policy has since been renewed.",
  S + "\nYour other policy ended in 2020. It has since been renewed.", S + "\nYour travel plan expired. It has now been renewed.", S + "\nWe have now renewed the policy of your spouse.", S + "\nWe have since renewed your policy EX-9 only.",
  "Welcome. Your policy is now in force.\n" + S, "Dear Mr Tan, your policy is now in force.\n" + S, "Your policy has now been renewed. The cover starts on 01/12/2024.\n" + S,
  S + "\nYour spouse's plan lapsed in May. It is now in force again.", S + "\nYour other policy lapsed in May. It is now in force again.", S + "\nOnce you pay:\nYour policy is back in force.",
  N + "\nYou did not pay by 1 May 2025 to keep your policy.", N + "\nYou did not pay the premium to keep your cover.", N + "\nWe asked you to pay by 1 May 2025 to keep your policy.",
  N + "\nTo keep your policy you had to pay by 1 May 2025.", N + "\nIt is too late to pay to keep your cover.",
  N + "\nThe offer to pay by 1 November 2026 to keep your cover has ended.", N + "\nPlease pay by 5 January 2027 to keep your cover under policy EX-9999."]) check(`still an end: ${text}`, () => assert.ok(one(text), text));
check("a welcome letter on page 1, the surrender on page 2", () => assert.ok(printedPolicyEnd([{ page: 1, text: "Your policy is now in force." }, { page: 2, text: S }])));
check("the surrender on page 1, back in force on page 2", () => assert.equal(printedPolicyEnd([{ page: 1, text: S }, { page: 2, text: "Dear Mr. Tan, your policy is back in force." }]), null));
for (const tail of ["Please pay S$500.00 by 5 January 2027 to keep your cover.", "You can still renew it by 5 January 2027.", "You can still renew by paying S$96.00 by 5 January 2027.", "To continue your cover, pay S$96.00 by 5 January 2027.", "Please pay by 5 January 2027 to renew your policy."]) check(`offer open: ${tail}`, () => assert.equal(one(N + "\n" + tail), null));
const NUMBERED = "Policy no: EX-1301\nYour policy was surrendered on 01/12/2025.\n";
for (const tail of ["Your policy no. EX-1301 is back in force.", "Your policy EX-1301 is back in force.", "Your policy is back in force from 05/12/2025."]) check(`taken back, own number or later date: ${tail}`, () => assert.equal(one(NUMBERED + tail), null));
for (const tail of ["Your policy no. EX-9999 is back in force.", "Your policy EX-9999 is back in force.", "Your policy is back in force from 01/01/2025.", "We cannot confirm that\nYour policy is back in force."]) check(`not taken back: ${tail}`, () => assert.ok(one(NUMBERED + tail)));
for (const tail of ["Please pay by 5 January 2027 to keep your cover.", "To keep your policy, please pay by 5 January 2027."]) check(`offer open: ${tail}`, () => assert.equal(one("Your policy was not renewed.\n" + tail), null));
for (const text of ["Your motor insurance policy was not renewed.", "Your policy was surrendered on 01/12/2026.\nPlease contact us if you wish to take up a new policy.", "Your policy was not renewed.\nYour other policy is back in force.",
  "Your policy was not renewed.\nYou did not pay the premium by the due date."]) check(`an end: ${text}`, () => assert.ok(one(text), text));
if (failures.length) { console.error(failures.join("\n")); console.error(`${failures.length} failed, ${passed} passed`); process.exit(1); }
console.log(`printed-ended: ${passed} passed`);
