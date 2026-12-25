/** A decreasing cover's printed sum is what it started at, not what it pays now ("Death benefit at the start: S$400,000 ...
 * The death benefit falls each year as shown below."; TE2 round 157): never a cover's sum, a tile's amount or part of a
 * total, while its printed words stay. Made-up documents; the route part uses a disposable PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:falling-sum-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { FALLING_SUM_NOTE, fallingSum } from "@/lib/documents/falling-sum";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const plan = { names: ["Death", "Harbour Loan Cover"], line: "Death benefit at the start: S$400,000" };
const RIDER_LINE = "Critical Illness Rider sum insured: S$400,000";
const LOAN_PAGE = (say: string) => `Policy Schedule\nHarbour Loan Cover\nPolicy no. HL-334501\nLife Assured: Noor Aziz\nDeath benefit at the start: S$400,000\n${say}\nDeath benefit in policy year 10: S$240,000\nCritical Illness Rider sum insured: S$400,000\nPremium: S$52.00 per month`;
const reading = (product: string, number: string, sum: number, quote: string) => ({ document: { kind: "personal_proof", product, insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: null, periodTo: null },
  covers: [{ person: "Noor Aziz", product, cover: "Death", plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote },
    ...(quote.includes("start") ? [{ person: "Noor Aziz", product, cover: "Critical Illness Rider", plan: null, riderOf: product, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: RIDER_LINE }] : [])],
  benefits: [...(quote.includes("start") ? [{ section: null, column: null, benefit: "Critical Illness Rider sum insured", pays: "amount", value: sum, percentOf: null, baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: RIDER_LINE }] : []), { section: null, column: null, benefit: "Death benefit", pays: "amount", value: sum, percentOf: null, baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote }] });

async function main() {
  for (const say of ["The death benefit falls each year as shown below.", "The sum insured reduces by S$16,000 each year.", "Your cover will decrease every month in line with your mortgage.", "The sum assured is reduced by 5% each policy year\nover the policy term.",
    "The death benefit decreases yearly to zero at the end of the term.", "Premium: S$52.00 per month\nThe cover amount reduces over the loan term.", "The death benefit decreases with your outstanding loan balance.", "This cover will reduce annually.", "The sum assured falls each year with the home loan", "The death benefit falls each year"])
    await test(`falls: ${say}`, () => assert.ok(fallingSum(plan, `Schedule\n${say}\nSee page 2.`)));
  for (const say of ["The death benefit falls each year from age 65.", "The death benefit falls each year\nfrom age 65.", "The sum insured reduces each year (from age 65).", "The sum insured reduces each year\nFrom age 65", "The sum insured reduces each year\nIf you withdraw money", "If you withdraw,\nthe death benefit falls each year.", "The sum insured is reduced by any claim paid.",
    "The premium falls each year.", "The surrender value of the death benefit falls each year.", "The sum insured does not fall each year.", "After age 70 the sum insured reduces each year.", "The sum insured reduces each year if you miss a premium.",
    "The rider's\nsum insured reduces each year.", "The rider sum insured reduces each year.", "The sum assured increases each year.", "The sum insured is reduced to 50% from age 70.", "The sum insured stays level each year."])
    await test(`keeps its sum: ${say}`, () => assert.equal(fallingSum(plan, `Schedule\n${say}\nSee page 2.`), null));
  // The figure's own line says it is year 1's and that it falls (TE2 round 181): the words shown are the whole line.
  for (const line of ["Death benefit in year 1: S$400,000, falling each year with your loan", "Death benefit at the start: S$400,000, reducing each year", "Death benefit at the start: S$400,000 (reduces each year)", "Death benefit: S$400,000 in year 1, then falling by S$16,000 each year", "Sum insured in the first policy year: S$400,000, which decreases by 5% each year", "Death benefit in year 1: S$400,000, falling each year but never below S$200,000", "Death benefit in year 1: S$400,000 falling to zero over the term", "Death benefit year 1: S$400,000, falling each year"])
    await test(`falls on its own line: ${line}`, () => assert.equal(fallingSum({ ...plan, line }, `Schedule\n${line}\nPremium: S$44.00 per month`), `${line}.`));
  for (const [line, say] of [["Death benefit in year 1: S$400,000", "The death benefit falls each year with your loan."], ["Death benefit in the first year: S$400,000", "The death benefit falls each year."], ["Starting death benefit: S$400,000", "Your cover goes down each month as you pay off your loan."]])
    await test(`starting sum: ${line}`, () => assert.equal(fallingSum({ ...plan, line }, `Schedule\n${line}\n${say}`), say));
  for (const line of ["Death benefit in year 5: S$320,000, falling each year", "Death benefit: S$320,000, falling each year", "Death benefit in year 1: S$400,000, falling each year from age 65", "Death benefit in year 1: S$400,000, reduced by any claim paid", "Death benefit in year 1: S$400,000, in year 2: S$384,000", "Death benefit in year 1: S$400,000, premium falling each year", "Death benefit in year 1: S$400,000, premium S$40 falling each year", "Death benefit in year 1: S$400,000, excess of S$500 reducing each year", "Death benefit in year 1: S$400,000, level for 20 years, falling each year"])
    await test(`its sum stays: ${line}`, () => assert.equal(fallingSum({ ...plan, line }, `Schedule\n${line}`), null));
  for (const line of ["Death benefit, policy year 1 to 10: S$400,000", "Death benefit in year 1-10: S$400,000", "Death benefit, year 1 to year 5: S$400,000"])
    await test(`level for some years: ${line}`, () => assert.equal(fallingSum({ ...plan, line }, `Schedule\n${line}\nThe death benefit falls each year.`), null));
  for (const below of ["from age 65", "(from age 65)", "If you withdraw money", "From age 65"])
    await test(`the line below limits the fall: ${below}`, () => { const line = "Death benefit in year 1: S$400,000, falling each year"; assert.equal(fallingSum({ ...plan, line }, `Schedule\n${line}\n${below}\nPremium: S$44.00`), null); });
  // A line below about something else limits nothing (TE2 on #1541).
  for (const below of ["If you miss a payment, call us.", "If you move house, please tell us within 30 days."])
    await test(`still falls: ${below}`, () => { const line = "Death benefit in year 1: S$400,000, falling each year"; assert.equal(fallingSum({ ...plan, line }, `Schedule\n${line}\n${below}\nPremium: S$44.00`), `${line}.`); assert.ok(fallingSum(plan, `Schedule\nThe death benefit falls each year\n${below}`)); });
  for (const below of ["If you miss a payment, the benefit stays S$400,000.", "If you call us, the fall starts later.", "If you withdraw money, let the sum fall."])
    await test(`the line below limits the fall: ${below}`, () => { const line = "Death benefit in year 1: S$400,000, falling each year"; assert.equal(fallingSum({ ...plan, line }, `Schedule\n${line}\n${below}\nPremium: S$44.00`), null); });
  await test("only a line that says its figure is the start is withheld: a schedule issued each year prints this year's sum (Critic on #1469)", () => {
    const page = "The sum insured reduces each year.";
    for (const line of ["Death benefit at the start: S$400,000", "Initial sum insured: S$400,000", "Original sum assured\tS$400,000", "Starting cover: S$400,000", "Sum insured at commencement S$400,000", "Death benefit at the start of the policy: S$400,000", "Death benefit at the start of year 1: S$400,000", "Death benefit at the beginning of the 1st policy year: S$400,000", "Death benefit at the start (1 January 2017): S$400,000"]) assert.ok(fallingSum({ names: ["Death"], line }, page), line);
    for (const line of ["Sum insured: S$240,000", "Sum insured for year 10: S$240,000", "Sum insured, 1 January 2026 to 31 December 2026: S$240,000", "Current sum assured (initial sum S$400,000): S$240,000", "Heron Term\nDeath benefit: S$400,000", "Initial premium: S$52.00", "Death benefit at the start of policy year 10: S$240,000", "Death benefit at the start of year 10: S$240,000", "Death benefit at the beginning of the 10th policy year: S$240,000", "Cover at the start of each policy year: S$240,000", "Original sum assured S$400,000, reduced sum assured S$240,000", "Initial sum assured S$400,000; sum assured in year 10 S$240,000"]) assert.equal(fallingSum({ names: ["Death"], line }, page), null, line);
    assert.equal(fallingSum({ names: ["Decreasing Term Assurance"], line: "Initial sum assured S$300,000" }, "Initial sum assured S$300,000"), null, "a name alone");
  });
  await test("a rider and another kind of cover keep their sum", () => {
    const page = "The death benefit falls each year.", line = "Critical illness at the start: S$50,000";
    assert.equal(fallingSum({ names: ["Critical Care"], line, rider: true }, page), null);
    for (const name of ["Critical illness", "TPD"]) assert.equal(fallingSum({ names: [name, "Harbour Loan Cover"], line }, page), null, name);
  });
  const { checkReading } = await import("@/lib/benefit-table/check");
  const read = (say: string) => checkReading({ id: "doc-f", name: "Schedule.pdf", readable: true, pages: [{ page: 1, text: LOAN_PAGE(say) }] } as never, reading("Harbour Loan Cover", "HL-334501", 400000, "Death benefit at the start: S$400,000") as never);
  await test("the table keeps the cover and the printed words, with no sum", () => {
    const r = read("The death benefit falls each year as shown below."), row = r.benefits.find((b) => b.benefit === "Death benefit")!, rider = r.benefits.find((b) => /Critical/.test(b.benefit))!;
    assert.equal(r.covers.length, 2); assert.equal(r.covers[1].sumInsured, 400000); assert.equal(rider.value, 400000); assert.deepEqual(rider.conditions, []); assert.equal(r.covers[0].sumInsured, null); assert.equal(r.covers[0].notionalSum, 400000);
    assert.equal(row.value, null); assert.deepEqual(row.conditions, ["Death benefit at the start: S$400,000", "The death benefit falls each year as shown below."]);
  });
  await test("control: a level plan keeps its sum and its row", () => {
    const r = read("The death benefit stays level.");
    assert.equal(r.covers[0].sumInsured, 400000); assert.equal(r.covers[0].fallingWords, undefined); assert.equal(r.benefits[0].value, 400000);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("falling sum: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const ids = [randomUUID(), randomUUID()];
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { GET: list } = await import("@/app/api/benefit-table/route");
    const { GET: benefits } = await import("@/app/api/benefits/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    async function household(id: string, say: string) {
      const user = randomUUID();
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household falling sum')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      const add = async (product: string, number: string, sum: number, text: string, quote: string, rider = false) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,$4,'Example Life Co',$5,'Life',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, product, number, `${pid}.pdf`]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ document: reading(product, number, sum, quote), pages: [] }), PROMPT_VERSION]);
        await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
          VALUES($1,$2,$3,'Death',$4,'SGD',$5,1,$6,true,true)`, [id, pid, member, sum, product, quote]);
        if (rider) await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
          VALUES($1,$2,$3,'Critical Illness',$4,'SGD','Critical Illness Rider',1,$5,true,true)`, [id, pid, member, sum, RIDER_LINE]);
      };
      await add("Harbour Loan Cover", "HL-334501", 400000, LOAN_PAGE(say), "Death benefit at the start: S$400,000", true);
      await add("Heron Term", "HT-889902", 50000, "Policy Schedule\nHeron Term\nPolicy no. HT-889902\nLife Assured: Noor Aziz\nDeath benefit: S$50,000", "Death benefit: S$50,000");
      const loan = (await query<{ id: string }>("SELECT id FROM policies WHERE account_id=$1 AND product_name='Harbour Loan Cover'", [id])).rows[0].id;
      for (const [name, kind, value, quote] of [["Death benefit", "fixed", 400000, "Death benefit at the start: S$400,000"], ["Critical illness benefit", "fixed", 400000, RIDER_LINE], ["Accidental death", "percent_of_sum_insured", 50, "Accidental death: 50% of the death benefit"]] as const)
        await query(`INSERT INTO policy_benefits(id,account_id,policy_id,product_name,benefit_name,formula_kind,formula_value,currency,source_page,quote,needs_review)
          VALUES($1,$2,$3,'Harbour Loan Cover',$4,$5,$6,$7,1,$8,false)`, [randomUUID(), id, loan, name, kind, value, kind === "fixed" ? "SGD" : null, quote]);
      process.env.DEV_ACCOUNT_ID = user;
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string; amount: number | null }[] };
      const page = await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=Death`))).json() as { confirmed: { amount: string | null; notes: string | null; product_name: string }[]; verdict: string };
      const data = await (await list(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const ci = await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=Critical%20Illness`))).json() as { confirmed: { amount: string | null; notes: string | null }[] };
      const printed = (await (await benefits(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; pays: string; fallsNote: string | null; calculatedAgainst: { amount: string | null }[] }[] }).benefits;
      return { printed, ci: { tile: home.coverages.find((c) => c.category === "Critical Illness")?.amount ?? null, lines: ci.confirmed.map((c) => [Number(c.amount), c.notes]) }, tile: JSON.stringify(home.coverages.find((c) => c.category === "Death")), page, list: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
    }
    try {
      await test("Home, Coverage and the full list never give the starting sum as today's; the cover and the other policy stay", async () => {
        const h = await household(ids[0], "The death benefit falls each year as shown below.");
        assert.doesNotMatch(h.tile, /[^\d](?:400000|450000)[^\d]/); assert.match(h.tile, /50000/); assert.match(h.tile, /Harbour Loan Cover/);
        const loan = h.page.confirmed.find((c) => c.product_name === "Harbour Loan Cover")!, term = h.page.confirmed.find((c) => c.product_name === "Heron Term")!;
        assert.equal(loan.amount, null); assert.ok(loan.notes?.includes(FALLING_SUM_NOTE)); assert.equal(Number(term.amount), 50000); assert.equal(term.notes, null);
        assert.equal(h.page.verdict, "covered");
        // The rider's equal sum on the same document is its own (Critic on #1469).
        assert.deepEqual(h.ci, { tile: 400000, lines: [[400000, null]] });
        // Benefits: the row stands as printed and says it is the start; the rider's own equal sum says nothing (TE2 on #1541).
        const row = (name: RegExp) => h.printed.find((b) => name.test(b.benefitName))!;
        assert.equal(row(/^Death/).fallsNote, "The document says “The death benefit falls each year as shown below.” This is the sum at the start, not today's."); assert.equal(row(/^Critical/).fallsNote, null);
        for (const b of h.printed) for (const c of b.calculatedAgainst) if (b.benefitName !== "Critical illness benefit") assert.doesNotMatch(c.amount ?? "", /400,000/, b.benefitName);
        assert.match(readFileSync("app/schedule/page.tsx", "utf8"), /data-testid="schedule-falls">\{benefit\.fallsNote\}/);
        assert.match(h.list, /S\$400,000 printed, but it falls over time/); assert.match(h.list, /S\$50,000/);
      });
      await test("control: with a level benefit both sums stay and add up", async () => {
        const h = await household(ids[1], "The death benefit stays level.");
        assert.match(h.tile, /450000/); assert.deepEqual(h.page.confirmed.map((c) => Number(c.amount)).sort(), [400000, 50000]); assert.doesNotMatch(h.list, /falls over time/); assert.ok(h.printed.length >= 2 && h.printed.every((b) => b.fallsNote === null));
      });
    } finally {
      for (const a of ids) { await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
    }
  }
  console.log(`falling sum: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
