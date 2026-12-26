/** Schedule gave an amount alone where its own line prints more: "S$200 per day, double in ICU" read "S$200", "up to S$2,000 a year with
 * 20% co-insurance" read "S$2,000", and "GP visit: S$10 co-pay" read as S$10 of cover (TE2 round 209). It now quotes the words Coverage
 * shows, and says "You pay". Pure cases, then the route on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:schedule-words-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { besideWords } from "@/lib/policies/row-wait";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  const ICU = "Hospital cash: S$200 per day, double in ICU", PLAIN = "Hospital cash: S$200 per day";
  await test("only the words of this very row, and only where every matching line says the same", () => {
    const row = { documentId: "d", benefit: "Hospital cash", amount: 200, page: 1, quote: ICU }, page = `Insured: Nora Aziz\n${ICU}`;
    const line = (more: object = {}) => ({ benefit: "Hospital cash", conditions: [], besideAmount: "S$200 per day, double in ICU", figure: { kind: "printed", amount: 200 }, source: { documentId: "d", page: 1, excerpt: ICU }, ...more });
    assert.equal(besideWords(row, [line()], page).words, "S$200 per day, double in ICU");
    for (const other of [{ source: { documentId: "e", page: 1, excerpt: ICU } }, { source: { documentId: "d", page: 2, excerpt: ICU } }, { figure: { kind: "printed", amount: 400 } }, { benefit: "Hospital income" }]) assert.equal(besideWords(row, [line(other)], page).words, null);
    assert.equal(besideWords({ ...row, amount: null }, [line()], page).words, null); assert.equal(besideWords(row, [line()], null).words, null);
    assert.equal(besideWords(row, [line({ youPay: true })], page).youPay, true); assert.deepEqual(besideWords(row, [line({ youPay: true }), line()], page), { words: null, youPay: false });
    assert.equal(besideWords({ ...row, quote: `Nora Aziz: ${ICU}` }, [line({ besideAmount: `Nora Aziz: ${ICU}`, source: { documentId: "d", page: 1, excerpt: `Nora Aziz: ${ICU}` } })], `Nora Aziz: ${ICU}`).words, "S$200 per day, double in ICU");
  });
  await test("one person's words never stand on another's plain row (Critic on #1612)", () => {
    const icu = { benefit: "Hospital cash", conditions: [], besideAmount: "S$200 per day, double in ICU", figure: { kind: "printed", amount: 200 }, source: { documentId: "d", page: 1, excerpt: ICU } };
    const plain = { documentId: "d", benefit: "Hospital cash", amount: 200, page: 1, quote: PLAIN }, page = `Insured: Nora Aziz\n${ICU}\nInsured: Omar Aziz\n${PLAIN}`;
    assert.equal(besideWords(plain, [icu], page).words, null); assert.equal(besideWords({ ...plain, quote: ICU }, [icu], page).words, "S$200 per day, double in ICU");
    const pay = { benefit: "GP visit", conditions: [], besideAmount: "S$10 co-pay per visit", youPay: true as const, figure: { kind: "printed", amount: 10 }, source: { documentId: "d", page: 1, excerpt: "GP visit: S$10" } };
    assert.deepEqual(besideWords({ documentId: "d", benefit: "GP visit", amount: 10, page: 1, quote: "GP visit: S$10" }, [pay], "Insured: Nora Aziz\nGP visit: S$10 per visit\nInsured: Omar Aziz\nGP visit: S$10 co-pay per visit"), { words: null, youPay: false });
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("schedule words: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route");
    const pages = async (lines: [string, number, string, string, string | null][]) => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), product = "Tern Health Care", person = "Noor Aziz", number = "TC-4418-2", rows = lines;
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household schedule words')", [id]);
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
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,$6,$4,CASE WHEN $5 LIKE '%S$%' THEN 'SGD' END,1,$5)", [id, pid, r[0], r[1], r[2], r[0] === "GP visit" ? "expense_cap" : "fixed"]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; pays: string; conditions: string[]; printedBeside: string | null }[] };
      if (process.env.SHOW) console.log(renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed.benefits);
      return { shown: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed: listed.benefits };
    };
    await test("Schedule quotes them beside the amount, and says who pays", async () => {
      const { listed } = await pages([["Hospital cash", 200, "Hospital cash: S$200 per day, double in ICU", "per_day", null], ["Outpatient treatment", 2000, "Outpatient treatment: up to S$2,000 a year with 20% co-insurance", "up_to", "year"], ["GP visit", 10, "GP visit: S$10 co-pay per visit", "amount", null], ["Dental treatment", 900, "Dental treatment: S$900", "amount", null], ["Specialist", 50, "Specialist: you pay up to S$50", "up_to", null]]);
      if (process.env.SHOW) console.log(listed);
      assert.deepEqual(listed.map((b) => [b.benefitName, b.pays, b.printedBeside]).sort(), [["Dental treatment", "S$900.00", null], ["GP visit", "You pay S$10.00", "The document says \u201cS$10 co-pay per visit\u201d"],
        ["Hospital cash", "S$200.00", "The document says \u201cS$200 per day, double in ICU\u201d"], ["Outpatient treatment", "S$2,000", "The document says \u201cup to S$2,000 a year with 20% co-insurance\u201d"], ["Specialist", "You pay up to S$50", null]]);
    });
    await test("a co-pay in a bare $ is still what the person pays", async () => {
      const { listed } = await pages([["GP visit", 40, "GP visit: $40 co-pay per visit", "amount", null]]);
      assert.deepEqual(listed.map((b) => b.pays), ["You pay 40 (currency not stated in the policy wording)"]);
    });
  }
  console.log(`schedule words: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
