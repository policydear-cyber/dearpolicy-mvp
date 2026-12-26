/** Three plans of one person each call their cover "Hospitalisation". Home must still tie a tile to the plan whose rows it
 * shows, so cover that starts next month is not "Covered" today (TE2 round 188 #2). Local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:tile-document-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import type { TableModel } from "@/lib/benefit-table/model";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
/** In place of the model: each certificate's rows belong to its own cover. */
type Link = { section: string; cover: string; why: string };
const standIn = (links: Link[]): TableModel => ({ choice: { provider: "anthropic", model: "test-model" }, async call() { return { json: { links }, stopReason: "end_turn", model: "test-model", input: 1, output: 1, ms: 1 }; } });
type Row = [benefit: string, value: number];
const line = ([benefit, value]: Row) => `${benefit}: S$${value.toLocaleString("en-US")}`;
const reading = (product: string, number: string, rows: Row[], from: string, to: string) => ({ document: { kind: "personal_proof", product, insurer: "Example Health", namedPeople: ["Noor Aziz"], plan: null, periodFrom: from, periodTo: to },
  covers: [{ person: "Noor Aziz", product, cover: "Hospitalisation", plan: null, riderOf: null, policyNumber: number, sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote: line(rows[0]) }],
  benefits: rows.map((r) => ({ section: null, column: null, benefit: r[0], pays: "amount", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: line(r), _link: 0 })) });

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("tile document: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
    return;
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const ids = [randomUUID(), randomUUID()];
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const { PROMPT_VERSION, relink } = await import("@/lib/benefit-table/service");
  const { appDb } = await import("@/lib/benefit-table/app");
  const { coverKeyOf, sectionKeyOf } = await import("@/lib/benefit-table/assemble");
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  async function household(id: string, plans: [product: string, number: string, rows: Row[], from: number, to: number][]) {
    const user = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household tile document')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
    const links: Link[] = [];
    for (const [product, number, rows, from, to] of plans) {
      const pid = randomUUID();
      links.push({ section: sectionKeyOf(pid, { section: null, column: null }), cover: coverKeyOf({ product, cover: "Hospitalisation", plan: null }), why: "the certificate's own cover" });
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
        VALUES($1,$2,$3,$4,'Example Health',$5,'Hospitalisation',$6,$6,'ready','scan_clean',true,'certificate',95,$7)`, [pid, id, member, product, number, `${pid}.pdf`, iso(from)]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Certificate of Insurance\n${product}\nPolicy no. ${number}\nInsured: Noor Aziz\n${rows.map(line).join("\n")}`]);
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document: reading(product, number, rows, iso(from), iso(to)), pages: [] }), PROMPT_VERSION]);
    }
    await relink(appDb, standIn(links), id);
    process.env.DEV_ACCOUNT_ID = user;
    const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: Record<string, unknown>[] };
    return (category: string) => home.coverages.find((c) => c.category === category) ?? {};
  }
  const CI = "Critical illness", LIFE = "Death benefit", BILLS = "Hospital bills";
  await test("the kind only next month's plan has says when it starts, though three plans share one label", async () => {
    const tile = await household(ids[0], [["Finch Staff Care", "FH-88011", [[BILLS, 40000], [LIFE, 96000]], -250, 115], ["Heron Own Care", "HR-22044", [[BILLS, 100000]], -100, 265], ["Wren Staff Care", "WR-55901", [[BILLS, 60000], [LIFE, 120000], [CI, 50000]], 10, 375]]);
    if (process.env.SHOW) console.log(JSON.stringify([tile("Critical Illness"), tile("Death"), tile("Hospitalisation")]));
    assert.ok(tile("Critical Illness").startsText, "Critical Illness starts later"); assert.match(JSON.stringify(tile("Critical Illness")), /Wren Staff Care/);
    assert.ok(!tile("Death").startsText);
    assert.match(JSON.stringify(tile("Death")), /Finch Staff Care/); assert.match(JSON.stringify(tile("Death")), /Wren Staff Care \(starts /);
  });
  await test("control: the same plan already begun is covered today", async () => {
    const tile = await household(ids[1], [["Finch Staff Care", "FH-88011", [[BILLS, 40000]], -250, 115], ["Wren Staff Care", "WR-55901", [[BILLS, 60000], [CI, 50000]], -10, 355]]);
    assert.equal(tile("Critical Illness").status, "covered"); assert.ok(!tile("Critical Illness").startsText);
  });
  console.log(`tile document: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
