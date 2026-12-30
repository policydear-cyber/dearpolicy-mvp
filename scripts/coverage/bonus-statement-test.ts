/** A with-profits policy's statement of its death benefit with bonuses is quoted on that cover on Coverage, and changes no
 * figure (TE2 round 163 #2). Made-up documents; the route part uses a disposable PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:bonus-statement-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { bonusLineOf } from "@/lib/policies/bonus-statement";
import { paidToOther } from "@/lib/policies/paid-to-other";
import { incomePaidLessOf, limitLeftOf } from "@/lib/policies/limit-left";
import { exclusionAdded, exclusionLetterOf, policyLetterNotes, termsLetterOf } from "@/lib/policies/terms-letter";
import { policyLoanOf } from "@/lib/policies/policy-loan";
import { dayOf } from "@/lib/policies/policy-dates";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const HEAD = "Example Life Co\nPolicy Number: KW-40-19944\nDate: 20/05/2026\nDear Noor Aziz,\n";
const BODY = "Here is your yearly bonus statement as at 12/05/2026.\nBonuses added to date: S$33,250.00\nDeath benefit including bonuses: S$83,250.00\nCash value if you end the policy: S$61,480.00";
const of = (body: string) => bonusLineOf([{ page: 1, text: HEAD + body }]);
async function main() {
  await test("the statement's line and its day", () => assert.deepEqual(of(BODY), { sentence: "Death benefit including bonuses: S$83,250.00", amount: 83250, day: dayOf("12/05/2026") }));
  for (const [line, amount] of [["Sum assured with accumulated bonuses as at 12 May 2026: RM120,400.00", 120400], ["Total death benefit (including bonuses)\t$83,250", 83250], ["Amount payable on death plus reversionary bonuses to date is £41,200.50 as at 12/05/2026.", 41200.5]] as const)
    await test(line, () => assert.equal(of(line)?.amount, amount));
  for (const line of ["Your death benefit with bonuses is now S$62,750.00.", "The death benefit including bonuses has now increased to S$62,750.00.", "Your sum assured with bonuses now stands at S$62,750.00.", "Your death benefit, including all bonuses, is S$62,750.00."])
    await test(line, () => assert.deepEqual(of(`We have added a bonus of S$410.00 to your plan for 2026.\n${line}`), { sentence: line, amount: 62750, day: null }));
  const NOW = "Your death benefit with bonuses is now S$62,750.00.";
  for (const t of [`By 2040, on current rates:\n${NOW}`, `In 2040\n${NOW}`, `Policy anniversary 2040\n${NOW}`, `Last year\u2019s figures\n${NOW}`, `${NOW}\nThis is what you would get in 2040.`, "Death benefit with bonuses: S$62,750.00 on 1 January 2099"]) await test("another year's figure: " + t, () => assert.equal(of(t), null));
  for (const t of [`2099\n${NOW}`, `Year 2099:\n${NOW}`]) await test("another year's heading: " + t, () => assert.equal(of(t), null));
  for (const t of [`We have added a bonus of S$410.00 in 2025.\n${NOW}`, `${NOW}\nYour policy ends on 31 January 2052.`, `Last year we added a bonus of S$410.00.\n${NOW}`, `Your bonus was higher than last year.\n${NOW}`, `Next bonus in January 2099.\n${NOW}`, `${NOW}\nYour bonus last year was S$410.00.`, `${NOW}\nYour next statement will arrive in May 2099.`]) await test("this year's figure: " + t, () => assert.equal(of(t)?.amount, 62750));
  for (const line of ["Your husband's death benefit with bonuses is now S$62,750.00.", "Your death benefit with bonuses is not S$62,750.00.", "Your death benefit with bonuses may now increase to S$62,750.00.", "Your death benefit with bonuses is now S$62,750.00 lower."]) await test("says nothing: " + line, () => assert.equal(of(line), null));
  for (const line of ["Death benefit: S$83,250.00", "Bonuses added to date: S$33,250.00", "Projected values\nDeath benefit including bonuses: S$183,250.00", "Death benefit including bonuses at maturity: S$183,250.00", "Death benefit including bonuses: 83,250", "Death benefit including bonuses: S$83,250.00 S$90,000.00",
    "Death benefit including bonuses: S$83,250.00\nDeath benefit including bonuses: S$91,000.00", "If you keep the policy until 2040:\nDeath benefit including bonuses: S$183,250.00", "Cash value including bonuses: S$61,480.00"])
    await test("says nothing: " + line, () => assert.equal(of(line), null));

  const TOTAL = "Your bonus statement for 2026\nSum assured: S$30,000\nBonuses added so far: S$18,420\nTotal payable on death at 31/10/2026: S$48,420\nCash value at 31/10/2026: S$39,100";
  await test("a total with no word of bonuses is said when the statement's own lines add up to it", () => assert.deepEqual(of(TOTAL), { sentence: "Total payable on death at 31/10/2026: S$48,420", amount: 48420, day: dayOf("31/10/2026") }));
  await test("a total for another person, or under the heading Example, is not theirs; an insurer called Example is no example", () => {
    assert.equal(of(TOTAL.replace("Total payable", "For your spouse\nTotal payable")), null);
    assert.equal(of(TOTAL.replace("Your bonus statement for 2026", "Example")), null);
    assert.equal(of(TOTAL.replace("Your bonus statement for 2026", "Example Mutual\nYour bonus statement for 2026"))?.amount, 48420);
  });
  await test("two kinds of bonus add up", () => assert.equal(of("Sum assured: S$30,000\nReversionary bonuses: S$10,000\nSpecial bonus: S$8,420\nTotal death benefit as at 31 October 2026: S$48,420.00")?.amount, 48420));
  for (const [a, b] of [["S$48,420", "S$58,420"], ["Bonuses added so far: S$18,420\n", ""], ["Sum assured: S$30,000\n", ""], ["Total payable on death at 31/10/2026", "Total payable on death at age 99"], ["Cash value at", "Less policy loan: S$2,000\nCash value at"], ["Your bonus statement for 2026", "Projected values for 2026"]])
    await test(`the total says nothing: ${a} -> ${b}`, () => assert.equal(of(TOTAL.replace(a, b)), null));

  for (const more of ["These figures are projected at 4.25% a year and are not guaranteed.", "This is an illustration only.", "This amount is payable only if you keep the policy until 2040.", "Less policy loan: S$20,000.00", "A policy loan of S$20,000.00 will be taken from this."])
    await test("a line after it that limits it: " + more, () => assert.equal(of(`${BODY}\n${more}`), null));
  for (const more of ["No policy loan is outstanding.", "Policy loan: Nil"]) await test("no loan leaves it: " + more, () => assert.equal(of(`${BODY}\n${more}`)?.amount, 83250));
  await test("other bonuses that are not guaranteed leave it", () => assert.equal(of(`${BODY}\nFuture bonuses are not guaranteed.`)?.amount, 83250));
  const paid = (text: string) => paidToOther([{ text }], ["Noor Aziz", "Omar Aziz"]).map((x) => x.sentence.replace(/\.$/, ""));
  for (const line of ["Any claim will be paid to Example Bank first, up to the loan still owed", "Your policy has been assigned to Example Bank from 15/02/2021", "All policy proceeds are payable to Hill Finance Ltd", "The death benefit is payable to the mortgagee", "This policy is assigned to Example Bank as security for your home loan"])
    await test(`pays another: ${line}`, () => { assert.deepEqual(paid(line + "."), [line]); assert.deepEqual(paid(line + "\nPremium: S$75.00 per month"), [line]); });
  for (const line of ["Any claim will be paid to your bank account.", "The death benefit is payable to the insured's estate.", "Any claim may be paid to Example Bank.", "If you assign the policy, any claim will be paid to Example Bank.", "The death benefit is payable to your nominee.", "Hospital claims are paid to the hospital.", "Premiums are payable to Example Bank.", "Any claim will be paid to Omar Aziz.", "The policy may be assigned to a bank.", "Claims will be paid to the credit card on file.", "Claims under this policy are payable to the assignee."])
    await test(`says nothing of who is paid: ${line}`, () => assert.deepEqual(paid(line), []));
  await test("the policy owner: only one outside the household", () => {
    const page = (owner: string) => paidToOther([{ text: `Life assured: Noor Aziz\n${owner}\nDeath benefit: S$500,000\nThe death benefit is payable to the policy owner\nPremium: S$75.00` }], ["Noor Aziz", "Omar Aziz"]);
    assert.deepEqual(page("Policy owner: Example Bakery Pte Ltd"), [{ sentence: "The death benefit is payable to the policy owner", death: true, owner: "Example Bakery Pte Ltd" }]);
    assert.equal(page("Policyholder: Aziz Bakery Pte Ltd")[0]?.owner, "Aziz Bakery Pte Ltd");
    for (const own of ["Policy owner: Omar Aziz", "Policy owner: Noor Aziz", ""]) assert.deepEqual(page(own), [], own);
  });

  const LOAN = "You have a policy loan of S$3,000.00 on this policy.", LESS = "Any payout will be reduced by the loan and the interest.", loan = (text: string) => policyLoanOf([{ text: HEAD + text }]);
  for (const line of [LOAN, "Your policy loan is S$3,000.00 as at 01/12/2026.", "Outstanding policy loan: S$3,000.00", "There is a loan of S$3,000.00 against your policy.",
    "You have a policy loan of S$3,000.00 on 1 December 2026.", "You owe S$3,000.00 on your policy loan.", "The amount owed on your policy loan is S$3,000.00 as at 1 December 2026."])
    await test(`a loan: ${line}`, () => { assert.deepEqual(loan(`${line}\nInterest of S$120.00 is owed as at 01/12/2026. ${LESS}`), [line, "Interest of S$120.00 is owed as at 01/12/2026.", LESS]); assert.deepEqual(loan(line), [line]); });
  for (const [i, more] of ["A bank loan may cost you less.", "Pay by bank loan transfer or cheque.", "Please do not use your home loan account to repay."].entries())
    await test(`a policy loan beside another loan's name, ${i + 1}`, () => assert.ok(loan(`${LOAN}\n${more}`)?.includes(LOAN)));
  await test("a loan balance in a letter about the policy's loan", () => assert.ok(loan("This letter is about the loan on your policy.\nLoan balance on 1 December 2026: S$3,000.00")));
  for (const line of ["You can borrow up to S$3,000.00 on this policy.", "You may apply for a policy loan of S$3,000.00.", "Policy loan: S$0.00", LOAN + " It has been repaid.", LOAN + "\nYour policy loan is S$2,000.00.", "You have a home loan of S$3,000.00.", "Maximum policy loan: S$3,000.00", "Home loan balance on 1 December 2026: S$3,000.00", "This plan pays off your home loan if you die.\nLoan balance on 1 December 2026: S$3,000.00", "Car loan\nLoan balance: S$3,000.00", "You owe S$3,000.00 on your policy loan.\nYour policy loan is now zero.", "Loan balance on 1 December 2026: S$3,000.00", "You owe S$3,000.00 on your premium.", LOAN + "\nThe loan was repaid on 01/05/2026.", LOAN + "\nThis loan is now closed.", LOAN + "\nWe have written off this loan.", "If your request is approved:\n" + LOAN])
    await test(`no loan owed: ${line}`, () => assert.equal(loan(line), null));

  const PAID8 = "We have paid S$8,200.00 for your hospital stay from 04/10/2026 to 07/10/2026.", leftOf = (text: string) => limitLeftOf([{ text: HEAD + text }]);
  for (const line of ["Your remaining annual limit is S$241,800.00 until 28/02/2027.", "You have S$241,800.00 left of your annual limit.", "Remaining yearly limit: S$241,800.00", "Your remaining limit for this policy year is S$241,800.00.",
    // One benefit's own limit is quoted too, since the letter names it (TE2 round 180; it was left unread before).
    "Your remaining limit for physiotherapy is S$800.00.", "You have S$3,380.00 left for vet fees until 14/03/2027.", "You have S$3,380.00 left of your vet fees limit until 14/03/2027.", "Your remaining dental limit is S$380.00.", "You have S$180.00 left of your dental limit this year.", "You have used S$620.00 of your S$4,000.00 limit this year.", "You have 4 physiotherapy visits left this policy year."])
    await test(`the year's limit left: ${line}`, () => assert.deepEqual(leftOf(`${PAID8}\n${line}`)?.words, [PAID8, line]));
  for (const line of ["Your annual limit is S$250,000.00.", "Your remaining annual limit would be S$241,800.00.", "You have S$300.00 left to pay.", "You have S$300.00 left for your premium.", "You have 14 days left to reply.", "You have 14 days left.", "You have 10 cooling off days left.", "You have 2 reminder days left.", "You have 3 missed visits remaining.", "You have S$200.00 left for settlement.", "Your remaining credit limit is S$300.00.", "There is S$300.00 left for you.", "You have 14 working days left.", "Your remaining loan limit is S$300.00.", "You have S$3,000.00 left for cancer treatment until 01/03/2027.\nYou have S$800.00 left for dental care until 01/09/2027.", "Your remaining lifetime limit is S$241,800.00.", "Your remaining annual limit is S$241,800.00.\nThis letter was sent in error.", "Your remaining rider annual limit is S$2,000.00."])
    await test(`no limit left read: ${line}`, () => assert.equal(leftOf(`${PAID8}\n${line}`), null));

  const PAY = "We will pay you S$3,200.00 a month from 01/12/2026 while you cannot work.", SHARE = "This is 80% of your monthly income benefit because you still earn part of your income.", lessOf = (text: string) => incomePaidLessOf([{ text: HEAD + text }]);
  for (const [pay, less] of [[PAY, SHARE], ["We are paying you S$2,000 a month until 31/05/2027.", "This is less than your full monthly benefit because you work part time."], ["We are now paying you S$700 each week.", "Your weekly benefit has been reduced from S$1,000 to S$700 a week because you are back at work part time."]])
    await test(`an income claim paid at less: ${less}`, () => assert.deepEqual(lessOf(`We have accepted your claim.\n${pay}\n${less}\nPlease send us a report by 15/01/2027, or your payments will stop.`)?.words, ["We have accepted your claim.", pay, less, "Please send us a report by 15/01/2027, or your payments will stop."]));
  // The payments' last day, however it is said; none where the letter's end can't be dated (Critic).
  for (const [text, last] of [[`We will pay you S$3,200 a month until 31 August 2026 or until you return to work.\n${SHARE}`, "31/08/2026"], [`${PAY}\n${SHARE}\nPayments end on 31/08/2026.`, "31/08/2026"],
    [`We will pay you S$3,200 a month from 01/06/2026 to 31/08/2026.\n${SHARE}`, "31/08/2026"], [`We will pay you S$3,200 a month for the period 01/06/2026 to 31/08/2026.\n${SHARE}`, "31/08/2026"], [`${PAY}\n${SHARE}\nPayments run from 1 June 2026 to 31 August 2026.`, "31/08/2026"], [`${PAY}\n${SHARE}\nThe benefit period is 01/06/2026 - 31/08/2026.`, "31/08/2026"], [`${PAY}\n${SHARE}\nYour last payslip was dated 30/11/2026.`, null], [`${PAY}\n${SHARE}\nThe last payment is on 31/08/2026.`, "31/08/2026"], [`${PAY}\n${SHARE}\nWe will stop paying on 31/08/2026.`, "31/08/2026"], ["We will pay you S$3,200 a month, which is 80% of your monthly benefit.", null], [`${PAY}\n${SHARE}`, null]] as const)
    await test(`income paid at less, last day ${last}: ${text.split("\n").at(-1)}`, () => { const x = lessOf(text); assert.ok(x); assert.equal(x.until, last ? dayOf(last) : null); });
  for (const text of [`We will pay you S$3,200 a month for three months from 01/06/2026.\n${SHARE}`, `We will pay you S$3,200 a month until you return to work.\n${SHARE}`, `We will pay you S$3,200 a month for June, July and August 2026.\n${SHARE}`, `${PAY}\n${SHARE}\nPayments end after your next review.`, `We will pay you S$3,200 a month if you send us the form.\n${SHARE}`, `${PAY}\n${SHARE}\nPayments start once your claim is approved.`, `${PAY}\n${SHARE}\nThis is for your wife\u2019s policy.`, `${PAY}\n${SHARE}\nYours sincerely\nPS: Please disregard this letter.`])
    await test(`income paid at less not read: ${text.replace(/\n/g, " / ")}`, () => assert.equal(lessOf(text), null));
  for (const text of [PAY, SHARE, `${PAY}\nThis is your full monthly benefit.`, `${PAY}\n${SHARE}\nOur last letter was sent in error.`, `${PAY}\n${SHARE}\nWe have stopped your payments. They have ended.`, `We would pay you S$3,200.00 a month.\n${SHARE}`, `${PAY}\nThis is 80% of your salary.`, `${PAY}\n${SHARE}\nThis is an estimate only.`])
    await test(`not read as paid at less: ${text.replace(/\n/g, " / ")}`, () => assert.equal(lessOf(text), null));

  const EXCESS = "Your excess will change from S$600 to S$900 each claim from 10/03/2027.", termsOf = (text: string) => termsLetterOf([{ text: HEAD + text }]);
  // The customer asked for it (TE2 round 194): the letter is quoted; an offer or a letter still waiting for them is not.
  for (const t of ["As you asked, the death benefit is reduced from S$120,000 to S$100,000 from 1 December 2026.", "At your request, your life cover is reduced from S$120,000 to S$100,000 from 1 December 2026.", "Following your recent request, we have reduced your sum assured from S$120,000 to S$100,000 from 1 December 2026.", "As per your request of 3 November 2026, the death benefit has been reduced to S$100,000 from 1 December 2026."]) assert.deepEqual(termsOf(t)?.words, [t], t);
  for (const t of ["As you asked, the death benefit may be reduced to S$100,000 from 1 December 2026.", "As you asked, the death benefit is reduced to S$100,000 from 1 December 2026 if you sign the form.", "As your wife asked, the death benefit is reduced to S$100,000 from 1 December 2026."]) assert.equal(termsOf(t), null, t);
  for (const line of [EXCESS, "From 10/03/2027 your deductible will be S$4,000.00 each policy year.", "Your overseas medical limit will be reduced to S$50,000 with effect from 10 March 2027.", "Your co-payment will increase from 5% to 10% from 10/03/2027.",
    "We are changing your excess from S$600 to S$900 from 10/03/2027.", "Your excess is increasing from S$600 to S$900 on 10/03/2027.", "Your excess is changing to S$900 on 10/03/2027.", "The excess on your policy has changed from S$600 to S$900 from 10/03/2027.", "From 10/03/2027, we are raising your excess to S$900 each claim."])
    await test(`a change of terms: ${line}`, () => assert.deepEqual(termsOf(`${line}\nNothing changes before that day.`), { words: [line, "Nothing changes before that day."], from: dayOf("10/03/2027") }));
  for (const line of ["Your life cover will be 36 times your monthly salary from 10/03/2027.", "Your death benefit will increase from 24 times your basic monthly salary to 36 times your basic monthly salary from 10/03/2027."])
    await test(`a change of terms: ${line}`, () => assert.deepEqual(termsOf(`Biscuit turns 6 next year.\n${line}`), { words: ["Biscuit turns 6 next year.", line], from: dayOf("10/03/2027") }));
  for (const line of ["From 10/03/2027 you will pay S$85.00 a month.", "From 10/03/2027 you will pay 5% of your salary.", "You will pay 20% of every vet bill.", "From 10/03/2027 you will pay 20% of every vet bill if you agree.", "From 10/03/2027 you will pay S$85.00 for your cover."]) await test(`no change of terms: ${line}`, () => assert.equal(termsOf(line), null));
  for (const line of ["Your excess is S$600 each claim.", "Your excess will change if you add a driver from 10/03/2027.", "Your premium will change from S$600 to S$900 from 10/03/2027.", "Your excess may change to S$900 from 10/03/2027.", "We are changing your premium from S$600 to S$900 from 10/03/2027.", "We are raising your excess to S$900 from 10/03/2027 unless you reply.", "Your excess is not changing from S$600 to S$900 from 10/03/2027.", EXCESS + "\nPlease reply if you accept.", EXCESS + "\nThis letter was sent in error.", EXCESS + "\nYour deductible will be S$90 from 01/04/2027."])
    await test(`no change of terms: ${line}`, () => assert.equal(termsOf(line), null));
  const ADDED = "We have added an exclusion to your policy from 01/12/2026.", WHAT = "We will not pay for death caused by scuba diving.", exclusionOf = (text: string) => exclusionLetterOf([{ text: HEAD + text }]);
  for (const line of [ADDED, "An exclusion for back pain has been added to your policy.", "From 01/12/2026 we will apply the following exclusion to your health plan:", "We have placed a permanent exclusion on your policy."])
    await test(`an exclusion added: ${line}`, () => assert.deepEqual(exclusionOf(`${line}\n${WHAT}\nEverything else in your policy stays the same.`), { words: [line, WHAT, "Everything else in your policy stays the same."] }));
  await test("a long letter is not quoted in part", () => assert.deepEqual(exclusionOf([ADDED, ...Array.from({ length: 9 }, (_, i) => `This is note ${i + 1} about how the policy works.`), "This is an offer. It starts only if you sign and return this letter."].join("\n")), { words: null }));
  for (const line of ["Your policy now has an exclusion for scuba diving.", "An exclusion now applies to your policy.", "We have excluded scuba diving from your policy.", "From 01/12/2026 your policy will not cover death caused by scuba diving.", "We have attached an exclusion to your policy.", "We added an exclusion to your policy on 01/12/2026.", "Your policy has been amended to add an exclusion for scuba diving.", "Your policy no longer covers scuba diving.", "Your policy will not cover back injuries from 01/12/2026.", "We will not pay for claims caused by asthma from 01/12/2026.", "Your policy now excludes any claim caused by scuba diving.", "Back conditions are now excluded from your cover.", "Your cover is subject to a new exclusion for asthma.", "Your application is accepted with an exclusion for asthma.", "We have accepted your application with this exclusion: any back condition."])
    await test(`an exclusion added: ${line}`, () => assert.deepEqual(exclusionOf(line), { words: [line] }));
  // An application accepted with a change, and what it leaves out in the letter's own words (TE2 round 212).
  const ACCEPTED = "We have accepted your application with a change.", SIGN = "Please sign and return this letter by 5 January 2027 to keep your cover.";
  for (const line of ["Claims for asthma are not covered.", "We will not pay any claim for asthma.", "We will not cover asthma.", "Asthma is excluded.", "Asthma is not covered.", "Your plan does not cover asthma.", "Any illness of the lungs will not be covered.", "Asthma isn't covered.", "We don't cover asthma.", "We cannot cover asthma.", "There is no cover for asthma.", "Your cover does not include asthma.", "No benefit is payable for asthma.", "Not covered: asthma.", "Damage at your old address is not covered.", "Asthma is not covered by this offer.", "Asthma is not covered unless you pay an extra premium.", "Asthma is excluded, and your premium stays the same.", "Treatment for asthma is not covered, even with a medical report.", "Claims for asthma are not payable."]) {
    await test(`left out on acceptance: ${line}`, () => assert.deepEqual(exclusionOf(`${ACCEPTED}\n${line}\n${SIGN}`), { words: [ACCEPTED, line, SIGN] }));
    await test(`alone it may be a refused claim: ${line}`, () => assert.equal(exclusionOf(`Thank you for your claim.\n${line}`), null));
  }
  for (const line of ["Your application has been accepted on special terms.", "We can only accept your application with one change.", "We are pleased to accept your application for critical illness cover, subject to the following conditions:", "We accepted your proposal with a restriction.", "We've accepted your application with a change.", "We have now accepted your application on special terms.", "We have approved your application with a change.", "Your application has been approved with a change.", "We are able to offer you cover on special terms.", "Your application is approved with a change.", "We can offer you this plan on special terms."]) await test(`accepted with a change: ${line}`, () => assert.ok(exclusionOf(`${line}\nAsthma is not covered.`)));
  for (const text of [`${ACCEPTED}\nYour premium is S$75.00 a month.`, "We have accepted your application.\nAsthma is not covered.", "Your claim for asthma is not covered.", `${ACCEPTED}\nPaper statements are not covered.`, `${ACCEPTED}\nNothing is excluded.`, "We have accepted your request for a payment holiday on these terms.\nPremiums are not payable for three months.", ...["Interest is not payable on late premiums.", "The first premium is not payable until 1 January 2027.", "A policy fee is not payable.", "GST is excluded.", "Taxes are excluded from the premium.", "We do not pay commission.", "We will not pay a refund of premiums.", "The cost of the medical check is not covered.", "Bonuses are not payable in the first year.", "Your sum assured is S$100,000 and nothing is excluded.", "No illness is excluded.", "Asthma is no longer excluded.", "The free gift is excluded from this offer.", "Your change of address is not covered in this letter."].map((l) => `${ACCEPTED}\n${l}`)]) await test(`leaves nothing out: ${text}`, () => assert.equal(exclusionOf(text), null));
  await test("Home never says that an acceptance adds an exclusion: it may still be an offer", () => {
    const letter = (text: string, day = 1) => ({ id: String(day), day, pages: [{ text: HEAD + text }] });
    for (const more of ["", `\n${SIGN}`, "\nYour cover starts only when we receive your acceptance."]) assert.deepEqual(exclusionAdded([letter(`${ACCEPTED}\nAsthma is not covered.${more}`)]), { day: 1, adds: false }, more);
    assert.deepEqual(exclusionAdded([letter("Your application is accepted with an exclusion for asthma if you agree.")]), { day: 1, adds: false });
    assert.deepEqual(exclusionAdded([letter(ADDED)]), { day: 1, adds: true });
    assert.deepEqual(exclusionAdded([letter("Back pain is now covered.", 2), letter(ADDED)]), { day: 1, adds: false });
  });
  for (const line of ["You can cancel your policy within 14 days if you do not want this exclusion.", "This exclusion will not be removed.", "We may remove this exclusion after two years.", "The exclusion ends on 01/12/2028.", "You now pay S$75.00 a month.", "Please tell us if you do not agree.", "This followed your application to increase your cover.", "Your policy still offers cover for all other causes."])
    await test(`an ordinary sentence keeps the exclusion: ${line}`, () => assert.deepEqual(exclusionOf(`${ADDED}\n${WHAT}\n${line}`), { words: [ADDED, WHAT, line] }));
  for (const line of ["Please read the exclusions in your policy.", "Your policy has no exclusions.", "We may add an exclusion to your policy.", "We will not cover you if you do not pay."]) await test(`no exclusion added: ${line}`, () => assert.equal(exclusionOf(line), null));
  await test("a wording that greets no one adds nothing", () => assert.equal(exclusionLetterOf([{ text: `Policy wording\n${ADDED}` }]), null));
  await test("a policy's letters: newest first, and a later one that isn't quoted is named", () => {
    const l = (id: number, text: string, at = "20/05/2026") => ({ id: String(id), day: dayOf(at), pages: [{ text: HEAD + text }] }), notes = (...x: ReturnType<typeof l>[]) => policyLetterNotes(x, null), OFF = "We have removed the exclusion for back pain from your policy.";
    const says = (day: string, text: string) => `The insurer\u2019s letter of ${day} says: \u201c${text}\u201d`;
    assert.deepEqual(notes(l(4, OFF, "22/06/2026"), l(3, "Our office is closed on Monday.", "21/06/2026"), l(2, ADDED), l(1, "Please read the exclusions in your policy.", "01/01/2026")), [says("22 Jun 2026", OFF), says("20 May 2026", ADDED), "A later letter, of 21 Jun 2026, is also on file. Read it on the Documents page."]);
    assert.deepEqual(notes(l(3, "Your statement is ready.", "22/06/2026"), l(2, "Your statement is ready.", "21/06/2026"), l(1, EXCESS)), [says("20 May 2026", EXCESS), "2 later letters are also on file, the last of 22 Jun 2026. Read them on the Documents page."]);
    assert.deepEqual(notes(l(1, [ADDED, ...Array.from({ length: 12 }, (_, i) => `This is note ${i + 1}.`)].join("\n"))), ["The insurer\u2019s letter of 20 May 2026 speaks of an exclusion on this policy. Read the whole letter on the Documents page."]);
    assert.equal(notes({ ...l(2, "Your statement is ready."), day: null as never }, l(1, ADDED)).at(-1), "Another letter is also on file. Read it on the Documents page.", "no date: not known to be later");
    assert.deepEqual(notes(l(1, "The exclusion has been removed.")), []);
  });
  for (const line of ["From 01/01/2027 we will no longer pay for paper statements.", "We no longer cover the cost of posting letters.", "Your policy now excludes nothing."]) await test(`no exclusion added: ${line}`, () => assert.equal(exclusionOf(line), null));
  await test("an exclusion on a numbered policy", () => assert.ok(exclusionOf("We have added an exclusion to policy KW-40-19944.")));

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("bonus statement: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const { query } = await import("@/lib/db/client");
    const { GET } = await import("@/app/api/benefit-table/route");
    const { GET: homeGET } = await import("@/app/api/dashboard/route");
    // Home's own lines about exclusions, filled in where a test asks for them.
    let home: { lines: string[] } | null = null;
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const coverage = async (letters: { text: string; insurer?: string; number?: string }[], covers: [string, number][] = [["Whole Life", 50000]], printed = "", also = "", joint = false) => {
      const id = randomUUID(), user = randomUUID();
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household bonus statement')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      try {
        const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
        // A second family member whose own schedule prints the same policy number.
        const second = also ? (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'spouse') RETURNING id", [id, also])).rows[0].id : null;
        const doc = async (role: string, number: string, text: string, insurer: string, of = member) => {
          const pid = randomUUID();
          await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
            VALUES($1,$2,$3,'Kite Whole Life With Profits',$4,$5,$6,$6,'ready','scan_clean',true,$7,95)`, [pid, id, of, insurer, number, `${pid}.pdf`, role]);
          await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, of, id]);
          await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
          return pid;
        };
        const quotes = covers.map(([cover, sum]) => `${cover}: S$${sum.toLocaleString("en-SG")}`);
        for (const [name, of] of [["Noor Aziz", member], ...(second && !joint ? [[also, second] as const] : [])] as const) {
        const pid = await doc("personal_schedule", "KW-40-19944", `Policy Schedule\nKite Whole Life With Profits\nPolicy Number: KW-40-19944\nInsured person: ${joint ? `${name}\nInsured person: ${also}` : name}\n${printed}${quotes.join("\n")}`, "Example Life Co", of);
        const reading = { document: { kind: "personal_proof", product: "Kite Whole Life With Profits", insurer: "Example Life Co", namedPeople: joint ? [name, also] : [name], plan: null, periodFrom: null, periodTo: null },
          covers: (joint ? [name, also] : [name]).flatMap((person) => covers.map(([cover, sum], i) => ({ person, product: "Kite Whole Life With Profits", cover, plan: null, riderOf: null, policyNumber: "KW-40-19944", sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: quotes[i] }))), benefits: [] };
        if (joint) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, second, id]);
        await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ document: reading, pages: [] }), PROMPT_VERSION]);
        }
        for (const l of letters) await doc("insurer_letter", l.number ?? "KW-40-19944", l.text, l.insurer ?? "Example Life Co");
        const data = await (await GET(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
        if (home) home.lines = ((await (await homeGET(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json()) as { exclusions?: string[] }).exclusions ?? [];
        return renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      } finally { await query("DELETE FROM household_members WHERE household_id=$1", [id]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined); }
    };
    const SAID = "The insurer’s statement of 20 May 2026 says: “Death benefit including bonuses: S$83,250.00”, as at 12 May 2026.";
    await test("quoted on the cover; the schedule's sum stays", async () => { const shown = await coverage([{ text: HEAD + BODY }]); assert.ok(shown.includes(SAID), shown); assert.match(shown, /S\$50,000/); });
    await test("the latest statement is the one said", async () => {
      const old = (HEAD + BODY).replace("20/05/2026", "20/05/2025").replace("12/05/2026", "12/05/2025").replace("83,250", "81,000");
      const shown = await coverage([{ text: HEAD + BODY }, { text: old }]); assert.ok(shown.includes(SAID)); assert.doesNotMatch(shown, /81,000/);
    });
    await test("who is paid is quoted on the covers it is about; a later release ends it", async () => {
      const two: [string, number][] = [["Death benefit", 50000], ["Critical illness benefit", 20000]], NOTE = "The policy says: “The death benefit is payable to the policy owner.” It names Example Bakery Pte Ltd as the policy owner.";
      const owned = await coverage([], two, "Policy owner: Example Bakery Pte Ltd\nThe death benefit is payable to the policy owner\n"); assert.equal(owned.split(NOTE).length, 2, owned); assert.match(owned, /S\$50,000/);
      const assigned = { text: HEAD + "Your policy has been assigned to Example Bank from 15/02/2021.\nAny claim will be paid to Example Bank first, up to the loan still owed." };
      const SAYS = "The insurer’s letter of 20 May 2026 says: “Your policy has been assigned to Example Bank from 15/02/2021.” “Any claim will be paid to Example Bank first, up to the loan still owed.”";
      const both = await coverage([assigned], two); assert.equal(both.split(SAYS).length, 3, both);
      const release = { text: HEAD.replace("20/05/2026", "20/06/2026") + "Example Bank has released its assignment of your policy." };
      for (const l of [[assigned, release], [release, assigned]]) assert.doesNotMatch(await coverage(l, two), /Example Bank/);
      assert.doesNotMatch(await coverage([{ ...assigned, number: "ZZ-10-55555" }], two), /Example Bank/);
      const later = (body: string) => ({ text: HEAD.replace("20/05/2026", "20/06/2026") + body }), own = "Your policy has been assigned to Example Bank from 15/02/2021.\n";
      assert.match(await coverage([], two, own), /The policy says: “Your policy has been assigned to Example Bank/);
      for (const gone of ["The assignment to Example Bank has ended.", "The assignment has been lifted.", "Example Bank has no further interest in your policy.", "Your loan with Example Bank has been fully repaid and the policy is yours again.", "Example Bank no longer has any rights over your policy."]) {
        assert.doesNotMatch(await coverage([assigned, later(gone)], two), /Example Bank/, gone); assert.doesNotMatch(await coverage([later(gone)], two, own), /Example Bank/, gone);
      }
      assert.doesNotMatch(await coverage([{ text: assigned.text + "\nThe assignment ended on 01/03/2025." }], two), /Example Bank/);
      assert.doesNotMatch(await coverage([{ text: assigned.text + "\nThis applies only to the loan cover rider." }], two), /Example Bank/);
      for (const other of ["Your refund of S$20.00 will be paid to your bank account.", "You have a policy loan of S$3,000.00 on this policy."]) assert.ok((await coverage([assigned, later(other)], two)).includes(SAYS), other);
    });
    await test("a loan on the policy is quoted until a later letter says it is repaid", async () => {
      const owed = { text: HEAD + `${LOAN} ${LESS}` }, shown = await coverage([owed]);
      assert.ok(shown.includes(`The insurer’s letter of 20 May 2026 says: “${LOAN}” “${LESS}”`), shown); assert.match(shown, /S\$50,000/);
      const ends = "If you do not pay, your cover will end on 31/12/2026."; assert.ok((await coverage([{ text: owed.text + "\n" + ends }])).includes(`“${ends}”`));
      for (const later of ["Your policy loan has been repaid.", "Your policy loan has changed.", "Your loan has been fully repaid.", "Thank you for repaying your loan in full.", "We have received your loan repayment. Nothing more is owed.", "Your loan balance is now S$1,000.00."]) assert.doesNotMatch(await coverage([owed, { text: HEAD.replace("20/05/2026", "20/06/2026") + later }]), /3,000/, later);
      assert.doesNotMatch(await coverage([{ ...owed, number: "ZZ-10-55555" }]), /3,000/);
      assert.doesNotMatch(await coverage([{ text: owed.text.replace("Dear", "Insured person: Omar Aziz\nDear") }]), /3,000/);
    });
    await test("a number on two people's papers: only the person the letter prints as insured", async () => {
      const lines = [BODY, `${LOAN} ${LESS}`, "Any claim will be paid to Example Bank first, up to the loan still owed."];
      for (const body of lines) {
        const times = async (row: string) => (await coverage([{ text: HEAD + row + body }], undefined, "", "Omar Aziz")).split("The insurer’s ").length - 1;
        assert.equal(await times(""), 0, body); assert.equal(await times("Life assured: Noor Aziz\n"), 1, body);
      }
    });
    await test("an income claim paid at less is quoted on that policy's card, whose own sum stays, until a later letter or its last day", async () => {
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10).split("-").reverse().join("/"), on = (n: number, body: string, number?: string) => ({ text: HEAD.replace("20/05/2026", day(n)) + body, number }), one: [string, number][] = [["Disability Income", 4000]];
      const shown = await coverage([on(-5, `${PAY}\n${SHARE}`)], one); assert.ok(shown.includes(`says: “${PAY} ${SHARE}”`), shown);
      for (const [why, letters] of [["a later letter", [on(-5, `${PAY}\n${SHARE}`), on(-2, "We will pay your full monthly benefit from now on.")]], ["its last day is past", [on(-40, `We are paying you S$3,200 a month until ${day(-3)}.\n${SHARE}`)]], ["another policy", [on(-5, `${PAY}\n${SHARE}`, "ZZ-10-55555")]]] as const)
        assert.doesNotMatch(await coverage([...letters], one), /80% of your monthly/, why);
    });
    await test("what is left of the year's limit is quoted until its last day, or a later claim letter", async () => {
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10).split("-").reverse().join("/"), on = (n: number, body: string, number?: string) => ({ text: HEAD.replace("20/05/2026", day(n)) + body, number });
      const left = (until: number) => `Your remaining annual limit is S$241,800.00 until ${day(until)}.`, one: [string, number][] = [["Hospitalisation", 250000]];
      const shown = await coverage([on(-30, `${PAID8}\n${left(60)}`)], one); assert.ok(shown.includes(`says: “${PAID8} ${left(60)}”`), shown); assert.match(shown, /S\$250,000/);
      for (const [why, letters] of [["the year is over", [on(-90, left(-5))]], ["another number", [on(-30, left(60), "ZZ-10-55555")]], ["a later claim letter", [on(-30, left(60)), on(-3, "We have paid your claim of S$900.00.")]], ["a later payment", [on(-30, left(60)), on(-3, "A payment of S$900.00 was made for your hospital stay.")]], ["a later bill", [on(-30, left(60)), on(-3, "We have settled your hospital bill of S$900.00.")]], ["taken back", [on(-30, left(60)), on(-3, "Our last letter was sent in error.")]], ...["We have reimbursed you S$900.00 for your surgery.", "Our letter of last week was wrong.", "Your cover has been cancelled.", "Our office is closed on Monday."].map((body): [string, ReturnType<typeof on>[]] => [`any later letter: ${body}`, [on(-30, left(60)), on(-3, body)]]), ["no year printed", [on(-30, "Your remaining annual limit is S$241,800.00.")]], ["a year and more", [on(-30, left(500))]]] as const) assert.doesNotMatch(await coverage([...letters], one), /241,800/, why);
      assert.doesNotMatch(await coverage([on(-30, left(60))], [["Hospitalisation", 250000], ["Personal Accident", 50000]]), /241,800/, "two cards");
    });
    await test("one schedule for two people: a letter that greets one of them is about both", async () => {
      const shown = await coverage([{ text: HEAD + "Policyholder: Noor Aziz\nAny claim will be paid to Example Bank first, up to the loan still owed." }], [["Death benefit", 50000]], "", "Omar Aziz", true);
      assert.equal(shown.split("The insurer’s letter").length - 1, 2, shown);
    });
    await test("a change of terms is quoted once for the policy, until a later letter about them", async () => {
      const one: [string, number][] = [["Own damage", 50000], ["Personal Accident", 20000]], shown = await coverage([{ text: `${HEAD}${EXCESS}` }], one);
      assert.equal(shown.split(`says: “${EXCESS}”`).length, 2, shown);
      const later = (body: string) => ({ text: HEAD.replace("20/05/2026", "20/06/2026") + body });
      for (const body of ["Your excess will stay the same. It will not change.", "Your cover will end on 01/07/2026."]) assert.doesNotMatch(await coverage([{ text: HEAD + EXCESS }, later(body)], one), /S\$900/, body);
      assert.match(await coverage([{ text: HEAD + EXCESS }, later("Our office hours will change from 1 July.")], one), /S\$900/);
      for (const body of ["Our letter of 20/05/2026 was sent in error. Please ignore it.", "We have decided not to make this change.", "Your policy ended on 01/06/2026.", "New excess from 10/03/2027: S$1,200", "Excess: S$600 each claim"]) assert.doesNotMatch(await coverage([{ text: HEAD + EXCESS }, later(body)], one), /S\$900/, body);
      for (const body of ["We have withdrawn this change.", "This change has been put off until 10/09/2027.", "Our letter of 20/05/2026 was wrong.", "You will now pay the first S$700 of each claim.", "Your policy has been replaced by policy ZZ-10-55555."]) { const now = await coverage([{ text: HEAD + EXCESS }, later(body)], one); assert.ok(!/S\$900/.test(now) || now.includes("A later letter, of 20 Jun 2026, is also on file."), `${body}: ${now}`); }
    });
    await test("an added exclusion is quoted until a later letter takes it off; an ordinary later letter does not", async () => {
      const two: [string, number][] = [["Death benefit", 50000], ["Critical illness benefit", 20000]], added = { text: `${HEAD}${ADDED}\n${WHAT}` };
      const later = (body: string) => ({ text: HEAD.replace("20/05/2026", "20/06/2026") + body });
      const shown = await coverage([added], two); assert.equal(shown.split(`of 20 May 2026 says: “${ADDED} ${WHAT}”`).length, 2, shown);
      const both = await coverage([added, later("Your cover will renew on 01/07/2026."), later(EXCESS)], two); assert.ok(both.includes(WHAT) && both.includes(EXCESS), both);
      for (const body of ["We have removed the exclusion for back pain from your policy.", "Our letter of 20/05/2026 was sent in error. Please ignore it.", "The exclusion was added by mistake.", "We have decided not to apply the exclusion.", "You are covered for scuba diving again.", "If you cancel your policy the exclusion ends."]) {
        const now = await coverage([added, later(body)], two); assert.ok(now.includes(WHAT) && now.includes(`of 20 Jun 2026 says: “${body}”`), `${body}: ${now}`);
      }
      for (const body of ["Scuba diving is now covered under your policy.", "We will pay for death caused by scuba diving from 01/07/2026.", "Your diving cover has been restored.", "We have withdrawn our letter of 20/05/2026.", "Our letter of 20/05/2026 no longer applies."]) {
        const now = await coverage([added, later(body)], two); assert.ok(now.includes(WHAT) && (now.includes(body) || now.includes("A later letter, of 20 Jun 2026, is also on file.")), `${body}: ${now}`);
      }
      home = { lines: [] };
      for (const [letters, want] of [[[added], ["The insurer\u2019s letter of 20 May 2026 adds an exclusion to Kite Whole Life With Profits."]], [[added, later("Your cover will renew on 01/07/2026.")], ["The insurer\u2019s letter of 20 May 2026 adds an exclusion to Kite Whole Life With Profits."]],
        [[added, later("We have removed the exclusion for scuba diving from your policy.")], ["The insurer\u2019s letter of 20 May 2026 speaks of an exclusion on Kite Whole Life With Profits."]], [[{ ...added, number: "ZZ-10-55555" }], []], [[later(EXCESS)], []]] as const) { await coverage([...letters], two); assert.deepEqual(home.lines, want); }
      home = null;
      assert.ok((await coverage([added, ...Array.from({ length: 14 }, (_, i) => later(`We will send your statement ${i + 1}.`))], two)).includes(WHAT), "not crowded out");
      assert.doesNotMatch(await coverage([{ ...added, number: "ZZ-10-55555" }], two), /scuba/);
    });
    await test("a total the statement's lines add up to is quoted on the cover, whose own sum stays", async () => {
      const shown = await coverage([{ text: HEAD + "Sum assured: S$50,000\nBonuses added so far: S$18,420\nTotal payable on death at 12/05/2026: S$68,420" }]);
      assert.ok(shown.includes("says: \u201cTotal payable on death at 12/05/2026: S$68,420\u201d."), shown); assert.match(shown, /S\$50,000/);
    });
    await test("only on the death cover", async () => { const shown = await coverage([{ text: HEAD + BODY }], [["Death benefit", 50000], ["Critical illness benefit", 50000]]); assert.equal(shown.split(SAID).length, 2, shown); });
    await test("a statement that prints another insured says nothing; a name with an ID after it is the same person", async () => {
      assert.doesNotMatch(await coverage([{ text: HEAD + "Life assured: Omar Aziz\n" + BODY }]), /statement/);
      assert.ok((await coverage([{ text: HEAD + "Policyholder/Life assured: Noor Aziz (S****567A)\n" + BODY }])).includes(SAID));
    });
    await test("another insurer's, another number's, or a lower figure says nothing", async () => {
      for (const l of [{ text: HEAD + BODY, insurer: "Other Assurance" }, { text: HEAD + BODY, number: "ZZ-10-55555" }, { text: HEAD + BODY.replace("83,250", "50,000") }]) assert.doesNotMatch(await coverage([l]), /statement/);
    });
  }
  if (failures.length) { console.error(failures.join("\n")); console.error(`bonus statement: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`bonus statement: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
