/** TE2 round 206: someone who looks after the papers of a parent of 82 with a care claim in payment. The review form and the new
 * address a letter asks for by a day, "premiums stop while the claim is paid" in the insurer's own words on Premiums, and no
 * scale to age 155. Made-up people.
 * DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgresql://... tsx scripts/policies/older-parent-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { letterAnswersAsk, letterAsksOf } from "@/lib/policies/letter-asks";
import { dayOf } from "@/lib/policies/policy-dates";
import { letterAsksPremiumsAgain, premiumWaivedOf } from "@/lib/policies/premium-waived";
import { datedCoverWords, timelineEnd } from "@/lib/policies/timeline-shown";

let passed = 0; const failures: string[] = [];
const test = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); passed += 1; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };
const TODAY = dayOf("2026-12-26")!, asks = (...l: string[]) => letterAsksOf([{ page: 1, text: l.join("\n") }], TODAY).map((a) => a.sentence);
const came = (text: string, ask: string) => letterAnswersAsk([{ page: 1, text }], ask);

async function main() {
  await test("a paper asked for, with what stops otherwise", () => {
    for (const end of ["or payments will stop", "or all payments will stop", "or we will stop paying", "or the monthly payments will be suspended", "otherwise benefits may be delayed", "or your payments will stop"]) {
      const s = `Please send us a doctor's review form by 31 March 2027, ${end}.`; assert.deepEqual(asks(s), [s], s);
    }
    for (const s of ["Please pay by 31 March 2027, or payments will stop.", "Please send us your premium payment form by 31 March 2027, or payments will stop by 1 April 2027."]) assert.deepEqual(asks(s), [], s);
  });
  await test("a new address, or a call when the insurer could not reach them", () => {
    for (const s of ["Please tell us your new address by 15 January 2027.", "Please send us your address by 15 January 2027.", "Please confirm your current mailing address by 15 January 2027.", "Please update your contact details with us by 15 January 2027.", "You must give us your new phone number no later than 15 January 2027.",
      "Please tell us your new address and phone number by 15 January 2027.", "Please tell us your new address by 15 January 2027, or your policy may lapse."]) assert.deepEqual(asks(s), [s], s);
    const call = "Please call us on 6123 4567 by 15 January 2027.";
    for (const why of ["We could not deliver our letter to your address.", "Our last letter to you was returned.", "We have been unable to reach you."]) assert.deepEqual(asks(why, call), [call], why);
    for (const l of [[call], ["You have been chosen for a special rate.", call], ["If we cannot reach you, we will write.", call], ["We could not reach you about our new savings plan.", call], ["Please tell us your new address by 15 November 2026."], ["Please tell us your new address."], ["Please update your contact details by 15 January 2027 to win a prize."], ["If you have moved, please tell us your new address by 15 January 2027."]]) assert.deepEqual(asks(...l), [], l.join(" / "));
    const ask = "Please tell us your new address by 15 January 2027.";
    assert.equal(came("We have updated your address.", ask), true); assert.equal(came("Your contact details have been changed.", ask), true);
    for (const l of ["We have received your claim details.", "We have received your policy number.", "We have updated your bank details."]) assert.equal(came(l, ask), false, l);
    assert.equal(came("We have received all your documents.", ask), false); assert.equal(came("We will write once we have updated your address.", ask), false);
  });
  const waived = (...l: string[]) => premiumWaivedOf([{ text: l.join("\n") }], TODAY), OK = "We have approved the care claim for Runa Vik.";
  await test("premiums that stop while a claim is paid", () => {
    for (const s of ["No premiums are due while the claim is paid", "No further premium is payable from 1 October 2026 while we pay the care benefit", "Premiums stop from 1 October 2026 while the claim is paid", "Your premiums are waived from 1 October 2026", "You do not need to pay premiums while we are paying your benefit", "We have waived your premiums from 1 October 2026 while your claim is being paid", "Premiums for this policy will stop from 1 October 2026 for as long as we pay the care benefit"]) assert.equal(waived(OK, `${s}.`), s, s);
    for (const l of [["Premiums stop from 1 October 2026 while the claim is paid."], [OK, "Premiums stop from 1 March 2027 while the claim is paid."], [OK, "Premiums stop when you are 65."], [OK, "Premiums stop."], [OK, "Premiums may stop while the claim is paid."],
      ["We will pay the claim once we have your form.", "Premiums stop while the claim is paid."], [OK, "Premiums stop from 1 October 2026 while the claim is paid.", "This does not apply to the rider."],
      ["We pay claims within 10 days.", "Premiums stop while the claim is paid."], ["We have approved your change of address.", "Premiums stop while the claim is paid."],
      ...["Premiums start again from 1 December 2026.", "Please keep paying your premiums until we write to you.", "Your care payments ended on 1 December 2026."].map((l) => [OK, "Premiums stop from 1 October 2026 while the claim is paid.", l])]) assert.equal(waived(...l), null, l.join(" / "));
    assert.ok(waived(OK, "Premiums stop from 1 October 2026 while the claim is paid.", "Premiums start again when payments stop."));
    const REVIEW = "Please send us a doctor's review form by 31 March 2027, or payments will stop.";
    assert.equal(waived(OK, "We will pay S$1,200.00 a month from 1 October 2026.", "Premiums stop from 1 October 2026 while the claim is paid.", REVIEW), "Premiums stop from 1 October 2026 while the claim is paid"); assert.equal(letterAsksPremiumsAgain([{ text: REVIEW }]), false);
    for (const l of ["Please return the payments made since your claim ended on 1 December 2026, or we will ask for them back.", "Payments will stop on 1 January 2027.", "Please pay your premiums again by 31 March 2027, or payments will stop.", "Please send us your premium by 31 March 2027, or payments will stop."]) assert.equal(waived(OK, "Premiums stop from 1 October 2026 while the claim is paid.", l), null, l);
    for (const t of ["We have stopped your care payments.", "Please continue to pay your premiums.", "Your premiums start again from 1 January 2027.", "Premium due: S$74.00", "Your care claim ended on 1 December 2026."]) assert.equal(letterAsksPremiumsAgain([{ text: t }]), true, t);
    assert.equal(letterAsksPremiumsAgain([{ text: "Premiums stop from 1 October 2026 while the claim is paid." }]), false);
  });
  await test("the scale of a lifetime", () => {
    const YEAR = 365.25 * 86_400_000, now = Date.UTC(2026, 11, 26), at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
    assert.equal(timelineEnd([at("2099-07-31"), at("2027-02-09")], now, 82), now + 10 * YEAR);
    assert.equal(timelineEnd([at("2060-07-31")], now, 40), at("2060-07-31")); assert.equal(timelineEnd([at("2099-07-31")], now, null), at("2099-07-31"));
    const p = (endAge: number) => ({ endsText: "31 Jul 2099", endAge, state: "until" }) as unknown as Parameters<typeof datedCoverWords>[0];
    assert.equal(datedCoverWords(p(155)), "Until 31 Jul 2099"); assert.equal(datedCoverWords(p(99)), "Until 31 Jul 2099 (age 99)");
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET } = await import("@/app/api/premiums/summary/route");
    const run = async (later: { role: string; text: string } | null, counted: boolean, other = false) => {
      const id = randomUUID(), user = randomUUID();
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
      const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
      const words = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
      try {
        await query("INSERT INTO accounts(id,name) VALUES($1,'Test household older parent')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
        await query("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Signe Vik','self')", [id]);
        const runa = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,date_of_birth) VALUES($1,'Runa Vik','parent','1944-05-02') RETURNING id", [id])).rows[0].id;
        const son = other ? (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Odd Vik','brother') RETURNING id", [id])).rows[0].id : "";
        const paper = async (role: string, from: string | null, to: string | null, text: string[], whose = runa) => {
          const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
            VALUES($1,$2,'Fjord Care Plan','Fjord Life','FC-33905','Long-Term Care','a.pdf',gen_random_uuid()::text,'ready',$3,$4,$5,true,95,'scan_clean') RETURNING id`, [id, whose, role, from, to])).rows[0].id;
          await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, whose]);
          await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, ["Fjord Life", "Fjord Care Plan", "Policy Number: FC-33905", ...text].join("\n")]);
          return p;
        };
        const plan = await paper("personal_schedule", "2012-08-01", "2099-07-31", ["Insured person: Runa Vik", "Care benefit: S$1,200 a month"]);
        if (son) await paper("certificate", "2012-08-01", "2099-07-31", ["Insured person: Odd Vik", "Care benefit: S$1,200 a month"], son);
        if (counted) await query("INSERT INTO premium_records(account_id,family_member_id,policy_id,source_document_id,insurer,product_name,policy_number,amount,currency,frequency) VALUES($1,$2,$3,$3,'Fjord Life','Fjord Care Plan','FC-33905',74,'SGD','monthly')", [id, runa, plan]);
        await paper("insurer_letter", null, null, [`Date: ${words(day(-60))}`, "Dear Signe Vik", "We have approved the care claim for Runa Vik.", `Premiums stop from ${words(day(-50))} while the claim is paid.`, `Please send us a doctor's review form by ${words(day(95))}, or payments will stop.`]);
        if (later) await paper(later.role, null, null, [`Date: ${words(day(-5))}`, later.text]);
        const r = await GET(new NextRequest("http://localhost/api/premiums/summary")); assert.equal(r.status, 200);
        const people = (await r.json()).people as { id: string; premiums: { items: unknown[]; missing: string[]; note: string | null; uploadCanHelp: boolean } }[], p = people.find((x) => x.id === runa)!.premiums;
        return { others: son ? people.find((x) => x.id === son)?.premiums.note ?? "" : "", note: p.note, missing: p.missing, items: p.items.length, upload: p.uploadCanHelp, said: `Premiums stop from ${words(day(-50))} while the claim is paid` };
      } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
    };
    await test("Premiums: the insurer's letter is quoted, and no paper is asked for", async () => {
      const r = await run(null, false); assert.equal(r.note, `The total leaves out Fjord Care Plan: the insurer’s letter says “${r.said}”.`); assert.deepEqual([r.missing, r.upload], [[], false]);
    });
    await test("Premiums: a counted premium stays counted, with the letter's words", async () => {
      const r = await run(null, true); assert.equal(r.items, 1); assert.equal(r.note, `The total includes Fjord Care Plan. The insurer’s letter says “${r.said}”.`);
    });
    await test("Premiums: another person's certificate under the same number is not said to stop", async () => {
      const r = await run(null, false, true); assert.match(r.note ?? "", /letter says/); assert.doesNotMatch(r.others, /letter says/);
    });
    await test("Premiums: not once premiums are asked for or paid again", async () => {
      for (const later of [{ role: "insurer_letter", text: "Your premiums start again from 1 January 2027." }, { role: "premium_receipt", text: "Premium received: S$74.00" }, { role: "insurer_letter", text: "Your care benefit ended on 1 December 2026." }]) assert.doesNotMatch((await run(later, false)).note ?? "", /letter says/, later.role);
    });
  } else console.log("database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  for (const f of failures) console.log("FAIL", f);
  console.log(`older parent: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
