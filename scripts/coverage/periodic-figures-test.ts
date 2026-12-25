/** A figure paid per day, week or month is an income, not a sum: it always shows with its period, on every page, and is
 * never added into a total. Before, Home showed a Disability Income line "Monthly benefit £2,400" as "2,400", as if it
 * were a lump sum, and added two policies' figures of a non-lump-sum cover together (cross-page check, 31 Oct).
 *   1. The shared reader (lib/coverage/line-period.ts): the period a schedule line prints, in English, Malay/Indonesian,
 *      Spanish, Portuguese, German, French, Italian, Vietnamese and Chinese; a premium's period is never the cover's.
 *   2. The real dashboard and Coverage routes against a real, disposable PostgreSQL, for made-up households in £, A$, RM,
 *      Rp and S$, with and without the benefit table (runs only with DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL).
 * No real household, insurer or scheme; no model call; no paid call.
 *   npm run coverage:periodic-figures-test   (part 1)
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:periodic-figures-test   (parts 1 and 2) */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { lineFigure, printedLinePeriod } from "@/lib/coverage/line-period";

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function readerTests() {
  for (const [text, want] of [
    ["Monthly benefit £2,400", "month"], ["Income benefit A$7,500 per month", "month"], ["Manfaat pendapatan RM3,000 sebulan", "month"],
    ["Santunan rawat inap harian Rp 500.000", "day"], ["Hospital cash S$100 per day", "day"], ["Hospital income S$150 / day", "day"],
    ["Indemnización diaria € 50", "day"], ["Renda mensal R$ 2.000", "month"], ["Monatliche Rente 1.500 €", "month"], ["Indemnité journalière 80 €", "day"],
    ["Diaria da ricovero € 100 al giorno", "day"], ["Trợ cấp nằm viện 500.000 ₫ mỗi ngày", "day"], ["住院日額 HK$500", "day"], ["Weekly benefit NZ$600", "week"],
    ["Overall limit S$1,000,000 per policy year", "year"], ["Annual limit RM1,500,000", "year"],
  ] as const) await test(`"${text}" prints ${want}`, () => assert.equal(printedLinePeriod(text), want));
  for (const text of ["Death benefit S$500,000", "Sum assured £250,000", "TPD 100% of sum assured", "Daydream Plan S$50,000", "Monthly premium S$120 for Death S$500,000", "Prémio mensal R$ 80", ""])
    await test(`"${text}" prints no cover period`, () => assert.equal(printedLinePeriod(text), null));
  // Strict first (coordinator, 31 Oct): a period counts only attached to the figure, never anywhere on the line.
  for (const [text, amount] of [
    ["Hospital cash S$100 (max 30 days per year)", 100], ["Disability income A$7,500, paid monthly after the waiting period", 7500],
    ["Death S$500,000 payable in instalments over 10 years", 500000], ["Income benefit S$3,000; waiting period 30 days per claim", 3000],
    ["Monthly review: Sum assured S$200,000 for 90 days", 200000], ["Hospital income benefit after 3 days S$150", 150],
    ["Santunan Rp 500.000 untuk rawat inap, maksimal 30 hari per tahun", 500000],
  ] as const) await test(`"${text}" has no period attached to its figure`, () => assert.equal(printedLinePeriod(text, amount), null));
  for (const [text, amount, want] of [
    ["S$150/day", 150, "day"], ["S$2,000 per month", 2000, "month"], ["Monthly benefit S$2,000", 2000, "month"], ["2,000 SGD a month", 2000, "month"],
    ["Waiting period 30 days; Monthly benefit A$7,500", 7500, "month"],
  ] as const) await test(`"${text}" has its figure's period`, () => assert.equal(printedLinePeriod(text, amount), want));
  // Reviewers' probes (Critic and TE, #266): when or how long is never how often; a lump sum takes no period.
  for (const [text, amount] of [
    ["Accidental Death S$100,000 (24 hours a day, worldwide)", 100000], ["Yearly Renewable Term Life Cover S$500,000", 500000],
    ["Annual Renewable Term — Sum Assured S$500,000", 500000], ["Death Benefit S$200,000 payable within a month of claim approval", 200000],
    ["TPD S$300,000 (disabled for 6 months in a year)", 300000], ["Critical Illness RM200,000, waiting period a year", 200000],
    ["Kematian RM100,000 (perlindungan 24 jam sehari)", 100000], ["死亡保险金 HK$1,000,000 每日24小时保障", 1000000],
    ["Faedah kematian RM150,000 dibayar dalam tempoh sebulan", 150000], ["Accident Medical Reimbursement S$5,000 per accident, physiotherapy S$50 per day", 5000],
    ["重大疾病 HK$500,000 每年保费 HK$3,000", 500000], ["Critical Illness S$200,000, payable after a waiting period of a month", 200000],
    ["Death RM300,000 (policy renewable each year)", 300000],
  ] as const) await test(`"${text}" has no period`, () => assert.equal(printedLinePeriod(text, amount), null));
  for (const [text, amount, want] of [["Hospital Cash S$150/day ICU S$300/day", 150, "day"], ["S$150/night", 150, "day"],
    ["RM100 sehari, maksimum RM10,000 setahun", 100, "day"], ["RM100 sehari, maksimum RM10,000 setahun", 10000, "year"]] as const)
    await test(`"${text}" (${amount}) prints ${want}`, () => assert.equal(printedLinePeriod(text, amount), want));
  // A colon, a bracket or "payable" between the figure and its period (25 Dec): these incomes were hidden, or shown as a sum.
  for (const [text, amount, want] of [
    ["Monthly benefit: S$3,500", 3500, "month"], ["Monthly Benefit (S$)\t3,500", 3500, "month"], ["Monthly Benefit (S$): 3,500", 3500, "month"],
    ["Benefit amount (per month): £2,400", 2400, "month"], ["Disability Income A$7,500 (per month)", 7500, "month"],
    ["Disability Income Benefit S$3,500 payable monthly", 3500, "month"], ["Family Income Benefit S$2,000, payable monthly", 2000, "month"],
    ["Income Benefit RM4,000 paid every month until age 65", 4000, "month"], ["Hospital Cash Benefit: S$200 (daily)", 200, "day"],
    ["Hospital Cash Benefit S$200 for each day of hospitalisation", 200, "day"], ["Hospital Cash Benefit US$90 for every night in hospital", 90, "day"],
    ["Daily hospital cash benefit: S$150, max 500 days", 150, "day"], ["Temporary Total Disablement S$200 / wk", 200, "week"],
    ["Weekly income benefit: NZ$600", 600, "week"], ["Monthly benefit amount: S$3,500", 3500, "month"], ["Monthly benefit payable: S$3,500", 3500, "month"],
    ["Daily room & board (S$): 450", 450, "day"], ["Rider\tMonthly disability income benefit: S$2,800", 2800, "month"], ["Annual limit: S$150,000", 150000, "year"], ["Annual benefit limit (S$): 150,000", 150000, "year"],
  ] as const) await test(`"${text}" prints ${want} beside its figure`, () => assert.equal(printedLinePeriod(text, amount), want));
  for (const [text, amount] of [
    ["Annual Travel Plan: S$500,000", 500000], ["Daily Protect Plan: S$100,000", 100000], ["Sum assured S$500,000 payable monthly", 500000],
    ["Death Benefit S$500,000 paid monthly over 10 years", 500000], ["Death S$500,000, payable yearly", 500000],
    ["Death Benefit S$500,000 (reviewed annually)", 500000], ["Yearly Renewable Term: S$500,000", 500000], ["Monthly statement: Death Benefit S$200,000", 200000],
    ["Death Benefit S$500,000 payable in monthly instalments", 500000], ["Annual Travel Accident Benefit: S$300,000", 300000],
    ["Hospital cash S$3,000 for 30 days", 3000],
    // Critic on #1458: a product's name, a field run onto the line, a cap and the person's own salary are no income's period.
    ["Monthly Saver Plan Death Benefit: S$100,000", 100000], ["Daily Protect Death Benefit: S$100,000", 100000], ["Payment mode: Monthly Death Benefit: S$100,000", 100000],
    ["Frequency: Monthly  Death Benefit: S$100,000", 100000], ["Payment mode: Monthly Benefit: S$100,000", 100000], ["Billing Monthly Death Benefit (S$) 100,000", 100000],
    ["Weekly income and death benefit: S$100,000", 100000], ["Accidental death on a day trip benefit: S$100,000", 100000], ["Loss on a night flight benefit: S$100,000", 100000],
    ["Daily hospital cash benefit maximum: S$15,000", 15000], ["Daily cash benefit overall limit: S$15,000", 15000], ["Daily Cash lifetime maximum (S$) 15,000", 15000],
    ["Monthly benefit maximum: S$360,000", 360000], ["Monthly benefit lifetime limit: S$360,000", 360000], ["Declared monthly income: S$8,000", 8000],
    ["Last drawn monthly income (S$): 8,000", 8000], ["Your monthly income: S$8,000", 8000], ["Monthly income: S$8,000", 8000], ["Insured annual income: S$8,000", 8000],
    ["Day surgery benefit: S$500 for each day surgery", 500], ["Surgery S$2,000 for each day surgery", 2000], ["Benefit S$500 for every day case", 500],
    ["Take-home pay S$3,500 (per month)", 3500], ["Pre-disability income S$3,500 (per month)", 3500], ["Expenses S$3,500 (per month)", 3500], ["Declared income (monthly): S$8,000", 8000], ["Declared income S$8,000 (monthly)", 8000], ["Basic salary S$8,000, paid monthly", 8000],
    ["Annual and lifetime limit: S$150,000", 150000], ["Death Benefit S$100,000 payable monthly", 100000], ["Death S$100,000 (monthly)", 100000], ["Monthly income: 24 months; Death Benefit: S$100,000", 100000],
  ] as const) await test(`"${text}" still has no period`, () => assert.equal(printedLinePeriod(text, amount), null));
  await test("an income on a death cover is never shown as a sum, however its period is printed", () => {
    for (const text of ["Family Income Benefit S$2,000, payable monthly", "Income to family on death S$2,000 (monthly)", "Family monthly income: S$2,000"])
      assert.deepEqual(lineFigure("Death", 2000, text), { amount: null, period: null }, text);
    // A sum on a line that names no income keeps its figure, however it is paid out (TE2 on #1458).
    for (const [category, amount, text] of [["Critical Illness", 100000, "Major illness cover S$100,000, payable monthly"], ["Critical Illness", 100000, "Dread disease S$100,000 payable monthly"], ["Death", 250000, "Level term cover S$250,000, payable monthly"],
      ["Personal Accident", 50000, "Accidental injury S$50,000, paid monthly"], ["Death", 60000, "Payor benefit S$60,000, payable monthly"]] as const)
      assert.deepEqual(lineFigure(category, amount, text), { amount, period: null }, text);
    assert.deepEqual(lineFigure("Death", 500000, "Death Benefit: S$500,000"), { amount: 500000, period: null });
  });
  await test("a lump sum never shows a period; one paid per period shows no figure", () => {
    assert.deepEqual(lineFigure("Death", 500000, "Yearly Renewable Term Life Cover S$500,000"), { amount: 500000, period: null });
    assert.deepEqual(lineFigure("Death", 2000, "Death benefit S$2,000 per month"), { amount: null, period: null });
    assert.deepEqual(lineFigure("Critical Illness", 200000, "Critical Illness S$200,000 (24 hours a day)"), { amount: 200000, period: null });
  });
  await test("two periods on a line: the clause that prints the amount decides", () => {
    assert.equal(printedLinePeriod("Daily S$100, max S$3,000 per year", 100), "day");
    assert.equal(printedLinePeriod("Daily S$100, max S$3,000 per year", 3000), "year");
    assert.equal(printedLinePeriod("Daily S$100, max S$3,000 per year", 5), null);
    assert.equal(printedLinePeriod("Daily S$100, max S$3,000 per year"), null);
  });
  await test("a periodic cover's figure with no printed period is not shown", () => {
    assert.deepEqual(lineFigure("Disability Income", 3000, "Manfaat pendapatan RM3,000"), { amount: null, period: null });
    assert.deepEqual(lineFigure("Hospital Cash", 100, "Hospital cash S$100"), { amount: null, period: null });
  });
  await test("a periodic cover's figure with its period is shown with it", () => assert.deepEqual(lineFigure("Disability Income", 2400, "Monthly benefit £2,400"), { amount: 2400, period: "month" }));
  await test("temporary disablement paid each week is never shown as one sum", () => {
    for (const text of ["Temporary disablement S$200 payable weekly", "Temporary Total Disablement: S$200 (weekly)", "Temporary partial disability benefit\tS$200, paid each week", "Accidental temporary disablement S$200 payable weekly", "3. Temporary disablement S$200 payable weekly", "Temporary disablement, S$200 payable weekly"]) {
      assert.equal(printedLinePeriod(text, 200), "week", text);
      assert.deepEqual(lineFigure("Personal Accident", 200, text), { amount: null, period: null }, text);
      assert.deepEqual(lineFigure("Disability Income", 200, text), { amount: 200, period: "week" }, text);
    }
    for (const text of ["Permanent and temporary disablement S$100,000, payable monthly", "Permanent disablement S$100,000 payable monthly", "Temporary disablement S$100,000"])
      assert.deepEqual(lineFigure("Personal Accident", 100000, text), { amount: 100000, period: null }, text);
  });
  await test("the person's own pay is never what an income cover pays", () => {
    for (const text of ["Gross monthly income S$5,000", "Occupation: Teacher, gross monthly income S$5,000", "Insured's monthly salary S$5,000 per month", "Basic salary\tS$5,000 a month", "Last drawn monthly income S$5,000", "Your salary S$5,000 a month", "Salary S$5,000 per month", "Net monthly income S$5,000", "Gross monthly income of S$5,000 a month"])
      assert.deepEqual(lineFigure("Disability Income", 5000, text), { amount: null, period: null }, text);
    for (const text of ["Monthly income benefit S$5,000", "Monthly benefit S$5,000", "Income replacement S$5,000 a month", "75% of gross monthly salary, monthly benefit S$5,000", "Salary protection S$5,000 per month", "Net monthly benefit S$5,000", "Monthly benefit S$5,000; gross monthly income S$8,000"])
      assert.deepEqual(lineFigure("Disability Income", 5000, text), { amount: 5000, period: "month" }, text);
  });
  await test("a lump sum is unchanged", () => assert.deepEqual(lineFigure("Death", 500000, "Sum assured S$500,000"), { amount: 500000, period: null }));
}

