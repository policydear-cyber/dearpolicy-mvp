/** One owner per household: reading a document's benefits (POST /api/benefits/index, "Try again" on Benefits) is the
 * owner's. A member gets 403 and nothing is read or noted; the list (GET) stays open to members. Throwaway in-memory
 * Postgres (PGlite), one made-up household, no model and no network.
 *   npm run -s schedule:read-again-owner-only-test */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { NextRequest } from "next/server";
import { pool } from "@/lib/db/client";
import { setTelemetryAdapter } from "@/lib/telemetry";
import { NoopTelemetryAdapter } from "@/lib/telemetry/adapters";
import { ACTIVE_HOUSEHOLD_COOKIE } from "@/lib/auth/request-context";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE|BENEFIT_TABLE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

const MIGRATIONS = [
  "sql/schema.sql", "sql/benefit-catalog.sql", "sql/cover-conditions.sql", "sql/coverage-ledger.sql", "sql/model-usage.sql",
  "sql/chat-upgrade.sql", "sql/claim-composition.sql", "sql/claim-evidence.sql", "sql/critical-illness.sql", "sql/disability.sql",
  "sql/model-provenance.sql", "sql/rate-limit.sql", "sql/background-jobs.sql", "sql/lifecycle.sql", "sql/claim-reviewers.sql",
  "sql/processing-failure-diagnostics.sql", "sql/storage-purge.sql", "sql/household-rls.sql", "sql/infrastructure-rls.sql",
];
const id = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;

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
  const serial = async <T>(fn: () => Promise<T>): Promise<T> => {
    const prev = lock; let release!: () => void; lock = new Promise<void>((r) => { release = r; });
    await prev; try { return await fn(); } finally { release(); }
  };
  const run = async (text: string, params: unknown[] = []) => {
    if (!params.length) { const res = await db.exec(text); const last = res[res.length - 1]; return { rows: last?.rows ?? [], rowCount: (last as { affectedRows?: number })?.affectedRows ?? last?.rows?.length ?? 0 }; }
    const r = await db.query(text, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  pool.query = ((text: string, params: unknown[] = []) => serial(() => run(text, params))) as typeof pool.query;
  pool.connect = (async () => ({ query: (text: string, params: unknown[] = []) => serial(() => run(text, params)), release: () => undefined })) as unknown as typeof pool.connect;

  const owner = id("b9910000", 1), member = id("b9910000", 2), A = id("a9910000", 1), person = id("d9910000", 1), doc = id("f9910000", 1);
  await pool.query(`INSERT INTO accounts(id,name) VALUES($1,'A')`, [A]);
  await pool.query(`INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member')`, [A, owner, member]);
  await pool.query(`INSERT INTO family_members(id,account_id,display_name,relationship) VALUES($1,$2,'Jane Doe','self')`, [person, A]);
  await pool.query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,document_role,personal_coverage_confirmed,document_authority,processing_status,original_filename,storage_key,file_hash,quarantine_status)
    VALUES($1,$2,$3,'Bluewater General','Bluewater Shield','BW-1','personal_schedule',true,90,'ready','Schedule.pdf','k','sha256:x','scan_clean')`, [doc, A, person]);
  await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,'Schedule of benefits')`, [A, doc]);

  const { GET, POST } = await import("@/app/api/benefits/index/route");
  const asUser = (u: string) => { process.env.DEV_AUTH_ENABLED = "1"; process.env.DEV_ACCOUNT_ID = u; };
  const req = (method: string, body?: unknown) => new NextRequest("http://localhost/api/benefits/index", {
    method, headers: { cookie: `${ACTIVE_HOUSEHOLD_COOKIE}=${A}`, "content-type": "application/json", origin: "http://localhost" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const unread = async () => (await pool.query(`SELECT benefits_indexed_at FROM policies WHERE id=$1`, [doc])).rows[0].benefits_indexed_at;
  const notes = async () => JSON.stringify((await pool.query(`SELECT to_jsonb(p) AS row FROM policies p WHERE id=$1`, [doc])).rows[0].row);
  let passed = 0;

  asUser(member);
  assert.equal((await GET(req("GET"))).status, 200, "a member still sees what is waiting to be read");
  passed++;
  const before = await notes();
  for (const body of [{}, { policyId: doc }, { conditionsOnly: true }]) {
    const r = await POST(req("POST", body));
    assert.equal(r.status, 403, `a member may not read a document (${JSON.stringify(body)})`);
  }
  assert.equal(await unread(), null, "nothing was read for the member");
  assert.equal(await notes(), before, "the document row is untouched (no read, no failure noted)");
  passed++;

  asUser(owner);
  assert.notEqual((await POST(req("POST", {}))).status, 403, "the owner is not refused");
  passed++;
  console.log(`read again owner only: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
