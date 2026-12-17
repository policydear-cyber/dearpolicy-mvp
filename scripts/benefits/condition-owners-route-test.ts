/** Benefits page, "Exclusions, waiting periods and limits": each condition says whose document it comes from, and a
 * condition from a document linked to no one says so (TE2 r53 #5: a wording's waiting period was listed for the whole
 * household with only a fallback title, so no one could tell which policy it belonged to). Runs the real Benefits
 * route on a disposable PostgreSQL with made-up documents; no model, no network.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s benefits:condition-owners-route-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("condition owners route: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)"); process.exit(0);
}
const ACCOUNT = randomUUID(), USER = randomUUID();
Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
let outbound = 0; const localFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) { outbound++; throw new Error("no network"); }
  return localFetch(input, init);
}) as typeof fetch;

async function main() {
  const { query } = await import("@/lib/db/client");
  const { ensureConditionSchema } = await import("@/lib/policies/condition-catalog");
  const { GET } = await import("@/app/api/benefits/route");
  let passed = 0; const failures: string[] = [];
  const test = async (name: string, fn: () => Promise<void>) => { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };
  await ensureConditionSchema();
  await query("INSERT INTO accounts(id,name) VALUES($1,'Condition owners test household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const P: Record<string, string> = {};
  for (const [name, rel] of [["Lena Okafor", "self"], ["Tomas Berg", "spouse"], ["Ines Berg", "child"]])
    P[name] = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  const doc = async (product: string | null, file: string, role: string, people: string[]) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role,insurer,extracted_json,document_authority)
      VALUES($1,$2,$3,$4,$5,$6,'ready','ready','scan_clean',$7,$8,'Example Mutual','{}'::jsonb,90)`,
      [id, ACCOUNT, P[people[0] ?? "Lena Okafor"], product, file, `test/${id}`, people.length > 0, role]);
    for (const name of people)
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'ai_name_match',0.95) ON CONFLICT DO NOTHING", [id, P[name], ACCOUNT]);
    return id;
  };
  const condition = (policy: string, product: string | null, days: number, quote: string) => query(
    `INSERT INTO policy_cover_conditions(account_id,policy_id,product_name,condition_kind,days,source_page,quote) VALUES($1,$2,$3,'waiting_period',$4,2,$5)`,
    [ACCOUNT, policy, product, days, quote]);
  try {
    const wording = await doc(null, "ci-wording.pdf", "policy_wording", []);
    const own = await doc("Harbour Critical Cover", "harbour.pdf", "certificate", ["Tomas Berg"]);
    const family = await doc("Harbour Family Health", "family.pdf", "certificate", ["Ines Berg", "Lena Okafor"]);
    await condition(wording, null, 90, "No benefit is payable for any illness first diagnosed within 90 days of the cover starting.");
    await condition(own, "Harbour Critical Cover", 30, "The insured must survive 30 days after diagnosis.");
    await condition(family, "Harbour Family Health", 60, "Illnesses within 60 days of the start are not covered.");
    type Body = { conditions: { policyId: string; owners?: string[] }[] };
    const get = async (who?: string) => { const r = await GET(new NextRequest(`http://localhost/api/benefits${who ? `?familyMemberId=${P[who]}` : ""}`)); assert.equal(r.status, 200); return (await r.json()) as Body; };
    const all = await get(), tomas = await get("Tomas Berg");
    const of = (b: Body, policy: string) => b.conditions.find((c) => c.policyId === policy);
    await test("C1 a condition from a document linked to no one has no owners (the page asks whose policy it is)", async () => {
      assert.deepEqual(of(all, wording)?.owners, []);
    });
    await test("C2 a condition names the person its document is linked to", async () => {
      assert.deepEqual(of(all, own)?.owners, ["Tomas Berg"]);
    });
    await test("C3 a document two people hold names both, in a steady order", async () => {
      assert.deepEqual(of(all, family)?.owners, ["Ines Berg", "Lena Okafor"]);
    });
    await test("C4 a person's view keeps only that person's documents' conditions, as before", async () => {
      assert.deepEqual(tomas.conditions.map((c) => c.policyId), [own]);
      assert.deepEqual(of(tomas, own)?.owners, ["Tomas Berg"]);
    });
    await test("C5 a removed household member is not named", async () => {
      await query("UPDATE family_members SET lifecycle_state='soft_deleted' WHERE id=$1", [P["Ines Berg"]]);
      assert.deepEqual(of(await get(), family)?.owners, ["Lena Okafor"]);
    });
  } finally {
    for (const t of ["policy_cover_conditions", "policy_members", "policies", "family_members", "household_members"])
      await query(`DELETE FROM ${t} WHERE ${t === "household_members" ? "household_id" : "account_id"}=$1`, [ACCOUNT]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]).catch(() => undefined);
  }
  await test("N no request left this machine", async () => assert.equal(outbound, 0));
  if (failures.length) { console.error(failures.join("\n")); console.error(`${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`condition owners route: ${passed} passed, 0 failed`); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
