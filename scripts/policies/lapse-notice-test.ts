/**
 * TE2 round 61 #2: an insurer's "Notice of Lapse" is filed as a notice ("other"), so its lapse appeared nowhere and Home
 * invited "ask what it covers". The notice's lapse is now read as printed and shown on the person's Home. Pure rule plus
 * source pins; the notice proves nothing beyond what it prints.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lapseNoticeOf, reinstatedSince, coverGoesOn, coverGoesOnSaid, lapseNoticeSentence } from "@/lib/policies/lapse-notice";
import { lapseNoticeLine, lapseWarningLine, printedDayShown } from "@/lib/policies/lapse-notice-line";

let passed = 0;
function t(name: string, fn: () => void) { fn(); passed++; console.log("  ok  " + name); }
const page = (text: string) => [{ page: 1, text }];
const NOTICE = `Mabini Life Assurance
NOTICE OF LAPSE
Policy No.: GY-2210-4471
Plan: Golden Years Life Plan
Life Insured: Ramon Santos
Dear Policyowner,
We regret to inform you that your policy lapsed on 15 August 2026 because the premium due on 15 July 2026 was not paid
within the grace period.
You may apply to reinstate it within 3 years from the date of lapse, subject to evidence of insurability.`;

t("a notice of lapse gives the printed date and says reinstatement is offered", () => {
  const n = lapseNoticeOf(page(NOTICE));
  assert.deepEqual(n, { printed: "15 August 2026", mayReinstate: true });
  assert.equal(lapseNoticeLine("Golden Years Life Plan", n!), "Golden Years Life Plan lapsed on 15 Aug 2026, as printed in the insurer's notice. The notice says it may be reinstated.");
});
t("no reinstatement words: the line says only that it lapsed", () => {
  const n = lapseNoticeOf(page(NOTICE.replace(/You may apply[^\n]*/, "All benefits have ceased.")));
  assert.equal(n?.mayReinstate, false);
  assert.equal(lapseNoticeLine("Plan X", n!), "Plan X lapsed on 15 Aug 2026, as printed in the insurer's notice.");
});
t("not a lapse: a reminder, a rider's lapse, a condition, a later reinstatement or 'remains in force'", () => {
  assert.equal(lapseNoticeOf(page("PREMIUM REMINDER\nYour premium of P2,400 was due on 15 July 2026. Please pay within the grace period.")), null);
  assert.equal(lapseNoticeOf(page("NOTICE\nThe Accident Rider lapsed on 15 August 2026. The basic plan remains in force.")), null);
  assert.equal(lapseNoticeOf(page("If the policy lapsed on 15 August 2026 you must apply to reinstate it.")), null);
  assert.equal(lapseNoticeOf(page(NOTICE + "\nYour policy was reinstated with effect from 1 October 2026.")), null);
});
t("the reinstatement wording forms it accepts", () => {
  for (const s of ["The policy can be reinstated within two years.", "You may apply for reinstatement within 3 years.", "You can still apply to reinstate the policy."])
    assert.equal(lapseNoticeOf(page(NOTICE.replace(/You may apply[^\n]*/, s)))?.mayReinstate, true, s);
  assert.equal(lapseNoticeOf(page(NOTICE.replace(/You may apply[^\n]*/, "Reinstatement is not available for this plan.")))?.mayReinstate, false);
});
t("a termination, surrender or cancellation of the policy itself, as printed (TE2 PR 1103 LOW)", () => {
  const notice = (s: string) => lapseNoticeOf(page("Mabini Life Assurance\nNOTICE OF TERMINATION\nPolicy No.: GY-2210-4471\n" + s));
  assert.deepEqual(notice("We wish to inform you that your policy was terminated on 15 August 2026 for non-payment of premium."), { printed: "15 August 2026", mayReinstate: false, kind: "terminated" });
  assert.deepEqual(notice("As requested, your policy has been surrendered and cancelled with effect from 1 July 2026. The surrender value has been paid."), { printed: "1 July 2026", mayReinstate: false, kind: "surrendered" });
  assert.equal(notice("This plan was cancelled effective August 15, 2026.")?.kind, "cancelled");
  assert.equal(notice("Your policy was terminated on 15/08/2026. You may apply for reinstatement within 2 years.")?.mayReinstate, true);
  assert.equal(lapseNoticeLine("Golden Years Life Plan", notice("Your policy was terminated on 15 August 2026.")!), "Golden Years Life Plan was terminated on 15 Aug 2026, as printed in the insurer's notice.");
  for (const s of [
    "Your policy will be terminated on 15 August 2026 unless the premium is paid.",
    "If the policy is terminated on 15 August 2026 no benefit is payable.",
    "The Hospital Rider was terminated on 15 August 2026.",
    "Your policy was terminated on 15 August 2026. It was reinstated with effect from 1 October 2026.",
    "The Accident Benefit was cancelled on 1 July 2026. Your policy remains in force.",
    "Your policy terminates on the policy anniversary after age 85.",
    // Something else ending, with the policy only named inside its subject (TE2 PR 1105 HIGH).
    "Your GIRO arrangement for this policy was cancelled on 15 August 2026.",
    "The auto-debit for your policy was cancelled on 15 August 2026.",
    "Your son's cover under this policy was terminated on 15 August 2026 as he reached age 25.",
    "Cover for Maria Santos under your policy was cancelled with effect from 1 July 2026.",
    "If your policy was cancelled on 1 July 2026, any refund is paid to your bank account.",
    // A lead-in that passes the subject rule is still refused when it is a condition or names a part of the policy.
    "In the event that your policy was terminated on 15 August 2026, no claim is payable.",
    "In respect of the Hospital Benefit, your plan was cancelled on 1 July 2026.",
    // The Critic's #1105 probes: the policy named only inside the subject, and a condition after the date.
    "Your GIRO payment for the policy was cancelled on 1 June 2026.",
    "Your claim under the plan was cancelled on 1 June 2026. The plan remains with us.",
    "The premium reminder for your policy was cancelled on 1 June 2026.",
    "Your policy was terminated on 15 August 2026 unless you pay the premium by then.",
    // A bare "this cover" on a rider's notice is the rider's end (Critic #1105 MED).
    "Accident Rider notice\nThis cover was terminated on 15 August 2026.",
  ]) assert.equal(notice(s), null, s);
  assert.equal(notice("We wish to inform you that your policy was terminated on 15 August 2026.")?.kind, "terminated", "a lead-in ending in 'that'");
  assert.equal(notice("Your coverage was terminated on 31 December 2025 as you left the employer.")?.kind, "terminated", "a reason after the date is not a condition");
  // A notice titled for a rider is about the rider, whatever its sentence calls it; fail closed (Critic #1105 MED).
  assert.equal(lapseNoticeOf(page("Accident Rider notice\nThis policy was terminated on 15 August 2026.")), null);
  assert.equal(lapseNoticeOf(page("Accident Rider notice\nThis cover was terminated on 15 August 2026.")), null);
});
t("Home and the dashboard: notices of the person, the line above the cards, and no 'ask what it covers' when the notice is the only policy paper", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  assert.match(home, /data-testid="home-lapse-notes">\{data\.lapseNotices\.map\(n=><li key=\{n\.id\}>\{lapseNoticeLine\(documentCardTitle\(n\),n\)\}<\/li>\)\}<\/ul>/);
  // Only a notice ("other") counts toward cover_count; an insurer's letter does not, so it never stands in for a schedule.
  assert.match(home, /\(data\?\.lapseNotices\?\.filter\(n=>n\.document_role==="other"\)\.length\?\?0\)>=\(active\?\.cover_count\?\?0\)\?<>No cover card for \{name\?\?"this person"\}: the only policy paper on file is the insurer\u2019s notice above\./);
  const route = readFileSync("app/api/dashboard/route.ts", "utf8");
  assert.match(route, /const lapseNotices=await lapseNoticesFor\(accountId,active\.id\);/);
  assert.match(route, /gapsPending:notRead\.coverUnknown>0,lapseNotices,/);
  const load = readFileSync("lib/policies/lapse-notice.ts", "utf8");
  assert.match(load, /p\.document_role IN \('other','insurer_letter'\)[^`]*p\.superseded_at IS NULL AND \$\{activePredicate\("p"\)\}/);
  assert.match(load, /pm\.family_member_id=\$2 AND pm\.source<>'scheme_reference_match'/);
});
t("more reinstatement wordings (TE2 round 135 #1), never a refusal", () => {
  for (const s of ["Reinstatement may be possible within 2 years.", "Reinstatement is possible within 24 months.", "To reinstate, please contact us within 2 years.", "Reinstatement is available within 3 years.", "You may apply to\nreinstate it within 2 years."])
    assert.equal(lapseNoticeOf(page(NOTICE.replace(/You may apply[^\n]*/, s)))?.mayReinstate, true, s);
  for (const s of ["Reinstatement is not possible for this plan.", "It is not possible to reinstate this plan.", "We are unable to reinstate it.", "No reinstatement is possible for this plan.", "No further reinstatement is possible.", "No  reinstatement is possible.", "Reinstatement is no longer available.", "We cannot accept an application to reinstate this policy.", "We can’t reinstate it; you can’t apply to reinstate it.", "If you wish, we cannot let you apply to reinstate it."])
    assert.equal(lapseNoticeOf(page(NOTICE.replace(/You may apply[^\n]*/, s)))?.mayReinstate, false, s);
});
t("the lapse date in Home's style, never a guess between day and month (TE2 round 135 #2)", () => {
  assert.equal(printedDayShown("15 August 2026"), "15 Aug 2026");
  assert.equal(printedDayShown("August 15, 2026"), "15 Aug 2026");
  assert.equal(printedDayShown("1 Sept. 2025"), "1 Sep 2025");
  assert.equal(printedDayShown("15/08/2026"), "15 Aug 2026");
  assert.equal(printedDayShown("08/15/2026"), "15 Aug 2026");
  assert.equal(printedDayShown("01/03/2025"), "01/03/2025", "1 March or 3 January: kept as printed");
  assert.equal(printedDayShown("31/02/2026"), "31/02/2026");
  assert.equal(printedDayShown("2025-03-01"), "1 Mar 2025");
  assert.equal(printedDayShown("1 Marvel 2025"), "1 Marvel 2025", "only a real month word (Critic #1327)");
  assert.equal(printedDayShown("1 Sept 2025"), "1 Sep 2025");
  assert.equal(lapseNoticeLine("Plan X", { printed: "01/03/2025", mayReinstate: false }), "Plan X lapsed on 01/03/2025, as printed in the insurer's notice.");
  // The same notice says cover goes on: said beside the lapse, and no offer of reinstatement then (TE2 on #1387).
  assert.equal(lapseNoticeLine("Plan X", { printed: "15 August 2026", mayReinstate: true, goesOn: "cover" }), "Plan X lapsed on 15 Aug 2026, as printed in the insurer's notice. The same notice says cover continues.");
  // (Critic) a payment received or premiums resumed is said as that, never as the insurer saying cover continues.
  assert.equal(lapseNoticeLine("Plan X", { printed: "15 August 2026", mayReinstate: true, goesOn: "received" }), "Plan X lapsed on 15 Aug 2026, as printed in the insurer's notice. The same notice says a payment was since received.");
  assert.equal(lapseNoticeLine("Plan X", { printed: "15 August 2026", mayReinstate: false, goesOn: "resumed" }), "Plan X lapsed on 15 Aug 2026, as printed in the insurer's notice. The same notice says premiums have resumed.");
  const said = (x: string) => coverGoesOnSaid([{ page: 1, text: "NOTICE\nPolicy Number: GY-118204\nYour policy lapsed on 15 August 2026.\n" + x }]);
  assert.equal(said("We have since received your premium."), "received");
  assert.equal(said("Premiums have been resumed."), "resumed");
  assert.equal(said("Your policy has since been reinstated."), "cover");
  assert.equal(said("We have since received your premium and the policy is back in force."), "cover");
  assert.equal(said("It was converted to a paid-up policy."), "cover");
  assert.equal(said("You may apply to reinstate it within 2 years."), null);
  assert.equal(said("We have not received your payment."), null);
  // TE2 on #1403: "have resumed" is read; a rider, a benefit or another policy going on says nothing about this policy.
  assert.equal(said("Premiums have resumed from 01/12/2026."), "resumed");
  // A rider's or add-on's own premiums are not the policy's (TE2 on #1414).
  assert.equal(said("Rider premiums have resumed."), null);
  assert.equal(said("Your rider's premiums have resumed from 01/12/2026."), null);
  assert.equal(said("Add-on premiums were resumed."), null);
  assert.equal(said("Rider premium payments have resumed."), null);
  // The policy named with the rider: its premiums resumed too (Critic on #1425).
  for (const x of ["Policy and rider premiums have resumed.", "Your policy and rider premiums have resumed.", "Policy and add-on premiums were resumed.", "Your basic plan and rider premiums have resumed.", "Your policy's premiums have resumed.", "SecureLife Rider Plus premiums have resumed."])
    assert.equal(said(x), "resumed", x);
  assert.equal(said("Your premiums have resumed."), "resumed");
  assert.equal(said("Premium payments have resumed."), "resumed");
  assert.equal(said("Premium payments resumed on 01/12/2026."), "resumed");
  for (const x of ["Your rider continues in force.", "The Accident Benefit Rider remains in force.", "Cover under your other policy HM-T9-9900001 continues in force.", "We received your premium for another policy.", "Your Hospital Cash benefit is still in force."])
    assert.equal(said(x), null, x);
  for (const x of ["The policy continues with reduced benefits.", "Your policy remains in force without the rider.", "Your policy, including its riders, is back in force.",
    // (Critic on #1414) the policy and something else; all of its benefits; a plan named "… Benefit": never dropped.
    "Your policy and its riders remain in force.", "The basic policy and all benefits are back in force.", "This policy and your other policy remain in force.",
    "Both this policy and your other policy HM-99 remain in force.", "All benefits are back in force.", "Your LifeCare Benefit is back in force.", "Your Hospital Income Benefit has been reinstated.",
    "Your Family Benefit Plan remains in force.", "The death benefit remains payable and your policy remains in force.",
    // The policy is in the subject without opening the sentence (Critic on #1414, second round).
    "Following your payment, policy HM-123 and its rider remain in force.", "Cover under your policy and your other policy remains in force.", "We confirm that your policy and its rider remain in force."])
    assert.equal(said(x), "cover", x);
  assert.equal(said("Your policy remains in force. Your other policy has lapsed."), "cover");
  assert.equal(coverGoesOnSaid([{ page: 1, text: "NOTICE\nYour policy has lapsed. Your rider continues in force." }]), null);
  // A surrendered policy's Home chip says so, as the sentence under it does.
  assert.match(readFileSync("components/home-policy-dates.tsx", "utf8"), /endedPrinted\?\.surrendered \? "Surrendered" : p\.endedPrinted\?\.cancelled \? "Cancelled"/);
});
t("a later letter that prints the policy reinstated undoes the lapse notice (TE2 round 139 #2)", () => {
  const letter = (x: string) => [{ page: 1, text: "Confirmation of Reinstatement\nPolicy No.: GY-118204\n" + x }];
  for (const x of ["We are pleased to confirm that your policy has been reinstated with effect from 15/10/2026.", "The policy was reinstated on 15 October 2026.", "Your policy is now reinstated with effect from 1 September 2026."])
    assert.equal(reinstatedSince(letter(x), "01/09/2026"), true, x);
  for (const x of ["Once your policy has been reinstated, cover continues.", "If the policy is reinstated, we will write to you.", "Your policy will be reinstated on receipt of payment.", "The policy was reinstated on 15 March 2025.", "You may apply to reinstate the policy.", "Your policy has been reinstated."])
    assert.equal(reinstatedSince(letter(x), "01/09/2026"), false, x);
  // Fails closed: an unreadable lapse date keeps the lapse line (Critic on #1338).
  assert.equal(reinstatedSince(letter("Your policy has been reinstated with effect from 15/10/2026."), "September 1, 2026"), false);
  const load = readFileSync("lib/policies/lapse-notice.ts", "utf8");
  assert.ok(load.includes("normalizedIdentifier(o.policy_number) === normalizedIdentifier(n.policy_number) && sameInsurer(o.insurer, n.insurer)"), "same printed number and insurer only");
  assert.ok(load.includes("o.id !== n.id"), "never the notice itself");
});

t("an opening clause's own \"not\" does not hide the offer after its comma (TE2 on #1327)", () => {
  for (const s of ["If you have not paid yet, you may still apply to reinstate the policy within 2 years.", "Although the premium was not received, you can apply for reinstatement within 3 years.", "If you have not paid yet, you may still reinstate the policy within 2 years.", "You may still reinstate the policy within 2 years.", "Even though the premium was not received, you can apply to reinstate the policy.", "As the premium was not paid, you may apply to reinstate it within 2 years.", "Because you did not pay, you can still reinstate it.", "Given that no premium was received, the policy can still be reinstated within 2 years."])
    assert.equal(lapseNoticeOf(page(NOTICE.replace(/You may apply[^\n]*/, s)))?.mayReinstate, true, s);
  for (const s of ["If you have not paid, you cannot apply to reinstate it.", "Unless paid, no one can apply to reinstate it.", "You have not paid, so you may apply to reinstate it.", "While reinstatement may be possible for some plans, this policy cannot be reinstated.", "Although reinstatement is possible in some cases, it is not available for this plan.", "If reinstatement is possible, we will write to you.", "As the premium was not paid, you can no longer reinstate it.", "You may still not reinstate it."])
    assert.equal(lapseNoticeOf(page(NOTICE.replace(/You may apply[^\n]*/, s)))?.mayReinstate, false, s);
});
t("a notice that says cover goes on never ends the policy; an offer or a missed payment is not that (Critic on #1363)", () => {
  const on = (x: string) => coverGoesOn([{ page: 1, text: "NOTICE\nPolicy Number: GY-118204\nYour policy lapsed on 15 August 2026.\n" + x }]);
  for (const x of ["We have since received your payment and your policy is now in force.", "It was converted to a reduced paid-up policy.", "It continues as extended term insurance until 2030.",
    "Your paid-up cover of S$10,000 continues.", "Premiums resumed in 2021.", "Your policy has been reinstated.", "Your payment has now been received.", "We received your premium on 20 August 2026.", "The policy is back in force.", "Cover remains in force for the basic plan.", "An automatic premium loan has kept your policy active.", "The policy was reinstated.", "Cover has been restored.",
    // TE2 and the Critic on #1363, the other direction: a stated fact beside a look-ahead, and more ways to say it.
    "Your policy has since been reinstated and will continue on the same terms.", "Your policy has been reinstated without any change to your premium.",
    "The policy remains in force under the automatic premium loan; you must repay the loan to avoid a future lapse.", "Your death cover remains in place at a reduced amount.", "You are still covered for death until 2030.",
    "Your policy is active.", "Reinstatement of your policy was completed on 1 September 2026.", "Your policy now provides a reduced sum assured of S$20,000."])
    assert.equal(on(x), true, x);
  for (const x of ["You may apply to reinstate it within 3 years.", "It is no longer in force.", "We have not received your payment.", "The premium was not received by the due date.", "Reinstatement is subject to our approval.",
    "No benefit is payable from that date.", "We have not yet received your premium.", "Please contact us to apply for reinstatement.", "No cover continues after that date.", "No further cover continues.",
    // TE2 on #1363: offers and conditions are no facts.
    "The policy may be reinstated within 2 years of the lapse date, subject to evidence of health.", "To have your policy reinstated, please complete the form.", "To keep your cover, you must pay S$212.40 by 31/12/2026.",
    "If payment is received within 30 days, cover will be restored.", "Premiums cannot be resumed without a reinstatement application.", "Interest continues to accrue on your outstanding policy loan.",
    "No benefits are payable while the policy is lapsed.", "This policy has no paid-up value.", "The cash value will be used to keep your cover.", "Has your policy been reinstated?",
    "Your cover has not been reinstated.", "Your policy is no longer in force and has not been restored.", "Your application to have the policy reinstated was declined.", "Cover was not resumed.",
    "Once the policy has been reinstated, cover continues.", "Your policy is no longer active.", "The policy isn't in force again until payment is made."])
    assert.equal(on(x), false, x);
  // A question is never the sentence that ends a policy.
  assert.equal(lapseNoticeSentence([{ page: 1, text: "Has your policy lapsed on 15 August 2026?\nContact us." }], "15 August 2026"), null);
  assert.equal(lapseNoticeSentence([{ page: 1, text: "Your policy lapsed on 15 August 2026." }], "15 August 2026"), "Your policy lapsed on 15 August 2026.");
});
t("Home says an insurer's grace-period warning: the date to pay by, as printed, never an amount (TE2 round 146 #1)", () => {
  assert.equal(lapseWarningLine("Kestrel Term 20", "14/01/2027"), "Kestrel Term 20 lapses on 14 Jan 2027 unless the unpaid premium is paid, as printed in the insurer's notice.");
  assert.equal(lapseWarningLine(null, "01/02/2027"), "A policy lapses on 01/02/2027 unless the unpaid premium is paid, as printed in the insurer's notice.", "an ambiguous day stays as printed");
  assert.doesNotMatch(lapseWarningLine("Plan", "31 December 2026"), /[$€£]|\d+\.\d{2}/);
  const home = readFileSync("app/page.tsx", "utf8");
  assert.match(home, /\{!loading&&!!data\?\.lapseWarnings\?\.length&&<ul className="summary-sub home-lapse-notes" data-testid="home-lapse-warnings">\{data\.lapseWarnings\.map\(w=><li key=\{w\.documentId\}>\{lapseWarningLine\(w\.productName,w\.lapsesOn\)\}<\/li>\)\}<\/ul>\}/);
  const route = readFileSync("app/api/dashboard/route.ts", "utf8");
  assert.match(route, /lapseWarnings,/, "the dashboard sends them");
});
console.log(`lapse notice: ${passed} passed`);
