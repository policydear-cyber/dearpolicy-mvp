/** Two sisters who share a home (TE2 round 208): a premium the insurer could not collect and will try for again, the next year's
 * price and the last day to stop a renewal, a premium holiday quoted without its greeting, and a yearly travel plan that is
 * travel cover alone. The rules first, then Home and Premiums on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:missed-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { kindsOfTable } from "@/components/cover-kinds";
import { NOT_COLLECTED, lapseWarningOf, saysPremiumCame } from "@/lib/policies/lapse-warning";
import { letterAsksOf } from "@/lib/policies/letter-asks";
import { letterBody } from "@/lib/policies/letter-body";
import { payAskLine, payAskOf } from "@/lib/policies/pay-asks";
import { dayOf, dayText } from "@/lib/policies/policy-dates";
import { premiumLetterOf, premiumPauseOf } from "@/lib/policies/premium-letter";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const TODAY = dayOf("2026-12-26")!, page = (...l: string[]) => [{ page: 1, text: l.join("\n") }];
const HEAD = ["Your premium", "Skerry Life", "Policy Number: SK-55831", "Date: 04/12/2026", "Dear Maren Dahl,"];
const FAILED = "We could not collect your premium of S$52.00 on 1 December 2026.", AGAIN = "We will try again on 5 January 2027.", ENOUGH = "Please keep enough money in your account.";

async function main() {
  const ask = (...l: string[]) => payAskOf(page(...HEAD, ...l), TODAY), on = dayOf("2027-01-05")!;
  await test("a premium that could not be collected, and the day it is tried again", () => {
    assert.deepEqual(ask(FAILED, AGAIN, ENOUGH), { day: on, before: false, again: true, enough: true });
    for (const s of [FAILED, "Your bank could not pay your premium of S$52.00 on 1 December 2026.", "We were unable to deduct your monthly premium from your bank account on 1 December 2026.", "Your premium of S$52.00 due on 1 December 2026 could not be collected.", "Your premium due on 1 December 2026 was not paid by your bank.", "We could not collect your premium by GIRO on 1 December 2026 because there was not enough money in your account.", "Your premium deduction on 1 December 2026 was unsuccessful.", "Your GIRO payment of S$52.00 on 1 December 2026 was not successful."])
      for (const a of [AGAIN, "We will collect it again on 5 January 2027.", "We will try to collect the premium again on 5 January 2027.", "Our next attempt will be on 5 January 2027."]) assert.deepEqual(ask(s, a), { day: on, before: false, again: true }, `${s} / ${a}`);
    assert.deepEqual(ask("Your bank did not pay your premium of S$52.00 due on 1 December 2026.", "Please pay by 5 January 2027."), { day: on, before: false });
    assert.equal(payAskLine("Skerry Critical Cover", dayOf("2026-12-04"), ask(FAILED, AGAIN, ENOUGH)!), "The insurer’s letter of 4 Dec 2026 about Skerry Critical Cover says a premium could not be collected. It will try again on 5 Jan 2027. It asks you to keep enough money in your account.");
    assert.equal(lapseWarningOf(page(...HEAD, FAILED, "If we do not receive it by 5 January 2027, your policy will lapse."))?.lapsesOn, "5 January 2027");
  });
  await test("a premium named by its month (TE2 round 214)", () => {
    for (const s of ["We could not collect your December premium of S$162.00.", "We could not collect your premium for December.", "Your December premium of S$162.00 could not be collected.", "Your bank did not pay your December 2026 premium of S$162.00."]) assert.deepEqual(ask(s, AGAIN), { day: on, before: false, again: true }, s);
    for (const s of ["We could not collect your December claim form.", "We could not collect your premium for Nina.", "We could collect your December premium of S$162.00."]) assert.equal(ask(s, AGAIN), null, s);
    assert.equal(lapseWarningOf(page(...HEAD, "We did not receive your December premium.", "If you do not pay, your cover will stop on 31 January 2027."))?.lapsesOn, "31 January 2027");
  });
  await test("the day the cover stops if the next try fails too (TE2 round 214)", () => {
    const stops = (...l: string[]) => lapseWarningOf(page(...HEAD, "We could not collect your December premium of S$162.00.", AGAIN, ...l))?.lapsesOn ?? null;
    for (const s of ["If that payment also fails, your cover will stop on 31 January 2027.", "If this also fails, your policy will lapse on 31 January 2027.", "If the second attempt is unsuccessful, your plan will end on 31 January 2027.", "If we still cannot collect it, we will cancel your policy on 31 January 2027.", "Your cover will stop on 31 January 2027 if that payment fails too.", "If it does not go through again, your policy will be cancelled on 31 January 2027."]) assert.equal(stops(s), "31 January 2027", s);
    for (const l of [["Your cover will stop on 31 January 2027."], ["If that payment also fails, your cover will stop."], ["If that payment also fails, your dental cover will stop on 31 January 2027."], ["If that payment also fails, your cover will stop on 31 January 2027 for your spouse."], ["If that payment goes through, your cover will stop on 31 January 2028."], ["If that payment also fails, we will write to you by 31 January 2027."], ["If that payment also fails, your cover will stop on 31 January 2027.", "We have since collected it."]]) assert.equal(stops(...l), null, l.join(" / "));
    assert.equal(lapseWarningOf(page(...HEAD, "If that payment also fails, your cover will stop on 31 January 2027.")), null, "nothing was missed");
  });
  await test("a retry's own day is not the day the cover stops", () => {
    for (const s of ["If we cannot collect it on 5 January 2027, your cover will stop.", "If the premium is rejected by 5 January 2027, we will end your plan."]) assert.equal(lapseWarningOf(page(...HEAD, "We could not collect your December premium of S$162.00.", s)), null, s);
    assert.equal(lapseWarningOf(page(...HEAD, "We could not collect your December premium of S$162.00.", "If that payment fails on 5 January 2027, your cover will stop on that day."))?.lapsesOn, "5 January 2027");
  });
  await test("only a later letter that says this premium came ends the warning", () => {
    const warned = page(...HEAD, "We could not collect your December premium of S$162.00.", "If that payment also fails, your cover will stop on 31 January 2027."), came = (...l: string[]) => saysPremiumCame(page(...HEAD, ...l), warned, dayOf("2026-12-20"));
    for (const l of [["We have now collected your December premium.", "Thank you."], ["We collected your premium of S$162.00 on 5 January 2027."], ["Your premium has now been received."], ["Thank you for your payment of S$162.00."], ["We tried again for your December premium.", "It went through."], ["Your policy has been reinstated."], ["You have paid the overdue premium."], ["Your payment has reached us."]]) assert.ok(came(...l), l.join(" / "));
    for (const l of [["We have received your claim."], ["We have paid your claim."], ["We received your change of address."], ["You received our letter of 20 December 2026."], ["We have received your November premium."], ["We received your premium on 1 October 2026."], ["We have received your December premium.", "Your January premium is overdue."], ["If we have received your premium, ignore this."], ["We have received your payment for your dental rider."], ["Thank you for your payment of the excess."], ["We have received your payment details."], ["We have refunded your premium.", "You received the payment."], ["Your claim payment has cleared."], ["We have not received your premium."]]) assert.ok(!came(...l), l.join(" / "));
  });
  await test("a GIRO payment that names no premium may be the insurer's own", () => { assert.equal(payAskOf(page("Policy Number: SK-55831", "Dear Maren Dahl,", "Your GIRO payment of S$52.00 on 1 December 2026 was not successful.", AGAIN), TODAY), null); });
  await test("a premium not yet paid is still tried for", () => { for (const s of ["Your premium has not been paid.", "Please ignore this if your premium has been paid."]) assert.ok(ask(FAILED, AGAIN, s)?.again, s); });
  await test("and not where nothing was missed, it came after all, or another thing was not collected", () => {
    for (const l of [[AGAIN, ENOUGH], [FAILED], [FAILED, "We will try again on 5 December 2026."], [FAILED, AGAIN, "We have since collected it."], [FAILED, AGAIN, "This letter was sent in error."], [FAILED, AGAIN, "Your premium has now been paid."], [FAILED, AGAIN, "Your payment is now received."], ["Your loan deduction on 1 December 2026 was unsuccessful.", AGAIN], [FAILED, "This has now been sorted out.", AGAIN], [FAILED, AGAIN, "Your plan has already ended."], [FAILED, AGAIN, "You asked us to cancel your policy."], [FAILED, AGAIN, "You now have until 5 February 2027."],
      ["We could not collect your rider premium of S$5.00 on 1 December 2026.", AGAIN], ["If we could not collect your premium, we will write.", AGAIN], ["We could not collect your loan payment on 1 December 2026.", AGAIN], ["We could collect your premium on 1 December 2026.", AGAIN]]) assert.equal(ask(...l), null, l.join(" / "));
    for (const s of ["We could not collect your new card.", "We did not collect any premium.", "Your bank did not pay your claim.", "Your claim payment was not successful."]) assert.equal(NOT_COLLECTED.test(s), false, s);
  });
  const PRICE = "The premium for the next year is S$348.00.", ENDS = "Your home plan ends on 17 January 2027.", STOP = "It will renew by itself unless you tell us by 10 January 2027.", LIMIT = "The building limit goes up to S$420,000 from 18 January 2027.";
  const price = (...l: string[]) => premiumLetterOf(page("Your renewal", "Quay General", "Quay Home Plan", "Policy Number: QH-99142", "Date: 08/12/2026", "Dear Maren Dahl and Signe Dahl,", ...l));
  await test("the next year's price, from the day after the plan ends", () => {
    assert.deepEqual(price(ENDS, PRICE, STOP, LIMIT), { sentence: PRICE, from: dayOf("2027-01-18"), amount: 348, renewal: true });
    assert.equal(price("Your plan renews on 18 January 2027.", "Your premium for the coming year will be S$348.00.")?.from, dayOf("2027-01-18"));
    for (const s of ["GST is not included.", "The price does not include tax.", "This price is an estimate.", "This is for the buildings part only.", "We will not renew your plan.", "We are not able to offer a renewal.", "We have moved you to a new plan."]) assert.equal(price(ENDS, PRICE, s), null, s);
    assert.ok(price(ENDS, PRICE, "GST is included.")); assert.ok(price(ENDS, PRICE, "We cannot renew your plan until you pay."));
    for (const l of [[PRICE], [ENDS, "The premium for the last year was S$312.00."], [ENDS, PRICE, "With your discount you pay S$330.00."], [ENDS, PRICE, "Your home plan ends on 17 February 2027."], [ENDS, PRICE, "Thank you, you have already paid."], ["Your windscreen cover ends on 17 January 2027.", PRICE], [ENDS, "The premium for the next year is S$348.00 if you add contents cover."]]) assert.equal(price(...l), null, l.join(" / "));
  });
  await test("the last day to stop a renewal", () => {
    const asks = (...l: string[]) => letterAsksOf(page("Dear Maren Dahl and Signe Dahl", ...l), TODAY).map((a) => [a.sentence, a.byText, a.notice]);
    for (const s of [STOP, "Your plan will renew automatically unless you tell us not to renew by 10 January 2027.", "Your plan will be renewed automatically unless you cancel by 10 January 2027.", "It will renew by itself unless you cancel it by 10 January 2027.", "Your policy will be renewed on 18 January 2027 unless you write to us by 10 January 2027.", "If you do not want to renew, please tell us by 10 January 2027.", "If you don't want to renew your home plan, please let us know by 10 January 2027."]) assert.deepEqual(asks(ENDS, s), [[s, "10 January 2027", true]], s);
    for (const s of ["You told us you do not want to renew.", "Your plan has been cancelled.", "Your car plan ended in May 2026.", "Our partner offers a music streaming trial."]) assert.deepEqual(asks(s, STOP), [], s);
    assert.deepEqual(asks(ENDS, PRICE, STOP), [[STOP, "10 January 2027", true]]);
    for (const s of ["It will renew by itself.", "It will renew by itself unless you tell us by 10 December 2026.", "Your subscription to our magazine will renew unless you tell us by 10 January 2027.", "Your rider will renew unless you tell us by 10 January 2027."]) assert.deepEqual(asks(s), [], s);
  });
  await test("a premium holiday is quoted without the greeting printed twice", () => {
    const said = ["You asked for a break from paying premiums.", "Your premium holiday runs from 1 November 2026 to 30 April 2027.", "No premiums are due in this time and your cover continues.", "Premiums start again on 1 May 2027."];
    assert.equal(premiumPauseOf(page("Dear Maren Dahl,", "Dear Maren Dahl", ...said))?.sentence, said.join(" ")); assert.equal(premiumPauseOf(page("Dear Maren Dahl", ...said))?.sentence, said.join(" "));
  });
  await test("a line that only starts like a greeting is still said", () => {
    assert.deepEqual(letterBody(page("Dear Maren Dahl,", "Dear customer your premium holiday has ended", "Please pay.")), ["Dear customer your premium holiday has ended", "Please pay."]);
    assert.deepEqual(letterBody(page("Dear Maren Dahl,", "DEAR MAREN DAHL", "Please pay.")), ["Please pay."]);
  });
  await test("a yearly travel plan is travel cover alone", () => {
    for (const p of ["Slips, Trips and Falls Cover", "Premium Holidays Rider"]) assert.ok(!kindsOfTable([], [{ product: p, cover: "Basic" }]).includes("Travel"), p);
    const row = (benefit: string, product = "Fern Yearly Trips") => ({ benefit, pays: "up_to", product, cover: product });
    assert.deepEqual(kindsOfTable([row("Medical costs overseas"), row("Trip cancellation")]), ["Travel"]);
    // "Journey" and "holiday" alone are as often a fancy name (TE2 on this fix).
    for (const [p, b, kind] of [["Life's Journeys Protector", "Total and permanent disability", "Disability"], ["Journey Critical Care", "Critical illness", "Critical illness"], ["Care Journey Hospital Plan", "Hospital bills", "Hospital and medical"], ["Holiday Home Insurance", "Damage to the building", "Home and vehicle"], ["Holiday Cover Gold", "Trip cancellation", "Travel"], ["Journey Cover", "Medical costs", "Travel"], ["Home and Away Holiday Travel", "Baggage", "Travel"]]) assert.deepEqual(kindsOfTable([row(b, p)]), [kind], p);
    assert.ok(!kindsOfTable([row("Hospital bills", "Tripoli Hospital Plan")]).includes("Travel"));
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET: homeOf } = await import("@/app/api/dashboard/route"), { GET: premiumsOf } = await import("@/app/api/premiums/summary/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (n: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(n)}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household missed premium')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const maren = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Maren Dahl','self') RETURNING id", [id])).rows[0].id;
      const paper = async (role: string, plan: [string, string, string, string], from: string | null, to: string | null, text: string[]) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,$4,$5,$6,'a.pdf',gen_random_uuid()::text,'ready',$7,$8,$9,true,95,'scan_clean') RETURNING id`, [id, maren, plan[0], plan[1], plan[2], plan[3], role, from, to])).rows[0].id;
        await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, maren]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, [plan[1], plan[0], `Policy Number: ${plan[2]}`, ...text].join("\n")]);
        return p;
      };
      const CI: [string, string, string, string] = ["Skerry Critical Cover", "Skerry Life", "SK-55831", "Critical Illness"], HOME: [string, string, string, string] = ["Quay Home Plan", "Quay General", "QH-99142", "Home"];
      await paper("personal_schedule", CI, "2021-03-01", "2051-02-28", ["Insured person: Maren Dahl"]);
      await paper("insurer_letter", CI, null, null, [`Date: ${words(-22)}`, "Dear Maren Dahl", `We could not collect your premium of S$52.00 on ${words(-25)}.`, `We will try again on ${words(10)}.`, ENOUGH]);
      const plan = await paper("personal_schedule", HOME, day(-342), day(22), ["Insured person: Maren Dahl"]);
      await query("INSERT INTO premium_records(account_id,family_member_id,policy_id,source_document_id,insurer,product_name,policy_number,amount,currency,frequency) VALUES($1,$2,$3,$3,$4,$5,$6,312,'SGD','annual')", [id, maren, plan, HOME[1], HOME[0], HOME[2]]);
      const stop = `It will renew by itself unless you tell us by ${words(15)}.`;
      await paper("insurer_letter", HOME, null, null, [`Date: ${words(-18)}`, "Dear Maren Dahl", `Your home plan ends on ${words(22)}.`, PRICE, stop]);
      const missed = `The insurer’s letter of ${dayText(dayOf(day(-22))!)} about Skerry Critical Cover says a premium could not be collected. It will try again on ${dayText(dayOf(day(10))!)}. It asks you to keep enough money in your account.`;
      await test("Home says the day it is tried again, and the last day to stop the renewal", async () => {
        const r = await homeOf(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${maren}`)); assert.equal(r.status, 200); const h = await r.json() as { payAsks: string[]; letterAsks: { sentence: string }[] };
        assert.deepEqual(h.payAsks, [missed]); assert.deepEqual(h.letterAsks.map((a) => a.sentence), [stop]);
      });
      await test("Premiums says both, and the total stays", async () => {
        const r = await premiumsOf(new NextRequest("http://localhost/api/premiums/summary")); assert.equal(r.status, 200); const all = JSON.stringify(await r.json());
        assert.ok(all.includes(missed)); assert.ok(all.includes(`says: “${PRICE}”`)); assert.ok(all.includes('"annual":312'));
      });
      await test("the day the cover stops is on Home and Premiums, until a later letter says the money came (TE2 round 214)", async () => {
        const HOSPITAL: [string, string, string, string] = ["Skerry Hospital Plan", "Skerry Life", "SK-88301", "Medical"];
        await paper("personal_schedule", HOSPITAL, "2021-03-01", "2051-02-28", ["Insured person: Maren Dahl"]);
        await paper("insurer_letter", HOSPITAL, null, null, [`Date: ${words(-6)}`, "Dear Maren Dahl", "We could not collect your December premium of S$162.00.", `We will try again on ${words(10)}.`, `If that payment also fails, your cover will stop on ${words(36)}.`]);
        const home = async () => await (await homeOf(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${maren}`))).json() as { payAsks: string[]; lapseWarnings: { productName: string; lapsesOn: string }[] };
        const h = await home(), again = `The insurer’s letter of ${dayText(dayOf(day(-6))!)} about Skerry Hospital Plan says a premium could not be collected. It will try again on ${dayText(dayOf(day(10))!)}.`;
        assert.ok(h.payAsks.includes(again), JSON.stringify(h.payAsks)); assert.deepEqual(h.lapseWarnings.map((w) => [w.productName, w.lapsesOn]), [["Skerry Hospital Plan", words(36)]]);
        const all = JSON.stringify(await (await premiumsOf(new NextRequest("http://localhost/api/premiums/summary"))).json());
        assert.ok(all.includes(again) && all.includes(`Skerry Hospital Plan lapses on ${dayText(dayOf(day(36))!)} unless the unpaid premium is paid`), all.slice(0, 3000));
        await paper("insurer_letter", HOSPITAL, null, null, [`Date: ${words(-1)}`, "Dear Maren Dahl", "We have now collected your December premium.", "Thank you."]);
        const later = await home(); assert.deepEqual(later.lapseWarnings, []); assert.ok(!later.payAsks.includes(again), JSON.stringify(later.payAsks));
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  }
  console.log(`missed premium: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(f);
  process.exit(failures.length ? 1 : 0);
}
void main();
