/** A couple renting out a flat (TE2 round 213): an extra premium asked for after a change, a renewal letter whose day to pay stands in a
 * sentence of its own, and rent money an accepted claim will pay. The rules first, then Home's and Life stages' answers on local
 * PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:landlord-household-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { paidNowOf } from "@/lib/policies/being-paid";
import { payAskOf } from "@/lib/policies/pay-asks";
import { dayOf } from "@/lib/policies/policy-dates";
import { renewalAsk } from "@/lib/policies/renewal-pay-by";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const FLAT: [string, string, string, string] = ["Merlin Landlord Plan", "Merlin General", "ML-3340-6", "Home"], BIKE: [string, string, string, string] = ["Swift Motorcycle", "Swift Motor", "SM-8812-5", "Motor"];

async function main() {
  const today = dayOf("2026-12-26")!, page = (...l: string[]) => [{ page: 1, text: ["Merlin General", "Policy Number: ML-3340-6", "Date: 19/12/2026", "Dear Nils Aker,", ...l].join("\n") }];
  const UP = "Your premium goes up by S$48.00 for the rest of the year.";
  await test("an extra premium asked for by a day", () => {
    for (const s of ["Please pay the extra S$48.00 by 4 January 2027.", "Please pay the extra premium of S$48.00 by 4 January 2027.", "Please pay an additional S$48.00 by 4 January 2027.", "An additional premium of S$48.00 is due by 4 January 2027.", "The extra premium must be paid by 4 January 2027."]) assert.equal(payAskOf(page(UP, s), today)?.day, dayOf("2027-01-04"), s);
    // The sentence that says what changed stands before it (TE2 on this fix).
    for (const s of ["As you asked, we have added Priya Aker as a named rider from 5 January 2027.", "We have added Priya Aker as a named driver from 5 January 2027.", "At your request, we have added the dental rider to your plan from 5 January 2027."]) assert.equal(payAskOf(page(s, "Your premium goes up by S$48.00 for the rest of the year.", "Please pay the extra S$48.00 by 4 January 2027."), today)?.day, dayOf("2027-01-04"), s);
    for (const s of ["We have added an optional rider for you to consider.", "We have added a rider that you can choose if you want it."]) assert.equal(payAskOf(page(s, "Please pay the extra S$48.00 by 4 January 2027."), today), null, s);
    for (const l of [["We have added your ring to your home plan.", "Please pay the extra S$48.00 by 4 January 2027."], ["We have changed your address.", "An additional premium of S$48.00 is due on 4 January 2027."]]) assert.equal(payAskOf(page(...l), today)?.day, dayOf("2027-01-04"), l.join(" / "));
    for (const offer of ["You can add flood cover for S$48.00.", "You asked about adding jewellery cover.", "Would you like to add your ring?", "We can cover your ring too.", "You can upgrade to the Gold plan.", ""]) assert.equal(payAskOf(page(offer, "Please pay the extra S$48.00 by 4 January 2027."), today), null, offer);
    for (const l of [["You can add a rider.", "Please pay the extra S$48.00 by 4 January 2027."], [UP, "We will deduct the extra S$48.00 by 4 January 2027."], [UP, "Please pay the extra S$48.00 by 4 January 2027 if you want this cover."], [UP, "We will pay you the extra S$48.00 by 4 January 2027."], ["Please pay the extra room charge by 4 January 2027."], [UP, "Please pay the extra S$48.00 by 4 December 2026."]]) assert.equal(payAskOf(page(...l), today), null, l.join(" / "));
  });
  const DUE = "Your plan is due for renewal on 10 February 2027.", NEXT = "The premium for the next year is S$338.00.", PAY = "Please pay by 9 February 2027.", own = { plan: FLAT[0], insurer: FLAT[1] };
  const ask = (...l: string[]) => renewalAsk(page(...l), true, own)?.day ?? null;
  await test("a renewal letter's day to pay, in a sentence of its own", () => {
    for (const l of [[DUE, NEXT, PAY], ["Your landlord plan renews on 10 February 2027.", "Your no-claim discount stays at 10%.", "Please pay S$338.00 by 9 February 2027."], ["This plan is up for renewal.", "You need to make payment by 9 February 2027."]]) assert.equal(ask(...l), dayOf("2027-02-09"), l.join(" / "));
    assert.equal(ask(DUE, "Your renewal premium is S$338.00, including 9% GST.", "You can pay by card or bank transfer.", PAY), dayOf("2027-02-09"));
    for (const other of ["Your valuation costs S$80.00.", "You owe us S$80.00 for last month.", "We sent you an invoice for the lock.", "Your balance is S$80.00.", "Your first instalment was returned by the bank.", "Your bank could not pay your December premium.", "Your premium will be taken from your card on 9 February 2027.", "Your travel plan has a new premium.", "You do not need to do anything.", "You have paid for the year."]) assert.equal(ask(DUE, other, PAY), null, other);
    assert.equal(ask(DUE, "Please pay by 12 February 2028."), null);
    for (const l of [[NEXT, PAY], [PAY, "Thank you."], [DUE, "We will take it by GIRO.", PAY], [DUE, "Your repair excess is S$200.00.", PAY], [DUE, "Your last premium is overdue.", PAY], ["Your motorcycle policy is due for renewal on 10 February 2027.", PAY], [DUE, PAY, "Please pay by 20 February 2027."], [DUE, "Please pay your agent by 9 February 2027."], [DUE, "The premium has been paid.", PAY]]) assert.equal(ask(...l), null, l.join(" / "));
  });
  const YES = "We have accepted your claim for lost rent.", RENT = "We will pay you S$2,400.00 a month from 1 January 2027 until 31 March 2027.";
  await test("money an accepted claim will pay between two printed days", () => {
    assert.deepEqual(paidNowOf(page(YES, RENT), today), { sentence: RENT, until: dayOf("2027-03-31"), who: null });
    for (const yes of ["Your claim has been approved.", "Your claim for lost rent was accepted on 12 December 2026."]) assert.ok(paidNowOf(page(yes, RENT), today), yes);
    for (const l of [["Your claim must be accepted before we pay.", RENT], ["We tell you when a claim is approved.", RENT], ["A claim is accepted within 14 days.", RENT], ["Has your claim been approved?", RENT], ["Your claim is accepted only after our check.", RENT], [YES, RENT, "We need your tenancy agreement first."], [YES, RENT, "We will start once we have your bank details."], [YES, RENT, "The payment is on hold."]]) assert.equal(paidNowOf(page(...l), today), null, l.join(" / "));
    for (const l of [[RENT], ["We will pay you S$2,400.00 a month if you cannot work."], [YES, "We will pay you S$2,400.00 a month."], [YES, "We will pay you S$2,400.00 a month from 1 January 2027."], [YES, "We will pay you S$2,400.00 a month from 1 January 2025 until 31 March 2025."], [YES, "We will pay you up to S$2,400.00 a month from 1 January 2027 until 31 March 2027."], ["If we have accepted your claim, we pay.", RENT],
      ["We have not accepted your claim for lost rent.", RENT], [YES, RENT, "From 1 February 2027 we will pay S$2,000.00 a month."], [YES, RENT, "This letter was sent in error."]]) assert.equal(paidNowOf(page(...l), today), null, l.join(" / "));
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET: datesOf } = await import("@/app/api/policies/dates/route"), { GET: lifeOf } = await import("@/app/api/policies/life-stages/route"), { GET: homeOf } = await import("@/app/api/dashboard/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (n: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(n)}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household landlords')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const nils = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Nils Aker','self') RETURNING id", [id])).rows[0].id;
      const paper = async (role: string, plan: typeof FLAT, from: string | null, to: string | null, text: string[]) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,$4,$5,$6,'a.pdf',gen_random_uuid()::text,'ready',$7,$8,$9,true,95,'scan_clean') RETURNING id`, [id, nils, ...plan, role, from, to])).rows[0].id;
        await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload')", [id, p, nils]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, [plan[1], plan[0], `Policy Number: ${plan[2]}`, ...text].join("\n")]);
      };
      await paper("personal_schedule", FLAT, day(-320), day(45), ["Insured person: Nils Aker"]);
      await paper("insurer_letter", FLAT, null, null, [`Date: ${words(-5)}`, "Your renewal", "Dear Nils Aker,", `Your plan is due for renewal on ${words(46)}.`, NEXT, `Please pay by ${words(45)}.`]);
      await paper("insurer_letter", FLAT, null, null, [`Date: ${words(-4)}`, "Dear Nils Aker,", YES, `We will pay you S$2,400.00 a month from ${words(6)} until ${words(95)}.`]);
      await paper("personal_schedule", BIKE, day(-100), day(265), ["Insured person: Nils Aker"]);
      await paper("insurer_letter", BIKE, null, null, [`Date: ${words(-7)}`, "Dear Nils Aker,", `As you asked, we have added Priya Aker as a named rider from ${words(10)}.`, UP, `Please pay the extra S$48.00 by ${words(9)}.`]);
      const read = async <T,>(get: (r: NextRequest) => Promise<Response>, path: string) => { const r = await get(new NextRequest(`http://localhost/api/${path}=${nils}`)); assert.equal(r.status, 200); return await r.json() as T; };
      await test("Policy dates give the renewal's day to pay", async () => {
        const flat = (await read<{ policies: { name: string; renewalPayBy?: { payByText: string } }[] }>(datesOf, "policies/dates?member")).policies.find((p) => p.name === FLAT[0]);
        assert.ok(flat?.renewalPayBy?.payByText, JSON.stringify(flat));
      });
      await test("Home asks for the extra premium by its day, without an amount", async () => {
        const home = JSON.stringify(await read<unknown>(homeOf, "dashboard?familyMemberId"));
        assert.match(home, /about Swift Motorcycle asks for a payment by /); assert.ok(!home.includes("48.00"));
      });
      await test("Life stages quotes the rent money", async () => {
        const paid = (await read<{ paidNow?: { sentence: string }[] }>(lifeOf, "policies/life-stages?member")).paidNow ?? [];
        assert.deepEqual(paid.map((p) => p.sentence), [`We will pay you S$2,400.00 a month from ${words(6)} until ${words(95)}.`]);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined); }
  } else console.log("landlord household: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  console.log(`landlord household: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
