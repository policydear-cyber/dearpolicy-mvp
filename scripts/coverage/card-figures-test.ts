/** Two figures on a Coverage card that said less than the document: an annuity's income with no period ("S$850" for "S$850.00
 * per month for life"), and a premium still charged on a policy whose page prints that all premiums have been paid (TE2
 * round 163 #1 and #4). Made-up documents; the route part uses a disposable PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:card-figures-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { lineFigure } from "@/lib/coverage/line-period";
import { incomePeriod } from "@/lib/benefit-table/restated-sum";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
async function main() {
  for (const [cover, sum, excerpt, want] of [["Annuity", 850, "Annuity income: S$850.00 per month for life from 01/06/2021", "a month"], ["Disability Income", 3000, "Monthly benefit S$3,000", "a month"], ["Hospital Cash", 200, "Daily hospital cash S$200", "a day"],
    ["Critical Illness", 100000, "Critical illness benefit: S$100,000", null], ["Death", 500000, "Death benefit S$500,000 payable monthly", null], ["Death", 80000, "Death benefit: S$80,000 (premium S$90 per month)", null], ["Annuity", 850, "Annuity income: S$850.00", null], ["Annuity", null, "Annuity income per month", null],
    // How often the premium is paid is never the sum's period (Critic on #1498).
    ["Death", 100000, "Term Life\tS$100,000\tMonthly\tS$85.00", null], ["Whole Life", 200000, "Basic Plan\tS$200,000\tMonthly\tS$95.00", null], ["Endowment", 200000, "Endowment S$200,000 Monthly S$95.00", null], ["Mortgage Protection", 100000, "Mortgage Protection S$100,000 yearly 850.00", null], ["Home Contents", 60000, "Home contents\tS$60,000\tYearly", null],
    ["Endowment", 200000, "Retirement Income Plan | S$200,000 | Monthly | S$95.00", null], ["Annuity", 1200, "Monthly retirement income: S$1,200", "a month"],
    ["Term Life", 100000, "Family Income Term S$100,000 Monthly S$85.00", null], ["Term Life", 100000, "Family Income Term S$100,000 Yearly 850.00", null], ["Endowment", 200000, "Pension Saver\tS$200,000\tMonthly\tS$95.00", null], ["Annuity", 850, "Annuity income S$850.00 monthly (S$10,200 a year)", "a month"], ["Annuity", 850, "Annuity income S$850.00 monthly 10 years", "a month"], ["Disability Income", 3000, "Disability income S$3,000 Monthly S$85.00", "a month"], ["Annuity", 850, "Annuity income S$850.00 monthly S$10,200.00 yearly", "a month"], ["Annuity", 850, "Annuity income S$850.00 Monthly 01/01/2030", "a month"],
    // Long-term care paid each month says so; a premium's "Monthly" beside its sum does not (TE2 round 165 #7).
    ["Long-term care benefit", 600, "Monthly care benefit: S$600 per month", "a month"], ["CareShield supplement", 600, "Lifelong monthly payout S$600", "a month"], ["Long-term care", 600, "Monthly care benefit: S$600", "a month"], ["Long-term care", 100000, "Long-term care | Monthly payment | S$100,000 | S$45", null], ["Long-term care", 100000, "Long-term care | S$100,000 | Monthly", null], ["Long-term care", 100000, "Long-term care S$100,000 Monthly S$45.00", null], ["Long-term care", 100000, "Long-term care S$100,000 premium S$45 per month", null]] as const)
    await test(`${excerpt} (${cover}): ${want ?? "no period"}`, () => assert.equal(incomePeriod({ cover, sumInsured: sum, source: { excerpt } }), want));

  // The income's own row on that page says the period where the cover's line does not (TE2 round 171).
  {
    const src = { documentId: "d", page: 1, excerpt: "Monthly benefit: S$3,000 while you cannot work" };
    const row = (over: object, figure: object = {}) => ({ benefit: "Monthly benefit", section: null, pays: "per_period", figure: { kind: "printed", amount: 3000, currency: "SGD", unit: "per_period", period: "month", ...figure }, qualifier: null, fromDay: null, maxDays: null, conditions: [], source: src, ...over }) as never;
    const card = (rows: never[], cover = "Disability Income") => incomePeriod({ cover, sumInsured: 3000, currency: "SGD", source: src }, rows);
    for (const [name, rows, cover, want] of [["the row's period", [row({})], "Disability Income", "a month"], ["a daily row", [row({}, { unit: "per_day", period: null })], "Hospital Cash", "a day"], ["no row", [], "Disability Income", null], ["another amount", [row({}, { amount: 2500 })], "Disability Income", null], ["another currency", [row({}, { currency: "USD" })], "Disability Income", null],
      ["another page", [row({ source: { ...src, page: 2 } })], "Disability Income", null], ["another document", [row({ source: { ...src, documentId: "e" } })], "Disability Income", null], ["a yearly figure", [row({}, { period: "year" })], "Disability Income", null], ["a limit", [row({}, { unit: "up_to" })], "Disability Income", null], ["the most it pays", [row({}, { most: true })], "Disability Income", null], ["two periods", [row({}), row({}, { period: "year" })], "Disability Income", null],
      ["another line of that amount", [row({ source: { ...src, excerpt: "Rehabilitation: S$3,000 a year" } }, { period: "year" })], "Disability Income", null], ["for each child", [row({ qualifier: "child" })], "Disability Income", null], ["per person", [row({ perUnit: "person" })], "Disability Income", null],
      ["one row with no period", [row({}), row({}, { unit: "lump_sum", period: null })], "Disability Income", null], ["a cover paid as one sum", [row({})], "Death", null]] as [string, never[], string, string | null][])
      await test(`the card's period, ${name}: ${want ?? "none"}`, () => assert.equal(card(rows, cover), want));
    for (const excerpt of ["Declared monthly salary: S$3,000", "Lump sum on permanent disability: S$3,000", "Sum insured S$3,000 in monthly instalments", "Income benefit S$3,000, rehabilitation S$3,000 a year", "Disability Income | S$3,000 | Yearly | S$450.00", "Disability income S$3,000, premium yearly", "One-off payment on disability S$3,000", "Disability income S$3,000 (paid in full, once)", "Monthly drawings: S$3,000", "Monthly income: S$3,000"])
      await test(`the card's period, not from "${excerpt}"`, () => assert.equal(incomePeriod({ cover: "Disability Income", sumInsured: 3000, currency: "SGD", source: { ...src, excerpt } }, [row({ source: { ...src, excerpt } }, { period: "week" })]), null));
  }

  await test("a premium's column does not take the sum off Home and Coverage", () => {
    for (const [kind, line] of [["Death", "Term Life\tS$100,000\tMonthly\tS$85.00"], ["Critical Illness", "Critical illness | S$100,000 | Yearly | 850.00"]]) assert.equal(lineFigure(kind, 100000, line).amount, 100000, line);
    assert.equal(lineFigure("Death", 2000, "Death benefit S$2,000 per month").amount, null); assert.equal(lineFigure("Death", 2000, "Death benefit S$2,000 monthly").amount, null);
    // An income, or a period followed by a term, a count or a date, stays withheld as a sum (Critic on #1498).
    for (const [kind, sum, line] of [["Death", 5000, "Family income benefit S$5,000 monthly 10 years"], ["Death", 5000, "Family benefit S$5,000 monthly 10 years"], ["Death", 5000, "Family benefit S$5,000 monthly 120 months"], ["Death", 5000, "Family benefit S$5,000 Monthly 01/01/2035"], ["Critical Illness", 2000, "Critical illness income S$2,000 monthly 24 payments"], ["Total Permanent Disability", 3000, "Disability income S$3,000 yearly 5 years"], ["Death", 5000, "Family income benefit S$5,000 monthly S$600,000 in total"], ["Death", 5000, "Family income benefit S$5,000 Monthly S$85.00"]] as const) assert.equal(lineFigure(kind, sum, line).amount, null, line);
    assert.deepEqual(lineFigure("Disability Income", 3000, "Disability income\tS$3,000\tMonthly\tS$85.00"), { amount: 3000, period: "month" });
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("card figures: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
    const { query } = await import("@/lib/db/client");
    const { GET: list } = await import("@/app/api/benefit-table/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household card figures')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      const add = async (product: string, number: string, cover: string, sum: number, quote: string, premium: number, frequency: string, premiumLine: string, extra = "") => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,$4,'Example Life Co',$5,$6,$7,$7,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, product, number, cover, `${pid}.pdf`]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy Number: ${number}\nInsured person: Noor Aziz\n${quote}\n${extra}\n${premiumLine}`]);
        const reading = { document: { kind: "personal_proof", product, insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: null, periodTo: null },
          covers: [{ person: "Noor Aziz", product, cover, plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium, premiumFrequency: frequency, startDate: null, endDate: null, page: 1, quote, premiumQuote: premiumLine }], benefits: [] };
        await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ document: reading, pages: [] }), PROMPT_VERSION]);
      };
      await add("Merle Lifetime Income", "ML-LI-3350", "Annuity", 850, "Annuity income: S$850.00 per month for life from 01/06/2021", 150000, "single", "Single premium: S$150,000.00 paid on 01/06/2016");
      await add("Heron Limited Pay Life", "HL-LP-7781", "Death", 80000, "Death benefit: S$80,000", 1650, "annual", "Premium: S$1,650.00 per year for 20 years", "Premiums payable until 31/03/2018. All premiums have been paid.");
      await add("Heron Whole Life", "HL-WL-1120", "Death", 60000, "Death benefit: S$60,000", 900, "annual", "Premium: S$900.00 per year");
      const data = await (await list(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const shown = renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      await test("the annuity's income keeps its period", () => { assert.match(shown, /S\$850 a month/); assert.doesNotMatch(shown, /S\$850(?! a month)/); });
      await test("a paid-up policy shows no premium as charged; another policy's stays", () => { assert.doesNotMatch(shown, /1,650/); assert.match(shown, /Premiums have ended, as printed/); assert.match(shown, /Premium S\$900/); assert.equal(shown.match(/Premiums have ended/g)?.length, 1); assert.match(shown, /S\$80,000/); });
    } finally {
      await query("DELETE FROM household_members WHERE household_id=$1", [id]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  }
  if (failures.length) { console.error(failures.join("\n")); console.error(`card figures: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`card figures: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
