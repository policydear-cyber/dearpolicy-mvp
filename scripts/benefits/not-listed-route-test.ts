/** Benefits page: a policy document with cover on file that gives no benefit row is named under "Not listed here", so a
 * whole policy is never left out of the page silently (live 23 Dec: a Prudential plan's medical, crisis and TPD covers
 * were on Coverage, Home and chat but missing from Benefits). Runs the real Benefits route on a throwaway in-memory
 * Postgres (PGlite) with the schema files applied, and made-up documents; no model, no network.
 *   npm run -s benefits:not-listed-route-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { NextRequest } from "next/server";
import { pool } from "@/lib/db/client";
import { setTelemetryAdapter } from "@/lib/telemetry";
import { NoopTelemetryAdapter } from "@/lib/telemetry/adapters";

const MIGRATIONS = [
  "sql/schema.sql", "sql/benefit-catalog.sql", "sql/cover-conditions.sql", "sql/coverage-ledger.sql", "sql/model-usage.sql",
  "sql/chat-upgrade.sql", "sql/claim-composition.sql", "sql/claim-evidence.sql", "sql/critical-illness.sql", "sql/disability.sql",
  "sql/model-provenance.sql", "sql/rate-limit.sql", "sql/background-jobs.sql", "sql/lifecycle.sql", "sql/claim-reviewers.sql",
  "sql/processing-failure-diagnostics.sql", "sql/storage-purge.sql", "sql/household-rls.sql", "sql/infrastructure-rls.sql",
  "sql/policy-member-exclusions.sql", "sql/detected-name-dismissals.sql",
];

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
  setTelemetryAdapter(new NoopTelemetryAdapter());
  const db = new PGlite({ extensions: { vector, pgcrypto } });
  await db.waitReady;
  await db.exec(`
    CREATE ROLE anon NOLOGIN NOINHERIT; CREATE ROLE authenticated NOLOGIN NOINHERIT; CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;`);
  for (const file of MIGRATIONS) await db.exec(await readFile(path.resolve(file), "utf8"));
  let lock = Promise.resolve();
  const run = async (text: string, params: unknown[] = []) => {
    const prev = lock; let release!: () => void; lock = new Promise<void>((r) => { release = r; }); await prev;
    try {
      if (!params.length) { const res = await db.exec(text); const last = res[res.length - 1]; return { rows: last?.rows ?? [], rowCount: (last as { affectedRows?: number })?.affectedRows ?? last?.rows?.length ?? 0 }; }
      const r = await db.query(text, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    } finally { release(); }
  };
  pool.query = ((text: string, params: unknown[] = []) => run(text, params)) as typeof pool.query;
  pool.connect = (async () => ({ query: (text: string, params: unknown[] = []) => run(text, params), release: () => undefined })) as unknown as typeof pool.connect;
  const { query } = await import("@/lib/db/client");
  const { ensureConditionSchema } = await import("@/lib/policies/condition-catalog");
  const { ensureBenefitSchema } = await import("@/lib/policies/benefit-catalog");
  const { GET } = await import("@/app/api/benefits/route");
  let passed = 0; const failures: string[] = [];
  const test = async (name: string, fn: () => Promise<void>) => { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };
  await ensureConditionSchema(); await ensureBenefitSchema();
  await query("INSERT INTO accounts(id,name) VALUES($1,'Not listed test household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const P: Record<string, string> = {};
  for (const [name, rel] of [["Lena Okafor", "self"], ["Tomas Berg", "spouse"]])
    P[name] = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  const doc = async (product: string | null, role: string, person: string, number: string | null) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role,insurer,policy_number,extracted_json,document_authority,benefits_indexed_at)
      VALUES($1,$2,$3,$4,$5,$6,'ready','ready','scan_clean',true,$7,'Example Mutual',$8,'{}'::jsonb,90,now())`,
      [id, ACCOUNT, P[person], product, `${id}.pdf`, `test/${id}`, role, number]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'ai_name_match',0.95) ON CONFLICT DO NOTHING", [id, P[person], ACCOUNT]);
    return id;
  };
  const cover = (policy: string, person: string, category: string, product: string, confirmed = true) => query(
    `INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
     VALUES($1,$2,$3,$4,NULL,'SGD',$5,1,$5,$6,true)`, [ACCOUNT, policy, P[person], category, product, confirmed]);
  const benefit = (policy: string, product: string) => query(
    `INSERT INTO policy_benefits(account_id,policy_id,product_name,benefit_name,traits,formula_kind,formula_value,currency,source_page,quote,conditions,requirements,needs_review)
     VALUES($1,$2,$3,'Hospital cash','{}'::text[],'daily',100,'SGD',2,'Hospital cash S$100 a day, up to 30 days.','[]'::jsonb,'[]'::jsonb,false)`, [ACCOUNT, policy, product]);
  try {
    const listed = await doc("Harbour Health Plan", "personal_schedule", "Lena Okafor", "HH-200300");
    await cover(listed, "Lena Okafor", "Hospitalisation", "Harbour Health Plan"); await benefit(listed, "Harbour Health Plan");
    const sameContract = await doc("Harbour Health Plan", "certificate", "Lena Okafor", "hh 200300");
    await cover(sameContract, "Lena Okafor", "Hospitalisation", "Harbour Health Plan");
    const unlisted = await doc("Lighthouse Protector Plus", "personal_schedule", "Tomas Berg", "LP-778899");
    await cover(unlisted, "Tomas Berg", "Critical Illness", "Crisis Cover");
    const receipt = await doc("Lighthouse Protector Plus", "premium_receipt", "Tomas Berg", "RC-445566");
    await cover(receipt, "Tomas Berg", "Death", "Lighthouse Protector Plus");
    // One unlisted contract on two documents (a certificate and a schedule): named once (TE2 LOW).
    const pairCert = await doc("Kestrel Accident Plan", "certificate", "Tomas Berg", "KA-909090");
    await cover(pairCert, "Tomas Berg", "Personal Accident", "Kestrel Accident Plan");
    const pairSched = await doc("Kestrel Accident Plan", "personal_schedule", "Tomas Berg", "ka 909090");
    await cover(pairSched, "Tomas Berg", "Personal Accident", "Kestrel Accident Plan");
    // A document not read for this page yet is in the "still being read" box, never named here (TE2 LOW).
    const unread = await doc("Osprey Health", "personal_schedule", "Tomas Berg", "OH-121212");
    await cover(unread, "Tomas Berg", "Hospitalisation", "Osprey Health");
    await query("UPDATE policies SET benefits_indexed_at=NULL WHERE id=$1", [unread]);
    const unconfirmed = await doc("Seabird Term", "personal_schedule", "Tomas Berg", "ST-112233");
    await cover(unconfirmed, "Tomas Berg", "Death", "Seabird Term", false);
    type Body = { benefits: { policyId: string }[]; notListed?: { id: string; name: string }[] };
    const get = async (who?: string) => { const r = await GET(new NextRequest(`http://localhost/api/benefits${who ? `?familyMemberId=${P[who]}` : ""}`)); assert.equal(r.status, 200); return (await r.json()) as Body; };
    const all = await get(), lena = await get("Lena Okafor"), tomas = await get("Tomas Berg");
    await test("L1 a policy with cover on file and no benefit row is named, so it is not left out silently", async () => {
      assert.deepEqual(all.notListed?.map((d) => [d.id, d.name]), [[unlisted, "Lighthouse Protector Plus"], [pairCert, "Kestrel Accident Plan"]]);
    });
    await test("L2 another document of a listed contract (same number, spacing aside) is not named: its benefits are listed", async () => {
      assert.ok(all.benefits.some((b) => b.policyId === listed));
      assert.ok(!all.notListed?.some((d) => d.id === sameContract));
    });
    await test("L3 a receipt and a cover that is not confirmed never name a document", async () => {
      assert.ok(!all.notListed?.some((d) => d.id === receipt || d.id === unconfirmed));
    });
    await test("L4 a person's view names only that person's documents", async () => {
      assert.deepEqual(lena.notListed ?? [], []);
      assert.deepEqual(tomas.notListed?.map((d) => d.id), [unlisted, pairCert]);
    });
    await test("L5 a removed document is not named", async () => {
      await query("UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=ANY($1::uuid[])", [[unlisted, pairCert, pairSched]]);
      assert.deepEqual((await get()).notListed ?? [], []);
    });
  } finally {
    for (const t of ["policy_benefits", "policy_coverages", "policy_members", "policies", "family_members", "household_members"])
      await query(`DELETE FROM ${t} WHERE ${t === "household_members" ? "household_id" : "account_id"}=$1`, [ACCOUNT]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]).catch(() => undefined);
  }
  await test("N no request left this machine", async () => assert.equal(outbound, 0));
  const { namesInWords, notListedDocuments } = await import("@/lib/policies/benefits-not-listed");
  await test("W names in words", async () => {
    assert.equal(namesInWords(["A"]), "A"); assert.equal(namesInWords(["A", "B"]), "A and B"); assert.equal(namesInWords(["A", "B", "C"]), "A, B and C");
    assert.deepEqual(notListedDocuments([{ id: "x", name: "X", policyNumber: "12" }, { id: "y", name: "X", policyNumber: "1 2" }], []).length, 2, "short numbers never join");
  });
  if (failures.length) { console.error(failures.join("\n")); console.error(`${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`benefits not listed route: ${passed} passed, 0 failed`); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
