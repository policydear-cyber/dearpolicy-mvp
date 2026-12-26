/** "Payments start after you have been unable to work for 60 days." was on no page beside "75% of your average monthly income", and that row
 * said "up to S$6,000 a month" and then "a maximum applies, but it was not captured" (TE2 round 202). Pure cases, then Coverage, Schedule and
 * Home on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run benefit-table:income-wait-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { printedMost } from "@/lib/benefit-table/assemble";
import { takenOffFor, takenOffSentences } from "@/lib/benefit-table/taken-off";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const NAMES = ["Income protection", "Monthly disability benefit", "Hospital income", "Total and permanent disability", "Death benefit"];
const on = (text: string) => { const said = takenOffSentences([{ text }]); return NAMES.filter((n) => takenOffFor(n, [n], said).length); };
const SAID = "Payments start after you have been unable to work for 60 days.";

async function main() {
  await test("the wait stands with what pays income, never a hospital's daily cash or a lump sum", () => {
    for (const s of [SAID, "You must be off work for 30 days before we pay.", "Deferred period: 90 days", "Deferment period 6 months", "We do not pay for the first 14 days you are off work.", "We start paying once you are unable to work for at least 60 days in a row.", "Your monthly benefit starts after you have been disabled for 90 days.", "Waiting period before payments start: 60 days", "Benefits are payable from the 91st day of disability."]) assert.deepEqual(on(`Notes\n${s}`), NAMES.slice(0, 2), s);
  });
  await test("another wait, another plan, or two different waits are left alone", () => {
    for (const s of ["Payments start after you have been in hospital for 3 days.", "We pay after you have been unable to work.", "Plan B only:\nDeferred period: 90 days", "Restore rider\nDeferred period: 90 days", "Deferred period: 90 days\nDeferred period: 30 days", "Payments do not start after you have been unable to work for 60 days."]) assert.deepEqual(on(s), [], s);
  });
  await test("a wait under a cause, a group or an example is not the whole benefit's, and what changes it goes with it (Critic on #1617)", () => {
    const one = ["Income protection"], got = (text: string) => takenOffFor("Income protection", one, takenOffSentences([{ text }]));
    for (const above of ["Accident", "Illness", "Mental illness", "Pregnancy", "Back pain", "If you are self-employed", "Example", "Waiver of premium", "This section is for foreign workers.", "Class: foreign workers", "Plan B: S$500 a day"]) for (const s of [SAID, "Deferred period: 90 days"]) assert.deepEqual(got(`${above}\n${s}`), [], above);
    for (const above of ["Notes:", "Income protection", "Income protection: S$3,000 a month", "Critical illness: S$50,000", "Policy number: AB-12", "Plan: Tern Income Care", "Plan name: Gold", "Plan type: Income", "Group: Tern Pte Ltd", "Group policy no: 123", "Class: 2", "The monthly benefit is for up to 24 months."]) assert.deepEqual(got(`${above}\n${SAID}`), [SAID], above);
    for (const more of ["If you are hurt in an accident, payments start from day one.", "For accidents, 7 days.", "Accident: 7 days", "For mental illness it is 180 days.", "There is no wait for accidents.", "If you are in hospital there is no deferred period.", "(illness only)", "This does not apply to accidents."]) assert.deepEqual(got(`Notes:\n${SAID}\n${more}`), [`${SAID} ${more}`], more);
    for (const more of ["Payments are made monthly.", "Payments stop at age 65."]) assert.deepEqual(got(`Notes:\n${SAID}\n${more}`), [SAID], more);
    assert.deepEqual(got("Notes:\nDeferred period: 90 days\nPayments are made monthly.\nPayments start after you have been unable to work for 90 days."), ["Deferred period: 90 days"]);
  });
  await test("a wait kept back by its heading still counts as a second wait (Critic on #1617)", () => {
    const got = (text: string, names = ["Income protection"]) => names.map((n) => takenOffFor(n, names, takenOffSentences([{ text }])));
    for (const above of ["Accident", "Plan B", "If you are self-employed", "Mental illness:", "Accident weekly income"]) {
      assert.deepEqual(got(`Notes:\nDeferred period: 90 days\n${above}\nDeferred period: 14 days`), [[]], above);
      assert.deepEqual(got(`${above}\nDeferred period: 14 days\nIncome protection\nDeferred period: 90 days`), [[]], above);
    }
    assert.deepEqual(got("Income protection\nDeferred period: 90 days\nAccident weekly income\nDeferred period: 14 days", ["Income protection", "Accident weekly income"]), [["Deferred period: 90 days"], []]);
    assert.deepEqual(got("Income protection\nDeferred period: 90 days\nIncome protection\nDeferred period: 14 days", ["Income protection", "Accident weekly income"]), [[], []]);
    for (const above of ["Waiting period", "When we pay", "Policy Schedule", "Your benefits", "Waiting period:"]) assert.deepEqual(got(`${above}\n${SAID}`), [[SAID]], above);
    for (const more of ["We waive this for cancer.", "A longer wait applies to stress."]) assert.deepEqual(got(`Notes:\n${SAID}\n${more}`), [[`${SAID} ${more}`]], more);
    for (const more of ["Free look period: 14 days", "Grace period: 30 days"]) assert.deepEqual(got(`Notes:\n${SAID}\n${more}`), [[SAID]], more);
  });
  await test("another listed benefit's own wait leaves the income benefit's alone (Critic on #1617)", () => {
    const others = ["Total and permanent disability", "Waiver of premium", "Hospital income"];
    for (const other of others) {
      const said = takenOffSentences([{ text: `Income protection\nDeferred period: 90 days\n${other}\nDeferred period: 14 days` }]);
      assert.deepEqual(takenOffFor("Income protection", ["Income protection", other], said), ["Deferred period: 90 days"], other);
      assert.deepEqual(takenOffFor("Income protection", ["Income protection"], said), [], `${other}, not listed`);
      assert.deepEqual(takenOffFor(other, ["Income protection", other], said), [], other);
    }
  });
  await test("of two income benefits only the one named above has it, and never a lump sum", () => {
    const two = ["Income protection", "Accident weekly income"], said = takenOffSentences([{ text: "Income protection\nDeferred period: 90 days\nAccident weekly income" }]);
    assert.deepEqual(two.map((n) => takenOffFor(n, two, said)), [["Deferred period: 90 days"], []]);
    assert.deepEqual(takenOffFor("Disability benefit", ["Disability benefit"], takenOffSentences([{ text: "Notes:\nDeferment period: 6 months" }]), { line: "Disability benefit: S$100,000 lump sum" }), []);
  });
  await test("the maximum is the one its own line prints for that share", () => {
    for (const [line, most] of [["Income: 75% of your average monthly income, up to S$6,000 a month", "up to S$6,000 a month"], ["Income: 75% of salary (maximum of S$6,000 per month)", "maximum of S$6,000 per month"], ["Surgery: 10% of the bill, capped at US$15,000.", "capped at US$15,000"]]) assert.equal(printedMost(line, line.includes("75") ? 75 : 10), most, line);
    for (const line of ["Income: 75% of salary, you pay up to S$500", "Income: 75% of salary, spouse up to S$3,000 a month", "Income: 75% of salary plus up to S$500 a month", "Income: 75% of salary, not up to S$6,000 a month", "Income: 75% of salary, up to S$6,000 a month or S$72,000 a year", "Income: 75% of salary up to 24 months", "Income: up to S$6,000 a month, 75% of salary", "75% of salary, 50% after a year, up to S$6,000", "Income: 75% of salary; death up to S$6,000", "Income: 75% of salary, up to S$6,000 for spouse", "Income: 60% of salary, up to S$6,000"]) assert.equal(printedMost(line, 75), null, line);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("income wait: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route"), { GET: home } = await import("@/app/api/dashboard/route");
    const pages = async (more: string, rows: [string, number, string, string, string | null][]) => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), product = "Tern Income Care", person = "Noor Aziz", number = "TC-4418-2";
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household income wait')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, person])).rows[0].id;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Tern Life',$5,'Income',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: ${person}\n${rows.map((r) => r[2]).join("\n")}\n${more}`]);
      const document = { document: { kind: "personal_proof", product, insurer: "Tern Life", namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
        covers: rows.map((r) => ({ person, product, cover: r[0], plan: null, riderOf: null, policyNumber: number, sumInsured: r[3] === "amount" ? r[1] : null, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: r[2] })),
        benefits: rows.map((r, i) => ({ section: null, column: null, benefit: r[0], pays: r[3], value: r[1], period: r[4], basis: null, percentOf: r[3] === "percent" ? "printed_amount" : null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: r[2], _link: i })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,$6,$4,'SGD',1,$5)", [id, pid, r[0], r[1], r[2], r[3] === "percent" ? "percent" : "fixed"]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; pays: string; conditions: string[] }[] };
      const tiles = (await (await home(new NextRequest("http://localhost/api/dashboard"))).json()).coverages.find((c: { category: string }) => c.category === "Disability Income"); if (process.env.SHOW) console.log("HOME", JSON.stringify(tiles));
      if (process.env.SHOW) console.log(renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed.benefits);
      return { shown: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed: listed.benefits, tiles };
    };
    const INCOME: [string, number, string, string, string | null][] = [["Income protection", 75, "Income protection: 75% of your average monthly income, up to S$6,000 a month", "percent", null]];
    await test("Coverage and Schedule say when payments start, and the printed maximum once", async () => {
      const { shown, listed } = await pages(SAID, INCOME);
      assert.ok(shown.includes(SAID), shown); assert.doesNotMatch(shown, /not captured/); assert.equal(shown.split("up to S$6,000 a month").length, 2, shown);
      assert.deepEqual(listed.map((b) => b.conditions.filter((c) => c === SAID).length), [1]);
    });
    await test("control: without the sentence nothing is said, and Home's amount is the same either way", async () => {
      const rows: typeof INCOME = [["Disability income benefit", 3000, "Disability income benefit: S$3,000 per month", "per_period", "month"]], plain = await pages("Thank you.", rows), waits = await pages(SAID, rows);
      assert.doesNotMatch(plain.shown, /unable to work/); assert.ok(waits.shown.includes(SAID)); assert.equal(plain.tiles.displayAmount, "S$3,000 a month"); assert.deepEqual([waits.tiles.status, waits.tiles.amount, waits.tiles.displayAmount], [plain.tiles.status, plain.tiles.amount, plain.tiles.displayAmount]);
    });
  }
  console.log(`income wait: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
