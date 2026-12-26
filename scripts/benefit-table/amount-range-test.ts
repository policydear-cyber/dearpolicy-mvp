/** "Surgery: S$500 - S$5,000" and "between S$500 and S$5,000": one amount's two ends, not two plans' figures. The benefit was hidden
 * from Coverage (TE2 round 209). Pure cases, then both pages on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run benefit-table:amount-range-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { amountRange } from "@/lib/benefit-table/amount-range";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const range = (line: string, value = 5000, above = "Schedule of benefits", people: string[] = ["Nora Aziz", "Omar Aziz"], benefit = "Surgery") => {
  const r = amountRange(line.replace(/\s+/g, " "), benefit, `${above}\n${line}\nDental: S$300`, value, people);
  return r && [r.low, r.high];
};

async function main() {
  await test("one benefit's range, whichever end was read", () => {
    for (const l of ["Surgery: S$500 - S$5,000", "Surgery: S$500 \u2013 S$5,000", "Surgery: S$500-S$5,000", "Surgery: between S$500 and S$5,000", "Surgery: from US$500 to US$5,000", "Surgery S$500 to S$5,000 per procedure", "Surgery: We pay S$500 - S$5,000 depending on the operation", "Surgery S$500 - S$5,000 depending on the level of surgery", "2. Surgery: S$500 - S$5,000 per year."]) for (const v of [500, 5000]) assert.deepEqual(range(l, v), [500, 5000], l);
  });
  await test("two plans' or people's amounts on the line, a change, another currency or what the household pays is no range", () => {
    for (const l of ["Surgery S$500 S$5,000", "Surgery S$500 - S$5,000", "Surgery: S$500 | S$5,000", "Surgery: S$500 and S$5,000", "Surgery\tS$500\t-\tS$5,000", "Surgery:   S$500   -   S$5,000", "Surgery (Plan A - Plan B): S$500 - S$5,000", "Surgery: S$500 - S$5,000 (Basic - Premier)", "Surgery: S$500 - S$5,000 depending on your plan", "Surgery: Omar - Nora: S$500 - S$5,000", "Surgery: Omar Aziz S$500 - S$5,000",
      "Surgery: increased from S$500 to S$5,000", "Surgery: S$500 to S$5,000 from 1 January 2029", "Surgery: S$5,000 - S$500", "Surgery: S$500 - US$5,000", "Surgery: S$500 - S$5,000 S$10,000", "Surgery: you pay S$500 - S$5,000", "Surgery co-payment: S$500 - S$5,000", "Surgery: S$500 - S$5,000 co-payment", "Surgery: S$500 - S$5,000 not covered", "Surgery: not covered between S$500 and S$5,000", "Surgery: costs between S$500 and S$5,000 are paid in full", "Surgery: choose from S$500 - S$5,000"]) assert.equal(range(l), null, l);
    assert.equal(range("Surgery co-payment: S$500 - S$5,000", 5000, undefined, [], "Surgery co-payment"), null);
  });
  await test("under a heading that names plans, people, ages or years, or on a page of amounts by plan, it is not read", () => {
    for (const above of ["Benefit Basic Extra Top", "Benefits Plan A Plan B Plan C", "Benefits Plan A - Plan B", "Benefit\tBronze\tSilver\tGold", "Benefit Adult Child", "Benefit Year 1 Year 2 Year 3", "Benefit Nora Aziz Omar Aziz", "Benefit Omar Aziz - Nora Aziz", "Your plan: S$500", "The amount depends on the plan you chose."]) for (const l of ["Surgery: S$500 - S$5,000", "Surgery S$500 - S$5,000 per year"]) assert.equal(range(l, 5000, above), null, `${above} / ${l}`);
    for (const above of ["Insured: Nora Aziz", "Plan: Gold", "Child cover is not included."]) assert.deepEqual(range("Surgery: S$500 - S$5,000", 5000, above), [500, 5000], above);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("amount range: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route");
    const pages = async (lines: [string, number, string, string, string | null][]) => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), product = "Tern Health Care", person = "Noor Aziz", number = "TC-4418-2", rows = lines;
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household amount range')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, person])).rows[0].id;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Tern Life',$5,'Health',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: ${person}\n${rows.map((r) => r[2]).join("\n")}`]);
      const document = { document: { kind: "personal_proof", product, insurer: "Tern Life", namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
        covers: rows.map((r) => ({ person, product, cover: r[0], plan: null, riderOf: null, policyNumber: number, sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: r[2] })),
        benefits: rows.map((r, i) => ({ section: null, column: null, benefit: r[0], pays: r[3], value: r[1], period: r[4], basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: r[2], _link: i })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,'fixed',$4,'SGD',1,$5)", [id, pid, r[0], r[1], r[2]]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; pays: string; conditions: string[] }[] };
      if (process.env.SHOW) console.log(renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed.benefits);
      return { shown: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed: listed.benefits };
    };
    await test("on Coverage and on Schedule", async () => {
      const { shown, listed } = await pages([["Surgery", 5000, "Surgery: S$500 - S$5,000", "amount", null], ["Dental treatment", 200, "Dental treatment: between S$200 and S$900", "amount", null], ["Outpatient treatment", 2000, "Outpatient treatment: up to S$2,000 a year with 20% co-insurance", "up_to", "year"]]);
      if (process.env.SHOW) console.log(shown, JSON.stringify(listed, null, 1));
      assert.match(shown, /Up to S\$5,000/); assert.match(shown, /S\$500 - S\$5,000/); assert.match(shown, /Up to S\$900/); assert.match(shown, /between S\$200 and S\$900/);
      assert.deepEqual(listed.map((b) => [b.benefitName, b.pays]).sort(), [["Dental treatment", "S$200 to S$900"], ["Outpatient treatment", "S$2,000"], ["Surgery", "S$500 to S$5,000"]]);
    });
  }
  console.log(`amount range: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
