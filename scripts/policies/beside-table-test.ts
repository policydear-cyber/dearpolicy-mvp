/** Benefits written in sentences on a page whose table was read. The page was never shown to the reader once two of its
 * rows had been read, so a funeral benefit printed under the table was lost. Now it is shown, and only what a sentence of
 * the page says is paid is taken: never a premium, a payment made, a refused row or the table told again. Made-up pages.
 * The database part runs the real builder with a stand-in reader on a disposable PostgreSQL and skips without one.
 *   npm run -s policies:beside-table-test */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI|GROQ|GEMINI|MODEL/i.test(k)) delete process.env[k];
Object.assign(process.env, { READING_MODEL_PROVIDER: "groq", GROQ_API_KEY: "test-token-NOT-REAL", GROQ_BASE_URL: "http://reader.test" });
let reply: { benefits: unknown[] } = { benefits: [] }, pagesAsked = 0;
globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
  const body = String(init?.body ?? "");
  const rows = /insurance benefit table: a label/.test(body);
  if (!rows) pagesAsked++;
  const content = JSON.stringify(rows ? { rows: [] } : reply);
  return new Response(JSON.stringify({ model: "llama-3.3-70b-versatile", choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log("PASS", name); } catch (e) { failures.push(name); console.log("FAIL", name, e instanceof Error ? e.message : String(e)); }
}
const TABLE = "Schedule of Benefits\nBenefit\tPlan A\tPlan B\nAccidental death\tS$100,000\tS$200,000\nHospital cash per day\tS$100\tS$200\nMedical expenses\tS$2,000\tS$4,000\n";

async function main() {
  const { benefitRowsFromText } = await import("@/lib/documents/layout");
  const { payoutsBesideTable, foundBesideTable } = await import("@/lib/policies/beside-table");
  const of = (t: string) => payoutsBesideTable(t, benefitRowsFromText(t).filter((r) => /\p{L}{2}/u.test(r.label)));
  await test("B1 a sentence that says what else is paid is found, under or over the table, in any currency", () => {
    for (const [page, has] of [
      [TABLE + "We will also pay a funeral benefit of S$5,000 within 7 days of the death of the insured person.", /S\$5,000/],
      [TABLE + "If the insured person is confined in a hospital overseas we will also pay\nan additional S$300 for each day, up to 30 days.", /overseas we will also pay an additional S\$300/],
      [TABLE + "Emergency dental treatment: up to S$500", /S\$500/],
      ["In addition to the table below, we will reimburse ambulance fees up to S$250 per accident.\n" + TABLE, /S\$250/],
      [TABLE.replace(/S\$/g, "US$") + "The Company shall reimburse the cost of a wheelchair up to US$750.", /US\$750/],
      [TABLE.replace(/S\$/g, "RM") + "3.\tA compassionate allowance of RM3,000 is payable on death from any cause.", /RM3,000/],
      [TABLE + "While you are out of work we will pay your premiums of up to S$300 a month.", /S\$300/],
      [TABLE + "We will pay 25% of the sum insured for the loss of one thumb.", /25%/],
    ] as [string, RegExp][]) { const f = of(page); assert.equal(f.length, 1, page + JSON.stringify(f)); assert.match(f[0], has); }
  });
  await test("B1b a sentence in the table's own amount column is the table's row already", () => {
    const page = TABLE + "Funeral expenses\tWe will pay S$5,000 when the insured person dies.";
    assert.ok(benefitRowsFromText(page).some((r) => r.label === "Funeral expenses" && /S\$5,000/.test(r.value))); assert.deepEqual(of(page), []);
  });
  await test("B2 a table alone, a premium, a payment made, a ceiling, an excess or a story asks for nothing", () => {
    for (const under of ["", "Total annual premium payable: S$420.00\nGST at 9% is included.", "Premium is payable every month by GIRO. A 5% discount is given for annual payment.",
      "Notes\nAll benefits are payable in Singapore dollars.\nBenefits are subject to the terms of the policy contract.", "An excess of S$50 applies to each medical claim.",
      "The total amount payable for all benefits is limited to S$500,000 per year.", "Example: Mr Tan breaks his arm. We will pay him S$1,000 for the fracture benefit.",
      "We will not pay more than S$500 for any one claim.", "You must pay the first S$100 of each claim.", "We paid S$1,250 to you on 3 March 2026.",
      "Death\tS$420.00\nHospital cash\tS$36.00", "Annual premium\nDeath: S$420.00\nHospital cash: S$36.00", "An instalment of S$35.00 is payable on the first of each month.", "We will pay you as the table shows."])
      assert.deepEqual(of(TABLE + under), [], under);
  });
  await test("B2b short forms and other ways to say what is paid are found (Test engineer)", () => {
    for (const said of ["We'll pay A$400 towards glasses.", "We\u2019ll also reimburse S$90 for crutches.", "The insured person receives S$50 for each day of quarantine.", "Your family will get S$10,000 if you die while travelling.",
      "We double the accidental death benefit, to S$200,000, on public transport.", "Get-well benefit of S$300 after a stay of 5 days.", "A child education grant of S$2,500 per child is given if a parent dies.",
      "Physiotherapy: maximum S$80 per visit", "Emergency evacuation to a limit of US$50,000", "We will waive your premiums and pay S$1,000 a month.", "The member is entitled to S$300 a month while disabled.",
      "This plan gives you RM1,000 when a child is born.", "We will pay up to S$900 to buy a wheelchair.", "We will pay up to S$700 for any one event of food poisoning.", "The beneficiary will receive \u00a35,000 on accidental death abroad."]) assert.equal(of(TABLE + said).length, 1, said);
  });
  await test("B2c an office charge, a shop's offer, a sum for everything together, a surrender value and a named person's story are not benefits (Test engineer)", () => {
    for (const said of ["An administration charge of S$25 is payable for a replacement certificate.", "You will receive a S$20 voucher when you renew online.", "The company will pay up to S$500,000 in all for any one event.",
      "Upgrade today and get cover of up to S$1,000,000.", "The surrender value of S$3,200 is payable if you end the policy.", "Mr Tan broke his arm; the policy pays S$500.", "The cash value of S$900 is paid on surrender.",
      "You will get a S$50 gift card if you refer a friend.", "The insured person receives a refund of S$20.", "The insured person pays S$50 for each visit.", "The policyholder must pay S$300 a month.", "Excess: maximum S$80 per visit"]) assert.deepEqual(of(TABLE + said), [], said);
  });
  await test("B2d the same words in a benefit do not hide it (Critic)", () => {
    for (const said of ["We will pay S$150 for a replacement card or passport lost abroad.", "We will pay the administration fee of up to S$100 your airline charges to change your ticket.", "If you die we will pay S$50,000 or the cash value, whichever is higher.",
      "We will pay up to S$300 for unused entertainment vouchers and tickets.", "We will pay up to S$400 to upgrade your room when a ward is full.", "We will pay a hospital cashback of S$100 a day.", "We will pay S$1,000 in all for dental treatment after an accident.",
      "We will pay up to S$2,000 in aggregate per policy year for physiotherapy.", "We will reimburse physiotherapy up to S$2,000 in aggregate per policy year.", "We will pay up to S$2,000 in all for loss of baggage."]) assert.equal(of(TABLE + said).length, 1, said);
    for (const said of ["We will pay the surrender value of S$3,200 if you end the policy.", "We will give you a S$20 voucher when you renew online.", "We will pay S$500,000 in aggregate per policy year.", "We will pay Mr Tan S$500 for his broken arm."]) assert.deepEqual(of(TABLE + said), [], said);
    const named = "We will pay S$10,000 to Mrs Tan Mei Ling on the death of her husband.";
    assert.equal(of("Beneficiary: Mrs Tan Mei Ling\n" + TABLE + named).length, 1); assert.deepEqual(of("Policyholder: Mr Lim Boon\n" + TABLE + named), []);
  });
  await test("B3 only what those sentences say is taken from the reply, never the table told again", () => {
    const said = "We will also pay a funeral benefit of S$5,000 on death.", page = TABLE + said + "\nWe pay S$100,000 for accidental death.\nDeath: S$420.00";
    const rows = benefitRowsFromText(page), payouts = of(page), take = (name: string, quote: string) => foundBesideTable({ name, quote }, payouts, rows);
    assert.equal(take("Funeral benefit", said), true); assert.equal(take("Funeral benefit", "a funeral benefit of S$5,000"), true);
    assert.equal(take("Accidental death", "We pay S$100,000 for accidental death."), false, "the same name");
    assert.equal(take("Death by accident", "We pay S$100,000 for accidental death."), false, "the same sum and words");
    assert.equal(take("Death", "Death: S$420.00"), false, "a line that is not a sentence");
    assert.equal(take("Medical expenses", "Medical expenses S$2,000 S$4,000"), false, "a table row");
    assert.equal(take("Funeral benefit", "a funeral benefit"), false, "no sum quoted");
  });
  await test("B4 money that is not a benefit, and a ceiling said another way, ask for nothing (Critic)", () => {
    for (const under of ["The policy covers you for a premium of S$450 a year.", "You will receive a premium refund of S$20 if you cancel.", "The company will pay a commission of 5% to your adviser.", "The sum of S$450 is payable on 1 March each year.", "S$38.50 is payable monthly by GIRO.",
      "The most we will pay under this policy is S$1,000,000.", "You can claim up to an overall limit of S$100,000 a year.", "We will pay up to a maximum of S$200,000 in total for the whole policy year.", "The policy pays only the amount above the excess of S$250.", "You can claim tax relief of up to S$5,000 a year.", "If you choose Plan B, the policy pays S$2,000.", "The Gold plan pays S$2,000 on a birth."])
      assert.deepEqual(of(TABLE + under), [], under);
    for (const under of ["The total and permanent disability benefit of S$100,000 is payable.", "Overseas emergency: we will pay up to S$10,000 in total.", "The rider pays S$200 for each day in hospital, with no deductible.", "We pay 90% of the bill after a deductible of S$3,500."]) assert.equal(of(TABLE + under).length, 1, under);
  });
  await test("B5 a row's sum said again in other words is still the row's, with its plan (Critic)", () => {
    const rows = [{ label: "Hospital cash", value: "S$100", line: "Hospital cash\tS$100\tS$200" }, { label: "Accidental medical", value: "5,000", line: "Accidental medical\t5,000\t8,000" }];
    const take = (name: string, quote: string) => foundBesideTable({ name, quote }, [quote], rows);
    assert.equal(take("Daily hospitalisation allowance", "We will pay S$200 for each day of hospitalisation."), false);
    assert.equal(take("Treatment after an accident", "We will pay S$8,000 for medical treatment after an accident."), false);
    assert.equal(take("Funeral benefit", "We will pay a funeral benefit of S$5,000 on accidental death."), true, "the same sum for something else");
  });
  await test("B6 a row named by initials is a benefit (Critic)", () => {
    const builder = readFileSync("lib/policies/catalog-builder.ts", "utf8"), rule = /\.filter\(row=>(\(row\.label.*?>=2)\)/.exec(builder)?.[1]; assert.ok(rule);
    const kept = (label: string) => new Function("row", `return ${rule}`)({ label }) as boolean;
    for (const label of ["A&E", "I.C.U.", "T.P.D."]) assert.equal(kept(label), true, label);
    for (const label of ["3.", "(a)", "2.1"]) assert.equal(kept(label), false, label);
  });
  if (!process.env.DATABASE_URL || process.env.DEARPOLICY_DISPOSABLE_DB !== "1") console.log("SKIP the builder on a database (none disposable)");
  else {
    const { query, pool } = await import("@/lib/db/client");
    const { catalogueDocument } = await import("@/lib/policies/catalog-builder");
    const { loadBenefitCatalog } = await import("@/lib/policies/benefit-catalog");
    const account = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [account, "Beside table test household"]);
    const person = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Nadia Rahman','self') RETURNING id", [account])).rows[0].id;
    const run = async (text: string) => {
      const id = randomUUID(); pagesAsked = 0;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
        VALUES($1,$2,$4,'Harbour Accident','schedule.pdf',$3,'ready','ready','scan_clean',true,'personal_schedule')`, [id, account, `test/${id}`, person]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
      await catalogueDocument({ accountId: account, policyId: id, productName: "Harbour Accident", pages: [{ page_number: 1, text }] });
      return (await loadBenefitCatalog(account, [id])).map((b) => [b.benefitName, b.formulaValue, b.currency] as const);
    };
    const said = "We will also pay a funeral benefit of S$5,000 on the death of the insured person.";
    const row = (name: string, quote: string, value: number) => ({ name, quote, formulaKind: "fixed", formulaValue: value, currency: "SGD", factKey: null, offsetDays: null, maximumDays: null, conditions: [] });
    try {
      await test("D1 the funeral benefit under the table is stored beside the table's own rows", async () => {
        reply = { benefits: [row("Funeral benefit", said, 5000), row("Accidental death", "Accidental death S$100,000 S$200,000", 100000), row("Death", "Death: S$420.00", 420)] };
        const before = await run(TABLE), got = await run(TABLE + said + "\nAnnual premium\nDeath: S$420.00");
        assert.ok(before.length >= 6, JSON.stringify(before));
        const extra = got.filter((g) => !before.some((b) => String(b) === String(g)));
        assert.deepEqual(extra, [["Funeral benefit", 5000, "SGD"]]); assert.equal(got.length, before.length + 1); assert.equal(pagesAsked, 1);
      });
      await test("D2 a table with nothing beside it is still not sent to the reader", async () => { await run(TABLE + "Total annual premium payable: S$420.00"); assert.equal(pagesAsked, 0); });
      await test("D3 an excess printed as a ceiling is shown as printed, never as a payout", async () => {
        reply = { benefits: [] };
        const got = await run(TABLE + "Excess per claim\tMax. S$100\tMax. S$150\nPolicy excess\tUp to S$140\tUp to S$180\nRental car excess\tUp to S$900\tUp to S$1,200\n");
        assert.deepEqual(got.filter(([n]) => /excess/i.test(n)).map(([n, v]) => [n.replace(/ \(.*$/, ""), v]).sort(), [["Excess per claim", null], ["Excess per claim", null], ["Policy excess", null], ["Policy excess", null], ["Rental car excess", 1200], ["Rental car excess", 900]]);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [account]).catch(() => undefined); await pool.end(); }
  }
  console.log(`beside table: ${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
