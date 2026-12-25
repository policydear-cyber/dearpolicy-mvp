/** Many page loads at the same moment never freeze the server (TE2, 25 Dec: five Coverage loads at once each held one of
 * the five database connections while waiting for a second, and nothing on that server answered again). Runs the real
 * routes on a disposable PostgreSQL for a made-up household:
 *   - more Coverage, Documents and document-page loads at once than there are connections: every one answers;
 *   - more user transactions at once than connections, each asking the pool for a second one inside: every one finishes;
 *   - when every connection really is taken, a caller fails after the time limit instead of waiting for ever, and the
 *     server answers again once they are free.
 * No model call; no paid call. Needs DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL.
 *   npm run -s coverage:many-at-once-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("many at once: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
const ACCOUNT = randomUUID(), USER = randomUUID(), AT_ONCE = 12;
Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER, DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ACCOUNT, DATABASE_POOL_MAX: "5", DATABASE_POOL_WAIT_MS: "4000" });
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];

let passed = 0; const failures: string[] = [];
const within = <T>(work: Promise<T>, ms: number, what: string): Promise<T> => {
  let timer: NodeJS.Timeout;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`${what}: no answer in ${ms} ms`)), ms); })]).finally(() => clearTimeout(timer));
};
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const times = <T>(fn: () => Promise<T>) => Promise.all(Array.from({ length: AT_ONCE }, fn));

async function main() {
  const { query, pool } = await import("@/lib/db/client");
  const { createUserSupabaseClient } = await import("@/lib/db/authz-client");
  const { GET: coverage } = await import("@/app/api/coverage/route");
  const { GET: documents } = await import("@/app/api/policies/route");
  const { GET: document } = await import("@/app/api/policies/[id]/route");
  await query("INSERT INTO accounts(id,name) VALUES($1,'Many at once test household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Mira Tan','self') RETURNING id", [ACCOUNT])).rows[0].id;
  const policy = randomUUID();
  await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role,insurer)
    VALUES($1,$2,$3,'Lotus Life','lotus.pdf',$4,'ready','ready','scan_clean',true,'personal_schedule','Harbourline Assurance')`, [policy, ACCOUNT, member, `test/${policy}`]);
  await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [policy, member, ACCOUNT]);
  await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
    VALUES($1,$2,$3,'Death',100000,'SGD','Lotus Life',1,'Death benefit S$100,000',true,true)`, [ACCOUNT, policy, member]);

  // The first load of each kind too, as on a new server.
  const get = (path: string) => new NextRequest(`http://localhost${path}`);
  await test("more user transactions than connections, each asking the pool for a second one, all finish", async () => {
    const done = await within(times(() => createUserSupabaseClient(USER, async (client) => {
      await client.query("SELECT 1");
      return (await pool.query<{ n: number }>("SELECT 1 AS n")).rows[0].n;
    })), 10_000, "transactions");
    assert.deepEqual([...new Set(done)], [1]);
  });
  const pages: [string, () => Promise<Response>][] = [
    ["Coverage", () => coverage(get(`/api/coverage?familyMemberId=${member}&category=Death`))],
    ["Documents", () => documents(get("/api/policies"))],
    ["one document", () => document(get(`/api/policies/${policy}`), { params: Promise.resolve({ id: policy }) })],
  ];
  for (const [name, load] of pages) await test(`${AT_ONCE} loads of ${name} at once all answer`, async () => {
    const answers = await within(times(load), 15_000, name);
    assert.deepEqual([...new Set(answers.map((r) => r.status))], [200]);
    if (name === "Coverage") for (const r of answers) {
      const body = await r.json() as { verdict: string; member: { name: string }; confirmed: { amount: string }[] };
      assert.deepEqual([body.verdict, body.member.name, Number(body.confirmed[0]?.amount)], ["covered", "Mira Tan", 100000]);
    }
  });
  await test("with every connection taken a caller fails in time, and the server answers again after", async () => {
    const held = await within(Promise.all(Array.from({ length: 5 }, () => pool.connect())), 5_000, "taking every connection");
    try {
      await assert.rejects(within(pool.query("SELECT 1"), 8_000, "a caller"), /timeout/i);
      await assert.rejects(within(createUserSupabaseClient(USER, (c) => c.query("SELECT 1")), 8_000, "a user transaction"), /timeout/i);
    } finally { held.forEach((c) => c.release()); }
    const after = await within(times(() => createUserSupabaseClient(USER, (c) => c.query("SELECT 1"))), 8_000, "after"); // no turn was lost
    assert.equal(after.length, AT_ONCE);
  });
  await test("a user transaction opened inside another never waits for ever", async () => {
    const nested = await within(Promise.allSettled(Array.from({ length: AT_ONCE }, () =>
      createUserSupabaseClient(USER, () => createUserSupabaseClient(USER, (c) => c.query("SELECT 1"))))), 20_000, "nested");
    assert.equal(nested.length, AT_ONCE);
    await within(createUserSupabaseClient(USER, (c) => c.query("SELECT 1")), 8_000, "after nested");
  });

  if (!failures.length) await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]).catch(() => undefined);
  for (const f of failures) console.error("FAIL", f);
  console.log(`many at once: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main().catch((e) => { console.error(e); process.exit(1); });
