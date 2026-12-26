/** What a home, car or pet plan covers is the thing's: shown for everyone who holds the plan, on Coverage and Benefits (TE2 round 208). The route
 * part runs only with DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL. No model, no network. */
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { thingInsured } from "@/lib/benefit-table/thing-insured";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";

let passed = 0; const failures: string[] = [];
async function test(name: string, run: () => void | Promise<void>) { try { await run(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const PEOPLE = ["Noor Aziz", "Hana Aziz"];
const of = (benefit: string, line = `${benefit}: up to S$60,000`, more: { section?: string; column?: string; conditions?: string[]; product?: string } = {}) =>
  thingInsured({ benefit, section: more.section ?? null, column: more.column ?? null, conditions: more.conditions ?? [], line }, { product: more.product ?? "Tern Home Plan", people: PEOPLE });

async function main() {
  await test("everyday home, car and pet lines", () => {
    for (const b of ["Contents", "Household contents", "Damage to the building", "Building", "Buildings and contents", "Renovation", "Fixtures and fittings", "Alternative accommodation", "Removal of debris"]) assert.equal(of(b), "home", b);
    for (const b of ["Own damage", "Windscreen", "Damage to your car", "Loss of or damage to the vehicle"]) assert.equal(of(b, undefined, { product: "Tern Motor" }), "vehicle", b);
    assert.equal(of("Vet fees", "Vet fees: S$3,000 per year", { product: "Tern Pet Plan" }), "pet");
  });
  await test("a line about people, a trip or a plan's column is left as it was", () => {
    for (const b of ["Personal accident", "Family personal liability", "Death", "Personal belongings", "Hospital bills", "Contents worn by you", "Home nursing"]) assert.equal(of(b), null, b);
    for (const line of ["Contents: up to S$60,000 for each insured person", "Contents (Noor Aziz): up to S$60,000", "Contents: up to S$60,000 for Hana", "Contents: up to S$60,000 per person", "Contents: S$60,000, half each", "Contents: S$60,000 shared by both"]) assert.equal(of("Contents", line), null, line);
    assert.equal(of("Contents", undefined, { product: "Tern Travel Plan" }), null); assert.equal(of("Contents", undefined, { column: "Plan A" }), null);
    assert.equal(of("Contents", undefined, { section: "Cover for your child" }), null); assert.equal(of("Contents", undefined, { conditions: ["Owned by Noor Aziz only"] }), null);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) console.log("things insured: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route");
    const plan = async (product: string, kind: string, rows: [string, number, string][]) => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), number = "TH-4418-2", cover = rows[0][0], sum = rows[0][1];
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household things insured')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const members: string[] = [];
      for (const [i, name] of PEOPLE.entries()) members.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, i ? "sibling" : "self"])).rows[0].id);
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Tern General',$5,$6,$7,$7,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, members[0], product, number, kind, `${pid}.pdf`]);
      for (const m of members) {
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
        await query("INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified) VALUES($1,$2,$3,$4,$5,'SGD',$6,1,$7,true,true)", [id, pid, m, kind, sum, product, rows[0][2]]);
      }
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: ${PEOPLE.join(" and ")}\n${rows.map((r) => r[2]).join("\n")}`]);
      const document = { document: { kind: "personal_proof", product, insurer: "Tern General", namedPeople: PEOPLE, plan: null, periodFrom: null, periodTo: null },
        covers: PEOPLE.map((person) => ({ person, product, cover, plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: rows[0][2] })),
        benefits: rows.map((r, i) => ({ section: null, column: null, benefit: r[0], pays: "up_to", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: r[2], _link: i })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,'fixed',$4,'SGD',1,$5)", [id, pid, r[0], r[1], r[2]]);
      await query("INSERT INTO benefit_links(account_id,section_key,cover_key,why,chosen_by) VALUES($1,$2,$3,'test','model')", [id, sectionKeyOf(pid, { section: null, column: null }), coverKeyOf({ product, cover, plan: null, riderOf: null })]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await Promise.all(members.map(async (m) => ((await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${m}`))).json()) as { benefits: { benefitName: string }[] }).benefits.map((b) => b.benefitName).sort()));
      return { shown: PEOPLE.map((name) => data.people.find((p) => p.name === name)?.rows.map((x) => x.benefit).sort() ?? []), listed, page: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
    };
    await test("a joint home plan: building and contents stand for both owners, with no doubt whose they are", async () => {
      const { shown, listed, page } = await plan("Tern Home Plan", "Home", [["Damage to the building", 400000, "Damage to the building: up to S$400,000"], ["Contents", 60000, "Contents: up to S$60,000"]]);
      assert.deepEqual(shown, Array(2).fill(["Contents", "Damage to the building"])); assert.deepEqual(listed, shown);
      assert.doesNotMatch(page, /may be for|couldn’t tell/); assert.match(page, /Shared with Hana Aziz\. These amounts are for the home, not for each person\./);
    });
    await test("control: a benefit for a person on the same plan is still no one's, and keeps the doubt", async () => {
      const { shown, page } = await plan("Tern Home Plan", "Home", [["Damage to the building", 400000, "Damage to the building: up to S$400,000"], ["Accidental injury at home", 20000, "Accidental injury at home: up to S$20,000"]]);
      assert.deepEqual(shown, Array(2).fill(["Damage to the building"])); assert.match(page, /We couldn’t tell who it is for/);
    });
  }
  console.log(`things insured: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
