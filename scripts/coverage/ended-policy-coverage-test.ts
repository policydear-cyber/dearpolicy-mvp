/** Coverage leaves out a policy Home no longer counts: one the insurer's letter says was surrendered or cancelled, one that
 * lapsed, or one the household said it did not renew. Before, Home dropped it and Coverage still said "Covered" with its sum.
 * Real dashboard and Coverage routes against a disposable PostgreSQL, with and without the benefit table; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:ended-policy-coverage-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { withoutDocuments } from "@/lib/coverage/ended-cover";

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
  await test("a cover another document still gives keeps its rows", () => {
    const at = (coverKey: string, documentId: string) => ({ coverKey, source: { documentId } });
    const person = { covers: [at("a", "1"), at("a", "2"), at("b", "1")], rows: [at("a", "2"), at("a", "1"), at("b", "3")] };
    assert.deepEqual(withoutDocuments(person, new Set(["1"])), { covers: [at("a", "2")], rows: [at("a", "2")] });
    assert.equal(withoutDocuments(person, new Set()), person);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("ended policy on Coverage: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const accounts: string[] = [], tabled = Array.from({ length: 9 }, () => randomUUID());
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: tabled.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { GET: list } = await import("@/app/api/benefit-table/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    async function household(letter: string | null, id: string, read = false) {
      accounts.push(id);
      const user = randomUUID();
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household ended policy coverage')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      const add = async (role: string, product: string, number: string, text: string, sum: number | null) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,$4,'Example Life Co',$5,'Life',$6,$6,'ready','scan_clean',$7,$8,$9)`, [pid, id, member, product, number, `${pid}.pdf`, sum != null, role, sum != null ? 95 : 40]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        if (read && sum != null) await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ pages: [], document: {
          document: { kind: "personal_proof", product, insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: null, periodTo: null }, benefits: [],
          covers: [{ person: "Noor Aziz", product, cover: "Death", plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: `Sum Assured S$${sum.toLocaleString("en-US")}` }] } }), PROMPT_VERSION]);
        if (sum != null) await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
          VALUES($1,$2,$3,'Death',$4,'SGD',$5,1,$6,true,true)`, [id, pid, member, sum, product, `Sum Assured S$${sum.toLocaleString("en-US")}`]);
      };
      await add("personal_schedule", "Kestrel Life", "KL-204471", "Policy Schedule\nPolicy no. KL-204471\nLife Assured: Noor Aziz\nSum Assured S$100,000", 100000);
      await add("personal_schedule", "Heron Term", "HT-889902", "Policy Schedule\nPolicy no. HT-889902\nLife Assured: Noor Aziz\nSum Assured S$50,000", 50000);
      if (letter) await add("insurer_letter", "Kestrel Life", "KL-204471", `Example Life Co\nPolicy no. KL-204471\nDear Noor Aziz,\n${letter}`, null);
      process.env.DEV_ACCOUNT_ID = user;
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string; amount: number | null }[] };
      const page = await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=Death`))).json() as { confirmed: { amount: string | null; product_name: string | null }[]; verdict: string };
      const data = read ? await (await list(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData : null;
      const shown = data ? renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/g, " ").replace(/\s+/g, " ") : "";
      return { data, shown, home: home.coverages.find((c) => c.category === "Death")?.amount ?? null, page: page.confirmed.map((c) => Number(c.amount)).sort((a, b) => a - b), verdict: page.verdict };
    }
    try {
      for (const table of [false, true]) {
        const which = table ? "with the table" : "without the table";
        let n = 0;
        const next = () => table ? tabled[n++] : randomUUID();
        for (const [what, letter] of [["surrendered", "Your policy was surrendered on 02/11/2026."], ["cancelled", "Your policy was cancelled from the start on 05/12/2026 and is not in force."],
          ["lapsed", "Your policy lapsed on 02/11/2026 because the premium was not paid."]] as const)
          await test(`${which}: a ${what} policy is left out on Coverage as on Home`, async () => {
            const h = await household(letter, next());
            assert.equal(h.home, 50000); assert.deepEqual(h.page, [50000]); assert.equal(h.verdict, "covered");
          });
        for (const [what, letter] of [["no letter", null], ["a letter that only quotes a surrender value", "The surrender value of your policy is S$4,200.00 as at 02/11/2026."]] as const)
          await test(`${which}: with ${what}, both policies stay on Coverage`, async () => {
            const h = await household(letter, next());
            assert.equal(h.home, 150000); assert.deepEqual(h.page, [50000, 100000]);
          });
      }
      await test("the full coverage list leaves the policy out and says so; Documents is still sent its cover", async () => {
        const h = await household("Your policy was surrendered on 02/11/2026.", tabled[6], true);
        assert.match(h.shown, /Heron Term .*S\$50,000/); assert.doesNotMatch(h.shown, /100,000/);
        assert.match(h.shown, /Noor Aziz 1 cover/); assert.match(h.shown, /No longer in force, so not listed: Kestrel Life\./);
        assert.deepEqual(h.data!.people[0].covers.map((c) => c.sumInsured).sort(), [100000, 50000]);
      });
      await test("the full coverage list keeps both policies when no letter ends one", async () => {
        const h = await household("The surrender value of your policy is S$4,200.00 as at 02/11/2026.", tabled[7], true);
        assert.match(h.shown, /100,000/); assert.match(h.shown, /50,000/); assert.doesNotMatch(h.shown, /No longer in force/);
        assert.equal(h.data!.people[0].ended, undefined);
      });
      await test("with every policy ended, the person is listed with what ended and never asked for an upload", async () => {
        const h = await household("Your policy was surrendered on 02/11/2026.", tabled[8], true), p = h.data!.people[0];
        const all = { ...h.data!, people: [{ ...p, ended: p.covers.map((c) => c.source.documentId) }] };
        const text = renderToStaticMarkup(createElement(BenefitTableCoverage, { data: all })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
        assert.match(text, /Noor Aziz No longer in force, so not listed: (?:Kestrel Life, Heron Term|Heron Term, Kestrel Life)\./);
        assert.doesNotMatch(text, /No covers? (?:yet|found)|Upload|S\$/);
      });
    } finally {
      for (const a of accounts) {
        await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined);
        await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined);
      }
    }
  }
  console.log(`ended policy on Coverage: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
