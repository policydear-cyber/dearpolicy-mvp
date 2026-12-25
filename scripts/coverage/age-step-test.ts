/** A schedule that prints a full sum and pays a share of it from an age ("From age 70, every benefit is 50% of the amount
 * shown above."): for a person who has reached that age the printed sum is never their amount on Home, Coverage or the full
 * list (TE2 round 157 #3). Made-up documents; the route part uses a disposable PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:age-step-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { ageStep } from "@/lib/documents/age-step";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const STEP = "From age 70, every benefit is 50% of the amount shown above.";
const SUM = "Accidental death: S$100,000";
const PAGE = (say: string) => `Policy Schedule\nTern Senior Accident\nPolicy no. TG-618044\nInsured person: Noor Aziz\n${SUM}\nFractures: S$4,000\n${say}\nPremium: S$264.00 per year`;
const TERM = "Policy Schedule\nHeron Accident\nPolicy no. HA-889902\nInsured person: Noor Aziz\nAccidental death: S$30,000";
const reading = (product: string, number: string, sum: number, quote: string, say?: string) => ({ document: { kind: "personal_proof", product, insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: null, periodTo: null },
  covers: [{ person: "Noor Aziz", product, cover: "Accidental death", plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote }],
  benefits: [{ section: null, column: null, benefit: "Accidental death", pays: "amount", value: sum, percentOf: null, baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: say ? [say] : [], page: 1, quote }] });

async function main() {
  for (const [say, age, percent] of [["Benefits reduce by 40% at age 70.", 70, 60], ["The sum insured reduces to 50% from age 70.", 70, 50], ["For insured persons aged 70 and above, all benefits are 50% of the amounts shown.", 70, 50], ["For insured persons aged 70 and above, benefits are 50% of the amounts shown.", 70, 50], ["Upon attaining age 70, all benefits shall be reduced to 50%.", 70, 50], ["All benefits reduce by 50% once the insured person reaches age 70.", 70, 50], ["The sum insured is reduced by half when the insured person turns 70.", 70, 50],
    ["After age 70, every benefit is 50% of the amount shown above.", 71, 50],
    ["If you are aged 70 or over, we pay 50% of the benefits shown.", 70, 50], ["Age 70 and above: 50% of all benefits", 70, 50], ["From age 70 the sum insured is halved.", 70, 50],
    [STEP, 70, 50], ["All benefits reduce to 50% from age 70.", 70, 50], ["All benefits are reduced by 30% from age 65 onwards.", 65, 70], ["Benefits are halved from age 70.", 70, 50], ["From the 70th birthday, all benefits are 50% of the sums shown.", 70, 50],
    ["Every benefit is reduced to 25 per cent on the policy anniversary after the insured's 75th birthday.", 76, 25], ["From age 70,\nevery benefit is 50% of the amount shown above.", 70, 50]] as const)
    await test(`a step: ${say}`, () => { const s = ageStep(PAGE(say)); assert.deepEqual([s?.age, s?.percent], [age, percent]); });
  for (const say of ["From age 70, every benefit is 50% of the amount shown above if you still work.", "From age 70, the hospital benefit is 50% of the amount shown above.", "From age 70, rider benefits are 50% of the amount shown above.", "From age 70, every benefit may be reduced to 50%.", "All benefits increase to 150% from age 70.",
    "All benefits end at age 70.", "If you are aged 70 or over, we pay 50% of the benefits shown for accidental death.", "Age 70 and above: 50% of the premium", "Age 70 and above: 50% of all benefits, unless you are working", `${STEP}\nAccidental death stays at S$100,000.`, "From age 70, the premium is 50% of the amount shown above.", `${STEP}\nFrom age 80, every benefit is 25% of the amount shown above.`, `${STEP}\nThe fracture benefit is 80% from age 75.`, "From age 70, every benefit is 100% of the amount shown above."])
    await test(`no step: ${say}`, () => assert.equal(ageStep(PAGE(say)), null));
  // Critic on #1494: a label line under one of several amounts is that benefit's own.
  for (const say of ["Age 70 and above: 50% of the benefit", "Age 70 and above: 50% of the sum insured"]) {
    await test(`no step under one of several: ${say}`, () => assert.equal(ageStep(`Accidental death: S$100,000\nFractures: S$4,000\n${say}`), null));
    await test(`a step with one amount: ${say}`, () => assert.equal(ageStep(`Accidental death: S$100,000\n${say}`)?.percent, 50));
  }
  // Critic on #1480: what stands beside it may narrow or undo it.
  for (const below of ["This does not apply to accidental death.", "Accidental death is not reduced.", "This applies to the hospital rider only.", "(Hospital rider only)", "The amounts shown above already reflect this.", "This reduction was removed on 01/03/2026.", "The fracture benefit is paid in full at any age."]) await test(`no step with, below it: ${below}`, () => assert.equal(ageStep(PAGE(`${STEP}\n${below}`)), null));
  for (const above of ["Hospital Cash Rider", "Rider: Hospital Cash", "Spouse", "Section 2", "Optional benefits", "Plan B"]) await test(`no step under: ${above}`, () => assert.equal(ageStep(PAGE(`${above}\nHospital cash: S$100 a day\n${STEP}`)), null));
  await test("a rider's own amount row above it changes nothing", () => assert.equal(ageStep(PAGE(`Hospital cash rider: S$100 a day\n${STEP}`))?.age, 70));
  const { checkReading } = await import("@/lib/benefit-table/check");
  const { coversOf } = await import("@/lib/benefit-table/assemble");
  const { noSumText } = await import("@/lib/benefit-table/headline");
  const read = checkReading({ id: "doc-a", name: "Schedule.pdf", readable: true, pages: [{ page: 1, text: PAGE(STEP) }] } as never, reading("Tern Senior Accident", "TG-618044", 100000, SUM, STEP) as never);
  const at = (dob: string | null) => coversOf([read], [{ id: "m", display_name: "Noor Aziz", relationship: "self", date_of_birth: dob, documents: ["doc-a"] }] as never, Math.floor(Date.parse("2026-12-25") / 86_400_000)).covers[0];
  await test("by the person's own age: reached, on the day, the day before, not known", () => {
    for (const dob of ["1953-03-02", "1956-12-25"]) { const c = at(dob); assert.equal(c.sumInsured, null, dob); assert.equal(c.notionalSum, 100000); assert.equal(noSumText(c), "S$100,000 printed, but it pays 50% from age 70"); }
    for (const dob of ["1956-12-26", "1981-01-01", null]) { const c = at(dob); assert.equal(c.sumInsured, 100000, String(dob)); assert.equal(c.agedWords, undefined); }
  });

  const { assembleTable, coverKeyOf, figureText, sectionKeyOf } = await import("@/lib/benefit-table/assemble");
  /** The rows as the full list and Ask read them: a reader that gave no conditions at all. */
  const rowsAt = (dob: string | null, pages: string[]) => {
    const row = (benefit: string, value: number, quote: string, pays = "amount") => ({ section: null, column: null, benefit, pays, value, percentOf: null, baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
    const raw = { ...reading("Tern Senior Accident", "TG-618044", 100000, SUM), benefits: [row("Accidental death", 100000, SUM), row("Fractures", 4000, "Fractures: S$4,000", "up_to")] };
    const r = checkReading({ id: "doc-a", name: "Schedule.pdf", readable: true, pages: pages.map((text, i) => ({ page: i + 1, text })) } as never, raw as never);
    const t = assembleTable([r], [{ id: "m", display_name: "Noor Aziz", relationship: "self", date_of_birth: dob, documents: ["doc-a"] }] as never, [{ section: sectionKeyOf("doc-a", { section: null, column: null }), cover: coverKeyOf({ product: "Tern Senior Accident", cover: "Accidental death", plan: null }), why: "x" }], [], new Date("2026-12-25T00:00:00Z"));
    return t.people[0].rows.map((x) => ({ benefit: x.benefit, figure: figureText(x.figure), conditions: x.conditions }));
  };
  const other = PAGE("Thank you.");
  for (const [what, pages] of [["on the same page", [PAGE(STEP)]], ["on page 2 of a one-product document", [other, `General notes\n${STEP}`]]] as const)
    await test(`every money row of someone past the age says the step, never its amount as theirs: ${what}`, () => {
      const aged = rowsAt("1953-03-02", [...pages]);
      assert.deepEqual(aged.map((x) => x.benefit).sort(), ["Accidental death", "Fractures"]);
      for (const x of aged) { assert.match(x.figure, /printed, but it pays 50% from age 70/); assert.ok(x.conditions.includes(STEP), JSON.stringify(x)); }
      for (const dob of ["1981-01-01", null]) for (const x of rowsAt(dob, [...pages])) { assert.doesNotMatch(x.figure, /from age/); assert.deepEqual(x.conditions, dob ? [] : [STEP], "no date of birth: the amount, with the printed sentence"); }
    });
  await test("a step the next page takes back is left alone; a premium's or a claim's own line changes nothing", () => {
    for (const back of ["The age reduction does not apply to accidental death.", "Benefits are not reduced at any age.", "There is no reduction from age 70 on accidental death.", "The sum insured is not reduced whatever your age."]) for (const x of rowsAt("1953-03-02", [PAGE(STEP), `General notes\n${back}`])) assert.doesNotMatch(x.figure, /from age/, back);
    for (const other of ["The premium is not reduced at any age.", "A late claim is not reduced.", "Reduction in sum insured is not allowed in the first two years.", "The sum insured is reduced only at your written request.", "Death benefits are reduced by any loan not repaid.", "Benefits are not reduced if you move abroad.",
      "The benefit is not reduced by payments from other insurers.", "If your age is misstated, benefits are reduced unless you pay the difference."]) assert.ok(rowsAt("1953-03-02", [PAGE(STEP), `General notes\n${other}`]).some((x) => /from age/.test(x.figure)), other);
  });
  await test("a step on page 2 that page 1 may change is left alone", () => { for (const x of rowsAt("1953-03-02", [PAGE("Accidental death is not reduced."), `General notes\n${STEP}`])) assert.doesNotMatch(x.figure, /from age/); });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("age step: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const ids = [randomUUID(), randomUUID()];
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { GET: list } = await import("@/app/api/benefit-table/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    async function household(id: string, dob: string) {
      const user = randomUUID();
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household age step')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,date_of_birth) VALUES($1,'Noor Aziz','self',$2) RETURNING id", [id, dob])).rows[0].id;
      const add = async (product: string, number: string, sum: number, text: string, quote: string, say?: string) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,$4,'Example Life Co',$5,'Personal Accident',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, product, number, `${pid}.pdf`]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ document: reading(product, number, sum, quote, say), pages: [] }), PROMPT_VERSION]);
        await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
          VALUES($1,$2,$3,'Personal Accident',$4,'SGD',$5,1,$6,true,true)`, [id, pid, member, sum, product, quote]);
      };
      await add("Tern Senior Accident", "TG-618044", 100000, PAGE(STEP), SUM, STEP);
      await add("Heron Accident", "HA-889902", 30000, TERM, "Accidental death: S$30,000");
      process.env.DEV_ACCOUNT_ID = user;
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string }[] };
      const page = await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=Personal%20Accident`))).json() as { confirmed: { amount: string | null; notes: string | null; product_name: string }[]; verdict: string };
      const data = await (await list(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      return { tile: JSON.stringify(home.coverages.find((c) => c.category === "Personal Accident")), page, list: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
    }
    const born = (years: number) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - years); d.setUTCDate(d.getUTCDate() - 40); return d.toISOString().slice(0, 10); };
    try {
      await test("aged 73: Home, Coverage and the full list never give the full sum as theirs; the cover and the other policy stay", async () => {
        const h = await household(ids[0], born(73));
        assert.match(h.tile, /"noFigure":true/, "the cover page says see the document, not \"amount not confirmed\"");
        assert.doesNotMatch(h.tile, /[^\d](?:100000|130000)[^\d]/); assert.match(h.tile, /"covered"/);
        const tern = h.page.confirmed.find((c) => c.product_name === "Tern Senior Accident")!, other = h.page.confirmed.find((c) => c.product_name === "Heron Accident")!;
        assert.equal(tern.amount, null); assert.ok(tern.notes?.includes(STEP), String(tern.notes)); assert.equal(Number(other.amount), 30000); assert.equal(other.notes, null);
        assert.equal(h.page.verdict, "covered"); assert.match(h.list, /S\$100,000 printed, but it pays 50% from age 70/); assert.match(h.list, /From age 70, every benefit is 50%/); assert.doesNotMatch(h.list, /S\$100,000(?! printed, but it pays)/);
      });
      await test("aged 45: the printed sums stay", async () => {
        const h = await household(ids[1], born(45));
        assert.deepEqual(h.page.confirmed.map((c) => Number(c.amount)).sort(), [100000, 30000]); assert.doesNotMatch(h.list, /printed, but it pays/);
      });
    } finally {
      for (const a of ids) { await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
    }
  }
  console.log(`age step: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
