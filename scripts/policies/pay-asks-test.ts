/** The day an insurer's letter asks for a payment or an instalment by, on Home and Premiums (TE2 round 180 #1).
 * Made-up households; the database part runs only against a disposable local PostgreSQL. No model call.
 *   npm run -s policies:pay-asks-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { payAskOf } from "@/lib/policies/pay-asks";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const HEAD = "Tern General\nPolicy Number: TG-LF-8003\nDate: 10/12/2026\nDear Harold Vale,\n", TODAY = dayOf("2026-12-25")!;
const ask = (body: string, today = TODAY) => { const a = payAskOf([{ page: 1, text: HEAD + body }], today); return a ? `${a.before ? "before" : "by"} ${dayText(a.day)}` : null; };
const PLAN = "You have agreed to pay S$285.00 in three parts of S$95.00. The first part is due on 05/01/2027. Your policy stays in force while you pay on time.";

async function main() {
  await test("a day a letter asks for a payment by", () => {
    for (const s of [PLAN, "You must pay S$95.00 by 05/01/2027 to keep your policy in force.", "Please pay the first part by 05/01/2027.", "Your first instalment of S$95.00 is due on 05/01/2027.", "To keep your policy in force, please pay your premium of RM1,240.50 by 5 January 2027.",
      "Your next payment must reach us by 05/01/2027.", "Please pay the overdue premium by Tuesday, 5 January 2027.", "You must pay in two parts. The first part is due on 05/01/2027. The second part is due on 05/02/2027."]) assert.equal(ask(s), "by 5 Jan 2027", s);
    assert.equal(ask("Please pay the first part before 05/01/2027."), "before 5 Jan 2027");
    assert.equal(ask("You must pay in two parts. The first part is due on 05/01/2027. The second part is due on 05/02/2027.", dayOf("2027-01-06")!), "by 5 Feb 2027", "the next one");
  });
  await test("the premium named a sentence before, or only what paying keeps (TE2 round 194)", () => {
    for (const s of ["We have not received your premium of S$45.00.\nPlease pay by 5 January 2027 to keep your policy in force.", "We have not received your premium of S$45.00. Please pay by 5 January 2027.", "Please pay by 05/01/2027 to keep your cover.", "Your premium is overdue. You must make payment by 05/01/2027."]) assert.equal(ask(s), "by 5 Jan 2027", s);
    for (const s of ["Please pay by 05/01/2027.", "Your premium is no longer overdue. Please pay by 05/01/2027.", "Your premium of S$45.00 is not outstanding. Please pay by 05/01/2027.", "Your visit is on 2 January 2027. Please pay by 05/01/2027.", "If your premium has not been received we will write to you. Please pay by 05/01/2027.", "We have not received your rider premium of S$45.00. Please pay by 05/01/2027.", "Please pay by 05/01/2027 to keep your place on the course."]) assert.equal(ask(s), null, s);
  });
  await test("no day where nothing is to be paid by them by then", () => {
    for (const s of ["You must pay in two parts. The first part is due on 05/12/2026.", "The next payment is due on 05/01/2027.", "Your plan has started. The first part is due on 05/01/2027.", "Please pay your excess by 05/01/2027.", "Please pay the rider premium by 05/01/2027.", "Your premium was due on 05/01/2027.", "If you pay S$95.00 by 05/01/2027 you get a gift.", "Please pay S$95.00 by 05/01/2027 to enjoy a discount.",
      `${PLAN}\nWe will deduct each part by GIRO.`, `${PLAN}\nWe have received your first payment.`, "Please pay S$95.00 by 05/01/2027. This top-up is optional.", "We must pay you S$95.00 by 05/01/2027.", `${PLAN}\nThis letter was sent in error.`, "Please pay S$95.00 by 05/01/2027 if you want to add the rider."]) assert.equal(ask(s), null, s);
    // Money coming to them, paid by someone or something else, nothing to do, treatment or more cover, or a day that moved (Critic).
    for (const s of ["Your annuity has started. The first payment is due on 05/01/2027.", "We will pay your survival benefit in three parts. The first part is due on 05/01/2027.", "We will refund your premium in two parts. The first part is due on 05/01/2027.", "You will receive your money in parts. The final payment is due on 05/01/2027.",
      "Your premium is paid from your MediSave. Your next payment is due on 05/01/2027.", "Your employer pays the premium. The next payment is due on 05/01/2027.", "Your standing order pays this. Your next payment is due on 05/01/2027.", "We will take it from your credit card. Your next payment is due on 05/01/2027.",
      "You do not have to do anything. Your next payment is due on 05/01/2027.", "There is nothing to pay now. Your next payment is due on 05/01/2027.", "Your co-payment for the visit is S$95.00. Please pay S$95.00 by 05/01/2027.", "You asked us to raise your cover. Please pay S$95.00 by 05/01/2027.",
      "You must pay S$95.00 by 05/01/2027. You now have until 05/02/2027.", "We have moved your payment date. You must pay S$95.00 by 05/01/2027. The new date is 05/02/2027."]) assert.equal(ask(s), null, s);
    for (const s of ["Please pay your outstanding premium of S$95.00 by 05/01/2027. If you do not pay, we will cancel your policy.", "Please pay S$95.00 by 05/01/2027. You cannot make a claim until we receive it.", "Please pay the outstanding amount of S$95.00 by 05/01/2027.", "Please pay S$95.00 by 05/01/2027. We will cancel your policy if you do not pay.", "Please pay S$95.00 by 05/01/2027. We cannot pay claims until you have paid.", "Please pay S$95.00 by 05/01/2027 or your policy will be cancelled.", "Please pay S$95.00 by 05/01/2027, otherwise we will cancel your policy.", "We must receive your payment of S$95.00 by 05/01/2027. Otherwise, your policy will be cancelled."]) assert.equal(ask(s), "by 5 Jan 2027", s);
    for (const s of ["Please pay S$95.00 by 05/01/2027. You asked us to cancel your policy.", "Please pay S$95.00 by 05/01/2027. If you do not pay, we will remove the optional rider.", "Please pay S$95.00 by 05/01/2027. If you cancel, nothing is due.", "Please pay S$95.00 by 05/01/2027. Otherwise you may cancel your policy at no cost.", "Please pay S$95.00 by 05/01/2027. We will cancel your policy.", "Your plan pays a yearly bonus while your premium is paid. The next payment is due on 05/01/2027."]) assert.equal(ask(s), null, s);
    for (const s of ["Your yearly premium can be paid in two parts. The first part is due on 05/01/2027.", "Please pay S$95.00 by 05/01/2027. You can pay by credit card or bank transfer.", "Please pay S$95.00 by 05/01/2027. Your policy covers you until 1 June 2030.", "Please pay S$95.00 by 05/01/2027. We will send you a receipt. If you do not pay, you will not have cover."]) assert.equal(ask(s), "by 5 Jan 2027", s);
    assert.equal(payAskOf([{ page: 1, text: "Policy wording\nPlease pay the first part by 05/01/2027." }], TODAY), null, "greets no one");
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query } = await import("@/lib/db/client");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household pay asks')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    try {
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const harold = await person("Harold Vale", "self"), wren = await person("Wren Vale", "child");
      const doc = async (role: string, text: string, who = harold, number = "TG-LF-8003", insurer = "Tern General") => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,document_role,file_hash)
          VALUES($1,$2,$3,$4,$5,$6,$7,$7,'ready','scan_clean',$8,$9)`, [pid, id, who, role === "personal_schedule" ? "Tern Life Direct" : "Payment letter", insurer, number, `${pid}.pdf`, role, "sha256:" + pid]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, who, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        return pid;
      };
      const { GET: home } = await import("@/app/api/dashboard/route"), { GET: premiums } = await import("@/app/api/premiums/summary/route");
      const onHome = async (who: string) => (await (await home(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${who}`))).json() as { payAsks?: string[] }).payAsks ?? [];
      const onPremiums = async (who: string) => (await (await premiums(new NextRequest("http://localhost/api/premiums/summary"))).json() as { people: { id: string; lapses?: string[] }[] }).people.find((p) => p.id === who)!.lapses ?? [];
      const day = (n: number) => dayText(dayOf(new Date().toISOString().slice(0, 10))! + n), text = (n: number, on = -5) => HEAD.replace("10/12/2026", day(on)) + `You have agreed to pay S$285.00 in three parts of S$95.00.\nThe first part is due on ${day(n)}.`;
      const schedule = await doc("personal_schedule", "Policy Schedule");
      const letter = await doc("insurer_letter", text(20)), line = `The insurer\u2019s letter of ${day(-5)} about Tern Life Direct asks for a payment by ${day(20)}.`;
      await test("Home and Premiums say it for its person, once, with no amount", async () => {
        await doc("insurer_letter", text(20));
        assert.deepEqual(await onHome(harold), [line]); assert.deepEqual(await onPremiums(harold), [line]);
        assert.deepEqual(await onHome(wren), []); assert.deepEqual(await onPremiums(wren), []);
      });
      await test("last year's payment leaves it; a payment since, or a later letter that it came, ends it", async () => {
        const pay = (n: number) => query("INSERT INTO premium_records(account_id,policy_id,source_document_id,family_member_id,amount,currency,frequency,policy_number,payment_date) VALUES($1,$2,$2,$3,95,'SGD','Annual','TG-LF-8003',$4)", [id, schedule, harold, new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)]);
        await pay(-360); assert.deepEqual(await onHome(harold), [line]);
        const other = await doc("insurer_letter", HEAD.replace("10/12/2026", day(-1)) + "We have received your payment.", harold, "TG-LF-8003", "Bayleaf Assurance");
        assert.deepEqual(await onHome(harold), [line], "another insurer's");
        await query("UPDATE policies SET insurer='Tern General' WHERE id=$1", [other]); assert.deepEqual(await onHome(harold), []);
        await query("UPDATE policies SET superseded_at=now() WHERE id=$1", [other]); assert.deepEqual(await onHome(harold), [line]);
        await pay(-1); assert.deepEqual(await onHome(harold), []); assert.deepEqual(await onPremiums(harold), []);
        await query("DELETE FROM premium_records WHERE account_id=$1", [id]);
      });
      await test("a later letter that cancels the policy or moves the day ends it, though it speaks of no payment (Critic)", async () => {
        for (const said of ["Your policy has been cancelled.", `You now have until ${day(50)}.`, "Our last letter was sent to you by mistake."]) {
          const later = await doc("insurer_letter", HEAD.replace("10/12/2026", day(-1)) + said);
          assert.deepEqual(await onHome(harold), [], said);
          await query("UPDATE policies SET superseded_at=now() WHERE id=$1", [later]);
        }
        assert.deepEqual(await onHome(harold), [line]);
      });
      await test("the newest letter's day is the one said; one the lapse warning says is left to it", async () => {
        await doc("insurer_letter", text(40, -2)); assert.deepEqual(await onHome(harold), [`The insurer\u2019s letter of ${day(-2)} about Tern Life Direct asks for a payment by ${day(40)}.`]);
        await query("UPDATE policies SET superseded_at=now() WHERE account_id=$1 AND document_role='insurer_letter'", [id]);
        await doc("insurer_letter", HEAD.replace("10/12/2026", day(-1)) + `We have not received your premium of S$95.00.\nPlease pay S$95.00 by ${day(10)} or your policy will lapse.`);
        assert.deepEqual(await onHome(harold), []); assert.deepEqual(await onPremiums(harold), [`Tern Life Direct lapses on ${day(10)} unless the unpaid premium is paid, as printed in the insurer's notice.`]);
      });
      void letter;
    } finally { await query("DELETE FROM household_members WHERE household_id=$1", [id]); await query("DELETE FROM accounts WHERE id=$1", [id]); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`pay asks: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
