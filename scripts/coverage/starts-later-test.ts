/** A life plan that starts next month beside one in force: today's total leaves its sum out and its part says when it
 * starts. A plan that prints only "Hospital bills" has hospital cover. Local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:starts-later-test */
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
  covers: [{ person: "Noor Aziz", product, cover: product, plan: null, riderOf: null, policyNumber: number, sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote: line(rows[0]) }],
  benefits: rows.map((r) => ({ section: null, column: null, benefit: r[0], pays: "amount", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: line(r), _link: 0 })) });

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("starts later: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
    return;
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const ids = Array.from({ length: 9 }, () => randomUUID());
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const { PROMPT_VERSION, relink } = await import("@/lib/benefit-table/service");
  const { appDb } = await import("@/lib/benefit-table/app");
  const { coverKeyOf, sectionKeyOf } = await import("@/lib/benefit-table/assemble");
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  async function household(id: string, plans: [product: string, number: string, rows: Row[], from: number, to: number][], type = "Life") {
    const user = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household starts later')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
    const links: Link[] = [];
    for (const [product, number, rows, from, to] of plans) {
      const pid = randomUUID();
      links.push({ section: sectionKeyOf(pid, { section: null, column: null }), cover: coverKeyOf({ product, cover: product, plan: null }), why: "the certificate's own cover" });
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
        VALUES($1,$2,$3,$4,'Example Health',$5,$8,$6,$6,'ready','scan_clean',true,'certificate',95,$7)`, [pid, id, member, product, number, `${pid}.pdf`, iso(from), type]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Certificate of Insurance\n${product}\nPolicy no. ${number}\nInsured: Noor Aziz\n${rows.map(line).join("\n")}`]);
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document: reading(product, number, rows, iso(from), iso(to)), pages: [] }), PROMPT_VERSION]);
    }
    await relink(appDb, standIn(links), id);
    process.env.DEV_ACCOUNT_ID = user;
    const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: Record<string, unknown>[] };
    return (category: string) => home.coverages.find((c) => c.category === category) ?? {};
  }
  type Tile = { status?: string; amount?: number | null; startsText?: string; parts?: { name: string; amount: number | null; startsText?: string }[] | null };
  let n = 2;
  const DEATH = "Death benefit";
  await test("two life plans, one starting next month: only the one in force is today's total", async () => {
    const t = (await household(ids[0], [["Finch Staff Life", "FL-88011", [[DEATH, 96000], ["Hospital bills", 40000]], -250, 115], ["Wren Home Life", "WR-55901", [[DEATH, 120000]], 10, 3650]]))("Death") as Tile;
    assert.equal(t.status, "covered"); assert.equal(t.amount, 96000, JSON.stringify(t));
    const parts = t.parts ?? []; assert.deepEqual(parts.map((p) => p.amount).sort(), [120000, 96000]);
    assert.ok(parts.find((p) => p.amount === 120000)!.startsText); assert.ok(!parts.find((p) => p.amount === 96000)!.startsText);
  });
  await test("control: both in force are added as before; a row named only Hospital bills is hospital cover", async () => {
    const tile = await household(ids[1], [["Finch Staff Life", "FL-88011", [[DEATH, 96000], ["Hospital bills", 40000]], -250, 115], ["Wren Home Life", "WR-55901", [[DEATH, 120000]], -10, 3650]]);
    const t = tile("Death") as Tile;
    assert.equal(t.amount, 216000, JSON.stringify(t)); assert.ok(!(t.parts ?? []).some((p) => p.startsText));
    assert.equal(tile("Hospitalisation").status, "covered");
  });
  await test("what the person pays, a pet's or a daily benefit in a bracket is no hospital cover", async () => {
    for (const b of ["Hospital bills (deductible)", "Hospital bills (your share)", "Hospital treatment (pets)", "Hospitalisation (daily)", "Hospital expenses (excess)"]) {
      const t = (await household(ids[n++], [["Finch Care", "FC-10021", [[b, 2000]], -50, 300]]))("Hospitalisation") as Tile & { displayAmount?: string | null };
      assert.deepEqual([t.status, t.amount ?? null, t.displayAmount ?? null], ["not_covered", null, null], b);
    }
  });
  await test("a pet plan's or a travel plan's hospital bill is not the person's hospital cover", async () => {
    for (const type of ["Pet", "Travel"]) assert.equal((await household(ids[n++], [["Merle Care", "MC-10021", [["Hospital bills", 5000]], -50, 300]], type))("Hospitalisation").status, "not_covered", type);
  });
  console.log(`starts later: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
