/** Benefits says a bare "$" amount in the household's own currency, as Coverage and Premiums do (TE2 round 160: S$150,000 on
 * Coverage, "150,000 (currency not stated in the policy wording)" on Benefits). The real Benefits route on a disposable
 * PostgreSQL, made-up documents; no model, no network.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run benefits:settings-currency-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { NO_HOUSEHOLD_CURRENCY } from "@/lib/documents/household-currency-options";
import { printsBareMoney } from "@/lib/policies/benefit-settings-currency";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
let passed = 0;
const failures: string[] = [];
const test = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };

async function main() {
  await test("money, and what isn't", () => {
    for (const [q, v] of [["Critical illness benefit: $150,000", 150000], ["Hospital cash $80 a day", 80], ["Death 150,000.00", 150000], ["Limit 1,500 per trip", 1500], ["Death benefit: 150,000", 150000], ["Hospitalisation 200,000 (each policy year)", 200000], ["Dental: 1,000 per visit", 1000], ["Medical expenses 1,000 per member", 1000], ["Item 4 Baggage 3,000", 3000], ["Loss of credit cards 1,000", 1000], ["Lost baggage points and miles: $1,500", 1500]] as const) assert.ok(printsBareMoney(q, v), q);
    for (const [q, v] of [["Hospital cash 80 a day", 80], ["Up to 60 days", 60], ["Pays 50%", 50], ["US$150,000", 150000], ["$1.5 million", 1.5], ["$150,000", 15000], [null, 5],
      ["Welcome points: 10,000 points", 10000], ["Reward points: 10,000", 10000], ["Air miles 10,000 a year", 10000], ["Ambulance transfer: within 1,500 km", 1500], ["Units held: 10,000 units", 10000],
      ["Baggage: up to 2,000 kg", 2000], ["Clause 4.10", 4.1], ["Nursing care hours: 1,000", 1000], ["Rewards balance: 10,000", 10000], ["Days covered: 1,095", 1095], ["Loan interest rate: 5.50 a year", 5.5], ["Network doctors: 1,200", 1200], ["Number of claims: 1,200", 1200], ["Medical visits: 1,200", 1200], ["Panel of 1,500 clinics", 1500], ["Up to 1,500 wombats", 1500]] as const) assert.ok(!printsBareMoney(q, v), String(q));
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) console.log("settings currency: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  else {
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1" });
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client");
    const { GET } = await import("@/app/api/benefits/route");
    await query("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS currency text"); // sql/household-currency.sql
    const ids: string[] = [];
    type Doc = { product: string; number: string; page: string; rows: [name: string, value: number, currency: string | null, quote: string, kind?: string, rowKind?: string][] };
    async function pays(currency: string | null, docs: Doc[]) {
      const id = randomUUID(), user = randomUUID(); ids.push(id);
      await query("INSERT INTO accounts(id,name,currency) VALUES($1,'Settings currency test',$2)", [id, currency]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      for (const d of docs) {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role,insurer)
          VALUES($1,$2,$3,$4,$5,$6,$6,'ready','ready','scan_clean',true,'personal_schedule','Example Life Co')`, [pid, id, member, d.product, d.number, `${pid}.pdf`]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, d.page]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        for (const [name, value, cur, quote, kind, rowKind] of d.rows)
          await query(`INSERT INTO policy_benefits(id,account_id,policy_id,product_name,benefit_name,formula_kind,formula_value,currency,source_page,quote,conditions,requirements,needs_review,row_kind)
            VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,1,$8,'[]'::jsonb,'[]'::jsonb,false,$9)`, [id, pid, d.product, name, kind ?? "fixed", value, cur, quote, rowKind ?? "benefit"]);
      }
      process.env.DEV_ACCOUNT_ID = user;
      const res = await GET(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`));
      const body = await res.json() as { benefits: { benefitName: string; pays: string; currency: string | null; currencyFromSettings?: true }[] };
      assert.equal(res.status, 200, JSON.stringify(body));
      return (n: string) => { const b = body.benefits.find((x) => x.benefitName === n); assert.ok(b, `${n} in ${body.benefits.map((x) => x.benefitName)}`); return b!; };
    }
    const ci = (page = "Policy Schedule\nCritical illness benefit: $150,000\nDeductible: $3,500", more: Doc["rows"] = []): Doc => ({ product: "Tern Critical Care", number: "TC-20011", page,
      rows: [["Critical illness benefit", 150000, null, "Critical illness benefit: $150,000"], ["Yearly deductible", 3500, null, "Deductible: $3,500", "none", "deductible"], ...more] });
    try {
      await test("set to S$: the bare amount is S$, with the settings note, and the stored rule still has no currency", async () => {
        const b = await pays("SGD", [ci()]);
        assert.match(b("Critical illness benefit").pays, /^S\$150,000/); assert.equal(b("Critical illness benefit").currencyFromSettings, true); assert.equal(b("Critical illness benefit").currency, null);
        assert.match(b("Yearly deductible").pays, /SGD 3,500/);
      });
      await test("another household's currency", async () => assert.match((await pays("MYR", [ci()]))("Critical illness benefit").pays, /^(?:RM|MYR)\s?150,000/));
      await test("nothing chosen, or \"don't assume\": as before", async () => { for (const c of [null, NO_HOUSEHOLD_CURRENCY]) { const b = (await pays(c, [ci()]))("Critical illness benefit"); assert.match(b.pays, /currency not stated/); assert.equal(b.currencyFromSettings, undefined); } });
      await test("a lettered currency on the row stands", async () => assert.match((await pays("SGD", [ci(undefined, [["Overseas care", 50000, "USD", "Overseas care: US$50,000"]])]))("Overseas care").pays, /US\$50,000|USD/));
      await test("another currency on the document holds it", async () => assert.match((await pays("SGD", [ci("Policy Schedule\nCritical illness benefit: $150,000\nOverseas care: US$50,000")]))("Critical illness benefit").pays, /currency not stated/));
      await test("another currency on the same policy's other paper holds it", async () => assert.match((await pays("SGD", [ci(), { product: "Tern Critical Care", number: "TC-20011", page: "Endorsement\nAll amounts are in US dollars (USD).", rows: [] }]))("Critical illness benefit").pays, /currency not stated/));
      await test("another policy's currency doesn't", async () => assert.match((await pays("SGD", [ci(), { product: "Heron Travel", number: "HT-9", page: "Medical: US$50,000", rows: [] }]))("Critical illness benefit").pays, /^S\$150,000/));
      await test("a page that states S$ itself needs no note", async () => { const b = (await pays("SGD", [ci("Policy Schedule\nAll amounts in S$\nCritical illness benefit: $150,000")]))("Critical illness benefit"); assert.match(b.pays, /^S\$150,000/); assert.equal(b.currencyFromSettings, undefined); });
    } finally {
      for (const a of ids) for (const t of ["policy_benefits", "policy_members", "policy_pages", "policies", "family_members", "household_members", "accounts"])
        await query(`DELETE FROM ${t} WHERE ${t === "accounts" ? "id" : t === "household_members" ? "household_id" : "account_id"}=$1`, [a]).catch(() => undefined);
    }
  }
  console.log(`settings currency: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
