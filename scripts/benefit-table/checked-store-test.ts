/** A document's checked reading kept in the database (lib/benefit-table/checked-store.ts, sql/benefit-checked-readings.sql):
 * a new server instance takes it instead of working it out again, and it can never be stale, only absent.
 * Part 1 runs the migration and the store's statements on an in-memory Postgres (PGlite); part 2 runs the Benefits load
 * against a scripted database. Made-up data; no network, no model.
 *   npm run benefit-table:checked-store-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { buildId, readChecked, resumeStore, storeAvailable, writeChecked, storableKind } from "@/lib/benefit-table/checked-store";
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

  // Measured on the live site (12 Dec): one document's check held a NUL, was never kept, and was worked out on every load.
  await test("a check holding a NUL character is kept and read back exactly, with the others in the load", async () => {
    resumeStore();
    const { run } = await pg();
    const D3 = "00000000-0000-4000-8000-0000000000d3";
    await run("INSERT INTO policies VALUES ($1, $2)", [D3, A]);
    const withNul = reading(D1, { document: "odd\u0000name", nested: [{ ["key\u0000part"]: ["a\u0000b", 1, null, true] }], plain: "no nul here" });
    const before = JSON.stringify(withNul);
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: withNul }, { policyId: D3, key: "k3", checked: reading(D3) }]);
    assert.equal(storeAvailable(), true, "the batch did not fail");
    assert.equal(JSON.stringify(withNul), before, "the check handed in is untouched");
    assert.deepEqual((await run("SELECT policy_id FROM benefit_checked_readings ORDER BY policy_id", [])).map((r) => r.policy_id), [D1, D3]);
    const back = await readChecked(run, A, "dpl_1", new Map([[D1, "k1"], [D3, "k3"]]));
    assert.deepEqual(back.get(D1), withNul, "read back exactly, NULs and all");
    assert.deepEqual(back.get(D3), reading(D3));
    // What sits in the database holds no NUL and says how it was written.
    const raw = (await run("SELECT checked FROM benefit_checked_readings WHERE policy_id=$1", [D1]))[0].checked as Record<string, unknown>;
    const stored = typeof raw === "string" ? JSON.parse(raw) : raw;
    assert.equal(JSON.stringify(stored).includes("\\u0000"), false);
    assert.equal(stored.nulAs, "\uE000");
  });

  await test("a check holding both a NUL and the stand-in character is not kept; a wrapper naming another document is ignored", async () => {
    resumeStore();
    const { run } = await pg();
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: reading(D1, { document: "a\u0000b\uE000c" }) }]);
    assert.equal((await run("SELECT 1 FROM benefit_checked_readings", [])).length, 0);
    // The stand-in character alone needs no wrapper and is kept as it is.
    const only = reading(D1, { document: "b\uE000c" });
    await writeChecked(run, A, "dpl_1", [{ policyId: D1, key: "k1", checked: only }]);
    assert.deepEqual((await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]))).get(D1), only);
    await run("UPDATE benefit_checked_readings SET checked=$1::jsonb WHERE policy_id=$2", [JSON.stringify({ nulAs: "\uE000", checked: reading(D2) }), D1]);
    assert.equal((await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]))).size, 0, "a wrapped row that names another document is ignored");
    for (const odd of [{ nulAs: "\uE000" }, { nulAs: "ab", checked: reading(D1) }, { nulAs: "a", checked: reading(D1) }, { nulAs: 1, checked: reading(D1) }, { nulAs: "\uE000", checked: null }, { nulAs: "\uE000", checked: "x" }]) {
      await run("UPDATE benefit_checked_readings SET checked=$1::jsonb WHERE policy_id=$2", [JSON.stringify(odd), D1]);
      assert.equal((await readChecked(run, A, "dpl_1", new Map([[D1, "k1"]]))).size, 0, JSON.stringify(odd));
    }
  });

  await test("the write locks the document's row, so a delete in progress is waited for, in id order like the other multi-row lockers (statement pin; two sessions need a real server)", async () => {
    const src = readFileSync("lib/benefit-table/checked-store.ts", "utf8").replace(/\s+/g, " ");
    assert.match(src, /JOIN policies p ON p\.id=\(r->>'policy_id'\)::uuid AND p\.account_id=\$2::uuid AND \$\{activePredicate\("p"\)\} ORDER BY p\.id FOR SHARE OF p ON CONFLICT/);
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
      let text = "Death 100%\nArm 20%\nAisha Rahman S$100,000", filename = "Plan.pdf", family: { id: string; display_name: string; preferred_name: null }[] = [];
      const doc = { document: { kind: "policy_wording", product: "Plan", insurer: null, namedPeople: [], plan: null, periodFrom: null, periodTo: null },
        covers: [], benefits: [{ section: null, column: null, benefit: "Arm", pays: "percent", value: 20, percentOf: "sum_insured", baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: "Arm 20%" }] };
      let stored = JSON.stringify({ document: doc, pages: [{ page: 1, json: doc }] });
      const store = new Map<string, { account_id: string; check_key: string; build: string; checked: unknown }>();
      const log: string[] = [];
      const db: Db = async (sql, p) => {
        const q = sql.replace(/\s+/g, " ").trim();
        log.push(q.slice(0, 40));
        if (q.startsWith("SELECT to_regclass")) return [{ ok: true }];
        if (q.startsWith("SELECT id, display_name, preferred_name FROM family_members")) return family;
        if (q.startsWith("SELECT id, original_filename, processing_status"))
          return [{ reading_live: true, id: D1, account_id: A, original_filename: filename, processing_status: "ready", lifecycle_state: "active", superseded_at: null }];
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
      // Anything the check came from changes: the stored row is not used and the document is checked afresh, then stored again.
      const coldLoad = async () => { await new Promise((r) => setTimeout(r, 20)); log.length = 0; forgetCheckedMemory(); const t = await tableFor(db, A); return { t, fetched: log.includes("PAGES") }; };
      assert.equal((await coldLoad()).fetched, false, "unchanged: taken from the store");
      text = text.replace("Arm 20%", "Arm 25%");
      const edited = await coldLoad();
      assert.equal(edited.fetched, true, "an edited page checks afresh");
      assert.equal((await coldLoad()).fetched, false);
      const doc2 = { ...doc, benefits: [{ ...doc.benefits[0], value: 25, quote: "Arm 25%" }] };
      stored = JSON.stringify({ document: doc2, pages: [{ page: 1, json: doc2 }] });
      assert.equal((await coldLoad()).fetched, true, "a changed stored reading checks afresh");
      assert.equal((await coldLoad()).fetched, false);
      filename = "Renamed.pdf";
      assert.equal((await coldLoad()).fetched, true, "a renamed document checks afresh");
      assert.equal((await coldLoad()).fetched, false);
      family = [{ id: "p1", display_name: "Aisha Rahman", preferred_name: null }];
      assert.equal((await coldLoad()).fetched, true, "a changed household member checks afresh");
      assert.equal((await coldLoad()).fetched, false);
      // What is stored is the check before the shown title is put on it, so what a new instance takes is what was worked out.
      const fromStore = await coldLoad(), afresh = (store.clear(), await coldLoad());
      assert.equal(afresh.fetched, true);
      assert.deepEqual(JSON.parse(JSON.stringify(fromStore.t.table)), JSON.parse(JSON.stringify(afresh.t.table)));
      // A caller that measures gets each step's milliseconds (numbers only) and the same table.
      await new Promise((r) => setTimeout(r, 20));
      forgetCheckedMemory();
      const marks: Record<string, number> = {};
      const timed = await tableFor(db, A, marks);
      assert.deepEqual(Object.keys(marks).sort(), ["assemble", "check", "checkedHere", "keep_nul", "keep_number", "keep_other", "keep_undefined", "list", "pages", "people", "prints", "printDiffers", "rest", "store"].sort());
      for (const v of Object.values(marks)) assert.ok(Number.isFinite(v) && v >= 0);
      assert.equal(marks.checkedHere, 0, "taken from the store: nothing checked here");
      for (const k of ["printDiffers", "keep_nul", "keep_number", "keep_other", "keep_undefined"]) assert.equal(marks[k], 0, k);
      // Checked here (nothing stored yet): the fingerprints agree and the check can be kept, so every cause counts 0.
      store.clear(); forgetCheckedMemory();
      const here: Record<string, number> = {};
      await tableFor(db, A, here);
      assert.equal(here.checkedHere, 1);
      for (const k of ["printDiffers", "keep_nul", "keep_number", "keep_other", "keep_undefined"]) assert.equal(here[k], 0, k);
      assert.deepEqual(JSON.parse(JSON.stringify(timed.table)), JSON.parse(JSON.stringify(afresh.t.table)));
      // Another build never uses the row.
      process.env.VERCEL_DEPLOYMENT_ID = "dpl_other";
      assert.equal((await coldLoad()).fetched, true, "another deploy checks afresh");
    } finally { delete process.env.VERCEL_DEPLOYMENT_ID; forgetCheckedMemory(); resumeStore(); }
  });

  await test("with no deploy id nothing is read or written", async () => {
    delete process.env.VERCEL_DEPLOYMENT_ID;
    const asked: string[] = [];
    const db: Db = async (sql) => {
      const q = sql.replace(/\s+/g, " ").trim(); asked.push(q);
      if (q.startsWith("SELECT to_regclass")) return [{ ok: true }];
      // One readable document with a stored reading, so there is a check that would be stored if the store were on.
      const d = { document: { kind: "policy_wording", product: "Plan", insurer: null, namedPeople: [], plan: null, periodFrom: null, periodTo: null }, covers: [], benefits: [] };
      if (q.startsWith("SELECT id, original_filename, processing_status"))
        return [{ reading_live: true, id: D1, account_id: A, original_filename: "Plan.pdf", processing_status: "ready", lifecycle_state: "active", superseded_at: null }];
      if (q.startsWith("SELECT policy_id, count(*)")) return [{ policy_id: D1, pages: 1, print: pagesPrint([{ page: 1, text: "Plan" }]) }];
      if (q.startsWith("SELECT policy_id, page_number, text FROM policy_pages")) return [{ policy_id: D1, account_id: A, page_number: 1, text: "Plan" }];
      if (q.startsWith("SELECT policy_id, reading FROM benefit_readings")) return [{ policy_id: D1, reading: JSON.stringify({ document: d, pages: [{ page: 1, json: d }] }) }];
      if (q.startsWith("SELECT id,") || q.startsWith("SELECT section_key") || q.startsWith("SELECT family_member_id") || q.startsWith("SELECT to_jsonb(a)")) return [];
      throw new Error("unexpected " + q.slice(0, 60));
    };
    forgetCheckedMemory();
    await tableFor(db, A);
    await new Promise((r) => setTimeout(r, 20)); // the write would come after the response
    assert.ok(asked.some((q) => q.startsWith("SELECT policy_id, page_number, text")), "the document was checked here");
    assert.ok(!asked.some((q) => q.includes("benefit_checked_readings")));
  });

  await test("why a check would not be kept is a word, never its content", async () => {
    assert.equal(storableKind({ a: 1, b: ["x", null], c: { d: 0 } }), "ok");
    assert.equal(storableKind({ a: undefined }), "undefined");
    assert.equal(storableKind({ a: [1, undefined] }), "undefined");
    assert.equal(storableKind({ a: NaN }), "number");
    assert.equal(storableKind({ a: [Infinity] }), "number");
    assert.equal(storableKind({ a: -0 }), "number");
    assert.equal(storableKind({ a: "x\u0000y" }), "ok", "a NUL alone is kept with a stand-in");
    assert.equal(storableKind({ a: "x\u0000y\uE000" }), "nul");
    assert.equal(storableKind({ ["k\u0000"]: "\uE000" }), "nul");
    assert.equal(storableKind({ a: new Date(0) }), "other");
    const loop: Record<string, unknown> = {}; loop.self = loop;
    assert.equal(storableKind(loop), "other");
  });

  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`benefit-table checked-store: ${passed} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
