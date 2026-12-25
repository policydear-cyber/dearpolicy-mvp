/** A letter that gives a policy's new premium from a printed day is quoted on that policy's row on Premiums, and changes no
 * total (TE2 round 164 #1). Made-up letters; the route part uses a disposable PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:premium-letter-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { premiumLetterOf, premiumPauseOf, premiumWaiverOf } from "@/lib/policies/premium-letter";
import { dayOf } from "@/lib/policies/policy-dates";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const HEAD = "Example Life Co\nHeron Income Guard\nPolicy Number: HL-IG-5207\nDate: 16/12/2026\nDear Noor Aziz,\n";
const SAID = "From 01/02/2027 your premium will be S$98.00 per month.";
const of = (body: string) => premiumLetterOf([{ page: 1, text: HEAD + body }]);
async function main() {
  for (const [body, amount] of [[SAID + "\nYour cover stays the same.", 98], ["Your premium will increase from S$84.00 to S$98.00 per month from 1 February 2027.", 98], ["With effect from 1 Feb 2027, your monthly premium will be revised to S$98.00.", 98],
    ["Your annual premium for this policy will change from 01/02/2027 to US$1,250.50 (including GST).", 1250.5], ["Your new premium of £42.10 a month takes effect on 1 February 2027.", 42.1], ["Your new premium is RM 180.00 monthly, starting from 01/02/2027.", 180], ["From 01/02/2027 your premium will be\nS$98.00 per month.", 98],
    [SAID + "\nYou can reduce your premium by changing your deductible.\nYour cover applies only in Singapore.", 98],
    [SAID + "\nIf you have any questions about your premium, call us.\nIf you pay by GIRO, the new premium will be deducted automatically.\nShould you need help with your premium payments, contact your adviser.", 98], ["From 01/02/2027 your premium will be S$98.00 per month, up from S$84.00.", 98], ["Your premium of S$84.00 per month will increase to S$98.00 per month from 01/02/2027.", 98], ["Your new premium from 01/02/2027 is S$90.00 per month instead.", 90],
    ["New premium from 01/02/2027: S$98.00 per month", 98], ["From 01/02/2027 the premium payable for your policy will be revised to S$98.00 monthly.", 98], ["Your premium goes up to S$98.00 a month on 01/02/2027.", 98], ["The new premium is S$98.00, payable from 01/02/2027.", 98]] as const)
    await test(body, () => assert.equal(of(body)?.amount, amount));
  for (const body of ["If you accept this offer, from 01/02/2027 your premium will be S$98.00 per month.", "From 01/02/2027 your rider premium will be S$12.00 per month.", "Your premium of S$98.00 is due on 01/02/2027.", "Your premium of S$98.00 was received on 01/02/2027.",
    SAID + "\nFrom 01/02/2028 your premium will be S$120.00 per month.", SAID + "\nIf you upgrade, your premium will be S$150.00 per month.", "Your premium will not increase in 2027.\n" + SAID, "Premiums will be reviewed from 01/02/2027.", "From 01/02/2027 your premium will increase by S$98.00 per month.", SAID + "\nThe new premium applies only when you renew the policy.", SAID + "\nThis applies only to policyholders aged 65 and above.", SAID + "\nYou may keep your current premium by reducing your cover.", SAID + "\nIf you pay by credit card, your premium will be S$102.00 per month.", SAID + "\nThe change is subject to your acceptance.", SAID + "\nPlease reply by 10/01/2027 to accept the new premium.", SAID + "\nThis is a draft.", SAID + "\nWe have decided not to go ahead with this increase.", "Your son's premium will be S$98.00 per month from 01/02/2027."])
    await test("says nothing: " + body, () => assert.equal(of(body), null));
  const WAIVED = "We have waived your premiums from 01/09/2026 after your claim.";
  for (const body of [WAIVED + " You do not need to pay any more premiums while the waiver lasts.", WAIVED + "\nIf you recover, premiums of S$96.00 a month start again.", "Your premiums have been waived from 1 September 2026.", "All your future premiums are waived with effect from 01/09/2026 following your critical illness claim."])
    await test("waived: " + body, () => assert.ok(premiumWaiverOf([{ page: 1, text: HEAD + body }])));
  const APPROVED = "We have approved your claim and will pay you S$3,000.00 each month from 01/12/2026.", FREE = "You do not need to pay premiums while we are paying you.";
  for (const body of [`${APPROVED}\nPlease send us a doctor's report by 28/02/2027 to keep the payments going.\n${FREE}`, `We are paying you S$4,000.00 each month.\n${FREE}`, `We are paying you a monthly benefit of S$4,000 per month from 01/12/2026.\n${FREE}`, "Your disability claim has been approved.\nNo premiums are payable for this policy while your claim is being paid.", `${APPROVED} You don\u2019t have to pay your premiums for this policy as long as we pay you this benefit.`])
    await test("no premium while a claim is paid: " + body, () => { const w = premiumWaiverOf([{ page: 1, text: HEAD + body }]); assert.ok(w); assert.ok(w.sentence.includes("premiums")); });
  await test("the line is over with the payments", () => { const until = (s: string) => premiumWaiverOf([{ page: 1, text: `${HEAD}${s}\n${FREE}` }])?.until; assert.equal(until("We are paying you S$4,000.00 each month until 01/11/2026."), dayOf("01/11/2026")); assert.equal(until("We are paying you S$4,000.00 each month from 01/09/2026 to 1 November 2026."), dayOf("01/11/2026")); assert.equal(until("We are paying you S$4,000.00 each month."), Infinity); });
  for (const body of [FREE, `We are paying you S$4,000.00 each month while we look at your claim.\n${FREE}`, `You are paying us S$40.00 each month.\n${FREE}`, `We have received your claim.\n${FREE}`, `Your claim has not been approved.\n${FREE}`, `${APPROVED}\nYou still need to pay premiums while we are paying you.`, `${APPROVED}\nThis letter was sent in error.\n${FREE}`, `If we approve your claim, you do not need to pay premiums while we are paying you.`])
    await test("premium still due: " + body, () => assert.equal(premiumWaiverOf([{ page: 1, text: HEAD + body }]), null));
  for (const body of ["If you are disabled, we will waive your premiums from 01/09/2026.", "Your premiums have not been waived from 01/09/2026.", "We have waived the late fee from 01/09/2026.", "Your rider premiums are waived from 01/09/2026.", "Your premiums will be waived from 01/09/2026 if your claim is approved.", WAIVED + "\nOur letter was sent in error.", "Your premiums have been waived."])
    await test("no waiver: " + body, () => assert.equal(premiumWaiverOf([{ page: 1, text: HEAD + body }]), null));
  const terms = (body: string, of = premiumPauseOf) => of([{ page: 1, text: `${HEAD}Policy number: KW-1\n${body}\nYours sincerely\nClaims Department` }])?.sentence;
  const PAUSE1 = "Your premiums are paused from 01/11/2026 to 30/04/2027.";
  for (const more of ["You will not be covered during this time.", "Your cover is also suspended during this time.", "You must repay the missed premiums by 31/05/2027.", "The pause will end early if you claim.", "Note: you will have no cover until then.", "This applies to the hospital rider only.", "We will collect S$20.00 a month instead.", "Your plan stops until then.", "This covers the critical illness rider only.", "This stops when you return to work.", "You must tell us when you return to work."])
    await test("quoted with the pause: " + more, () => { assert.equal(terms(`${PAUSE1}\n${more}`), `${PAUSE1} ${more}`); assert.equal(terms(`${WAIVED} ${more}`, premiumWaiverOf), `${WAIVED} ${more}`); });
  await test("a pause sent in error is not quoted", () => assert.equal(terms(`${PAUSE1}\nThis letter was sent in error.`), undefined));
  await test("a courtesy and the sign-off are not quoted; a longer letter is not quoted at all", () => { assert.equal(terms(`${PAUSE1}\nThank you for being with us.`), PAUSE1); assert.equal(terms([PAUSE1, ..."abcde"].join("\nWe say more here ") + "."), undefined); });
  const PAUSE = "As you asked, your premiums are paused from 01/11/2026 to 30/04/2027.";
  for (const body of [PAUSE + "\nYour cover continues during this time.\nYour next premium of S$52.00 is due on 01/05/2027.", "Your premium holiday runs from 1 November 2026 until 30 April 2027.", "We have approved your premium holiday from 01/11/2026 to 30/04/2027."])
    await test(body, () => { assert.ok(premiumPauseOf([{ page: 1, text: HEAD + body }])); assert.equal(of(body), null); });
  for (const body of ["You may ask for your premiums to be paused from 01/11/2026 to 30/04/2027.", "If you agree, your premiums will be paused from 01/11/2026 to 30/04/2027.", "Your rider premiums are paused from 01/11/2026 to 30/04/2027.", "Your cover is paused from 01/11/2026 to 30/04/2027.", "Your premiums are paused from 01/11/2026.", "Your premiums are not paused from 01/11/2026 to 30/04/2027."])
    await test("no pause: " + body, () => assert.equal(premiumPauseOf([{ page: 1, text: HEAD + body }]), null));
  await test("a rider's letter or a quotation says nothing", () => { for (const title of ["Hospital Cash Rider", "Quotation"]) assert.equal(premiumLetterOf([{ page: 1, text: `Example Life Co\n${title}\nDate: 16/12/2026\n${SAID}` }]), null); });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("premium letter: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const { query } = await import("@/lib/db/client");
    const { GET } = await import("@/app/api/premiums/summary/route");
    type Row = { product_name: string; amount: number; premiumLetter?: string };
    const NUMBER = "HL-IG-5207";
    const page = async (letters: { text: string; role?: string; insurer?: string; number?: string | null; to?: 0 | 1 }[], more: { number?: string; amount?: number; who?: 0 | 1; product?: string; start?: string }[] = []) => {
      const id = randomUUID(), user = randomUUID();
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household premium letter')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      try {
        const people: string[] = [];
        for (const [name, rel] of [["Noor Aziz", "self"], ["Omar Aziz", "spouse"]]) people.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id);
        const doc = async (role: string, product: string, number: string | null, who: string, text: string, insurer = "Example Life Co", start: string | null = null) => {
          const pid = randomUUID();
          await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,effective_date,file_hash)
            VALUES($1,$2,$3,$4,$5,$6,$7,$7,'ready','scan_clean',true,$8,$9,$10)`, [pid, id, who, product, insurer, number, `${pid}.pdf`, role, start, "sha256:" + pid]);
          await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
          await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, who, id]);
          return pid;
        };
        for (const p of [{ who: 0 as const }, ...more] as { number?: string; amount?: number; who?: 0 | 1; product?: string; start?: string }[]) {
          const who = people[p.who ?? 0], product = p.product ?? "Heron Income Guard", number = p.number ?? NUMBER, amount = p.amount ?? 84;
          const pid = await doc("personal_schedule", product, number, who, `Policy Schedule\n${product}\nPolicy Number: ${number}\nPremium: S$${amount}.00 per month`, undefined, p.start ?? "2022-02-01");
          await query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency) VALUES($1,$2,$3,'Example Life Co',$4,$5,$6,'SGD','monthly')`, [id, pid, who, product, number, amount]);
        }
        for (const l of letters) await doc(l.role ?? "insurer_letter", "Heron Income Guard", l.number === undefined ? NUMBER : l.number, people[l.to ?? 0], l.text, l.insurer);
        const out = await (await GET(new NextRequest("http://localhost/api/premiums/summary"))).json() as { people: { display_name: string; premiums: { monthly: number; items: Row[] } }[] };
        return out.people.map((p) => p.premiums);
      } finally { await query("DELETE FROM household_members WHERE household_id=$1", [id]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined); }
    };
    const LINE = `The insurer’s letter of 16 Dec 2026 says: “${SAID}”`, letter = { text: HEAD + SAID };
    await test("the letter's words are on the policy's row and the total stays", async () => { const [noor] = await page([letter]); assert.equal(noor.items.length, 1, JSON.stringify(noor)); assert.equal(noor.items[0].premiumLetter, LINE); assert.equal(noor.monthly, 84); });
    await test("a renewal notice's new premium is quoted as the notice's, and one that states none is silent (TE2 round 178 #1)", async () => {
      const words = "Your renewal premium is S$98.00 per month from 01/02/2027.", notice = { text: HEAD + words, role: "renewal_statement" };
      const [noor] = await page([notice]);
      assert.equal(noor.items[0].premiumLetter, `The insurer\u2019s renewal notice of 16 Dec 2026 says: \u201c${words}\u201d`); assert.equal(noor.monthly, 84);
      assert.equal((await page([{ ...notice, text: HEAD + "Your policy is due for renewal. Please pay your premium by 14/01/2027." }]))[0].items[0].premiumLetter, undefined);
      assert.equal((await page([{ ...notice, number: "ZZ-99-1234" }]))[0].items[0].premiumLetter, undefined);
    });
    await test("a letter with no policy number goes by the product's name", async () => { const [noor] = await page([{ ...letter, number: null }]); assert.equal(noor.items[0].premiumLetter, LINE); });
    await test("another insurer's or another number's letter says nothing", async () => { for (const l of [{ ...letter, insurer: "Other Assurance" }, { ...letter, number: "ZZ-99-1234" }]) assert.equal((await page([l]))[0].items[0].premiumLetter, undefined); });
    await test("a later letter stands, also one that takes the change back", async () => {
      const later = (body: string) => ({ text: (HEAD + body).replace("16/12/2026", "20/12/2026") });
      assert.match((await page([later("From 01/02/2027 your premium will be S$96.00 per month."), letter]))[0].items[0].premiumLetter ?? "", /20 Dec 2026 says: “From 01\/02\/2027 your premium will be S\$96\.00/);
      for (const body of ["Your premium will not change. Please ignore our last letter.", "We will not increase your premium.", "The increase we wrote about is withdrawn.", "We have decided not to go ahead with the premium increase.", "The increase in our last letter has been cancelled.", "Your policy has been cancelled."])
        assert.equal((await page([later(body), letter]))[0]?.items[0]?.premiumLetter, undefined, body);
      assert.equal((await page([{ text: HEAD.replace("Date: 16/12/2026\n", "") + "The increase we wrote about is withdrawn." }, letter]))[0].items[0].premiumLetter, undefined, "undated");
      for (const body of ["Your premium for January has been received. Thank you.", "Thank you for your payment."]) assert.equal((await page([later(body), letter]))[0].items[0].premiumLetter, LINE, body);
      assert.match((await page([later("Your new premium from 01/02/2027 is S$90.00 per month instead."), letter]))[0].items[0].premiumLetter ?? "", /S\$90\.00/);
    });
    await test("a row that already has the new figure is not told it again", async () => { const [noor] = await page([letter], [{ amount: 98, product: "Heron Other", number: "HL-OT-7000" }]); assert.deepEqual(noor.items.map((i) => !!i.premiumLetter), noor.items.map((i) => i.amount === 84)); });
    const dated = (body: string, on: string) => ({ text: HEAD.replace("16/12/2026", on) + body }), said = async (l: { text: string }[]) => { const [noor] = await page(l); assert.equal(noor.monthly, 84); return noor.items[0].premiumLetter; };
    await test("a waiver is quoted until a later letter speaks of the premium", async () => {
      assert.equal(await said([dated(WAIVED, "15/10/2026")]), `The insurer’s letter of 15 Oct 2026 says: “${WAIVED}”`);
      assert.equal(await said([dated(WAIVED, "15/10/2026"), dated("Your premiums will start again on 01/01/2027.", "20/12/2026")]), undefined);
      for (const later of ["The waiver has ended.", "Your claim has been declined, so the waiver no longer applies.", "We will collect S$75.00 a month again from 01/12/2026.", "Please start paying again from 01/12/2026."]) assert.equal(await said([dated(WAIVED, "15/10/2026"), dated(later, "20/12/2026")]), undefined, later);
      assert.ok(await said([dated(WAIVED, "15/10/2026"), dated("We have moved to a new office.", "20/12/2026")]));
    });
    await test("a pause in premiums is quoted until it ends, beside a new premium; a later letter ends it", async () => {
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10).split("-").reverse().join("/");
      const pause = (from: number, to: number) => `As you asked, your premiums are paused from ${day(from)} to ${day(to)}.`;
      assert.equal(await said([dated(pause(-30, 150), "15/10/2026")]), `The insurer’s letter of 15 Oct 2026 says: “${pause(-30, 150)}”`);
      assert.equal(await said([dated(pause(-90, -2), "15/09/2026")]), undefined);
      const both = await said([dated(pause(-30, 150), "15/10/2026"), letter]); assert.ok(both?.includes(pause(-30, 150)) && both.includes(LINE), both);
      assert.equal(await said([dated(pause(-30, 150), "15/10/2026"), dated("You have asked us to start your premiums again.", "20/12/2026")]), undefined);
      for (const later of ["Your payment holiday has ended early.", "Your premium for January has been received and your payments have started again."]) assert.equal(await said([dated(pause(-30, 150), "15/10/2026"), dated(later, "20/12/2026")]), undefined, later);
    });
    await test("a letter that prints another insured says nothing", async () => {
      assert.equal((await page([{ text: HEAD + "Insured person: Omar Aziz\n" + SAID }]))[0].items[0].premiumLetter, undefined);
      for (const row of ["Insured person: Omar Noor Aziz", "Name of insured person: Omar Aziz", "Insured person:\nOmar Aziz", "Life Assured's Name: Omar Aziz"]) assert.equal((await page([{ text: HEAD + row + "\n" + SAID }]))[0].items[0].premiumLetter, undefined, row);
      for (const row of ["Insured: S$100,000", "Insured person: Aziz Noor", "Insured person: Ms Noor Aziz Rahman", "Insured person:\nNoor Aziz S****567A"]) assert.equal((await page([{ text: HEAD + row + "\n" + SAID }]))[0].items[0].premiumLetter, LINE, row);
      assert.equal((await page([{ text: HEAD + "Insured person: Noor Aziz (S****567A)\n" + SAID }]))[0].items[0].premiumLetter, LINE);
    });
    await test("two people with a premium of that number: neither is told", async () => { for (const p of await page([letter], [{ who: 1 }])) for (const i of p.items) assert.equal(i.premiumLetter, undefined); });
    await test("a plan and another premium under one number: neither is told", async () => { for (const i of (await page([letter], [{ product: "Heron Cash Rider", amount: 12 }]))[0].items) assert.equal(i.premiumLetter, undefined); });
  }
  if (failures.length) { console.error(failures.join("\n")); console.error(`premium letter: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`premium letter: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
