/** Grandparents raising a grandchild (TE2 round 209): a school letter asked for, what happens if a paper is not sent, and money an
 * insurer pays a child month by month until a printed day. The rules first, then Home and Life stages on local PostgreSQL; no
 * model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:grandchild-household-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { documentTableKinds } from "@/components/cover-kinds";
import { termsLetterOf } from "@/lib/policies/terms-letter";
import { paidNowOf, speaksOfMoney } from "@/lib/policies/being-paid";
import { letterAnswersAsk, letterAsksOf } from "@/lib/policies/letter-asks";
import { dayOf } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const TODAY = dayOf("2026-12-26")!, page = (...l: string[]) => [{ page: 1, text: ["Dear Ines Tarbet,", ...l].join("\n") }];
const said = (...l: string[]) => letterAsksOf(page(...l), TODAY).map((a) => a.sentence);

async function main() {
  await test("a school letter, a letter from an employer and a court order are papers", () => {
    for (const s of ["Please send us her school letter by 28 February 2027 to keep the payments going.", "Please send us a school letter by 28 February 2027.", "Please send us a letter from his college by 28 February 2027.", "Please send us your employer's letter by 28 February 2027.", "Please send us the court order by 28 February 2027."]) assert.deepEqual(said(s), [s], s);
    for (const s of ["Please send us your letter of thanks by 28 February 2027.", "Please send your school fees by 28 February 2027.", "Please send us her school letter.", "Please send us her school letter by 28 February 2025."]) assert.deepEqual(said(s), [], s);
  });
  const ASK = "Please send us a copy of the court order by 31 January 2027.";
  await test("what happens otherwise is quoted with the request", () => {
    for (const s of ["If we do not receive it, Lio Marsh's cover will end on 28 February 2027.", "If you do not send it by then, your payments will stop.", "Otherwise, we may stop paying you.", "If we don't receive it in time, her benefit may be suspended from 1 March 2027.", "Otherwise your claim will be closed."]) assert.deepEqual(said(ASK, s), [`${ASK} ${s}`], s);
    assert.deepEqual(said("We need the court order.", "Please send it by 31 January 2027.", "If we do not receive it, your cover will end."), ["We need the court order. Please send it by 31 January 2027. If we do not receive it, your cover will end."]);
    for (const s of ["If we do not receive it, we will write to you again.", "Your cover will end on 28 February 2027.", "If we do not receive your premium, your cover will end on 28 February 2027.", "If you do not need it, your cover will end on 28 February 2027."]) assert.deepEqual(said(ASK, s), [ASK], s);
    assert.equal(letterAnswersAsk(page("We have received the documents."), `${ASK} If we do not receive it, your cover will end.`), true);
  });
  const PAY = "We are paying Lio Marsh S$900.00 a month after the death of his mother, Orla Marsh.", STOP = "The payments stop on 9 September 2034, when Lio Marsh turns 18.", SCHOOL = "Please send us his school letter by 28 February 2027 to keep the payments going.";
  await test("money paid month by month, and the day it stops", () => {
    assert.deepEqual(paidNowOf(page(PAY, "We send the money to your account because you are his guardian.", STOP, SCHOOL), TODAY), { sentence: `${PAY} ${STOP}`, until: dayOf("2034-09-09"), who: "Lio Marsh" });
    assert.deepEqual(paidNowOf(page("We are now paying you a care benefit of S$1,200.00 every month.", SCHOOL, "If we do not receive it, your payments will stop."), TODAY), { sentence: "We are now paying you a care benefit of S$1,200.00 every month.", until: null, who: null });
    assert.equal(paidNowOf(page("We pay you US$450 a month.", "Your income will be paid until 1 March 2030."), TODAY)?.sentence, "We pay you US$450 a month. Your income will be paid until 1 March 2030.");
  });
  await test("and never an offer, a condition, a daily rate, a change or money that has stopped", () => {
    for (const l of [["We pay you S$900.00 a month if you cannot work."], ["We are paying you S$50.00 a day."], ["We will pay you S$900.00 a month."], ["We are paying you up to S$900.00 a month."], [PAY, "The payments stop on 9 September 2025."], [PAY, "Your payments have stopped."], [PAY, "The payments change to S$950.00 from 1 March 2027."], [PAY, "We overpaid you in May."],
      [PAY, "We are paying Lio Marsh S$950.00 a month from 1 March 2027."], [PAY, STOP, "The payments stop on 9 September 2035."], ["You are paying us S$90.00 a month."], ["We are paying more attention to 900 customers a month."]]) assert.equal(paidNowOf(page(...l), TODAY), null, l.join(" / "));
  });

  // A couple with a dog and a yearly travel plan (TE2 round 210).
  await test("nor the old sum where the letter goes on to another, and premiums that stop do not hide it", () => {
    const NOW = "We are paying you S$1,200.00 a month from 1 October 2026.";
    for (const x of ["From 1 January 2027 we will pay S$900.00 a month.", "From 1 January 2027 this goes down to S$900.00 a month.", "Your new amount is S$1,000.00 from 1 February 2027.", "This will be our last payment.", "We paid you too much and will take S$300 back each month.", "You have since gone back to work, so nothing more is due."]) assert.equal(paidNowOf(page(NOW, x), TODAY), null, x);
    for (const x of ["Premiums stop while the claim is paid.", "Your premiums are waived while we pay your claim.", "You do not have to pay premiums while the claim is paid."]) assert.equal(paidNowOf(page(NOW, x), TODAY)?.sentence, NOW, x);
    for (const x of ["Your premiums start again on 1 December 2026 because your claim has ended.", "You do not have to pay premiums until your claim closes.", "No premiums are due now that we have ended your claim."]) assert.equal(paidNowOf(page(NOW, x), TODAY), null, x);
    assert.equal(paidNowOf(page(NOW, "Premiums start again when the payments stop on 1 February 2027."), TODAY)?.sentence ?? null, null);
  });
  await test("something to do by a day to keep the cover", () => {
    for (const x of ["You need to take Biscuit for a yearly check by 28 February 2027 to keep the cover.", "To keep your cover, you must fit a new door lock by 28 February 2027.", "Please have the car inspected by 28 February 2027, or your policy may end.", "Your car must be inspected by 28 February 2027 to keep the cover."]) assert.deepEqual(said(x), [x], x);
    for (const x of ["You need to take Biscuit for a yearly check to keep the cover.", "You must pay by 28 February 2027 to keep your cover.", "Please buy a rider by 28 February 2027 to keep your cover.", "You need to take Biscuit for a check by 28 February 2025 to keep the cover."]) assert.deepEqual(said(x), [], x);
  });
  await test("never money owed, something to buy, or a letter that takes itself back", () => {
    for (const x of ["Please settle the balance by 28 February 2027 to keep your cover.", "You need to clear your arrears by 28 February 2027 to keep the cover.", "Please top up by 28 February 2027 to keep your cover.", "Please switch to our Gold plan by 28 February 2027 to keep your cover.", "Please take out our new plan by 28 February 2027 to keep your cover running.", "Please do not do anything by 28 February 2027 to keep your cover."]) assert.deepEqual(said(x), [], x);
    const CHECK = "You need to take Biscuit for a yearly check by 28 February 2027 to keep the cover.", ADDED = "You need to have Biscuit's booster added to the vet record by 28 February 2027 to keep the cover.";
    assert.deepEqual(said(ADDED), [ADDED]);
    for (const x of ["This letter was sent in error.", "Please disregard this letter."]) assert.deepEqual(said(CHECK, x), [], x);
    for (const x of ["Please ignore this letter if you have done this.", "Our last letter was sent in error."]) assert.deepEqual(said(CHECK, x), [CHECK], x);
  });
  await test("a share of each bill to pay from a day is quoted with its letter", () => {
    const SHARE = "From 1 June 2027 you will pay 20% of every vet bill.";
    assert.deepEqual(termsLetterOf(page("Biscuit turns 6 next year.", SHARE)), { words: ["Biscuit turns 6 next year.", SHARE], from: dayOf("2027-06-01") });
    assert.ok(termsLetterOf(page("You will have to pay the first S$200 of each claim from 1 June 2027.")));
    for (const x of ["From 1 June 2027 you will pay 20% of every premium.", "From 1 June 2027 you will pay S$50 towards your contribution.", "From 1 June 2027 you will pay 5% of your salary.", "From 1 June 2027 you will pay S$40 of the monthly cost.", "From 1 June 2027 you will pay 20% of every vet bill on the Gold plan.", "You pay 20% of every vet bill.", "From 1 June 2027 we will pay 20% of every vet bill.", "If you agree, from 1 June 2027 you will pay 20% of every vet bill."]) assert.equal(termsLetterOf(page(x)), null, x);
  });
  await test("Documents names a pet plan's cover", () => {
    const doc = (product: string, benefit: string) => documentTableKinds([{ rows: [{ benefit, pays: "up_to", product, cover: product, source: { documentId: "d" } }], covers: [] }] as never).d;
    assert.deepEqual(doc("Paw Care Plan", "Vet fees"), ["Pet"]); assert.deepEqual(doc("Example Tail Cover", "Vet fees"), ["Pet"]); assert.deepEqual(doc("Example Plan", "Some benefit"), ["Other"]); assert.deepEqual(doc("PET scan plan", "Some benefit"), ["Other"]);
  });
  await test("nor money that is over, has not begun, is only what a policy would pay, or that the letter takes back", () => {
    const NOW = "We are paying you S$900.00 a month.";
    assert.equal(paidNowOf(page(NOW, "The payments stop on 5 May 2034."), TODAY)?.until, dayOf("2034-05-05"));
    assert.ok(paidNowOf(page(NOW, "Please note that we send the money on the first of the month."), TODAY)); assert.ok(paidNowOf(page("We are paying you S$900.00 a month from 1 March 2026 until 1 March 2027."), TODAY)); assert.ok(paidNowOf(page("We have approved your claim.", "We pay you S$900.00 a month."), TODAY));
    for (const l of [["We are paying you S$900.00 a month until 1 March 2025."], ["We are paying you S$900.00 a month from 1 March 2027."], ["We are paying you S$900.00 a month for 24 months."], ["We are paying you S$900.00 a month.", "Your payments are for 24 months."], ["Your policy has started.", "We pay you S$2,000.00 a month."], ["We pay you S$2,000.00 a month in the event of disability.", "The payments stop on 1 March 2030."], ["We are paying you S$2,000.00 a month from age 65."], ["We are paying Lio Marsh S$900.00 a month, shared with his sister."],
      ...["Please note that your payments will stop on 1 March 2027.", "We will stop paying you on 1 March 2027.", "This is your last payment.", "From 1 January 2027 you will get S$950.00 a month.", "Your new amount is S$950.00.", "We will ask you to pay it back.", "This letter was sent in error."].map((s) => [NOW, s])]) {
      assert.equal(paidNowOf(page(...l), TODAY), null, l.join(" / "));
    }
    for (const s of ["We have stopped paying you.", "Your new amount is S$950.00.", "This was your last payment."]) assert.equal(speaksOfMoney(page(s)), true, s);
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET: homeOf } = await import("@/app/api/dashboard/route"), { GET: stagesOf } = await import("@/app/api/policies/life-stages/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (n: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(n)}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household grandchild')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const ines = await person("Ines Tarbet", "self"), lio = await person("Lio Marsh", "other");
      const letter = async (who: string[], plan: [string, string, string, string], n: number, text: string[]) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,$4,$5,$6,'a.pdf',gen_random_uuid()::text,'ready','insurer_letter',true,95,'scan_clean') RETURNING id`, [id, who[0], plan[0], plan[1], plan[2], plan[3]])).rows[0].id;
        for (const w of who) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, [plan[1], plan[0], `Policy Number: ${plan[2]}`, `Date: ${words(n)}`, "Dear Ines Tarbet,", ...text].join("\n")]);
      };
      const INCOME: [string, string, string, string] = ["Tolmie Family Income Plan", "Tolmie Life", "TF-71504", "Life"], CARE: [string, string, string, string] = ["Alder Two Generations Plan", "Alder Health", "LT-22046", "Health"];
      const stop = `The payments stop on ${words(2800)}, when Lio Marsh turns 18.`, school = `Please send us his school letter by ${words(60)} to keep the payments going.`;
      await letter([lio, ines], INCOME, -20, [PAY, stop, school]);
      const order = `Please send us a copy of the court order by ${words(30)}.`, orElse = `If we do not receive it, Lio Marsh's cover will end on ${words(60)}.`;
      await letter([ines, lio], CARE, -12, ["We need proof that you are still the legal guardian of Lio Marsh.", order, orElse]);
      const stages = async (m: string) => { const r = await stagesOf(new NextRequest(`http://localhost/api/policies/life-stages?member=${m}`)); assert.equal(r.status, 200); return ((await r.json()) as { paidNow?: { title: string; sentence: string }[] }).paidNow?.map((p) => [p.title, p.sentence]); };
      await test("Home quotes both requests, one with what happens otherwise", async () => {
        const r = await homeOf(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${lio}`)); assert.equal(r.status, 200); const h = await r.json() as { letterAsks: { sentence: string }[] };
        assert.deepEqual(h.letterAsks.map((a) => a.sentence).sort(), [`${order} ${orElse}`, school].sort());
      });
      await test("Life stages says the money paid to the child, on the child's page only", async () => {
        assert.deepEqual(await stages(lio), [["Tolmie Family Income Plan", `${PAY} ${stop}`]]); assert.equal(await stages(ines), undefined);
      });
      await test("an old letter with no stop, or one to nobody in particular about two people, says nothing of today", async () => {
        const YOU = "We are paying you S$300.00 a month.", OLD: [string, string, string, string] = ["Brae Income Plan", "Brae Life", "BR-10001", "Life"], NEW: [string, string, string, string] = ["Cairn Income Plan", "Cairn Life", "CN-20002", "Life"];
        await letter([ines], OLD, -900, [YOU]); assert.equal(await stages(ines), undefined);
        await letter([ines], NEW, -30, [YOU]); assert.deepEqual(await stages(ines), [["Cairn Income Plan", YOU]]);
        await query("UPDATE policy_pages SET text=replace(text,'Dear Ines Tarbet,','Dear Sir or Madam,') WHERE account_id=$1 AND text LIKE '%CN-20002%'", [id]); assert.deepEqual(await stages(ines), [["Cairn Income Plan", YOU]]);
        await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) SELECT account_id,id,$2,'upload' FROM policies WHERE account_id=$1 AND policy_number='CN-20002'", [id, lio]); assert.equal(await stages(ines), undefined); assert.equal((await stages(lio))?.length, 1);
      });
      await test("until a later letter says it changes", async () => { await letter([lio], INCOME, -2, ["The payments change from 1 March 2027."]); assert.equal(await stages(lio), undefined); });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  }
  console.log(`grandchild household: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(f);
  process.exit(failures.length ? 1 : 0);
}
void main();
