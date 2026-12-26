/** "An early stage payment is taken off the major stage amount." stands with both amounts on Coverage and Schedule, which listed
 * S$30,000 and S$120,000 with nothing between them (TE2 round 199). Pure cases, then both pages on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run benefit-table:taken-off-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { tableDisplay } from "@/lib/coverage/table-figures";
import { takenOffFor, takenOffSentences } from "@/lib/benefit-table/taken-off";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const EARLY = "Early stage critical illness", MAJOR = "Major stage critical illness", DEATH = "Death benefit", NAMES = [EARLY, MAJOR, DEATH, "Terminal illness"];
const SAID = "An early stage payment is taken off the major stage amount.";
const on = (sentence: string, names = NAMES) => names.filter((n) => takenOffFor(n, names, takenOffSentences([{ text: `Policy Schedule\n${sentence}` }])).length);

async function main() {
  await test("both benefits the sentence names, and no other", () => {
    for (const s of [SAID, "Any early stage claim reduces the major stage benefit.", "The major stage amount is reduced by any early stage payment we have made.", "Early stage payments will be deducted from the major stage sum insured.", "Any amount paid for early stage critical illness will reduce the major stage amount."]) assert.deepEqual(on(s), [EARLY, MAJOR], s);
    assert.deepEqual(on("A terminal illness payment is an advance of the death benefit."), [DEATH, "Terminal illness"]);
    assert.deepEqual(on("Critical illness payments are taken off the death benefit."), [EARLY, MAJOR, DEATH]);
  });
  await test("nothing where a side is not listed, or it says something else", () => {
    for (const s of ["An early stage payment is not taken off the major stage amount.", "An early stage payment is taken off the hospital amount.", "The premium is taken off the death benefit.", "Any loan is deducted from the death benefit.", "An early stage payment is taken off the major stage amount if you are over 65.", "Any claim reduces the sum insured.",
      "Early stage critical illness is included in this plan.", "Your spouse's early stage payment is taken off the major stage amount.", "An early stage payment of S$30,000 is taken off the major stage amount."]) assert.deepEqual(on(s), [], s);
  });
  await test("a benefit whose name says more than the sentence is another benefit (TE2 on #1606)", () => {
    const CI = "Critical illness benefit", ACC = "Accidental death benefit";
    assert.deepEqual(on("Any critical illness payment is taken off the death benefit.", [DEATH, ACC, CI, "Early critical illness benefit"]), [DEATH, CI]);
    assert.deepEqual(on("Any critical illness payment is taken off the death benefit.", [ACC, CI]), []);
    assert.deepEqual(on("Any surgery payment is taken off the hospital limit.", ["Surgery", "Hospital cash"]), []);
    assert.deepEqual(on("Any critical illness payment is taken off the death benefit.", [DEATH, "Child critical illness", "Critical illness waiver of premium"]), []);
  });
  await test("quoted with the sentence that changes it, and not under a line that says whose or which (Critic on #1606)", () => {
    const said = (text: string) => takenOffSentences([{ text }], { product: "Tern Rider Care", people: ["Omar Aziz"] }).map((x) => x.sentence);
    for (const next of ["This does not apply if you have the Restore rider.", "However, the first claim is not taken off.", "This applies to Plan B only.", "If you have the Restore rider, this does not apply.", "The Restore rider removes this reduction.", "Plan B pays each stage in full.", "In Plan A both are paid in full.", "Customers with the Restore rider keep the full amount.", "You keep the full major stage amount if you have the Restore rider.", "Gold members keep both amounts.", "Omar Aziz is paid both amounts.", "There is one exception. Gold members are paid in January.", "Both amounts are paid from 1 January 2028.", "The reduction ends when you turn 65."]) for (const gap of [" ", "\n"]) assert.deepEqual(said(`${SAID}${gap}${next}\nThis plan has no cash value.`), [`${SAID} ${next}`], next);
    for (const above of ["Plan B only:", "Under Plan B:", "For your spouse:", "Before 2024:", "This is no longer the case:", "Optional Restore rider", "Restore Option", "The following applies only to Plan B.", "For Plan B only.", "This section is for the Restore rider.", "Omar Aziz", "The following applies to Gold members only.", "Under the Gold plan the following applies.", "Conditions for Gold members:", "Basic plan", "For Omar Aziz only.", "Omar Aziz's cover", "The following does not apply to you.", "The rule below ended on 1 January 2025."]) assert.deepEqual(said(`${above}\n${SAID}`), [], above);
    for (const above of ["Major stage critical illness: S$120,000", "Notes", "Notes:", "Important notes:", "How your benefits work together:", "Your plan", "Before you claim", "Tern Rider Care", "Your plan pays each stage once."]) assert.deepEqual(said(`${above}\n${SAID}\nThis policy has no cash value.`), [SAID], above);
    for (const next of ["Your premium must be paid in full.", "The Restore rider costs S$90 a year.", "Claims are paid within 30 days."]) assert.deepEqual(said(`${SAID}\n${next}`), [SAID], next);
    assert.equal(takenOffSentences([{ text: `Tern Critical Care Plan\n${SAID}` }], { product: "Tern Critical Care Plan" }).length, 1, "the product's own title");
    assert.deepEqual(said("Hospital cash is paid from the hospital stay."), []);
  });
  await test("Home's card keeps the amount it had", () => {
    const row = (conditions: string[], quoted?: string[]) => ({ ...(quoted ? { quoted } : {}), figure: { kind: "printed", amount: 200000, currency: "SGD", unit: "lump_sum" }, pays: "amount", benefit: DEATH, conditions } as never);
    assert.ok(tableDisplay([row([])])); const said = "Critical illness payments are taken off the death benefit.";
    assert.equal(tableDisplay([row([said], [said])]), tableDisplay([row([])])); assert.equal(tableDisplay([row([said], [said]), row([])]), tableDisplay([row([])]));
    // A condition the reading gave counts whole, as before: the limit in it is never lost (Critic).
    for (const own of [`${said} Maximum 2 claims.`, `${said} Only for accidents.`]) { assert.equal(tableDisplay([row([own])]), null, own); assert.equal(tableDisplay([row([said, own], [said])]), null, own); }
    assert.equal(tableDisplay([row([said, "Only for accidents."], [said])]), tableDisplay([row(["Only for accidents."])]));
  });
  await test("other ways insurers write it", () => {
    for (const s of ["We will deduct any early stage payment from the major stage amount.", "If we pay the early stage benefit, the major stage benefit is reduced by that amount.", "If we have paid the early stage benefit, the major stage benefit will be reduced by the same amount."]) assert.deepEqual(on(s), [EARLY, MAJOR], s);
    assert.deepEqual(on("The critical illness benefit accelerates the death benefit.", [DEATH, "Critical illness benefit"]), [DEATH, "Critical illness benefit"]);
    for (const s of ["We will not deduct any early stage payment from the major stage amount.", "We will deduct any early stage premium from the major stage amount.", "If we pay the early stage benefit, the major stage benefit is not reduced by that amount.", "If you pay the early stage premium, the major stage benefit is reduced by that amount."]) assert.deepEqual(on(s), [], s);
  });
  await test("what is paid instead in the first years stands with the benefit it names (TE2 round 201)", () => {
    const names = ["Funeral benefit", DEATH, "Accidental death benefit", "Terminal illness"];
    for (const [s, name] of [["In the first 2 years we return the premiums you paid instead of the funeral benefit.", names[0]], ["During the first two policy years, we will refund the premiums paid, not the death benefit.", DEATH], ["If you die in the first 2 years, we return the premiums you paid instead of the death benefit.", DEATH],
      ["We will return the premiums you paid instead of the funeral benefit in the first 2 years.", names[0]], ["If you die in the first year, we refund your premiums plus 10% interest, not the death benefit, unless you die in an accident.", DEATH]]) assert.deepEqual(on(s, names), [name], s);
    for (const s of ["In the first 2 years we return the premiums you paid.", "If you die in the first 2 years, we return the premiums you paid.", "If you cancel in the first 14 days, we return the premiums you paid.", "In the first 2 years we do not return the premiums you paid instead of the funeral benefit.", "We return the premiums you paid instead of the funeral benefit."]) assert.deepEqual(on(s, names), [], s);
    const first = "In the first 2 years we return the premiums you paid instead of the death benefit.";
    assert.deepEqual(takenOffSentences([{ text: `Plan B only:\n${first}` }]), []);
    for (const above of ["Suicide", "This is about suicide.", "Death by accident", "Pre-existing illness"]) assert.deepEqual(takenOffSentences([{ text: `${above}\n${first}` }]), [], above);
    assert.equal(takenOffSentences([{ text: `Accidental death benefit: S$50,000\n${first}` }]).length, 1);
    for (const more of ["If you die in an accident, we pay the death benefit.", "Death by accident is paid from day one.", "Accidental deaths are covered from the start.", "Policies that replaced an older one are not affected."]) assert.deepEqual(takenOffFor(DEATH, names, takenOffSentences([{ text: `${first}\n${more}` }])), [`${first} ${more}`]);
    assert.deepEqual(takenOffFor(DEATH, names, takenOffSentences([{ text: `${first}\nAccidental death benefit: S$50,000` }])), [first]);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("taken off: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route");
    const pages = async (more: string, listedRows?: [string, number, string][]) => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), product = "Tern Critical Care", person = "Noor Aziz", number = "TC-4418-2", rows: [string, number, string][] = listedRows ?? [[EARLY, 30000, `${EARLY}: S$30,000`], [MAJOR, 120000, `${MAJOR}: S$120,000`]];
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household taken off')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, person])).rows[0].id;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Tern Life',$5,'Critical Illness',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: ${person}\n${rows.map((r) => r[2]).join("\n")}\n${more}`]);
      const document = { document: { kind: "personal_proof", product, insurer: "Tern Life", namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
        covers: rows.map((r) => ({ person, product, cover: r[0], plan: null, riderOf: null, policyNumber: number, sumInsured: r[1], asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: r[2] })),
        benefits: rows.map((r, i) => ({ section: null, column: null, benefit: r[0], pays: "amount", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: r[2], _link: i })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,'fixed',$4,'SGD',1,$5)", [id, pid, r[0], r[1], r[2]]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; pays: string; conditions: string[] }[] };
      if (process.env.SHOW) console.log(renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed.benefits);
      return { shown: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed: listed.benefits };
    };
    await test("on Coverage and on Schedule, with both amounts as printed", async () => {
      const { shown, listed } = await pages(SAID);
      assert.equal(shown.split(SAID).length, 3, shown); assert.match(shown, /S\$30,000/); assert.match(shown, /S\$120,000/);
      assert.deepEqual(listed.map((b) => [b.benefitName, b.conditions]), [[EARLY, [SAID]], [MAJOR, [SAID]]]);
    });
    await test("a new funeral plan: the first years' sentence on both pages", async () => {
      const said = "In the first 2 years we return the premiums you paid instead of the funeral benefit.";
      const { shown, listed } = await pages(said, [["Funeral benefit", 10000, "Funeral benefit: S$10,000"]]);
      assert.ok(shown.includes(said), shown); assert.match(shown, /S\$10,000/); assert.deepEqual(listed.map((b) => b.conditions), [[said]]);
    });
    await test("control: a schedule without that sentence says nothing", async () => {
      const { shown, listed } = await pages("Early stage critical illness is part of this plan.");
      assert.doesNotMatch(shown, /taken off|part of this plan/); assert.ok(listed.every((b) => !b.conditions.length));
    });
  }
  console.log(`taken off: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
