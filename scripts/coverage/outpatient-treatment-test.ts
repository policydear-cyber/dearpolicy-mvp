/** Three things Coverage, Home and Benefits said wrongly about ordinary lines (TE2 round 183): "Outpatient kidney dialysis"
 * was carded as Outpatient, which Home reads as GP visits; and a premium printed "S$88.00 per month" on its own line lost
 * "a month" unless the reader's word stood somewhere on the page. Made-up documents; the route part uses a disposable
 * PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:outpatient-treatment-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { outpatientTreatment, shownCategory } from "@/lib/insurance";
import { categoryOfRow } from "@/lib/coverage/table-figures";
import { premiumLineFrequency } from "@/lib/benefit-table/check";
import { parseCell, readValueTerms } from "@/lib/claims/value-terms";
import { startsLater, tableConditions } from "@/lib/policies/row-wait";
import { readFileSync } from "node:fs";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
  await test("a line that names one treatment only is that treatment's", () => {
    for (const [line, kind] of [["Outpatient kidney dialysis: up to S$4,000 a month", "Kidney dialysis"], ["Outpatient Renal Dialysis\tS$30,000", "Kidney dialysis"], ["Dialysis (outpatient): S$2,000", "Kidney dialysis"], ["Outpatient cancer treatment: as charged", "Cancer treatment"],
      ["Outpatient chemotherapy and radiotherapy: up to S$20,000", "Cancer treatment"], ["Outpatient cancer drug treatment - S$3,000 per month", "Cancer treatment"], ["Outpatient treatment for cancer and kidney dialysis: S$10,000", "Kidney dialysis and cancer treatment"],
      ["Outpatient kidney dialysis (as charged)", "Kidney dialysis"], ["Up to S$3,000 a month for outpatient cancer treatment", "Cancer treatment"], ["Each month's outpatient cancer treatment: up to S$3,000", "Cancer treatment"]]) {
      assert.equal(shownCategory("Outpatient", line), kind, line); if (/^(?:Out|Dial|Each)/.test(line)) assert.equal(categoryOfRow({ benefit: line.split(/[:\t]| - /)[0] }), kind, line);
    }
  });
  await test("visits, and any line that says more, stay Outpatient", () => {
    for (const line of ["Outpatient", "Outpatient GP visits: S$50", "Outpatient specialist visits: S$1,000", "Outpatient benefits including cancer treatment: S$5,000", "Outpatient consultations and chemotherapy: S$5,000", "Outpatient treatment: S$2,000", "Outpatient: S$2,000, also kidney dialysis", "Clinic visits, dialysis: S$80", "Outpatient cancer screening: S$200", "Outpatient S$2,000, kidney dialysis S$3,000", "Outpatient, kidney dialysis: S$3,000", "Up to S$50 a visit for outpatient care and kidney dialysis"]) {
      assert.equal(outpatientTreatment(line), null, line); assert.equal(shownCategory("Outpatient", line), "Outpatient", line);
    }
    assert.equal(categoryOfRow({ benefit: "Outpatient GP visits" }), "Outpatient");
    assert.equal(categoryOfRow({ benefit: "Kidney dialysis", section: "Outpatient benefits" }), "Kidney dialysis"); assert.equal(categoryOfRow({ benefit: "Kidney dialysis", section: "Hospital benefits" }), null); assert.equal(categoryOfRow({ benefit: "Health screening", section: "Outpatient benefits" }), null);
    assert.equal(shownCategory("Hospitalisation", "Outpatient kidney dialysis: S$4,000"), "Hospitalisation"); assert.equal(shownCategory("Outpatient", null), "Outpatient");
  });
  await test("how often a premium is paid is read from its own line", () => {
    for (const [line, value, often] of [["Premium: S$88.00 per month", 88, "monthly"], ["Premium S$1,056.00 a year", 1056, "yearly"], ["Monthly premium: S$61.50", 61.5, "monthly"], ["Annual Premium\tS$720.00", 720, "yearly"], ["Premium: S$210.00 (quarterly)", 210, "quarterly"], ["Premium: S$400 payable every half year", 400, "half-yearly"],
      ["Monthly premium: S$88.00 (S$1,056.00 a year)", 88, "monthly"], ["Premium: S$88.00/month", 88, "monthly"]] as const) assert.equal(premiumLineFrequency(line, value), often, line);
    for (const [line, value] of [["Premium: S$88.00", 88], ["Annual premium: S$88.00 per month", 88], ["Premium: S$88.00, due on 1 January each year", 88], ["Monthly income benefit: S$3,000. Premium: S$61.50", 61.5], ["Premium: S$88.00 for a year of cover", 88], ["Premium: S$90.00 per month", 88], ["", 88]] as const) assert.equal(premiumLineFrequency(line, value), null, line);
  });

  await test("a benefit that starts later than its policy: the document's own sentence, whole", () => {
    for (const line of ["Maternity benefits start 10 months after the start date.", "Illness is not covered in the first 30 days.", "No benefit is paid for an illness found before 10/03/2027.", "Waiting period: 10 months", "Payable after 12 months of cover.", "A 90-day waiting period applies.", "The first 90 days are not covered.", "Cover starts from day 31.", "Maternity cover starts in the second policy year.", "Suicide is not covered in the first year."]) assert.deepEqual(startsLater([line, line, null]), [line], line);
    for (const line of ["in the first 30 days after birth", "Not payable for the first 3 days in hospital", "No waiting period applies.", "Waiting period: 90 days, waived for accidents", "Payable from the 4th day", "only before week 32", "Claims must be sent within 30 days.", "Up to 60 days each policy year", "Not covered in the first 30 days after discharge", "Not payable for the first 3 days of hospital stay.", "Claims not sent within the first 30 days are refused.", "No premium is due until 10/03/2027.", "No excess for the first 12 months of cover.", "No limit applies before 10/03/2027.", "Cover does not end until 10/03/2027.", "Paid 30 days after the policy ends.", "No medical check needed for the first 12 months.", "No increase before 01/03/2027.", "This benefit can not be cancelled before 01/03/2027.", "Benefit paid 30 days after the policy anniversary.", ""]) assert.deepEqual(startsLater([line]), [], line);
  });

  await test("a wait beside a benefit is that very row's own; two people's rows that differ say nothing", () => {
    const WAIT = "Maternity cover starts in the second policy year.", line = "Maternity: up to S$8,000 a year";
    const at = (page: number, excerpt: string, conditions: string[]) => ({ benefit: "Maternity", conditions, figure: { kind: "money", amount: 8000 }, source: { documentId: "d", page, excerpt } });
    const row = { documentId: "d", benefit: "Maternity", amount: 8000, page: 2, quote: line };
    assert.deepEqual(tableConditions(row, [at(2, line, [WAIT]), at(3, line, [])]), [WAIT]);
    assert.deepEqual(tableConditions(row, [at(2, line, [WAIT]), at(2, line, [WAIT])]), [WAIT]);
    assert.deepEqual(tableConditions(row, [at(2, line, [WAIT]), at(2, line, [])]), []);
    assert.deepEqual(tableConditions(row, [at(3, line, [WAIT])]), [], "another page");
    assert.deepEqual(tableConditions(row, [at(2, "Ms Tan Maternity S$8,000", [WAIT])]), [], "another line");
  });
  await test("a sum's printed scale is read in any letters, and an unsure one is never the bare figure", () => {
    for (const [printed, amount] of [["S$150K", 150000], ["S$1.5M", 1500000], ["S$1.5 Million", 1500000], ["S$1.5mn", 1500000], ["S$1.525mn", 1525000], ["S$1.255 million", 1255000], ["S$1,234.567K", 1234567], ["S$150 Thousand", 150000], ["S$2 bn", 2e9], ["S$1,500", 1500], ["S$150 per day", 150], ["S$150, monthly", 150]] as const) {
      const v = parseCell(printed); assert.equal(v.kind === "money" ? v.amount : null, amount, printed);
      const cap = readValueTerms([{ source: "cell", text: `Up to ${printed.split(/,? (?:per|monthly)/)[0]} per year` }]).caps[0]; assert.equal(cap?.kind === "money" ? cap.cents / 100 : null, amount, "limit of " + printed);
    }
    for (const printed of ["SGD 2 Mil", "S$2 Mio", "S$1.25 mil"]) { const v = parseCell(printed); assert.notEqual(v.kind, "money", printed); assert.equal(readValueTerms([{ source: "cell", text: `Up to ${printed} per year` }]).caps.length, 0, printed); }
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("outpatient treatment: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const ids = Array.from({ length: 8 }, () => randomUUID());
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { GET: benefits } = await import("@/app/api/benefits/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    /** `listOnly`: printed in the schedule and read into the benefit table, with no stored cover line. */
    async function household(id: string, lines: [string, string, number | null][], listOnly: [string, string, number, string[]?][] = []) {
      const user = randomUUID(), pid = randomUUID();
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household outpatient treatment')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Heron Care Plan','Example Life Co','HC-20931','Health',$4,$4,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, ["Policy Schedule", "Heron Care Plan", "Policy no. HC-20931", "Insured person: Noor Aziz", ...lines.map((l) => l[1]), ...listOnly.flatMap((l) => [l[1], ...(l[3] ?? [])])].join("\n")]);
      for (const [category, evidence, amount] of lines) await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
        VALUES($1,$2,$3,$4,$5,'SGD','Heron Care Plan',1,$6,true,true)`, [id, pid, member, category, amount, evidence]);
      if (listOnly.length) await query("INSERT INTO benefit_links(account_id,section_key,cover_key,why,chosen_by) VALUES($1,$2,'heron care plan|hospitalisation|','made up','household')", [id, `${pid}||`]);
      if (listOnly.length) await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ pages: [], document: { document: { kind: "personal_proof", product: "Heron Care Plan", insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: null, periodTo: null },
        covers: [{ person: "Noor Aziz", product: "Heron Care Plan", cover: "Hospitalisation", plan: null, riderOf: null, policyNumber: "HC-20931", sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: "Hospital ward: up to S$500,000 each policy year" }],
        benefits: listOnly.map(([benefit, quote, value, conditions]) => ({ section: null, column: null, benefit, pays: "amount", value, percentOf: null, baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: conditions ?? [], page: 1, quote })) } }), PROMPT_VERSION]);
      for (const [name, quote, value] of listOnly) await query(`INSERT INTO policy_benefits(id,account_id,policy_id,product_name,benefit_name,formula_kind,formula_value,currency,source_page,quote,needs_review)
        VALUES($1,$2,$3,'Heron Care Plan',$4,'fixed',$5,'SGD',1,$6,false)`, [randomUUID(), id, pid, name, value, quote]);
      process.env.DEV_ACCOUNT_ID = user;
      const list = (await (await benefits(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; startsLater: string | null }[] }).benefits;
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string; status: string }[] };
      const page = async (k: string) => await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=${encodeURIComponent(k)}`))).json() as { confirmed: Record<string, unknown>[]; verdict: string };
      return { later: (k: string) => list.find((b) => b.benefitName === k)?.startsLater, card: (k: string) => JSON.stringify(home.coverages.find((c) => c.category === k) ?? null), tile: (k: string) => home.coverages.find((c) => c.category === k)?.status ?? null, page };
    }
    try {
      const WARD: [string, string, number] = ["Hospitalisation", "Hospital ward: up to S$500,000 each policy year", 500000], KIDNEY: [string, string, number] = ["Outpatient", "Outpatient kidney dialysis: up to S$4,000 a month", 4000];
      await test("a hospital plan whose only outpatient line is dialysis gives no Outpatient card; Coverage keeps the line under its own kind", async () => {
        const h = await household(ids[0], [WARD, KIDNEY]);
        assert.notEqual(h.tile("Outpatient"), "covered"); assert.equal(h.tile("Hospitalisation"), "covered");
        assert.equal((await h.page("Outpatient")).verdict === "covered", false); assert.equal((await h.page("Outpatient")).confirmed.length, 0);
        const own = await h.page("Kidney dialysis"); assert.equal(own.verdict, "covered"); assert.equal(own.confirmed.length, 1); assert.ok(!("stored_category" in own.confirmed[0]));
        assert.equal((await h.page("Hospitalisation")).confirmed.length, 1);
      });
      await test("dialysis or cancer cover beside a listed kind has its own card with its limit, on Home too (Critic on #1545)", async () => {
        const CANCER: [string, string, number] = ["Outpatient", "Outpatient cancer treatment: up to S$20,000", 20000];
        const all = await household(ids[3], [WARD, KIDNEY, CANCER]);
        assert.equal(all.tile("Kidney dialysis"), "covered"); assert.match(all.card("Kidney dialysis"), /4,000/); assert.equal(all.tile("Cancer treatment"), "covered"); assert.match(all.card("Cancer treatment"), /20,?000/); assert.equal(all.tile("Hospitalisation"), "covered"); assert.notEqual(all.tile("Outpatient"), "covered");
        const ci = await household(ids[4], [["Critical Illness", "Critical illness: S$100,000", 100000], CANCER]);
        assert.equal(ci.tile("Cancer treatment"), "covered"); assert.equal(ci.tile("Critical Illness"), "covered");
      });
      await test("a treatment only the benefit table holds has its card and page too, and a plan without one has none (TE2 on #1545)", async () => {
        const h = await household(ids[5], [WARD], [["Outpatient kidney dialysis", "Outpatient kidney dialysis: up to S$4,000 a month", 4000]]);
        assert.equal(h.tile("Kidney dialysis"), "covered", h.card("Kidney dialysis")); assert.notEqual(h.tile("Outpatient"), "covered"); assert.equal((await h.page("Kidney dialysis")).verdict, "covered"); assert.equal(h.tile("Cancer treatment"), null);
        const gp = await household(ids[6], [WARD], [["Outpatient GP visits", "Outpatient GP visits: up to S$50 a visit", 50]]);
        assert.equal(gp.tile("Outpatient"), "covered"); assert.equal(gp.tile("Kidney dialysis"), null);
      });
      await test("Benefits says beside a delivery limit when maternity cover starts, and nothing beside the others (TE2 round 185)", async () => {
        const WAIT = "Maternity benefits start 10 months after the start date.";
        const h = await household(ids[7], [WARD], [["Normal delivery", "Normal delivery: up to S$8,000", 8000, [WAIT]], ["Ambulance", "Ambulance: up to S$300", 300]]);
        assert.equal(h.later("Normal delivery"), `The document says “${WAIT}”`); assert.equal(h.later("Ambulance"), null);
        assert.match(readFileSync("app/schedule/page.tsx", "utf8"), /data-testid="schedule-starts-later">\{benefit\.startsLater\}/);
      });
      await test("dialysis cover alone has its own card: nothing documented is hidden", async () => {
        const h = await household(ids[1], [KIDNEY]);
        assert.equal(h.tile("Kidney dialysis"), "covered"); assert.notEqual(h.tile("Outpatient"), "covered");
      });
      await test("control: GP visits keep the Outpatient card and page", async () => {
        const h = await household(ids[2], [WARD, ["Outpatient", "Outpatient GP visits: up to S$50 a visit", 50], KIDNEY]);
        assert.equal(h.tile("Outpatient"), "covered"); const p = await h.page("Outpatient"); assert.equal(p.verdict, "covered"); assert.equal(p.confirmed.length, 1);
      });
    } finally {
      for (const a of ids) { await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
    }
  }
  console.log(`outpatient treatment: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
