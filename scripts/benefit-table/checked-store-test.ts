/** A document's checked reading kept in the database (lib/benefit-table/checked-store.ts, sql/benefit-checked-readings.sql):
 * a new server instance takes it instead of working it out again, and it can never be stale, only absent.
 * Part 1 runs the migration and the store's statements on an in-memory Postgres (PGlite); part 2 runs the Benefits load
 * against a scripted database. Made-up data; no network, no model.
 *   npm run benefit-table:checked-store-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { buildId, readChecked, resumeStore, storeAvailable, writeChecked } from "@/lib/benefit-table/checked-store";
import { forgetCheckedMemory, pagesPrint, tableFor, type Db } from "@/lib/benefit-table/service";
import type { CheckedReading } from "@/lib/benefit-table/check";

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
const D1 = "00000000-0000-4000-8000-0000000000d1", D2 = "00000000-0000-4000-8000-0000000000d2";
const reading = (documentId: string, extra: Record<string, unknown> = {}) => ({ documentId, document: "Plan", covers: [], benefits: [{ benefit: "Arm", page: 1, document: "Plan", documentId }], dropped: [], ...extra }) as unknown as CheckedReading;

async function pg() {
  const db = new PGlite();
  await db.exec(`CREATE TABLE accounts (id uuid PRIMARY KEY); CREATE TABLE policies (id uuid PRIMARY KEY, account_id uuid, lifecycle_state text NOT NULL DEFAULT 'active');
    INSERT INTO accounts VALUES ('${A}'), ('${B}'); INSERT INTO policies VALUES ('${D1}', '${A}'), ('${D2}', '${B}');`);
  await db.exec(readFileSync("sql/benefit-checked-readings.sql", "utf8"));
  await db.exec(readFileSync("sql/benefit-checked-readings.sql", "utf8")); // idempotent
  const run: Db = async (sql, params) => (await db.query(sql, params as unknown[])).rows as Record<string, unknown>[];
  return { db, run };
}

async function main() {
  await test("the build id is the deploy's, and none means the store is not used", async () => {
    assert.equal(buildId({}), null);
    assert.equal(buildId({ VERCEL_DEPLOYMENT_ID: "  " }), null);
    assert.equal(buildId({ VERCEL_DEPLOYMENT_ID: "dpl_1" }), "dpl_1");
  });

  await test("a stored check is read back exactly, and only for the same key, build and household", async () => {
    resumeStore();
    const { run } = await pg();
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: reading(D1) }]);
    const got = await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]));
    assert.deepEqual(got.get(D1), reading(D1));
    assert.equal((await readChecked(run, A, "dpl_1", new Map([[D1, "other-key"]]))).size, 0, "a changed reading, page or name finds nothing");
    assert.equal((await readChecked(run, A, "dpl_2", new Map([[D1, "k1"]]))).size, 0, "another deploy's code finds nothing");
    assert.equal((await readChecked(run, B, "dpl_1", new Map([[D1, "k1"]]))).size, 0, "another household finds nothing");
    assert.equal(storeAvailable(), true);
  });

  await test("a new answer replaces the old one, and another household cannot overwrite a document's row", async () => {
    resumeStore();
    const { run } = await pg();
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: reading(D1) }]);
    await writeChecked(run, A, "dpl_2", [{ policyId: D1, key: "k2", checked: reading(D1, { document: "Renamed" }) }]);
    assert.equal((await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]))).size, 0);
    assert.equal((await readChecked(run, A, "dpl_2", new Map([[D1, "k2"]]))).get(D1)?.document, "Renamed");
    await writeChecked(run, B, "dpl_3", [{ policyId: D1, key: "k3", checked: reading(D1, { document: "Theirs" }) }]);
    assert.equal((await readChecked(run, A, "dpl_2", new Map([[D1, "k2"]]))).get(D1)?.document, "Renamed", "the row is still the owner's");
  });

  await test("a check that would change in JSON (undefined, NaN) is not stored; a row for another document is not used", async () => {
    resumeStore();
    const { run } = await pg();
    await writeChecked(run, A, "dpl_1", [
      { policyId: D1, key: "k1", checked: reading(D1, { odd: undefined }) },
      { policyId: D2, key: "k2", checked: reading(D2, { n: Number.NaN }) }]);
    assert.equal((await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]))).size, 0);
    await run("UPDATE benefit_checked_readings SET checked=$1::jsonb", [JSON.stringify(reading(D2))]).catch(() => undefined);
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: reading(D1) }]);
    await run("UPDATE benefit_checked_readings SET checked=$1::jsonb WHERE policy_id=$2", [JSON.stringify(reading(D2)), D1]);
    assert.equal((await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]))).size, 0, "a row that names another document is ignored");
  });

  await test("a document deleted or scrubbed before the write, or not this household's, keeps nothing", async () => {
    resumeStore();
    const { run } = await pg();
    await run("UPDATE policies SET lifecycle_state='deleted' WHERE id=$1", [D1]);
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: reading(D1) }]);
    assert.equal((await run("SELECT 1 FROM benefit_checked_readings", [])).length, 0, "a deleted document's check is not written");
    await writeChecked(run, A, "dpl_1", [{ policyId: D2, key: "k2", checked: reading(D2) }]);
    assert.equal((await run("SELECT 1 FROM benefit_checked_readings", [])).length, 0, "another household's document is not written for");
    assert.equal(storeAvailable(), true);
  });

  await test("deleting the document deletes its stored check", async () => {
    resumeStore();
    const { run } = await pg();
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: reading(D1) }]);
    await run("DELETE FROM policies WHERE id=$1", [D1]);
    assert.equal((await run("SELECT 1 FROM benefit_checked_readings", [])).length, 0);
  });

  await test("without the table, reading and writing fail quietly and the store rests for a while", async () => {
    resumeStore();
    const db = new PGlite();
    const run: Db = async (sql, params) => (await db.query(sql, params as unknown[])).rows as Record<string, unknown>[];
    assert.equal((await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]))).size, 0);
    assert.equal(storeAvailable(), false);
    resumeStore();
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: reading(D1) }]);
    assert.equal(storeAvailable(), false);
    resumeStore();
  });

  await test("the Benefits load stores what it worked out, and a new instance takes it without the pages' text", async () => {
    resumeStore();
    process.env.VERCEL_DEPLOYMENT_ID = "dpl_test";
    try {
      const text = "Death 100%\nArm 20%\nAisha Rahman S$100,000";
      const doc = { document: { kind: "policy_wording", product: "Plan", insurer: null, namedPeople: [], plan: null, periodFrom: null, periodTo: null },
        covers: [], benefits: [{ section: null, column: null, benefit: "Arm", pays: "percent", value: 20, percentOf: "sum_insured", baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: "Arm 20%" }] };
      const stored = JSON.stringify({ document: doc, pages: [{ page: 1, json: doc }] });
      const store = new Map<string, { account_id: string; check_key: string; build: string; checked: unknown }>();
      const log: string[] = [];
      const db: Db = async (sql, p) => {
        const q = sql.replace(/\s+/g, " ").trim();
        log.push(q.slice(0, 40));
        if (q.startsWith("SELECT to_regclass")) return [{ ok: true }];
        if (q.startsWith("SELECT id, display_name, preferred_name FROM family_members")) return [];
        if (q.startsWith("SELECT id, original_filename, processing_status"))
          return [{ reading_live: true, id: D1, account_id: A, original_filename: "Plan.pdf", processing_status: "ready", lifecycle_state: "active", superseded_at: null }];
        if (q.startsWith("SELECT policy_id, count(*)")) return [{ policy_id: D1, pages: 1, print: pagesPrint([{ page: 1, text }]) }];
        if (q.startsWith("SELECT policy_id, page_number, text FROM policy_pages")) { log.push("PAGES"); return [{ policy_id: D1, account_id: A, page_number: 1, text }]; }
        if (q.startsWith("SELECT policy_id, reading FROM benefit_readings")) return [{ policy_id: D1, reading: stored }];
        if (q.startsWith("SELECT policy_id, check_key, checked FROM benefit_checked_readings"))
          return [...store].filter(([, r]) => r.account_id === p[0] && r.build === p[1]).map(([policy_id, r]) => ({ policy_id, check_key: r.check_key, checked: r.checked }));
        if (q.startsWith("INSERT INTO benefit_checked_readings")) {
          for (const r of JSON.parse(p[0] as string)) store.set(r.policy_id, { account_id: p[1] as string, check_key: r.check_key, build: p[2] as string, checked: r.checked });
          return [];
        }
        if (q.startsWith("SELECT section_key") || q.startsWith("SELECT family_member_id") || q.startsWith("SELECT to_jsonb(a)")) return [];
        throw new Error("fake db: unexpected statement " + q.slice(0, 80));
      };
      forgetCheckedMemory();
      const first = await tableFor(db, A);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(store.size, 1, "the check worked out was stored");
      assert.ok(log.includes("PAGES"), "the first load fetched the pages");
      log.length = 0;
      forgetCheckedMemory(); // a new server instance
      const second = await tableFor(db, A);
      assert.ok(!log.includes("PAGES"), "a new instance did not fetch the pages' text");
      assert.deepEqual(JSON.parse(JSON.stringify(second.table)), JSON.parse(JSON.stringify(first.table)), "the same table either way");
      // Another build never uses the row.
      process.env.VERCEL_DEPLOYMENT_ID = "dpl_other";
      log.length = 0;
      forgetCheckedMemory();
      await tableFor(db, A);
      assert.ok(log.includes("PAGES"), "another deploy checks afresh");
    } finally { delete process.env.VERCEL_DEPLOYMENT_ID; forgetCheckedMemory(); resumeStore(); }
  });

  await test("with no deploy id nothing is read or written", async () => {
    delete process.env.VERCEL_DEPLOYMENT_ID;
    const asked: string[] = [];
    const db: Db = async (sql) => {
      const q = sql.replace(/\s+/g, " ").trim(); asked.push(q);
      if (q.startsWith("SELECT to_regclass")) return [{ ok: true }];
      if (q.startsWith("SELECT policy_id, reading FROM benefit_readings") || q.startsWith("SELECT id,") || q.startsWith("SELECT section_key") || q.startsWith("SELECT family_member_id") || q.startsWith("SELECT to_jsonb(a)")) return [];
      throw new Error("unexpected " + q.slice(0, 60));
    };
    await tableFor(db, A);
    assert.ok(!asked.some((q) => q.includes("benefit_checked_readings")));
  });

  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`benefit-table checked-store: ${passed} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