type Part = { name: string; amount: number | null; currency: string | null; period?: string | null; noFigure?: boolean };
type Tile = { category: string; status: string; amount: number | null; displayAmount: string | null; currency: string | null; parts: Part[] | null };

async function routeTests() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("periodic figures: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run it)");
    return;
  }
  const OLD = randomUUID(), TABLE = randomUUID();
  const USERS: Record<string, string> = { [OLD]: randomUUID(), [TABLE]: randomUUID() };
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: TABLE });
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const { GET: coverage } = await import("@/app/api/coverage/route");
  async function household(account: string, people: string[]) {
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [account, "Test household periodic"]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [account, USERS[account]]);
    const ids: string[] = [];
    for (const [i, n] of people.entries()) ids.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [account, n, i ? "spouse" : "self"])).rows[0].id);
    return ids;
  }
  async function line(account: string, person: string, p: { product: string; number: string; category: string; sum: number | null; currency: string | null; text: string }) {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
      VALUES($1,$2,$3,$4,$5,$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [id, account, person, p.product, p.number, `${id}.pdf`]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, person, account]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, p.text]);
    await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
      VALUES($1,$2,$3,$4,$5,$6,$7,1,$8,true,true)`, [account, id, person, p.category, p.sum, p.currency, p.product, p.text]);
  }
  async function home(account: string, member: string) {
    process.env.DEV_ACCOUNT_ID = USERS[account];
    const res = await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`));
    const body = await res.json() as { coverages: Tile[] };
    assert.equal(res.status, 200, JSON.stringify(body));
    return body;
  }
  async function detail(account: string, member: string, category: string) {
    process.env.DEV_ACCOUNT_ID = USERS[account];
    const res = await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=${encodeURIComponent(category)}`));
    const body = await res.json() as { confirmed: { amount: string | null; period?: string | null; currency: string | null }[] };
    assert.equal(res.status, 200, JSON.stringify(body));
    return body.confirmed;
  }
  const tile = (b: { coverages: Tile[] }, category: string) => b.coverages.find((c) => c.category === category)!;
  try {
    for (const account of [OLD, TABLE]) {
      const which = account === OLD ? "without the table" : "with the table";
      const [tom, daniel, aiman, dewi, priya, grace] = await household(account, ["Tom Bennett", "Daniel Nguyen", "Aiman Rahman", "Dewi Wijaya", "Priya Nair", "Grace Koh"]);
      await line(account, tom, { product: "Larkfield Income Protection", number: "LIP-1", category: "Disability Income", sum: 2400, currency: "GBP", text: "Monthly benefit £2,400" });
      await line(account, tom, { product: "Hawthorn Income Cover", number: "HIC-2", category: "Disability Income", sum: 1000, currency: "GBP", text: "Income benefit £1,000 per month" });
      await line(account, daniel, { product: "Banksia Income Protect", number: "BIP-1", category: "Disability Income", sum: 7500, currency: null, text: "Monthly benefit 7,500" });
      await line(account, aiman, { product: "Takaful Pendapatan", number: "TP-1", category: "Disability Income", sum: 3000, currency: "MYR", text: "Manfaat pendapatan RM3,000" });
      await line(account, dewi, { product: "Cendana Santunan Harian", number: "CSH-1", category: "Hospital Cash", sum: 500000, currency: "IDR", text: "Santunan rawat inap harian Rp 500.000" });
      await line(account, priya, { product: "Harbour Shield", number: "HS-1", category: "Hospitalisation", sum: 1000000, currency: "SGD", text: "Annual limit S$1,000,000" });
      await line(account, priya, { product: "Lighthouse MediPlan", number: "LM-2", category: "Hospitalisation", sum: 500000, currency: "SGD", text: "Annual limit S$500,000" });
      await line(account, priya, { product: "Harbour Life Plan", number: "HL-3", category: "Death", sum: 200000, currency: "SGD", text: "Sum assured S$200,000" });
      await line(account, priya, { product: "Lighthouse Term Plan", number: "LT-4", category: "Death", sum: 150000, currency: "SGD", text: "Sum assured S$150,000" });
      await line(account, grace, { product: "Willow Income Plan", number: "WI-1", category: "Disability Income", sum: 3500, currency: "SGD", text: "Monthly benefit: S$3,500" });
      await line(account, grace, { product: "Willow Family Plan", number: "WF-2", category: "Death", sum: 2000, currency: "SGD", text: "Family Income Benefit S$2,000, payable monthly" });
      await line(account, grace, { product: "Willow Term Plan", number: "WT-3", category: "Death", sum: 300000, currency: "SGD", text: "Death Benefit: S$300,000" });

      await test(`${which}: one monthly income shows with "a month", never as a bare amount`, async () => {
        const t = tile(await home(account, daniel), "Disability Income");
        assert.equal(t.status, "covered");
        assert.equal(t.amount, null);
        assert.match(t.displayAmount ?? "", /^7,500.* a month$/);
      });
      await test(`${which}: two monthly incomes are each shown with their period, never added`, async () => {
        const t = tile(await home(account, tom), "Disability Income");
        assert.equal(t.amount, null);
        assert.ok(!/3,400/.test(JSON.stringify(t)), JSON.stringify(t));
        assert.deepEqual((t.parts ?? []).map((p) => [p.amount, p.currency, p.period]).sort(), [[1000, "GBP", "month"], [2400, "GBP", "month"]]);
      });
      await test(`${which}: an income line with no printed period shows no figure`, async () => {
        const t = tile(await home(account, aiman), "Disability Income");
        assert.equal(t.status, "covered");
        assert.deepEqual([t.amount, t.displayAmount], [null, null]);
        assert.ok(!/3,?000/.test(JSON.stringify(t)), JSON.stringify(t));
      });
      await test(`${which}: a daily hospital cash shows with "a day"`, async () => {
        const t = tile(await home(account, dewi), "Hospital Cash");
        assert.equal(t.amount, null);
        assert.match(t.displayAmount ?? "", /500,000.* a day$/);
      });
      await test(`${which}: two hospital plans' limits are listed per policy, never added`, async () => {
        const t = tile(await home(account, priya), "Hospitalisation");
        assert.equal(t.amount, null);
        assert.deepEqual((t.parts ?? []).map((p) => [p.amount, p.period]).sort(), [[1000000, "year"], [500000, "year"]]);
      });
      await test(`${which}: chat lists each income with its period and never adds incomes or hospital limits`, async () => {
        const { answerPortfolioQuestion } = await import("@/lib/coverage/answer");
        const di = await answerPortfolioQuestion(account, tom, "How much disability income cover do I have?");
        const text = [di.summary, ...di.details].join("\n");
        assert.ok(!/3,400/.test(text), text);
        assert.match(text, /2,400 a month/); assert.match(text, /1,000 a month/);
        const hosp = await answerPortfolioQuestion(account, priya, "How much hospital cover do I have?");
        assert.ok(!/1,500,000/.test([hosp.summary, ...hosp.details].join("\n")), hosp.summary);
        const none = await answerPortfolioQuestion(account, aiman, "How much disability income cover do I have?");
        assert.ok(!/3,000/.test([none.summary, ...none.details].join("\n")), none.summary);
        const death = await answerPortfolioQuestion(account, priya, "How much death cover do I have?");
        assert.match(death.summary, /350,000/); // lump sums in one currency still add up
      });
      await test(`${which}: an income printed with a colon shows "a month", and a family's monthly income is never added to a death sum`, async () => {
        const b = await home(account, grace);
        assert.match(tile(b, "Disability Income").displayAmount ?? "", /3,500.* a month$/);
        assert.ok(!/302,?000/.test(JSON.stringify(tile(b, "Death"))), JSON.stringify(tile(b, "Death")));
        assert.deepEqual((await detail(account, grace, "Disability Income")).map((r) => [Number(r.amount), r.period]), [[3500, "month"]]);
        assert.deepEqual((await detail(account, grace, "Death")).map((r) => r.amount == null ? null : Number(r.amount)).sort(), [300000, null]);
      });
      await test(`${which}: lump sums still add up (control)`, async () => {
        const t = tile(await home(account, priya), "Death");
        assert.deepEqual([t.amount, t.currency], [350000, "SGD"]);
      });
      await test(`${which}: Coverage shows the income with its period, and no figure where none is printed`, async () => {
        const tomRows = await detail(account, tom, "Disability Income");
        assert.deepEqual(tomRows.map((r) => [Number(r.amount), r.period]).sort(), [[1000, "month"], [2400, "month"]]);
        const aimanRows = await detail(account, aiman, "Disability Income");
        assert.deepEqual(aimanRows.map((r) => r.amount), [null]);
      });
    }
  } finally {
    for (const a of [OLD, TABLE]) {
      await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined);
      await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined);
    }
  }
}

async function main() {
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
  const outbound: string[] = [];
  const localFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) { outbound.push(u.replace(/[?#].*/, "")); throw new Error("periodic figures test: outbound request refused"); }
    return localFetch(input, init);
  }) as typeof fetch;
  await readerTests();
  await routeTests();
  await test("no request tried to leave this machine (no model was asked)", () => assert.deepEqual(outbound, []));
  console.log(`periodic figures: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  process.exit(failures.length ? 1 : 0);
}
main().catch((error) => { console.error(error); process.exit(1); });
