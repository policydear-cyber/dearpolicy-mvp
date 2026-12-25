/** TE2 round 130 #1: an insurer's reminder that a premium is unpaid and the policy lapses on 31/12/2026 was filed as a
 * notice and showed nowhere. lapseWarningOf reads the unpaid premium and the one lapse date; the dashboard returns it as
 * lapseWarnings while the date has not passed and no payment settles it. Pure checks, then the real GET /api/dashboard
 * on a disposable PostgreSQL; made-up households, no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:lapse-warning-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { isNoticeHeading, lapseWarningOf, lapseWarningTitle, premiumCameIn } from "@/lib/policies/lapse-warning";
import { dayOf } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const one = (text: string) => lapseWarningOf([{ page: 1, text }]);
const NOTICE = "Premium Reminder\nPolicy Number: HL-DI-55210\nDear Mr Rao,\nYour premium of S$1,560.00 due on 01/11/2026 has not been received. Your policy stays in force during the grace period.\nIf we do not receive the premium by 31/12/2026, the policy will lapse.\nYours sincerely,";

async function pure() {
  await test("W1 unpaid premium and one lapse date: the date, as printed", () => assert.equal(one(NOTICE)?.lapsesOn, "31/12/2026"));
  await test("W2 other wordings", () => {
    assert.equal(one("Outstanding premium notice\nThe premium for your plan remains unpaid.\nThe grace period ends on 15 January 2027.")?.lapsesOn, "15 January 2027");
    assert.equal(one("We have not received your premium.\nYour policy lapses on 2027-02-01 unless payment is made.")?.lapsesOn, "2027-02-01");
    assert.equal(one("Your contribution has not been paid. Please pay before your policy lapses on 5 Mar 2027.")?.lapsesOn, "5 Mar 2027");
    assert.equal(one("Your premium due on 01/11/2026 is overdue. The policy will lapse on 31/12/2026 if it stays unpaid.")?.lapsesOn, "31/12/2026");
  });
  const LATE = "We did not receive your premium of RM145.00 due on 01/12/2026.";
  for (const [text, on] of [[`${LATE}\nPlease pay by 31/12/2026 to keep your cover.\nIf we do not receive it, your policy will end on 31/12/2026.`, "31/12/2026"], [`${LATE}\nPlease pay S$145.00 by 31/12/2026 or your policy will lapse.`, "31/12/2026"], ["Your premium is overdue.\nYour policy will end on 31/12/2026 if you do not pay.", "31/12/2026"],
    [`${LATE}\nUnless you pay, your cover will stop on 5 January 2027.`, "5 January 2027"], ["We haven't received your monthly premium.\nIf it is not received by 20/12/2026, your policy will be cancelled on 31/12/2026.", "31/12/2026"],
    ["Your premium of S$210.00 due on 01/12/2026 has not arrived.\nThis policy covers you, Milo Brandt and Nina Brandt.\nPlease pay by 04/12/2026.\nIf we do not receive it, your policy will end on 31/12/2026.", "31/12/2026"], [`${LATE}\nThis policy covers you and Nina Brandt.\nPlease pay online.\nIf we do not receive it, your policy will end on 31/12/2026.`, "31/12/2026"],
    ["Your premium of S$155.00 due on 01/12/2026 has not arrived.\nPlease pay by 31/12/2026 or your policy will lapse.", "31/12/2026"], [`${LATE}\nYour payment has not arrived.\nPlease pay soon to keep your cover.\nIf we do not receive it, your policy will end on 31/12/2026.`, "31/12/2026"],
    [`${LATE}\nIf we do not receive it by 31/12/2026, your policy will end on that day.`, "31/12/2026"], [`${LATE}\nIf payment is not made by 31/12/2026, your policy will end.`, "31/12/2026"], ...["Your payment has not arrived.", "Your payment has not yet reached us.", "Your payment did not come in.", "Your payment hasn't arrived.", "No payment has arrived.", "Your payment has not actually reached us.", "Do not ignore this letter.", "Please do not disregard this letter.", "You must not ignore this notice.", "Don't ignore our reminders.", "Please ignore our earlier letter that said you had paid.", "The receipt was sent to you in error."].map((l) => [`${LATE}\n${l}\nIf we do not receive it, your policy will end on 31/12/2026.`, "31/12/2026"] as const), [`${LATE}\nIf the premium is still unpaid on 31/12/2026, your policy will end.`, "31/12/2026"], [`${LATE}\nPlease pay by 31/12/2026. Otherwise, your policy will lapse.`, "31/12/2026"], [`${LATE}\nIf you have already paid, please ignore this letter.\nIf we do not receive it, your policy will end on 31/12/2026.`, "31/12/2026"]] as const)
    await test(`W3 (TE2 round 168) ${text.split("\n").pop()}`, () => assert.equal(one(text)?.lapsesOn, on));
  for (const [name, text] of [
    ["a policy's ordinary end", "Your policy will end on 31/12/2026."],
    ["an ordinary end after an unpaid premium", `${LATE}\nYour policy will end on 31/12/2026.`],
    ["an end with no unpaid premium", "If you do not pay a premium in time, your policy will end on 31/12/2026."],
    ["another paper not received", `${LATE}\nIf we do not receive your medical form, your policy will end on 31/12/2026.`],
    ["one part of the cover", `${LATE}\nIf you do not pay, your dental cover will end on 31/12/2026.`],
    ["paying is not the reason", `${LATE}\nIf you pay by 20/12/2026, your policy will end on 31/12/2027.`],
    ["received, it runs on", `${LATE}\nIf we receive it by 20/12/2026, your policy will end on 31/12/2027 as planned.`],
    ["already paid", `${LATE}\nIf you have paid, your policy will end on 31/12/2026 as shown in your schedule.`],
    ["a claim", `${LATE}\nYour policy will end on 31/12/2026 if you made a claim.`],
    ["part of the cover", `${LATE}\nIf you do not pay, your cover will end on 31/12/2026 for critical illness only.`],
    ["another person", `${LATE}\nIf you do not pay, your policy will end on 31/12/2026 for your spouse.`],
    ["it came in: We received it on 05/12/2026.", `${LATE}\nWe received it on 05/12/2026.\nIf you do not pay, your policy will end on 31/12/2026.`],
    ["it came in: You have now paid.", `${LATE}\nYou have now paid.\nIf you do not pay, your policy will end on 31/12/2026.`],
    ["it came in: Your payment has now reached us.", `${LATE}\nYour payment has now reached us.\nIf you do not pay, your policy will end on 31/12/2026.`],
    ["it came in: We have since taken it from your card.", `${LATE}\nWe have since taken it from your card.\nIf you do not pay, your policy will end on 31/12/2026.`],
    ["it came in: Your payment on 20/12/2026 cleared this.", `${LATE}\nYour payment on 20/12/2026 cleared this.\nIf you do not pay, your policy will end on 31/12/2026.`],
    ["a letter sent in error", `${LATE}\nIf you do not pay, your policy will end on 31/12/2026.\nThis letter was sent in error.`],
    ["a rider's premium has not arrived", "Your premium for your spouse has not arrived.\nIf we do not receive it, your policy will end on 31/12/2026."],
    ["only if it has not arrived", "If your premium has not arrived, please call us.\nIf we do not receive it, your policy will end on 31/12/2026."],
    ...["We are sorry, this letter was sent in error.", "Please ignore this letter, it was sent by mistake.", "We apologise, but this letter was issued by mistake."].map((l): [string, string] => [l, `${LATE}\nIf you do not pay, your policy will end on 31/12/2026.\n${l}`]),
    ["a letter to be ignored", `${LATE}\nIf you do not pay, your policy will end on 31/12/2026.\nPlease disregard this letter.`],
    ["not the premium: We did not receive your payment details.", "We did not receive your payment details.\nIf you do not pay, your policy will end on 31/12/2026."],
    ["not the premium: We did not receive your payment instructions form.", "We did not receive your payment instructions form.\nIf you do not pay, your policy will end on 31/12/2026."],
    ["not the premium: We did not receive your premium discount form.", "We did not receive your premium discount form.\nIf you do not pay, your policy will end on 31/12/2026."],
    ["not the premium: We did not receive any premium for your rider.", "We did not receive any premium for your rider.\nIf you do not pay, your policy will end on 31/12/2026."],
    ["not the premium: Omar's premium is overdue.", "Omar's premium is overdue.\nIf you do not pay, your policy will end on 31/12/2026."],
    ["paid after a late start", `${LATE}\nIf we do not receive it, your policy will end on 31/12/2026.\nYour premium has been received.`],
    ["no unpaid premium (a wording's rule)", "If a premium is not paid within the grace period of 60 days, the policy will lapse on the day after it ends."],
    ["paid after all", NOTICE + "\nThank you for your payment received on 20/11/2026."],
    ["already lapsed", "Your premium has not been received. Your policy lapsed on 31/12/2026."],
    ["reinstated", NOTICE + "\nYour policy has been reinstated."],
    ["rider", "Rider premium notice\nThe premium for your rider has not been received.\nThe rider will lapse on 31/12/2026."],
    ["no date", "Your premium has not been received. If it is not paid, the policy will lapse."],
    ["two lapse dates", "Your premium has not been received.\nThe policy will lapse on 31/12/2026.\nThe grace period ends on 15/01/2027."],
    ["an example", "Your premium has not been received. Example: the policy will lapse on 31/12/2026."],
    // Critic on #1317: a date that is not the lapse date, and an unpaid "fact" inside a condition or far from the date.
    ["within N days from the due date", "Your premium has not been received. The policy will lapse if payment is not made within 30 days from 01/11/2026."],
    ["as at the notice date", "Your premium has not been received. As at 05/12/2026 your policy will lapse unless the premium is paid."],
    ["due date before lapse words", "Your premium has not been received. The premium due on 01/11/2026 must be paid before your policy lapses."],
    ["days after the due date", "Your premium has not been received. The grace period ends 30 days after 01/11/2026."],
    ["unpaid only inside an if", "If your premium has not been received by the due date, your policy will lapse on 31/12/2026."],
    ["unpaid fact far from the date", "Policy A: the premium has not been received.\nPlease read the enclosed terms.\nYour contact details are on file.\nPolicy B: the policy will lapse on 31/12/2026."],
    ["someone else's policy", "Your premium has not been received. Your spouse's policy will lapse on 31/12/2026."],
    ["another policy named", "Policy A premium has not been received. Policy B: the policy will lapse on 31/12/2026."],
    ["due by date in the condition", "Your premium has not been received. If your premium due by 01/11/2026 is not received, the policy will lapse."],
  ] as const) await test(`CONTROL ${name}`, () => assert.equal(one(text), null, text));
}

async function titles() {
  await test("T1 a letter's heading is no policy name; a plan name is", () => {
    for (const h of ["Premium Reminder", "Final Notice", "Lapse Warning Letter", "NOTICE OF PREMIUM DUE", "Reminder Letter", "Premium Receipt", "Annual Statement"]) assert.equal(isNoticeHeading(h), true, h);
    for (const n of ["Harbourline Critical Care", "Kestrel Term 20", "NoticeBoard Shield", "Letterman Life", null, ""]) assert.equal(isNoticeHeading(n), false, String(n));
    assert.equal(lapseWarningTitle({ product_name: "Premium Reminder", policy_name: "Kestrel Term 20" }), "Kestrel Term 20");
    assert.equal(lapseWarningTitle({ product_name: "Kestrel Term", policy_name: "Kestrel Term 20" }), "Kestrel Term 20", "the policy's own paper wins");
    assert.equal(lapseWarningTitle({ product_name: "Kestrel Term 20", policy_name: null }), "Kestrel Term 20");
    assert.equal(lapseWarningTitle({ product_name: "Premium Reminder", policy_name: null }), null);
    assert.equal(lapseWarningTitle({ product_name: "  ", policy_name: " " }), null);
    // (Critic) the own paper's name can itself be only a paper's name: that names no policy either.
    for (const paper of ["Certificate of Insurance", "Policy Schedule", "Premium Receipt", "Annual Statement", "Renewal Notice"])
      assert.equal(lapseWarningTitle({ product_name: "Premium Reminder", policy_name: paper }), null, paper);
    assert.equal(lapseWarningTitle({ product_name: "Kestrel Term 20", policy_name: "Certificate of Insurance" }), "Kestrel Term 20");
    // A number alone can be another insurer's: the own paper names the policy only when the insurers agree or one is blank.
    assert.equal(lapseWarningTitle({ product_name: "Premium Reminder", policy_name: "Kestrel Term 20", insurer: "Harbourline Assurance", policy_name_insurer: "Northgate Life" }), null);
    assert.equal(lapseWarningTitle({ product_name: "Premium Reminder", policy_name: "Kestrel Term 20", insurer: "Harbourline Assurance", policy_name_insurer: "HARBOURLINE ASSURANCE" }), "Kestrel Term 20");
    assert.equal(lapseWarningTitle({ product_name: "Premium Reminder", policy_name: "Kestrel Term 20", insurer: "Harbourline Assurance", policy_name_insurer: null }), "Kestrel Term 20");
  });
}

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("lapse warning: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)"); return;
  }
  const ACCOUNT = randomUUID(), USER = randomUUID();
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
  delete process.env.DEARPOLICY_BENEFIT_TABLE;
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
  const localFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) throw new Error("no network");
    return localFetch(input, init);
  }) as typeof fetch;
  const { query } = await import("@/lib/db/client");
  const { GET: home } = await import("@/app/api/dashboard/route");
  await query("INSERT INTO accounts(id,name) VALUES($1,'Lapse warning household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  const page = async (member: string) => {
    const res = await home(new NextRequest(`http://localhost/api/dashboard?poll=1&familyMemberId=${member}`));
    const body = await res.json() as { lapseWarnings?: { documentId: string; lapsesOn: string; policyNumber: string | null; productName: string | null }[] }; assert.equal(res.status, 200, JSON.stringify(body));
    return body.lapseWarnings ?? [];
  };
  const notice = async (member: string, number: string, text: string) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,document_role)
      VALUES($1,$2,$3,'Harbourline Assurance',$4,'Reminder.pdf',$5,'ready','ready','scan_clean','other')`, [id, ACCOUNT, member, number, `test/${id}`]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [ACCOUNT, id, text]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [id, member, ACCOUNT]);
    return id;
  };
  const future = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`; };
  try {
    const arj = await person("Arun Rao", "self");
    const text = (d: string) => `Premium Reminder\nPolicy Number: HL-DI-55210\nYour premium of S$1,560.00 has not been received.\nIf we do not receive the premium by ${d}, the policy will lapse.`;
    const id = await notice(arj, "HL-DI-55210", text(future(7)));
    await test("D1 the reminder's lapse date shows for its person", async () => {
      const w = await page(arj); assert.equal(w.length, 1, JSON.stringify(w)); assert.equal(w[0].documentId, id); assert.equal(w[0].lapsesOn, future(7)); assert.equal(w[0].policyNumber, "HL-DI-55210");
    });
    await test("D1e (TE2 round 168) a letter with neither \"lapse\" nor \"grace\" shows on the page", async () => {
      for (const [i, end] of ["If we do not receive it, your policy will end on DAY.", "If it is not received by DAY, your policy will be cancelled.", "Unless you pay, your cover will stop on DAY."].entries()) {
        const who = await person(`Late ${i}`, "child"), doc = await notice(who, `ML-FL-338${i}`, `Payment Reminder\nPolicy Number: ML-FL-338${i}\nWe did not receive your premium of RM145.00 due on 01/12/2026.\n${end.replace("DAY", future(9))}`);
        assert.deepEqual((await page(who)).map((w) => [w.documentId, w.lapsesOn]), [[doc, future(9)]], end);
      }
    });
    await test("D1f (TE2 round 175) a later letter that the premium came in settles the warning", async () => {
      const ask = (n: string) => `Premium Reminder\n${future(-10)}\nPolicy Number: ${n}\nWe did not receive your premium of S$48.00 due on ${future(-15)}.\nIf we do not receive it by ${future(9)}, your policy will end.`;
      const got = `We received your premium of S$48.00 on ${future(-4)}.`;
      const cases: [string, number, string, boolean][] = [[`Thank you. ${got}\nYour policy continues and you do not need to do anything.`, -3, "", true], [got, -3, "", true], [`Thank you for your payment of S$48.00 on ${future(-4)}.`, -3, "", true], ["Your premium of S$48.00 has now been paid.\nYour policy continues.", -3, "", true], ["Your overdue premium has been received.\nYour policy stays in force.", -3, "", true], ["Your payment has been received.\nYour policy stays in force.", -3, "", true], [`${got}\nYour next premium of S$48.00 is due on ${future(40)}.`, -3, "", true],
        [got, -20, "", false], [got, -3, "ZZ-OTHER-9", false], [got.replace("48.00", "24.00"), -3, "", false], [got.replace("S$", "US$"), -3, "", false], [`We received your premium of S$48.00 on ${future(-16)}.`, -3, "", false], ["Your payment has been received.", -3, "", false], ["We received your premium of S$48.00.", -3, "", false],
        ...["Your December premium is still due.", "You still owe S$48.00.", "You need to pay one more premium.", "We could not accept it.", "Your bank did not honour it.", "The cheque did not clear.", "We have sent it back to you.", "It came too late.", "We are checking it.", `Your policy will still end on ${future(9)}.`, `Your policy will end on ${future(9)}.`, "It was for policy ZZ-10-55555.",
          "This letter was sent in error.", "Please ignore this letter.", "However, the bank returned it.", "It pays for November 2026.", "Please pay S$48.00 more by 31/12/2026.", "We still need your premium for December.", "It has been used for your premium due on 01/11/2026.", `Your next premium is due on ${future(5)}.`, "Your policy continues until 31/12/2026.", "Your policy is."].map((l): [string, number, string, boolean] => [`${got}\n${l}`, -3, "", false]),
        ["We received your premium for October.\nYour policy continues.", -3, "", false], ["We received your payment. It was for your home policy.", -3, "", false], ["If we have received your premium, please ignore this.", -3, "", false], ["We received your letter.\nYour policy continues.", -3, "", false]];
      for (const [i, [body, days, number, settled]] of cases.entries()) {
        const who = await person(`Paid ${i}`, "child"), n = `RT-SX-600${i}`; await notice(who, n, ask(n));
        await notice(who, number || n, `Rowan Life\n${future(days)}\nPolicy Number: ${number || n}\nDear Customer\n${body}`);
        assert.equal((await page(who)).length, settled ? 0 : 1, body + " " + days);
      }
    });
    await test("D1g two premiums missed are not settled by one", () => {
      const w = (...l: string[]) => [{ page: 1, text: ["Premium Reminder", "Policy Number: RT-SX-7001", ...l, "If we do not receive it by 31/12/2026, your policy will end."].join("\n") }], paid = [{ text: "Dear Customer\nWe received your premium of S$48.00 on 14/12/2026.\nYour policy continues." }], day = dayOf("10/12/2026")!;
      assert.equal(premiumCameIn(w("We did not receive your premium of S$48.00 due on 01/12/2026."), paid, day), true);
      assert.equal(premiumCameIn(w("We did not receive your premium of S$48.00 due on 01/11/2026.", "We did not receive your premium of S$48.00 due on 01/12/2026."), paid, day), false);
      assert.equal(premiumCameIn(w("We did not receive your premium of S$48.00 due on 01/12/2026.", "Please pay S$96.00."), paid, day), false);
    });
    const dan = await person("Dan Rao", "self");
    const own = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,document_role)
      VALUES($1,$2,$3,'Harbourline Assurance','HL-CI-90011','Schedule.pdf',$4,'ready','ready','scan_clean','personal_schedule')`, [own, ACCOUNT, dan, `test/${own}`]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [own, dan, ACCOUNT]);
    const viaNumber = await notice(dan, "HL CI 90011", text(future(10)).replace("HL-DI-55210", "HL CI 90011"));
    await query("UPDATE policy_members SET source='scheme_reference_match' WHERE policy_id=$1", [viaNumber]);
    await test("D1b (TE2) a reminder linked only by its printed number shows for the person whose own policy has that number", async () => {
      const w = await page(dan); assert.equal(w.length, 1, JSON.stringify(w)); assert.equal(w[0].documentId, viaNumber);
    });
    await test("D1d the warning names the policy as the person's own schedule does, never the letter's heading", async () => {
      // The reminder's stored product is its heading; the schedule has no product yet: no name, so Home says "A policy".
      await query("UPDATE policies SET product_name='Premium Reminder' WHERE id=$1", [viaNumber]);
      assert.equal((await page(dan))[0].productName, null);
      // The schedule of that number names the policy.
      await query("UPDATE policies SET product_name='Harbourline Critical Care' WHERE id=$1", [own]);
      assert.equal((await page(dan))[0].productName, "Harbourline Critical Care");
      // (Critic) a receipt newer than the schedule never takes the name from it.
      const receipt = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,policy_number,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,document_role,created_at)
        VALUES($1,$2,$3,'Harbourline Assurance','HL-CI-90011','Harbourline Payment Slip','Paid.pdf',$4,'ready','ready','scan_clean','premium_receipt',now()+interval '1 hour')`, [receipt, ACCOUNT, dan, `test/${receipt}`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [receipt, dan, ACCOUNT]);
      assert.equal((await page(dan))[0].productName, "Harbourline Critical Care");
      // A schedule whose stored name is only "Certificate of Insurance" names no policy: Home says "A policy".
      await query("UPDATE policies SET product_name='Certificate of Insurance' WHERE id=$1", [own]);
      assert.equal((await page(dan))[0].productName, null);
      await query("UPDATE policies SET superseded_at=now() WHERE id=$1", [receipt]);
      // A reminder that prints the plan's name keeps it when no schedule names the policy.
      await query("UPDATE policies SET product_name=NULL WHERE id=$1", [own]);
      await query("UPDATE policies SET product_name='Harbourline CI Plan' WHERE id=$1", [viaNumber]);
      assert.equal((await page(dan))[0].productName, "Harbourline CI Plan");
      // Another person's schedule of the same number never names it.
      const stranger = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,policy_number,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,document_role)
        VALUES($1,$2,$3,'Harbourline Assurance','HL-CI-90011','Someone Else Plan','Schedule.pdf',$4,'ready','ready','scan_clean','personal_schedule')`, [stranger, ACCOUNT, arj, `test/${stranger}`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [stranger, arj, ACCOUNT]);
      assert.equal((await page(dan))[0].productName, "Harbourline CI Plan");
    });
    const eve = await person("Eve Rao", "spouse");
    const other = await notice(eve, "HL-XX-1234", text(future(10)).replace("HL-DI-55210", "HL-XX-1234"));
    await query("UPDATE policy_members SET source='scheme_reference_match' WHERE policy_id=$1", [other]);
    await test("D1c CONTROL a reminder linked only by a scheme match, with no own policy of that number, shows nothing", async () => assert.deepEqual(await page(eve), []));
    const bea = await person("Bea Rao", "spouse");
    await notice(bea, "HL-PA-1", text(future(-3)));
    await test("D2 CONTROL a lapse date already passed is no warning", async () => assert.deepEqual(await page(bea), []));
    const cal = await person("Cal Rao", "child");
    await notice(cal, "HL-HS-777", text(future(20)).replace("HL-DI-55210", "HL-HS-777"));
    await query(`INSERT INTO premium_records(account_id,family_member_id,insurer,policy_number,amount,currency,frequency,payment_date) VALUES($1,$2,'Harbourline Assurance','HL-HS-777',120,'SGD','annual',$3::date)`, [ACCOUNT, cal, new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)]);
    await test("D3 CONTROL a premium paid since settles the warning", async () => assert.deepEqual(await page(cal), []));
  } finally {
    for (const t of ["premium_records", "policy_members", "policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
}

async function main() {
  await pure(); await titles(); await db();
  if (failures.length) { console.error(failures.join("\n")); console.error(`lapse warning: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`lapse warning: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
