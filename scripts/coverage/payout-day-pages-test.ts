/** Coverage says the day a schedule prints for its own payout, which pages of a schedule are on file, and writes dollar
 * amounts as Home and Premiums do (TE2 rounds 169 and 170). Made-up documents; the route part uses a disposable PostgreSQL,
 * where each household it makes has its own random id and is left in place. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:payout-day-pages-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { money } from "@/lib/benefit-table/headline";
import { paidOnWords } from "@/lib/benefit-table/paid-on";
import { shortDocuments } from "@/lib/policies/pages-on-file";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
  const paidOn = (excerpt: string, amount: number, conditions: string[] = []) => paidOnWords({ figure: { kind: "printed", amount }, conditions, source: { excerpt } });
  for (const [line, amount, want] of [
    ["Cash payout: S$5,000 on 01/09/2030", 5000, "on 1 September 2030"],
    ["Maturity benefit S$45,000 payable on 1 September 2034", 45000, "on 1 September 2034"],
    ["Education payout on 01/09/2030: S$5,000", 5000, "on 1 September 2030"],
    ["Milestone payout\tUS$2,500.50\tpaid on 1st March 2031", 2500.5, "on 1 March 2031"],
    ["Cash value: S$5,000 on 01/09/2030", 5000, null],
    ["Surrender value: S$5,000 on 01/09/2030", 5000, null],
    ["Death benefit: S$60,000", 60000, null],
    ["Premium: S$210.00 on 01/09/2030", 210, null],
    ["Cash payout: S$5,000 on 01/09/2030 and on 01/09/2032", 5000, null],
    ["Cash payout: S$5,000 on 01/09/2030 if you are living", 5000, null],
    ["Cash payout: S$5,000 on 01/09/2030", 6000, null],
    ["Cash payout: S$5,000 as at 01/09/2030", 5000, null],
    ["Cash payout: S$5,000 on 31/02/2030", 5000, null],
    ["Guaranteed survival benefit due on 01/09/2030: S$5,000", 5000, "on 1 September 2030"],
    ["Second education payout: S$5,000 payable on 01/09/2030", 5000, "on 1 September 2030"],
    ...["Death benefit ends on", "Death benefit expires on", "Sum assured increased on", "Cover reduced on", "Benefit added on", "Benefit effective on", "Critical illness benefit from policy issued on", "Bonus declared on",
      "Total sum insured on", "Death cover on", "Death benefit on", "Benefit on", "Monthly income first paid on", "Benefit first payable on", "Cash payout first paid on", "Maturity benefit ends on", "Yearly cash payout on"].map((l) => [`${l} 01/09/2030: S$5,000`, 5000, null] as const),
  ] as const) await test(`${line} (${amount}): ${want}`, () => assert.equal(paidOn(line, amount), want));
  await test("a day the row already says is not said twice", () => assert.equal(paidOn("Cash payout: S$5,000 on 01/09/2030", 5000, ["on 01/09/2030"]), null));
  for (const [code, want] of [["SGD", "S$1,500"], ["USD", "US$1,500"], ["HKD", "HK$1,500"], ["AUD", "A$1,500"], ["MYR", "MYR 1,500"], ["EUR", "EUR 1,500"], [null, "$1,500"]] as const)
    await test(`${code} is written ${want}`, () => assert.equal(money(1500, code), want));

  const mark = (policy_id: string, page_number: number, text: string, policy_number: string | null = "HW-10-55221", insurer: string | null = null, person: string | null = null) => ({ policy_id, policy_number, page_number, text, insurer, person });
  const ONE = "Only page 1 of 4 is on file. The rest may print more cover or conditions.";
  for (const [name, marks, want] of [
    ["one page of four", [mark("a", 1, "Page 1 of 4")], ONE],
    ["every page", [mark("a", 1, "Page 1 of 2"), mark("a", 2, "Page 2 of 2")], undefined],
    ["no count printed", [mark("a", 1, "")], undefined],
    ["the rest is another file", [mark("a", 1, "Page 1 of 2"), mark("b", 1, "Page 2 of 2", "HW 10 55221")], undefined],
    ["some of the rest is another file", [mark("a", 1, "Page 1 of 4"), mark("b", 1, "Page 2 of 4")], "Only pages 1 and 2 of 4 are on file. The rest may print more cover or conditions."],
    ["the whole of it is another file", [mark("a", 1, "Page 1 of 2"), mark("b", 1, "Page 1 of 2"), mark("b", 2, "Page 2 of 2")], undefined],
    ["the other file is another insurer's", [mark("a", 1, "Page 1 of 4", "HW-10-55221", "Example Life Co"), mark("b", 1, "Page 2 of 4", "HW-10-55221", "Sample General")], ONE],
    ["the other file is another person's", [mark("a", 1, "Page 1 of 4", "HW-10-55221", null, "p1"), mark("b", 1, "Page 2 of 4", "HW-10-55221", null, "p2")], ONE],
    ["the other file is of another policy", [mark("a", 1, "Page 1 of 4"), mark("b", 1, "Page 2 of 4", "ZZ-10-99999")], ONE],
    ["the other file has no number", [mark("a", 1, "Page 1 of 4", null), mark("b", 1, "Page 2 of 4", null)], ONE],
  ] as const) await test(name, () => assert.equal(shortDocuments(["a"], [...marks]).get("a"), want));

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("payout day and pages: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const { query } = await import("@/lib/db/client");
    const { GET } = await import("@/app/api/benefit-table/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const LINES = [["Death benefit", 60000, ""], ["Cash payout", 5000, " on 01/09/2030"], ["Maturity benefit", 45000, " on 01/09/2034"]] as const;
    const quotes = LINES.map(([name, sum, when]) => `${name}: S$${sum.toLocaleString("en-SG")}${when}`);
    const coverage = async (foot: string, rest: { text: string; number?: string; role?: string }[] = []) => {
      const id = randomUUID(), user = randomUUID();
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household payout day')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      const doc = async (role: string, number: string, text: string) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,'Kite Study Saver','Example Life Co',$4,$5,$5,'ready','scan_clean',true,$6,95)`, [pid, id, member, number, `${pid}.pdf`, role]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        return pid;
      };
      const pid = await doc("personal_schedule", "KS-40-19944", `Policy Schedule\nKite Study Saver\nPolicy Number: KS-40-19944\nInsured person: Noor Aziz\n${quotes.join("\n")}\n${foot}`);
      const reading = { document: { kind: "personal_proof", product: "Kite Study Saver", insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: null, periodTo: null },
        covers: [{ person: "Noor Aziz", product: "Kite Study Saver", cover: "Death", plan: null, riderOf: null, policyNumber: "KS-40-19944", sumInsured: 60000, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: quotes[0] }],
        benefits: LINES.map(([benefit, value], i) => ({ section: null, column: null, benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: quotes[i] })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document: reading, pages: [] }), PROMPT_VERSION]);
      await query("INSERT INTO benefit_links(account_id,section_key,cover_key,why,chosen_by) VALUES($1,$2,'kite study saver|death|','made up','household')", [id, `${pid}||`]);
      for (const r of rest) await doc(r.role ?? "other", r.number ?? "KS 40 19944", r.text);
      const data = await (await GET(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      return renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    };
    await test("each payout's own day stands beside it; the death benefit has none", async () => {
      const shown = await coverage("");
      assert.match(shown, /Cash payout on 1 September 2030 S\$5,000 /, shown);
      assert.match(shown, /Maturity benefit on 1 September 2034 S\$45,000 /, shown);
      assert.equal(shown.split("on 1 September").length, 3, shown);
      assert.doesNotMatch(shown, /The rest may print/);
    });
    await test("a schedule with pages missing says so once", async () => { const shown = await coverage("Page 1 of 4"); assert.equal(shown.split(ONE).length, 2, shown); });
    await test("the missing page on file as another upload counts; another policy's does not", async () => {
      assert.doesNotMatch(await coverage("Page 1 of 2", [{ text: "Riders\nPage 2 of 2" }]), /The rest may print/);
      assert.doesNotMatch(await coverage("Page 1 of 2", [{ text: "Policy Schedule\nPage 1 of 2\nRiders\nPage 2 of 2" }]), /The rest may print/);
      for (const role of ["annual_statement", "insurer_letter"]) assert.match(await coverage("Page 1 of 2", [{ text: "Annual statement\nPage 2 of 2", role }]), /Only page 1 of 2 is on file\./, role);
      assert.match(await coverage("Page 1 of 2", [{ text: "Riders\nPage 2 of 2", number: "ZZ-10-55555" }]), /Only page 1 of 2 is on file\./);
    });
  }
  if (failures.length) console.error(failures.join("\n\n"));
  console.log(`payout day and pages: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
