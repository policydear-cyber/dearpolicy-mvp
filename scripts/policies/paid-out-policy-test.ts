/** A policy its insurer's letter says has ended before the end date its schedule prints, as when it paid a death claim, is no
 * longer cover ("We paid S$250,000 to your bank account on 10/12/2026. The policy has now ended and no more premiums are
 * due." left Death "Covered" to 2042 and the premium counted; TE2 round 158). Real loaders and routes against a disposable
 * PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:paid-out-policy-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { namesEveryone, printedEarlyEnd } from "@/lib/policies/early-policy-end";

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const PAID = "We have accepted your claim for the death of Omar Aziz on 12/11/2026.\nWe paid S$250,000 to your bank account on 10/12/2026.";
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const printed = (iso: string) => { const [y, m, d] = iso.split("-"); return `${Number(d)} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(m) - 1]} ${y}`; };

async function main() {
  const LETTER = { number: "OL-88203", insurer: "Osprey Life", products: ["Osprey Family Term"], people: ["Hana Aziz", "Omar Aziz"] };
  const end = (text: string, head = "Osprey Life\nOsprey Family Term\nPolicy number: OL-88203\nLetter date: 12/12/2026\nDear Hana Aziz,") => printedEarlyEnd([{ text: `${head}\n${text}` }], LETTER);
  for (const [text, on] of [[`${PAID}\nThe policy has now ended and no more premiums are due.`, "10/12/2026"], ["Your policy ended on 10/12/2026.", "10/12/2026"], ["The policy ended on 10/12/2026 when we paid the claim.", "10/12/2026"], ["This plan ended on 10 December 2026 following payment of the death claim.", "10 December 2026"],
    ["Your death claim has been approved.\nThe claim of S$250,000 was paid on 10/12/2026.\nYour policy has now ended.", "10/12/2026"], ["We paid the critical illness benefit of S$120,000 on 10/12/2026.\nThe policy has ended.", "10/12/2026"],
    ["We are writing to confirm that your policy OL-88203 came to an end on 10/12/2026.", "10/12/2026"], ["We are sorry for the loss of Omar Aziz, who died on 12/11/2026.\nPlease accept our sincere condolences.\nWe paid your death claim of S$250,000 to your bank account on 10/12/2026.\nAs a result, the policy has therefore ended and you do not need to pay any more premiums.\nPlease cancel your GIRO for this policy.\nIf you have any questions, please call us on 6123 4567.\nYours sincerely,\nTan Mei Ling\nClaims Manager", "10/12/2026"],
    ["The policy terminated following payment of the death claim on 10/12/2026.", "10/12/2026"], ["Your policy ended when we paid the claim on 10/12/2026.", "10/12/2026"], ["The policy ceased on 10/12/2026.", "10/12/2026"], ["Your policy terminated on 10/12/2026.", "10/12/2026"],
    ["Private and Confidential\nRE: DEATH CLAIM - OMAR AZIZ\nAmount paid: S$250,000\nPayee: Hana Aziz\nSum assured: S$250,000\nPayment date: 10/12/2026\nYour policy ended on 10/12/2026.\nWe enclose a settlement statement for your records.\nThe payment will be credited within 7 days.\nPlease allow 3 working days for the payment to reach your account.\nYour GIRO deduction will stop.\nYours sincerely,\nTan Mei Ling\nClaims Manager\n12 Example Road #04-05\nSingapore 123456", "10/12/2026"],
    ["Please note that your\npolicy ended on 10/12/2026.\nPlease keep this letter for your records.\nThis is a computer-generated letter. No signature is required.", "10/12/2026"]])
    await test(`the day it ended: ${text}`, () => assert.equal(end(text)?.on, on));
  await test("a letterhead with an address, or no greeting", () => {
    assert.ok(end("Your policy ended on 10/12/2026.", "Osprey Life\n12 Example Road #04-05\nSingapore 123456\n12 December 2026\nMdm Hana Aziz\nPolicy number: OL-88203\nEnd of your policy\nDear Mdm Aziz,"));
    assert.ok(end("Your policy ended on 10/12/2026.", "Osprey Life\nPolicy number: OL-88203"));
  });
  const E = "Your policy ended on 10/12/2026.";
  for (const row of ["Plan: Osprey Family Term", "Plan: Osprey Family Term (Level)", "Product: Family Term Plan", "Plan: OL-88203"]) await test(`a row naming this policy: ${row}`, () => assert.ok(end(`${row}\n${E}`)));
  // Critic on #1489: only an address stands below the sign-off, and only a name after "Payee:".
  const C = "Your policy was cancelled on 30/11/2026 at your request.";
  for (const x of ["Reinstatement took place on 15/12/2026.", "Omar Aziz stays insured until 31/12/2027 in Singapore", "Still in force until 31/12/2027, Singapore", "Reversed on 15/12/2026, see level 2", "Cover Continues Until 2027, Singapore 049315", "12 Policies Remain In Force Way"]) await test(`not an address: ${x}`, () => assert.equal(end(`${C}\nYours sincerely,\nJane Tan\n${x}`), null));
  for (const x of ["12 Example Road", "12 Example Road, Singapore 049315", "Blk 210 Bishan Street 23 #04-112", "#08-01 Harbour Tower", "8 Marina View, #15-02 Asia Tower, Singapore 018960", "Singapore 049315", "PO Box 1204"]) await test(`an address: ${x}`, () => assert.ok(end(`${C}\nYours sincerely,\nJane Tan\n${x}`)));
  for (const x of ["Payee: Omar Aziz still covered", "Death claim - Hana Aziz still covered"]) await test(`more than a name: ${x}`, () => assert.equal(end(`${x}\n${E}`), null));
  for (const x of ["Please destroy your medical card.", "You are no longer covered from that date.", "The refund will be paid by 15/12/2026.", "We have processed your request to cancel your policy."]) await test(`beside a cancellation: ${x}`, () => assert.ok(end(`${C}\n${x}`)));
  for (const x of ["Hospital Income", "Hospital part", "This is wrong", "Sent in error", "Please disregard", "Under review", "Subject to approval"]) await test(`not a signature: ${x}`, () => assert.equal(end(`${E}\nYours sincerely,\nTan Mei Ling\n${x}`), null));
  for (const text of [PAID, "The policy has now ended.", "We paid S$250.00 to your bank account on 10/12/2026.\nThe policy has now ended.", `${PAID}\nThe rider has now ended.`, `${PAID}\nThe policy will end on 10/12/2026.`, `${PAID}\nCover for the surviving life continues.`, "The policy ends when we have paid the claim.", "Your policy ended on 10/12/2026 for Omar Aziz.", "If your policy ended on 10/12/2026, please ignore this letter.",
    `${E}\nYour policy ended on 01/12/2026.`, "Your policy ended on 01/12/2026 when we paid the claim on 10/12/2026.", `${E}\nYours sincerely,\nTan Mei Ling\n12 Example Road\nThis is wrong`, `${E}\nWe enclose a new policy statement.`, `${E}\nYour GIRO deduction will restart.`,
    // Critic on #1474: words before the sentence, the rest of the letter, and what it is that ended.
    ...["It is not correct that", "We have no record that", "Our records do not show that", "You told us that", "You asked us to confirm that", "We are sorry we said that", "If you do not pay,"].flatMap((x) => [`${x} your policy ended on 10/12/2026.`, `${x}\n${E}`]),
    ...["This applies to the hospital part only.", "(Omar Aziz only)", "This is for Omar Aziz only. Hana Aziz is still covered.", "The rest of your cover is unchanged.", "Your life cover is not affected.", "This does not affect your cover.", "This letter was sent in error.", "The end was reversed on 15/12/2026.", "We have since put it back in force.",
      "Please pay S$80.00 by 05/01/2027 to restart it.", "Your policy no. ZZ-99999 has started."].map((x) => `${E}\n${x}`), `${PAID}\nThe policy has now ended.\nYour death benefit is reduced to S$100,000.`,
    ...["Premium instalment plan", "GIRO payment plan", "Premium holiday", "Vision plan", "Hospital cash benefit", "About your other policy KT-104455", "Your travel policy TR-5521 with us", "Draft", "Sample letter", "Travel cover"].map((x) => `${x}\n${E}`), "Your policy KT-104455 ended on 10/12/2026.",
    // Critic, round 2: a rider's or another product's letter under the base policy's number.
    ...["Plan: Critical Illness Rider", "Product: Hospital Cash Rider", "Plan: Early Critical Care", "Plan: Osprey Family Term Critical Illness", "Plan: Osprey Family Term Accident", "Plan: Term", "Product: H100", "Plan: 2", "Insurer: Other Mutual", "Ref: draft 2"].map((x) => `${x}\nWe paid the critical illness benefit of S$50,000 on 10/12/2026.\nYour plan has now ended.`), `${E}\nYour rider has ended too.`])
    await test(`not an end: ${text}`, () => assert.equal(end(text), null));
  for (const x of ["We cannot confirm that", "You told us that", "Personal Accident", "Hospital Income", "Hospital Income 200", "Plan: Early Critical Care", "Premium instalment plan", "GIRO payment plan", "Premium holiday", "Vision plan", "Hospital cash benefit", "Your travel policy TR-5521 with us", "Draft", "Sample letter", "Policy number: KT-104455"])
    await test(`not an end, above the greeting or on the first line: ${x}`, () => { assert.equal(end(E, `Osprey Life\n${x}\nDear Hana Aziz,`), null); assert.equal(end(E, `${x}\nPolicy number: OL-88203\nDear Hana Aziz,`), null); });
  await test("a letter on file without a number ends nothing", () => assert.equal(printedEarlyEnd([{ text: E }], { number: null }), null));

  // TE2 round 159 #1: a policy the household cancelled itself.
  const REFUND = "A refund of S$213.00 will be credited to your account.";
  for (const text of [`We have cancelled your policy at your request.\nYour policy ended on 30/11/2026.\n${REFUND}`, "Your policy was cancelled on 30/11/2026 at your request.", "As you asked, we cancelled your policy from 30/11/2026.", "Your policy was terminated on 30/11/2026 as you requested.", "We confirm the cancellation of your policy with effect from 30/11/2026.",
    "We confirm the cancellation of your policy OL-88203 at your request with effect from 30/11/2026.", "At your request, your policy OL-88203 has been cancelled with effect from 30/11/2026.", "Cancellation of your policy\nThank you.\nWe received your request dated 25/11/2026 to cancel your policy.\nWe have cancelled your policy from 30/11/2026.\nClaims can still be made for treatment before that date.\nWe are sorry to see you go."])
    await test(`cancelled: ${text}`, () => { const e = end(text); assert.equal(e?.on, "30/11/2026"); assert.equal(e?.cancelled, true); assert.match(e!.sentence, /30\/11\/2026/); });
  for (const [text, by] of [["Your policy is cancelled from 30/11/2026.", 1], ["Your policy OL-88203 is cancelled at your request with effect from 30/11/2026.", 1], ["We have cancelled your policy at your request.\nCancellation date: 30/11/2026", 0],
    ["Date of cancellation: 30/11/2026\nWe confirm the cancellation of your policy OL-88203.", 0], ["We have processed your cancellation request.\nYour policy is cancelled from 30/11/2026.", 1]] as const)
    await test(`cancelled, more wordings: ${text}`, () => { const e = end(text); assert.equal(e?.on, "30/11/2026"); assert.equal(e?.cancelled, true); if (by) { assert.match(e!.sentence, /30\/11\/2026/); assert.equal(e!.dayLine, undefined); } else assert.match(e!.dayLine!, /^(?:Cancellation date|Date of cancellation): 30\/11\/2026$/); });
  await test("Policy dates quotes the letter's day line with its sentence (TE2 round 170 #2)", () => assert.match(readFileSync("lib/policies/policy-dates-load.ts", "utf8"), /sentences: \[end\.sentence, \.\.\.\(end\.dayLine \? \[end\.dayLine\] : \[\]\)\]/));
  for (const text of ["Cancellation date: 30/11/2026", "Your policy is cancelled.", "Your policy is cancelled from 30/11/2026 unless you pay.", "Your policy is cancelled if you do not pay by 30/11/2026.", "We have processed your cancellation request.", "We have cancelled your policy from 30/11/2026.\nCancellation date: 31/12/2026",
    "Your policy ended on 30/11/2026.\nCancellation date: 30/11/2026", "Your travel policy is cancelled from 30/11/2026.", "Your rider is cancelled from 30/11/2026."]) await test(`not cancelled: ${text}`, () => assert.equal(end(text), null));
  // TE2 round 203: the day cover stopped in its own sentence, and the policy called by its name or kind.
  const NAMED = "Insured person: Omar Aziz\n";
  for (const [text, line] of [["As you asked, we have cancelled your policy.\nYour cover ended on 30/11/2026.\nWe will refund S$76.00 to your bank account.", "Your cover ended on 30/11/2026."], ["We have cancelled your policy.\nYour last day of cover was 30/11/2026.", "Your last day of cover was 30/11/2026."],
    ["We have cancelled your policy.\nYou are no longer covered from 30/11/2026.", "You are no longer covered from 30/11/2026."], ["We cancelled your policy on 05/11/2026.\nYour cover ended on Monday, 30/11/2026 at midnight.", "Your cover ended on Monday, 30/11/2026 at midnight."]] as const)
    await test(`cancelled, with the day cover stopped: ${text}`, () => { const e = end(NAMED + text); assert.deepEqual([e?.on, e?.cancelled, e?.dayLine], ["30/11/2026", true, line]); });
  for (const text of ["At your request, policy OL-88203 was cancelled on 30/11/2026.", "Your Osprey Family Term plan was cancelled on 30/11/2026.", "We have cancelled your life insurance from 30/11/2026.", "This is to confirm that your insurance has been cancelled from 30/11/2026.", "Your policy was cancelled on 30/11/2026.\nNo further premiums will be collected.", "We have cancelled Osprey Family Term from 30/11/2026.", "Your Osprey Family Term insurance was cancelled on 30/11/2026."])
    await test(`cancelled, called by its name or kind: ${text}`, () => { const e = end(NAMED + text); assert.deepEqual([e?.on, e?.cancelled, e?.sentence], ["30/11/2026", true, text.split("\n")[0]]); });
  for (const text of ["Your cover ended on 30/11/2026.", "Omar Aziz's cover ended on 30/11/2026.", "We have cancelled your policy.\nOmar Aziz's cover ended on 30/11/2026.", "We have cancelled your GIRO arrangement.\nYour cover ended on 30/11/2026.", "Your dental cover was cancelled on 30/11/2026.", "Your car insurance was cancelled on 30/11/2026.", "Policy ZZ-99999 was cancelled on 30/11/2026.",
    "Your Osprey Family Term Accident was cancelled on 30/11/2026.", "We have cancelled your policy.\nYour cover ended on 30/11/2026.\nWe have withdrawn this cancellation.", "We have cancelled your insurance claim from 30/11/2026.", "We have cancelled your policy from 31/01/2027.\nYour cover ended on 30/11/2026.", "We have cancelled your policy.\nYour cover will end on 30/11/2026."])
    await test(`not cancelled, with a day: ${text}`, () => assert.equal(end(NAMED + text), null));
  for (const extra of ["Thank you for being our customer.", "You can no longer claim for treatment after this date.", "Claims for treatment before this date can still be sent to us.", "If you did not ask for this, please contact us.", "Please cancel your GIRO arrangement with your bank."]) await test(`an ordinary line beside it: ${extra}`, () => assert.equal(end(`About your policy\nWe have cancelled your policy.\nYour cover ended on 30/11/2026.\n${extra}`)?.on, "30/11/2026"));
  await test("days that agree are one end, on the later", () => assert.equal(end("We have cancelled your policy.\nYour cover ended on 30/11/2026.\nYou are no longer covered from 01/12/2026.")?.on, "01/12/2026"));
  // Critic on #1599: one kind of a package, or a kind that is only the insurer's own word, is not the policy.
  const of = (product: string, insurer: string, text: string) => printedEarlyEnd([{ text: `Policy number: OL-88203\n${text}` }], { number: "OL-88203", insurer, products: [product] })?.on ?? null;
  for (const [product, insurer, kind, ends] of [["Fern Car and Home", "Fern", "car insurance", false], ["Fern Car and Home", "Fern", "home insurance", false], ["Fern Car and Home", "Fern", "policy", true], ["Fern Car and Home", "Fern", "Fern Car and Home", true], ["Travel Medical Plus", "Fern", "medical insurance", false], ["Heron Life Hospital Plan", "Heron Life", "life insurance", false], ["Heron Life Hospital Plan", "Heron Life", "hospital plan", true], ["Fern Motor", "Fern", "car insurance", true], ["Fern Hospital and Dental", "Fern", "hospital plan", false], ["Fern Home & Accident", "Fern", "home insurance", false], ["Fern Hospital Care", "Fern", "Fern Hospital Care policy OL-88203", true]] as const)
    await test(`${product}: your ${kind}`, () => assert.equal(of(product, insurer, `Your ${kind} was cancelled on 30/11/2026.`), ends ? "30/11/2026" : null));
  await test("a letter naming one of several insured people", () => { assert.deepEqual(end(NAMED + "Your policy was cancelled on 30/11/2026.")?.insured, ["Omar Aziz"]); assert.equal(end(`Life assured: Omar Aziz\n${PAID}\nThe policy has now ended.`)?.insured, undefined); assert.deepEqual([namesEveryone(["Omar Aziz"], ["Omar Aziz"]), namesEveryone(["Omar Aziz"], ["Omar Aziz", "Hana Aziz"]), namesEveryone([], ["Omar Aziz", "Hana Aziz"])], [true, false, true]); });
  await test("an end that isn't a cancellation is not called one", () => assert.equal(end(`Your policy ended on 10/12/2026.\n${REFUND}`)?.cancelled, undefined));
  for (const text of ["We have cancelled your policy at your request.", "We have received your request dated 25/11/2026 to cancel your policy.", "Your policy will be cancelled on 30/11/2026 at your request.", "We have not cancelled your policy.", "If you ask, we cancel your policy from 30/11/2026.", "You asked us to cancel your policy from 30/11/2026.", "We cancelled your rider from 30/11/2026.", "We have cancelled your GIRO for your policy from 30/11/2026.",
    "We have cancelled your policy ZZ-99999 from 30/11/2026.", "We have cancelled your policy from 30/11/2026 for Omar Aziz only.", "We have cancelled your policy from 30/11/2026 and issued a new one.", "Your policy was cancelled on 30/11/2026 at your request.\nYour policy ended on 31/12/2026.", "Your policy was cancelled on 30/11/2026 at your request.\nWe have since put it back in force.", "We confirm the cancellation of your request to end your policy from 30/11/2026.", "Your policy was cancelled on 30/11/2026 in error.",
    "We confirm the cancellation of your policy loan with effect from 30/11/2026.", "Your policy was cancelled on 30/11/2026 at your request.\nYour new policy starts on 01/12/2026."])
    await test(`not cancelled: ${text}`, () => assert.equal(end(text), null));

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("paid-out policy: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const ids = Array.from({ length: 40 }, () => randomUUID());
    let used = 0;
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { endedDocuments, loadPolicyDates } = await import("@/lib/policies/policy-dates-load");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    async function household(o: { letter: string; role?: string; start?: string | null; renewed?: string; number?: string; second?: string; both?: boolean }) {
      const id = ids[used++], user = randomUUID(), start = o.start === undefined ? day(-3000) : o.start;
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household paid out')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Omar Aziz','spouse') RETURNING id", [id])).rows[0].id;
      if (o.both) await query("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Hana Aziz','self')", [id]);
      const add = async (role: string, product: string, number: string, text: string, sum: number | null, from: string | null, to: string | null) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
          VALUES($1,$2,$3,$4,'Example Life Co',$5,'Life',$6,$6,'ready','scan_clean',$7,$8,$9,$10)`, [pid, id, member, product, number, `${pid}.pdf`, sum != null, role, sum != null ? 95 : 40, from]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        if (o.both && sum != null && product.includes("Heron")) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) SELECT $1,f.id,$2,'upload' FROM family_members f WHERE f.account_id=$2 AND f.display_name='Hana Aziz'", [pid, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        if (sum != null) {
          const quote = `Sum Assured S$${sum.toLocaleString("en-US")}`;
          await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ pages: [], document: {
            document: { kind: "personal_proof", product, insurer: "Example Life Co", namedPeople: ["Omar Aziz"], plan: null, periodFrom: from, periodTo: to }, benefits: [],
            covers: [{ person: "Omar Aziz", product, cover: "Death", plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote }] } }), PROMPT_VERSION]);
          await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
            VALUES($1,$2,$3,'Death',$4,'SGD',$5,1,$6,true,true)`, [id, pid, member, sum, product, quote]);
        }
      };
      const schedule = (product: string, number: string, sum: string, from: string | null, to: string) => `Policy Schedule\n${product}\nPolicy no. ${number}\nLife Assured: Omar Aziz\n${sum}\n${from ? `Cover starts: ${printed(from)}\n` : ""}Cover ends: ${printed(to)}`;
      await add("personal_schedule", "Heron Family Term", "HF-882031", schedule("Heron Family Term", "HF-882031", "Sum Assured S$250,000", start, day(5600)), 250000, start, day(5600));
      await add("personal_schedule", "Kestrel Term", "KT-104455", schedule("Kestrel Term", "KT-104455", "Sum Assured S$50,000", day(-900), day(4000)), 50000, day(-900), day(4000));
      if (o.renewed) await add("personal_schedule", "Heron Family Term", "HF-882031", schedule("Heron Family Term", "HF-882031", "Sum Assured S$250,000", o.renewed, day(5600)), 250000, o.renewed, day(5600));
      const number = o.number ?? "HF-882031";
      await add(o.role ?? "insurer_letter", "Heron Family Term", number, `Example Life Co\nPolicy no. ${number}\nDear Hana Aziz,\n${o.letter}`, null, null, null);
      if (o.second) await add("insurer_letter", "Heron Family Term", "HF-882031", `Example Life Co\nPolicy no. HF-882031\n${o.second}`, null, null, null);
      process.env.DEV_ACCOUNT_ID = user;
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string; amount: number | null }[] };
      const page = await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=Death`))).json() as { confirmed: { amount: string | null }[] };
      const dates = (await loadPolicyDates(id, member)).policies.find((p) => p.name.includes("Heron"));
      return { home: home.coverages.find((c) => c.category === "Death")?.amount ?? null, page: page.confirmed.map((c) => Number(c.amount)).sort((a, b) => a - b), state: dates?.state, early: dates?.endedPrinted?.early, ended: await endedDocuments(id, member).then((e) => (dates?.endedPrinted?.cancelled ? e.cancelled : e.ended)?.size ?? 0) };
    }
    const on = printed(day(-15)), CLAIM = `We have accepted your claim for the death of Omar Aziz.\nWe paid S$250,000 to your bank account on ${on}.`;
    const over = { home: 50000, page: [50000], state: "ended", early: true }, on_ = { home: 300000, page: [50000, 250000] };
    const seen = (h: Awaited<ReturnType<typeof household>>) => ({ home: h.home, page: h.page });
    try {
      for (const letter of [`${CLAIM}\nThe policy has now ended and no more premiums are due.`, `Your policy ended on ${on}.`, `Your policy has therefore come to an end on ${on}.`, `Plan: Heron Family Term\nYour policy came to an end on ${on}.`,
        `We have cancelled your policy at your request.\nA refund of S$213.00 will be credited to your account.\nYour policy ended on ${on}.`, `As you asked, we cancelled your policy from ${on}.`, `We confirm the cancellation of your policy with effect from ${on}.`,
        `As you asked, we have cancelled your policy.\nYour cover ended on ${on}.\nWe will refund S$76.00 to your bank account.`, `Your Heron Family Term was cancelled on ${on}.`, `We have cancelled your insurance from ${on}.`, `Your policy is cancelled from ${on}.`, `We confirm the cancellation of your policy.\nCancellation date: ${on}`])
        await test(`off Home, Coverage and Premiums: ${letter.split("\n").at(-1)}`, async () => { const h = await household({ letter }); assert.deepEqual({ ...seen(h), state: h.state, early: h.early }, over); assert.ok(h.ended > 0); });
      for (const [what, o] of [["the letter gives no day and no claim", { letter: "The policy has now ended." }], ["they only asked to cancel", { letter: `We have received your request dated ${on} to cancel your policy.` }], ["it is cancelled from a day still to come", { letter: `Your policy is cancelled from ${printed(day(20))}.` }], ["cover stops on a day still to come", { letter: `We have cancelled your policy.\nYour cover ended on ${printed(day(20))}.` }], ["only a cover's end is printed", { letter: `Your cover ended on ${on}.` }], ["the day is still to come", { letter: `Your policy ended on ${printed(day(20))}.` }], ["the letter is about another policy number", { letter: `Your policy ended on ${on}.`, number: "HF-999999" }],
        ["the words are in a wording", { letter: `Your policy ended on ${on}.`, role: "policy_wording" }], ["the schedule started after that day", { letter: `Your policy ended on ${on}.`, start: day(-5) }]] as const)
        await test(`stays when ${what}`, async () => assert.deepEqual(seen(await household(o)), on_));
      for (const second of [`Your policy has been reinstated from ${printed(day(-5))}.`, "Your policy has not ended.", "That letter was wrong. Your policy is active.", "Please ignore that letter.", `Our letter saying your policy ended on ${on} was sent in error. Your policy remains in force.`, `${printed(day(-3))}\nWe received your premium of S$80.00 on ${printed(day(-4))}. Your policy is in force.`])
        await test(`stays when another letter says: ${second}`, async () => assert.deepEqual(seen(await household({ letter: `Your policy ended on ${on}.`, second })), on_));
      await test("an older letter saying it is in force changes nothing", async () => assert.deepEqual(seen(await household({ letter: `Your policy ended on ${on}.`, second: `${printed(day(-400))}\nYour policy is in force.` })), { home: 50000, page: [50000] }));
      const ONE = { letter: `Insured person: Omar Aziz\nWe have cancelled your policy from ${on}.` };
      await test("the title \"Your policy is cancelled\" over the letter's own day (TE2 round 209)", async () => assert.equal((await household({ letter: `Your policy is cancelled\nWe have cancelled your policy at your request.\nYour cover ended on ${on}.` })).state, "ended"));
      await test("that title alone ends nothing", async () => assert.deepEqual(seen(await household({ letter: `Your policy is cancelled\nYour cover ended on ${on}.` })), on_));
      await test("a list that names everyone insured ends a joint policy", async () => assert.equal((await household({ letter: `Insured persons: Omar Aziz, Hana Aziz\nWe have cancelled your policy from ${on}.`, both: true })).state, "ended"));
      for (const list of ["Insured persons: Omar Aziz, hospital part", "Insured persons: Omar Aziz and Lena Aziz"]) await test(`left on: ${list}`, async () => assert.notEqual((await household({ letter: `${list}\nWe have cancelled your policy from ${on}.`, both: true })).state, "ended"));
      await test("a letter naming its one insured person ends it", async () => assert.equal((await household(ONE)).state, "ended"));
      await test("a letter naming one of two insured people leaves it on", async () => assert.notEqual((await household({ ...ONE, both: true })).state, "ended"));
      await test("stays on a rider's letter under the same number", async () => assert.deepEqual(seen(await household({ letter: `Plan: Critical Illness Rider\nWe paid the critical illness benefit of S$50,000 on ${on}.\nYour plan has now ended.` })), on_));
      await test("stays when a later schedule of the policy is on file", async () => assert.notEqual((await household({ letter: `Your policy ended on ${on}.`, renewed: day(-10) })).state, "ended"));
    } finally {
      for (const a of ids) { await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
    }
  }
  console.log(`paid-out policy: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
