/** Scripted database tests for "I didn't renew it" (sql/policy-not-renewed.sql, lib/policies/not-renewed.ts,
 * app/api/policies/dates and ./not-renewed, Home's cards in app/api/dashboard, and the library sent to chat), on a throwaway
 * in-memory Postgres (PGlite) with every migration applied in the runbook's order. Two made-up households.
 *
 * Covers: before the file is applied (no answer offered, writes refused, nothing else changes); the owner answers for a
 * policy whose printed end date has passed, and Home's cards leave it out of current cover while the chat library says so;
 * Undo puts it back; a member (not the owner) may not answer; an answer for a policy whose date has not passed, another
 * person's policy or another household is refused; a renewal receipt after the date wins over the answer; and browser
 * roles can read only their own household's answers and write none.
 *   npm run -s policies:not-renewed-test */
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
  "sql/policy-member-exclusions.sql", "sql/detected-name-dismissals.sql",
];

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`); }
}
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
  // A transaction holds the lock from BEGIN to COMMIT/ROLLBACK, as one connection would.
  pool.connect = (async () => {
    let held: (() => void) | null = null;
    return {
      query: async (text: string, params: unknown[] = []) => {
        const sql = text.trim();
        if (/^BEGIN/i.test(sql)) { const prev = lock; lock = new Promise<void>((r) => { held = r; }); await prev; return run(text, params); }
        if (held) { const r = await run(text, params).finally(() => { if (/^(COMMIT|ROLLBACK)/i.test(sql)) { held!(); held = null; } }); return r; }
        return serial(() => run(text, params));
      },
      release: () => { if (held) { held(); held = null; } },
    };
  }) as typeof pool.connect;

  const ownerA = id("b9900000", 1), memberA = id("b9900000", 2), ownerB = id("b9900000", 3);
  const A = id("a9900000", 1), B = id("a9900000", 2);
  const jane = id("d9900000", 1), john = id("d9900000", 2), bPerson = id("d9900000", 3);
  const trip = id("f9900000", 1), life = id("f9900000", 2), johnPa = id("f9900000", 3), bDoc = id("f9900000", 4);
  await pool.query(`INSERT INTO accounts(id,name) VALUES($1,'A'),($2,'B')`, [A, B]);
  await pool.query(`INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member'),($4,$5,'owner')`, [A, ownerA, memberA, B, ownerB]);
  await pool.query(`INSERT INTO family_members(id,account_id,display_name,relationship) VALUES($1,$4,'Jane Doe','self'),($2,$4,'John Doe','spouse'),($3,$5,'Bea Lim','self')`, [jane, john, bPerson, A, B]);
  // A personal schedule (authority 90, confirmed) with a printed end date.
  const doc = (pid: string, acct: string, person: string, product: string, number: string, ends: string) => pool.query(
    `INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,document_role,personal_coverage_confirmed,document_authority,processing_status,original_filename,storage_key,file_hash,quarantine_status,renewal_or_expiry_date)
     VALUES($1,$2,$3,'Bluewater General',$4,$5,'personal_schedule',true,90,'ready','Schedule.pdf','k',$6,'scan_clean',$7::date)`, [pid, acct, person, product, number, 'sha256:' + pid, ends]);
  await doc(trip, A, jane, "Bluewater Single Trip", "BW-1001", "2026-10-04");
  await doc(life, A, jane, "Bluewater Term Life", "BW-2002", "2061-06-30");
  await doc(johnPa, A, john, "Bluewater Family PA", "BW-3003", "2026-09-30");
  await doc(bDoc, B, bPerson, "Bluewater Single Trip", "BW-1001", "2026-10-04");
  await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3),($4,$2,$3),($5,$6,$3),($7,$8,$9)`, [trip, jane, A, life, johnPa, john, bDoc, bPerson, B]);
  // Home's cards read schedule lines: one travel line for the trip, one death line for the life policy.
  await pool.query(`INSERT INTO policy_coverages(policy_id,account_id,family_member_id,category,amount,currency,evidence_text,source_page,evidence_verified)
    VALUES($1,$3,$4,'Travel',50000,'SGD','Overseas medical expenses S$50,000',1,true),($2,$3,$4,'Death',200000,'SGD','Death S$200,000',1,true)`, [trip, life, A, jane]);

  const notRenewed = await import("@/lib/policies/not-renewed");
  const { GET } = await import("@/app/api/policies/dates/route");
  const { POST } = await import("@/app/api/policies/dates/not-renewed/route");
  const { readHousehold } = await import("@/lib/simple-chat/library");
  const { loadHousehold } = await import("@/lib/simple-chat/library");
  const asUser = (userId: string) => { process.env.DEV_AUTH_ENABLED = "1"; process.env.DEV_ACCOUNT_ID = userId; };
  const req = (url: string, method: string, household: string, body?: unknown) => new NextRequest(`http://localhost${url}`, {
    method, headers: { cookie: `${ACTIVE_HOUSEHOLD_COOKIE}=${household}`, "content-type": "application/json", origin: "http://localhost" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const dates = async (acct: string, member: string) => (await (await GET(req(`/api/policies/dates?member=${member}`, "GET", acct))).json()) as { policies: { key: string; name: string; state: string; endsOn: string | null; documentIds: string[] }[]; canAnswer: boolean };
  const answer = (acct: string, body: unknown) => POST(req("/api/policies/dates/not-renewed", "POST", acct, body));
  const byName = (list: { name: string }[], name: string) => list.find((p) => p.name === name) as { key: string; state: string; endsOn: string | null } | undefined;
  void readHousehold;

  await test("R1 before the file is applied: dates show, no answer is offered, and answering is refused", async () => {
    notRenewed.resetNotRenewedReady(); asUser(ownerA);
    const d = await dates(A, jane);
    assert.equal(d.canAnswer, false);
    assert.equal(byName(d.policies, "Bluewater Single Trip")?.state, "renewal_due");
    assert.equal(byName(d.policies, "Bluewater Term Life")?.state, "until");
    const trip0 = byName(d.policies, "Bluewater Single Trip")!;
    assert.equal((await answer(A, { member: jane, key: trip0.key, endsOn: trip0.endsOn, notRenewed: true })).status, 409);
  });
  await test("R2 a policy key never carries the policy number", async () => {
    asUser(ownerA);
    for (const p of (await dates(A, jane)).policies) { assert.match(p.key, /^[0-9a-f]{24}$/); assert.ok(!p.key.includes("BW")); }
  });

  await db.exec(await readFile(path.resolve("sql/policy-not-renewed.sql"), "utf8"));
  await db.exec(await readFile(path.resolve("sql/policy-not-renewed.sql"), "utf8")); // twice is harmless
  notRenewed.resetNotRenewedReady();

  await test("A1 the owner may answer; a member sees the dates but may not", async () => {
    asUser(memberA);
    const m = await dates(A, jane);
    assert.equal(m.canAnswer, false);
    const t = byName(m.policies, "Bluewater Single Trip")!;
    assert.equal((await answer(A, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: true })).status, 403);
    asUser(ownerA);
    assert.equal((await dates(A, jane)).canAnswer, true);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM policy_not_renewed")).rows[0].n, 0);
  });
  await test("A2 refused: a date not yet passed, another person's policy, a wrong date, an unknown key, another household", async () => {
    asUser(ownerA);
    const d = await dates(A, jane);
    const lifeP = byName(d.policies, "Bluewater Term Life")!, t = byName(d.policies, "Bluewater Single Trip")!;
    assert.equal((await answer(A, { member: jane, key: lifeP.key, endsOn: lifeP.endsOn, notRenewed: true })).status, 409, "date not passed");
    assert.equal((await answer(A, { member: john, key: t.key, endsOn: t.endsOn, notRenewed: true })).status, 409, "Jane's policy under John");
    assert.equal((await answer(A, { member: jane, key: t.key, endsOn: "2026-10-05", notRenewed: true })).status, 409, "another date");
    assert.equal((await answer(A, { member: jane, key: "0".repeat(24), endsOn: t.endsOn, notRenewed: true })).status, 409, "unknown key");
    asUser(ownerB);
    assert.equal((await answer(B, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: true })).status, 409, "household B naming A's person");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM policy_not_renewed")).rows[0].n, 0);
  });
  await test("A3 the database itself refuses a row naming another household's person", async () => {
    await assert.rejects(pool.query("INSERT INTO policy_not_renewed(account_id,family_member_id,contract_key,ends_on) VALUES($1,$2,'x','2026-10-04')", [B, jane]));
  });
  await test("A4 'I didn't renew it': the policy shows as not renewed; Jane's other policy and John's are unchanged", async () => {
    asUser(ownerA);
    const t = byName((await dates(A, jane)).policies, "Bluewater Single Trip")!;
    const res = await answer(A, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: true });
    assert.equal(res.status, 200, await res.clone().text());
    const after = await dates(A, jane);
    assert.equal(byName(after.policies, "Bluewater Single Trip")?.state, "not_renewed");
    assert.equal(byName(after.policies, "Bluewater Term Life")?.state, "until");
    assert.equal(byName((await dates(A, john)).policies, "Bluewater Family PA")?.state, "renewal_due");
    // Household B's policy with the same number and insurer is its own.
    asUser(ownerB);
    assert.equal(byName((await dates(B, bPerson)).policies, "Bluewater Single Trip")?.state, "renewal_due");
  });
  await test("A5 Home's cards leave the not-renewed policy out of current cover; the other policy stays", async () => {
    asUser(ownerA);
    const { GET: dash } = await import("@/app/api/dashboard/route");
    const res = await dash(req(`/api/dashboard?familyMemberId=${jane}&poll=1`, "GET", A));
    assert.equal(res.status, 200, await res.clone().text());
    const body = await res.json() as { coverages: { category: string; status: string }[] };
    const status = new Map(body.coverages.map((c) => [c.category, c.status]));
    assert.notEqual(status.get("Travel"), "covered");
    assert.equal(status.get("Death"), "covered");
  });
  await test("A5b Premiums leave the not-renewed policy's premium out of the totals; the other policy's stays (TE2 round 107 #1)", async () => {
    const recs = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
      VALUES($1,$2,$4,'Bluewater General','Bluewater Single Trip','BW-1001',1200,'SGD','annual','2025-10-05'),($1,$3,$4,'Bluewater General','Bluewater Term Life','BW-2002',980,'SGD','annual','2025-06-30') RETURNING id`, [A, trip, life, jane]);
    try {
      const { summarisePremiums } = await import("@/lib/policies/premium-summary");
      const s = await summarisePremiums(A, { id: jane, display_name: "Jane Doe", preferred_name: null, relationship: "self" });
      assert.equal(s.annual, 980, JSON.stringify(s.items.map((i) => [i.product_name, i.amount])));
      assert.deepEqual(s.items.map((i) => i.product_name), ["Bluewater Term Life"], "the not-renewed policy is not a counted premium");
      assert.ok(!s.missing.some((m) => /Single Trip/.test(m)) && !/Single Trip/.test(s.note ?? ""), `an ended policy is never "no premium found": ${JSON.stringify([s.missing, s.note])}`);
    } finally {
      await pool.query(`DELETE FROM premium_records WHERE id = ANY($1::uuid[])`, [(recs.rows as { id: string }[]).map((r) => r.id)]);
    }
  });
  await test("A6 the library sent to chat marks the policy's document as the household's own statement, and only that one", async () => {
    const h = await loadHousehold(A);
    const said = new Map(h.documents.map((d) => [d.policyId, d.householdSaid ?? null]));
    assert.match(said.get(trip) ?? "", /^not renewed after 4 Oct 2026 for /);
    assert.equal(said.get(life), null); assert.equal(said.get(johnPa), null);
    const { renderDocument } = await import("@/lib/simple-chat/library");
    const i = h.documents.findIndex((d) => d.policyId === trip);
    assert.match(renderDocument(h.documents[i], i), /household_said="not renewed after 4 Oct 2026 for [^"]+, as the household told DearPolicy"/);
  });
  await test("A7 Undo puts it back as current cover", async () => {
    asUser(ownerA);
    const t = byName((await dates(A, jane)).policies, "Bluewater Single Trip")!;
    assert.equal((await answer(A, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: false })).status, 200);
    assert.equal(byName((await dates(A, jane)).policies, "Bluewater Single Trip")?.state, "renewal_due");
    const { GET: dash } = await import("@/app/api/dashboard/route");
    const body = await (await dash(req(`/api/dashboard?familyMemberId=${jane}&poll=1`, "GET", A))).json() as { coverages: { category: string; status: string }[] };
    assert.equal(body.coverages.find((c) => c.category === "Travel")?.status, "covered");
    assert.equal((await loadHousehold(A)).documents.find((d) => d.policyId === trip)?.householdSaid ?? null, null);
  });
  await test("A8 a renewal receipt after the date wins over the household's answer", async () => {
    asUser(ownerA);
    const t = byName((await dates(A, jane)).policies, "Bluewater Single Trip")!;
    assert.equal((await answer(A, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: true })).status, 200);
    await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,policy_number,amount,currency,payment_date,period_end) VALUES($1,$2,$3,'Bluewater General','BW-1001',80,'SGD','2026-11-02','2027-11-01')`, [A, null, jane]);
    const after = byName((await dates(A, jane)).policies, "Bluewater Single Trip")!;
    assert.equal(after.state, "renewed");
    assert.equal((await answer(A, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: false })).status, 409, "nothing to undo while renewed");
  });
  await test("B1 browser roles read only their own household's answers and write none", async () => {
    const rls = await db.query<{ rowsecurity: boolean }>("SELECT relrowsecurity AS rowsecurity FROM pg_class WHERE relname='policy_not_renewed'");
    assert.equal(rls.rows[0].rowsecurity, true);
    const grants = await db.query<{ privilege_type: string }>("SELECT privilege_type FROM information_schema.role_table_grants WHERE table_name='policy_not_renewed' AND grantee IN ('anon','authenticated')");
    assert.deepEqual(grants.rows.map((r) => r.privilege_type), ["SELECT"]);
  });

  await test("J1 a joint document: the answer for one person is that person's only, in chat and its amounts (TE F2, F3)", async () => {
    asUser(ownerA);
    const fam = id("f9900000", 9);
    await doc(fam, A, jane, "Bluewater Family Trip", "BW-9009", "2026-11-07");
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$4),($1,$3,$4)`, [fam, jane, john, A]);
    const t = byName((await dates(A, jane)).policies, "Bluewater Family Trip")!;
    assert.equal(t.state, "renewal_due");
    assert.equal((await answer(A, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: true })).status, 200);
    const h = await loadHousehold(A);
    const d = h.documents.find((x) => x.policyId === fam)!;
    assert.deepEqual(d.notRenewedFor?.map((x) => x.person), ["Jane Doe"]);
    assert.equal(d.householdSaid, "not renewed after 7 Nov 2026 for Jane Doe");
    const { dropNotRenewedAmounts } = await import("@/lib/simple-chat/hook");
    const reply = { citations: [{ chunkId: "c1", policyId: fam }], statements: [
      { id: "s1", kind: "benefit_terms", text: "Death benefit S$100,000", personName: "Jane Doe", amount: { text: "S$100,000" }, source: { citationIds: ["c1"] } },
      { id: "s2", kind: "benefit_terms", text: "Death benefit S$100,000", personName: "John Doe", amount: { text: "S$100,000" }, source: { citationIds: ["c1"] } },
      { id: "s3", kind: "benefit_terms", text: "Medical S$150,000", personName: "Jane Doe", amount: { text: "S$150,000" }, source: { citationIds: ["c1"] } },
      { id: "s4", kind: "benefit_terms", text: "Baggage S$3,000", personName: "Jane Doe (Jane)", amount: { text: "S$3,000" }, source: { citationIds: ["c1"] } },
      { id: "s5", kind: "benefit_terms", text: "Delay S$500", personName: "Someone Else", amount: { text: "S$500" }, source: { citationIds: ["c1"] } },
      { id: "s6", kind: "benefit_terms", text: "Cancellation S$5,000", personName: null, amount: { text: "S$5,000" }, source: { citationIds: ["c1"] } }],
      bottomLine: "Your documents list this benefit for Jane Doe. The amount is shown below." as string | null };
    const unnamed = structuredClone(reply.statements[5]);
    const left = dropNotRenewedAmounts(reply, h, "Jane Doe");
    assert.deepEqual(left, ["Death benefit S$100,000", "Medical S$150,000", "Baggage S$3,000", "Delay S$500", "Cancellation S$5,000"], "the 'Display (Preferred)' form and a name that resolves to no one both go (Critic MED-7); an unnamed one in Jane's chat too (TE F3c)");
    assert.match(reply.bottomLine ?? "", /^Here is what your documents say\. .*not renewed after 7 Nov 2026 for Jane Doe/, "the bottom line no longer promises the dropped amount (TE F3b)");
    const forNoOne = { citations: reply.citations, statements: [unnamed] };
    assert.deepEqual(dropNotRenewedAmounts(forNoOne, h, null), [], "unnamed, in a chat for no one, on a joint document John still holds: kept");
    assert.deepEqual(reply.statements.map((x) => [x.personName, x.amount ? "amount" : x.kind]), [["Jane Doe", "fact"], ["John Doe", "amount"]]);
    assert.match(reply.statements[0].text, /not renewed after 7 Nov 2026 for Jane Doe, as the household told DearPolicy/);
    assert.equal((await answer(A, { member: jane, key: t.key, endsOn: t.endsOn, notRenewed: false })).status, 200);
  });
  await test("E1 the insurer's letter saying the policy has ended: Home shows it ended, as printed, and leaves its cover out (TE2 round 107 #2)", async () => {
    asUser(ownerA);
    const letter = id("f9900000", 90);
    await pool.query(`INSERT INTO policy_coverages(policy_id,account_id,family_member_id,category,amount,currency,evidence_text,source_page,evidence_verified)
      VALUES($1,$2,$3,'Death',80000,'SGD','Accidental death S$80,000',1,true)`, [johnPa, A, john]);
    const before = byName((await dates(A, john)).policies, "Bluewater Family PA")!;
    assert.equal(before.state, "renewal_due");
    const { GET: dash } = await import("@/app/api/dashboard/route");
    const tiles = async () => new Map(((await (await dash(req(`/api/dashboard?familyMemberId=${john}&poll=1`, "GET", A))).json()) as { coverages: { category: string; status: string }[] }).coverages.map((c) => [c.category, c.status]));
    assert.equal((await tiles()).get("Death"), "covered", "before the letter: every policy stays in force (DC, 31 Oct)");
    // A letter whose role and product were not stored, linked to John, printing the policy's number.
    await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,processing_status,original_filename,storage_key,file_hash,quarantine_status)
      VALUES($1,$2,$3,'BW 3003','ready','Letter.pdf','k',$4,'scan_clean')`, [letter, A, john, "sha256:" + letter]);
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [letter, john, A]);
    await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, letter,
      "Bluewater General\nPolicy Number: BW-3003\nDear John Doe,\nWe refer to your policy above. The policy has now ended.\nNo further premiums are due and no cover continues."]);
    try {
      const after = byName((await dates(A, john)).policies, "Bluewater Family PA") as unknown as { state: string; endedPrinted?: { sentences: string[]; matured: boolean } };
      assert.equal(after.state, "ended");
      assert.deepEqual(after.endedPrinted?.sentences, ["The policy has now ended."]);
      assert.equal(after.endedPrinted?.matured, false);
      const { notRenewedDocumentIds } = await import("@/lib/policies/policy-dates-load");
      assert.ok((await notRenewedDocumentIds(A, john)).has(johnPa));
      assert.notEqual((await tiles()).get("Death"), "covered", "the ended policy's cover is not current cover");
      // Premiums leave its premium out too, with no "I didn't renew it" answer on file (Critic on #1282/#1284).
      const rec = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
        VALUES($1,$2,$3,'Bluewater General','Bluewater Family PA','BW-3003',240,'SGD','annual','2025-10-01') RETURNING id`, [A, johnPa, john]);
      try {
        const { summarisePremiums } = await import("@/lib/policies/premium-summary");
        const s = await summarisePremiums(A, { id: john, display_name: "John Doe", preferred_name: null, relationship: "spouse" }, undefined, {});
        assert.equal(s.annual, 0, JSON.stringify(s.items.map((i) => [i.product_name, i.amount])));
        // ... and say why, as they do for a surrendered policy (TE2 round 151).
        assert.match(s.note ?? "", /Bluewater Family PA[^.]*the insurer's letter says it has ended/, JSON.stringify(s.note));
        assert.doesNotMatch(s.note ?? "", /BW-3003/, "no number while the name is on one policy only");
        // Another policy of his with the same name still counted: the ended one is said with its number (TE2 round 153 #1).
        const twin = async (number: string) => pool.query(`INSERT INTO premium_records(account_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
          VALUES($1,$2,'Bluewater General','Bluewater family PA',$3,168,'SGD','annual','2025-11-01') RETURNING id`, [A, john, number]);
        const other = await twin("BW-7777");
        try {
          const two = await summarisePremiums(A, { id: john, display_name: "John Doe", preferred_name: null, relationship: "spouse" }, undefined, {});
          assert.equal(two.annual, 168);
          assert.match(two.note ?? "", /leaves out Bluewater Family PA, policy BW-3003: the insurer's letter says it has ended/, JSON.stringify(two.note));
          // The same ended policy read a second time, with no number, another spelling of it, or another case: said once (Critic).
          for (const [name, number] of [["Bluewater Family PA", null], ["Bluewater Family PA", "BW 3003"], ["BLUEWATER FAMILY PA", "BW-3003"]] as const) {
            const again = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
              VALUES($1,$2,$3,'Bluewater General',$4,$5,240,'SGD','annual','2024-10-01') RETURNING id`, [A, johnPa, john, name, number]);
            try {
              const note = (await summarisePremiums(A, { id: john, display_name: "John Doe", preferred_name: null, relationship: "spouse" }, undefined, {})).note ?? "";
              assert.match(note, /leaves out Bluewater Family PA, policy BW[- ]3003: the insurer's letter says it has ended/i, `${name} ${number}: ${note}`);
            } finally { await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(again.rows[0] as { id: string }).id]); }
          }
          // Another product in the same ended file, with no number read, never takes this policy's number (Critic).
          const trip = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
            VALUES($1,$2,$3,'Bluewater General','Bluewater Travel',NULL,60,'SGD','annual','2025-10-01'),($1,NULL,$3,'Bluewater General','Bluewater Travel','BT-9999',70,'SGD','annual','2025-11-01') RETURNING id`, [A, johnPa, john]);
          try {
            const note = (await summarisePremiums(A, { id: john, display_name: "John Doe", preferred_name: null, relationship: "spouse" }, undefined, {})).note ?? "";
            assert.match(note, /Bluewater Family PA, policy BW-3003/, note);
            assert.doesNotMatch(note, /Bluewater Travel, policy/, note);
          } finally { await pool.query(`DELETE FROM premium_records WHERE id=ANY($1::uuid[])`, [(trip.rows as { id: string }[]).map((x) => x.id)]); }
          // His ended policy whose premium is filed under Jane, the payer, goes by the same rule.
          await pool.query(`UPDATE premium_records SET family_member_id=$2 WHERE id=$1`, [(rec.rows[0] as { id: string }).id, jane]);
          const shared = (await summarisePremiums(A, { id: john, display_name: "John Doe", preferred_name: null, relationship: "spouse" }, undefined, {})).note ?? "";
          assert.match(shared, /Bluewater Family PA, policy BW-3003: the insurer's letter says it has ended/, shared);
          await pool.query(`UPDATE premium_records SET family_member_id=$2 WHERE id=$1`, [(rec.rows[0] as { id: string }).id, john]);
          // Two really ended with one name (one file of two policies): both are said, each with its number.
          const second = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
            VALUES($1,$2,$3,'Bluewater General','Bluewater Family PA','BW-3004',90,'SGD','annual','2025-10-01') RETURNING id`, [A, johnPa, john]);
          try {
            const both = (await summarisePremiums(A, { id: john, display_name: "John Doe", preferred_name: null, relationship: "spouse" }, undefined, {})).note ?? "";
            assert.match(both, /Bluewater Family PA, policy BW-300[34] and Bluewater Family PA, policy BW-300[34]: the insurer's letters say they have ended/, both);
          } finally { await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(second.rows[0] as { id: string }).id]); }
        } finally { await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(other.rows[0] as { id: string }).id]); }
      } finally { await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(rec.rows[0] as { id: string }).id]); }
      // Jane's policies are unchanged by John's letter.
      assert.equal(byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state, "until");
      // The household can't answer for it: it is the insurer's word.
      assert.equal((await answer(A, { member: john, key: before.key, endsOn: before.endsOn, notRenewed: true })).status, 409);
    } finally {
      await pool.query(`DELETE FROM policy_pages WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policy_members WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policies WHERE id=$1`, [letter]);
    }
  });
  await test("E2 the insurer's letter saying a policy was cancelled from the start ends it before its printed end date: Home and Premiums leave it out (TE2 round 128)", async () => {
    asUser(ownerA);
    const letter = id("f9900000", 91);
    assert.equal(byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state, "until", "before the letter: in force to 2061");
    await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,processing_status,original_filename,storage_key,file_hash,quarantine_status)
      VALUES($1,$2,$3,'BW-2002','ready','Letter.pdf','k',$4,'scan_clean')`, [letter, A, jane, "sha256:" + letter]);
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [letter, jane, A]);
    await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, letter,
      "Bluewater General\nPolicy Number: BW-2002\nDear Jane Doe,\nYour policy was cancelled from the start on 05/12/2026 and is not in force. We have refunded the premium."]);
    const rec = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
      VALUES($1,$2,$3,'Bluewater General','Bluewater Term Life','BW-2002',980,'SGD','annual','2025-06-30') RETURNING id`, [A, life, jane]);
    try {
      const after = byName((await dates(A, jane)).policies, "Bluewater Term Life") as unknown as { state: string; endedPrinted?: { sentences: string[]; cancelled?: boolean } };
      assert.equal(after.state, "ended", JSON.stringify(after));
      assert.equal(after.endedPrinted?.cancelled, true);
      const { notRenewedDocumentIds } = await import("@/lib/policies/policy-dates-load");
      assert.ok((await notRenewedDocumentIds(A, jane)).has(life));
      const { summarisePremiums } = await import("@/lib/policies/premium-summary");
      const s = await summarisePremiums(A, { id: jane, display_name: "Jane Doe", preferred_name: null, relationship: "self" }, undefined, {});
      assert.ok(!s.items.some((i) => i.product_name === "Bluewater Term Life"), JSON.stringify(s.items.map((i) => [i.product_name, i.amount])));
      // Named as left out because it was cancelled, with no upload ask (TE2 on PR 1311).
      assert.match(JSON.stringify(s), /Bluewater Term Life[^"]*the insurer's letter says it was cancelled/, JSON.stringify(s));
      // A person whose only premium is the cancelled one is not asked to upload a document they already have.
      const { uploadCanHelp, asksToUpload } = await import("@/lib/policies/left-out-upload");
      assert.equal(uploadCanHelp(0, 0, [{ why: "cancelled" }]), false);
      assert.equal(asksToUpload({ items: [], oneOff: [], missing: [], note: "The total leaves out X: the insurer's letter says it was cancelled.", uploadCanHelp: false }), false);
      // John's policies are unchanged by Jane's letter.
      assert.notEqual(byName((await dates(A, john)).policies, "Bluewater Family PA")?.state, undefined);
    } finally {
      await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(rec.rows[0] as { id: string }).id]);
      await pool.query(`DELETE FROM policy_pages WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policy_members WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policies WHERE id=$1`, [letter]);
    }
  });
  await test("E2b the insurer's letter saying a whole-life-named policy was surrendered ends it: Home and Premiums leave it out, said as surrendered (TE2 round 144 A1/A2)", async () => {
    asUser(ownerA);
    const letter = id("f9900000", 92);
    assert.equal(byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state, "until", "before the letter: in force to 2061");
    await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,processing_status,original_filename,storage_key,file_hash,quarantine_status,document_role)
      VALUES($1,$2,$3,'BW-2002','ready','Letter.pdf','k',$4,'scan_clean','insurer_letter')`, [letter, A, jane, "sha256:" + letter]);
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [letter, jane, A]);
    // The plan's own name holds "Whole Life": that is no word that the policy goes on.
    await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, letter,
      "Bluewater General\nCONFIRMATION OF SURRENDER\nPolicy Number: BW-2002 (Bluewater Whole Life Classic)\nDear Jane Doe,\nYour policy was surrendered on 02/11/2026.\nCash value paid: S$7,812.40\nAll cover under this policy has ended. No further premiums are payable."]);
    const rec = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
      VALUES($1,$2,$3,'Bluewater General','Bluewater Term Life','BW-2002',980,'SGD','annual','2025-06-30') RETURNING id`, [A, life, jane]);
    try {
      const after = byName((await dates(A, jane)).policies, "Bluewater Term Life") as unknown as { state: string; endedPrinted?: { sentences: string[]; cancelled?: boolean; surrendered?: boolean } };
      assert.equal(after.state, "ended", JSON.stringify(after));
      assert.equal(after.endedPrinted?.surrendered, true);
      const { notRenewedDocumentIds } = await import("@/lib/policies/policy-dates-load");
      assert.ok((await notRenewedDocumentIds(A, jane)).has(life), "Home's cover lines leave it out");
      const { summarisePremiums } = await import("@/lib/policies/premium-summary");
      const s = await summarisePremiums(A, { id: jane, display_name: "Jane Doe", preferred_name: null, relationship: "self" }, undefined, {});
      assert.ok(!s.items.some((i) => i.product_name === "Bluewater Term Life"), JSON.stringify(s.items.map((i) => [i.product_name, i.amount])));
      assert.match(JSON.stringify(s), /Bluewater Term Life[^"]*the insurer's letter says it was surrendered/, JSON.stringify(s));
      const { uploadCanHelp } = await import("@/lib/policies/left-out-upload");
      assert.equal(uploadCanHelp(0, 0, [{ why: "surrendered" }]), false);
    } finally {
      await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(rec.rows[0] as { id: string }).id]);
      await pool.query(`DELETE FROM policy_pages WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policy_members WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policies WHERE id=$1`, [letter]);
    }
  });
  await test("E2c the insurer's separate lapse notice ends the policy: Home and Premiums leave it out, said as lapsed; a later reinstatement letter undoes it (TE2 round 144)", async () => {
    asUser(ownerA);
    const notice = id("f9900000", 93), back = id("f9900000", 94);
    const mk = async (docId: string, role: string, text: string) => {
      await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,insurer,processing_status,original_filename,storage_key,file_hash,quarantine_status,document_role)
        VALUES($1,$2,$3,'BW-2002','Bluewater General','ready','Letter.pdf','k',$4,'scan_clean',$5)`, [docId, A, jane, "sha256:" + docId, role]);
      await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [docId, jane, A]);
      await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, docId, text]);
    };
    const drop = async (docId: string) => { for (const t of ["policy_pages", "policy_members"]) await pool.query(`DELETE FROM ${t} WHERE policy_id=$1`, [docId]); await pool.query(`DELETE FROM policies WHERE id=$1`, [docId]); };
    assert.equal(byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state, "until", "before the notice: in force to 2061");
    await mk(notice, "other", "Bluewater General\nNOTICE OF LAPSE\nPolicy Number: BW-2002\nDear Jane Doe,\nYour policy lapsed on 15 August 2026 because the premium was not paid.\nYou may apply to reinstate it within 3 years.");
    const rec = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
      VALUES($1,$2,$3,'Bluewater General','Bluewater Term Life','BW-2002',980,'SGD','annual','2025-06-30') RETURNING id`, [A, life, jane]);
    try {
      const after = byName((await dates(A, jane)).policies, "Bluewater Term Life") as unknown as { state: string; endedPrinted?: { sentences: string[]; cancelled?: boolean; lapsed?: boolean } };
      assert.equal(after.state, "ended", JSON.stringify(after));
      assert.deepEqual([after.endedPrinted?.lapsed, after.endedPrinted?.sentences], [true, ["Your policy lapsed on 15 August 2026 because the premium was not paid."]]);
      const { notRenewedDocumentIds } = await import("@/lib/policies/policy-dates-load");
      assert.ok((await notRenewedDocumentIds(A, jane)).has(life), "Home's cover lines leave it out");
      const { summarisePremiums } = await import("@/lib/policies/premium-summary");
      const who = { id: jane, display_name: "Jane Doe", preferred_name: null, relationship: "self" };
      const s = await summarisePremiums(A, who, undefined, {});
      assert.ok(!s.items.some((i) => i.product_name === "Bluewater Term Life"), JSON.stringify(s.items.map((i) => [i.product_name, i.amount])));
      assert.match(JSON.stringify(s), /Bluewater Term Life[^"]*the insurer's notice says it lapsed/, JSON.stringify(s));
      // John is insured on the same policy; its premium is filed under Jane. Before the notice his note said it is counted
      // in Jane's total; now her total leaves it out, so his says why, never "counted in Jane Doe's total" (TE2 on #1363).
      await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [life, john, A]);
      try {
        const him = { id: john, display_name: "John Doe", preferred_name: null, relationship: "spouse" };
        for (const memo of [undefined, {}]) {
          const js = await summarisePremiums(A, him, undefined, memo);
          assert.ok(!(js.countedElsewhere ?? []).some((c) => c.name === "Bluewater Term Life"), JSON.stringify(js.countedElsewhere));
          assert.doesNotMatch(JSON.stringify(js), /counted in Jane Doe/, JSON.stringify(js));
          assert.match(JSON.stringify(js), /Bluewater Term Life[^"]*the insurer's notice says it lapsed/, JSON.stringify(js));
          assert.ok(!js.missing.includes("Bluewater Term Life"), "not asked for as a missing premium either");
        }
        // The match is by the filed premium's own documents and the policy's own, never by a reference paper two
        // policies may share: another policy of Jane's that ended must not end this one (Critic on PR 1385).
        const source = (await import("node:fs")).readFileSync("lib/policies/premium-summary.ts", "utf8");
        assert.ok(source.includes("elsewhere(c.name, e.owner, e.member_id, [e.doc_id, e.policy_id_text, e.source_id, ...c.documents.map((d) => d.id)], [e.policy_number, ...c.documents.map((d) => d.policy_number)]); }"));
        // Control: with the notice set aside, his note says where it is counted, as before.
        await pool.query(`UPDATE policy_pages SET text=replace(text,'Your policy lapsed on 15 August 2026 because the premium was not paid.','Thank you for your payment.') WHERE policy_id=$1`, [notice]);
        const before = await summarisePremiums(A, him, undefined, {});
        assert.ok((before.countedElsewhere ?? []).some((c) => c.name === "Bluewater Term Life" && c.owner === "Jane Doe"), JSON.stringify(before));
        await pool.query(`UPDATE policy_pages SET text=replace(text,'Thank you for your payment.','Your policy lapsed on 15 August 2026 because the premium was not paid.') WHERE policy_id=$1`, [notice]);
      } finally { await pool.query(`DELETE FROM policy_members WHERE policy_id=$1 AND family_member_id=$2`, [life, john]); }
      // Anything of the policy dated after the lapse keeps it in force, however the way back was worded: a payment made
      // after it, or a schedule that starts after it (Critic on #1363). The notice's Home line is not this test's subject.
      const state = async () => byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state;
      const paid = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,payment_date)
        VALUES($1,$2,$3,'Bluewater General','Bluewater Term Life','BW-2002',980,'SGD','annual','2026-09-02') RETURNING id`, [A, life, jane]);
      assert.equal(await state(), "until", "a payment after the lapse: not ended");
      await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(paid.rows[0] as { id: string }).id]);
      assert.equal(await state(), "ended");
      const was = (await pool.query(`SELECT effective_date::text AS d FROM policies WHERE id=$1`, [life])).rows[0] as { d: string | null };
      await pool.query(`UPDATE policies SET effective_date='2026-10-01' WHERE id=$1`, [life]);
      assert.equal(await state(), "until", "a schedule that starts after the lapse: not ended");
      await pool.query(`UPDATE policies SET effective_date=$2 WHERE id=$1`, [life, was.d]);
      assert.equal(await state(), "ended");
      // An offer to reinstate is no fact: the commonest lapse notice still ends the policy (TE2 on #1363).
      await pool.query(`UPDATE policy_pages SET text=text || E'\nNo benefits are payable while the policy is lapsed. The policy may be reinstated within 2 years of the lapse date, subject to evidence of health.' WHERE policy_id=$1`, [notice]);
      assert.equal(await state(), "ended", "an offer to reinstate ends nothing less");
      // The notice itself saying cover goes on ends nothing.
      await pool.query(`UPDATE policy_pages SET text=text || E'\nWe have since received your payment and your policy is now in force.' WHERE policy_id=$1`, [notice]);
      assert.equal(await state(), "until", "the notice says it is in force again: not ended");
      await pool.query(`UPDATE policy_pages SET text=replace(text, E'\nWe have since received your payment and your policy is now in force.', '') WHERE policy_id=$1`, [notice]);
      assert.equal(await state(), "ended");
      // A later letter saying it was reinstated on or after the lapse undoes the notice: in force and counted again.
      await mk(back, "insurer_letter", "Bluewater General\nDear Jane Doe,\nPolicy Number: BW-2002\nWe are pleased to confirm that your policy has been reinstated with effect from 1 September 2026.");
      assert.equal(byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state, "until", "reinstated: in force again");
      assert.ok(!(await notRenewedDocumentIds(A, jane)).has(life));
      const s2 = await summarisePremiums(A, who, undefined, {});
      assert.ok(s2.items.some((i) => i.product_name === "Bluewater Term Life"), "counted again: " + JSON.stringify(s2.items.map((i) => i.product_name)));
    } finally {
      await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(rec.rows[0] as { id: string }).id]);
      await drop(notice); await drop(back);
    }
  });
  await test("E2d the insurer's letter saying a policy matured on a past date ends a policy whose schedule prints no end date; never one with a date still to come, a future maturity or no date (TE2 on #1363)", async () => {
    asUser(ownerA);
    const letter = id("f9900000", 95);
    const text = (sentence: string) => `Bluewater General\nPolicy Number: BW-2002\nDear Jane Doe,\n${sentence}`;
    await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,insurer,processing_status,original_filename,storage_key,file_hash,quarantine_status,document_role)
      VALUES($1,$2,$3,'BW-2002','Bluewater General','ready','Letter.pdf','k',$4,'scan_clean','insurer_letter')`, [letter, A, jane, "sha256:" + letter]);
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [letter, jane, A]);
    await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, letter, text("Your policy matured on 01/12/2026.")]);
    const rec = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,period_start)
      VALUES($1,$2,$3,'Bluewater General','Bluewater Term Life','BW-2002',980,'SGD','annual','2025-06-30') RETURNING id`, [A, life, jane]);
    const state = async () => byName((await dates(A, jane)).policies, "Bluewater Term Life") as unknown as { state: string; endedPrinted?: { sentences: string[]; matured: boolean; maturedOn?: string } };
    const say = (sentence: string) => pool.query(`UPDATE policy_pages SET text=$2 WHERE policy_id=$1`, [letter, text(sentence)]);
    try {
      // Its schedule prints an end date still to come: the two papers disagree, nothing is ended.
      assert.equal((await state()).state, "until");
      await pool.query(`UPDATE policies SET renewal_or_expiry_date=NULL WHERE id=$1`, [life]);
      const after = await state();
      assert.equal(after.state, "ended", JSON.stringify(after));
      assert.deepEqual([after.endedPrinted?.matured, after.endedPrinted?.maturedOn, after.endedPrinted?.sentences], [true, "01/12/2026", ["Your policy matured on 01/12/2026."]]);
      const { notRenewedDocumentIds } = await import("@/lib/policies/policy-dates-load");
      assert.ok((await notRenewedDocumentIds(A, jane)).has(life), "Home's cover lines leave it out");
      const { summarisePremiums } = await import("@/lib/policies/premium-summary");
      const s = await summarisePremiums(A, { id: jane, display_name: "Jane Doe", preferred_name: null, relationship: "self" }, undefined, {});
      assert.ok(!s.items.some((i) => i.product_name === "Bluewater Term Life"), JSON.stringify(s.items.map((i) => [i.product_name, i.amount])));
      assert.match(s.note ?? "", /Bluewater Term Life[^.]*the insurer's letter says it has matured/, JSON.stringify(s.note));
      // A maturity still to come, a maturity with no date, and a date the rule cannot read as one day end nothing.
      for (const sentence of ["Your policy matured on 01/12/2030.", "Your policy has matured.", "Your policy matured on December 2026."]) {
        await say(sentence);
        assert.equal((await state()).state, "no_date", sentence);
      }
      // A payment of the policy dated after the printed maturity: the papers disagree, nothing is ended.
      await say("Your policy matured on 01/12/2024.");
      assert.equal((await state()).state, "no_date", "a premium period starting after the maturity");
      await say("The maturity payout of S$38,450.00 was paid to you on 1 December 2026.");
      assert.equal((await state()).state, "ended", "the payout paid on a past date");
    } finally {
      await pool.query(`UPDATE policies SET renewal_or_expiry_date='2061-06-30' WHERE id=$1`, [life]);
      await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(rec.rows[0] as { id: string }).id]);
      for (const t of ["policy_pages", "policy_members"]) await pool.query(`DELETE FROM ${t} WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policies WHERE id=$1`, [letter]);
    }
  });
  await test("E2f the insurer's letter saying a policy was not renewed ends it once its printed end has passed, and its premium leaves the total; never before that end (TE2 round 151)", async () => {
    asUser(ownerA);
    const letter = id("f9900000", 97);
    const text = (sentence: string) => `Bluewater General\nNo-Claim Discount Letter\nPolicy Number: BW-2002\nDear Jane Doe,\n${sentence}`;
    const was = (await pool.query(`SELECT effective_date::text AS d,renewal_or_expiry_date::text AS e FROM policies WHERE id=$1`, [life])).rows[0] as { d: string | null; e: string | null };
    await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,insurer,processing_status,original_filename,storage_key,file_hash,quarantine_status,document_role)
      VALUES($1,$2,$3,'BW-2002','Bluewater General','ready','Letter.pdf','k',$4,'scan_clean','insurer_letter')`, [letter, A, jane, "sha256:" + letter]);
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [letter, jane, A]);
    await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, letter, text("We confirm your no-claim discount was 30% when your policy ended on 19/11/2024.\nYour policy was not renewed.")]);
    const rec = await pool.query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency)
      VALUES($1,$2,$3,'Bluewater General','Bluewater Term Life','BW-2002',1340,'SGD','annual') RETURNING id`, [A, life, jane]);
    const state = async () => byName((await dates(A, jane)).policies, "Bluewater Term Life") as unknown as { state: string; endedPrinted?: { sentences: string[]; cancelled?: boolean } };
    const { summarisePremiums } = await import("@/lib/policies/premium-summary");
    const counted = async () => (await summarisePremiums(A, { id: jane, display_name: "Jane Doe", preferred_name: null, relationship: "self" }, undefined, {})).items.some((i) => i.product_name === "Bluewater Term Life");
    try {
      assert.equal((await state()).state, "until", "its printed end is still to come: the papers disagree, nothing is ended");
      assert.ok(await counted(), "and its premium counts");
      await pool.query(`UPDATE policies SET effective_date='2023-11-20',renewal_or_expiry_date='2024-11-19' WHERE id=$1`, [life]);
      const after = await state();
      assert.equal(after.state, "ended", JSON.stringify(after));
      assert.deepEqual(after.endedPrinted?.sentences, ["Your policy was not renewed."]);
      assert.equal(await counted(), false, "its premium is no longer counted");
      await pool.query(`UPDATE policy_pages SET text=$2 WHERE policy_id=$1`, [letter, text("If your policy was not renewed, please ignore this letter.")]);
      assert.equal((await state()).state, "renewal_due", "a condition ends nothing");
    } finally {
      await pool.query(`UPDATE policies SET effective_date=$2,renewal_or_expiry_date=$3 WHERE id=$1`, [life, was.d, was.e]);
      await pool.query(`DELETE FROM premium_records WHERE id=$1`, [(rec.rows[0] as { id: string }).id]);
      for (const t of ["policy_pages", "policy_members"]) await pool.query(`DELETE FROM ${t} WHERE policy_id=$1`, [letter]);
      await pool.query(`DELETE FROM policies WHERE id=$1`, [letter]);
    }
  });
  await test("E2e a notice linked only to the payer ends the policy for a second person on the same schedule too; never through a paper of another number (layman loop on #1385)", async () => {
    asUser(ownerA);
    const notice = id("f9900000", 96);
    const johnLife = async () => byName((await dates(A, john)).policies, "Bluewater Term Life") as unknown as { state: string; endedPrinted?: { sentences: string[]; lapsed?: boolean; surrendered?: boolean } } | undefined;
    const { notRenewedDocumentIds } = await import("@/lib/policies/policy-dates-load");
    // The life schedule is linked to John as well (two lives on one schedule); the notice is linked to Jane alone.
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [life, john, A]);
    try {
      assert.equal((await johnLife())?.state, "until", "before the notice");
      assert.ok(!(await notRenewedDocumentIds(A, john)).has(life));
      await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,insurer,processing_status,original_filename,storage_key,file_hash,quarantine_status,document_role)
        VALUES($1,$2,$3,'BW-2002','Bluewater General','ready','Letter.pdf','k',$4,'scan_clean','other')`, [notice, A, jane, "sha256:" + notice]);
      await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [notice, jane, A]);
      await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, notice,
        "Bluewater General\nNOTICE OF LAPSE\nPolicy Number: BW-2002\nDear Jane Doe,\nYour policy lapsed on 15 August 2026 because the premium was not paid."]);
      assert.equal(byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state, "ended", "the payer");
      const after = await johnLife();
      assert.equal(after?.state, "ended", JSON.stringify(after));
      assert.deepEqual([after?.endedPrinted?.lapsed, after?.endedPrinted?.sentences], [true, ["Your policy lapsed on 15 August 2026 because the premium was not paid."]]);
      assert.ok((await notRenewedDocumentIds(A, john)).has(life), "John's Home cover lines leave it out");
      // John's own policy is untouched.
      assert.notEqual(byName((await dates(A, john)).policies, "Bluewater Family PA")?.state, "ended");
      // A scheme's document (it prints a group number) carries nothing: one member leaving ends nothing for another.
      await pool.query(`UPDATE policies SET group_policy_number='GRP-55001' WHERE id=$1`, [life]);
      assert.notEqual((await johnLife())?.state, "ended", "a scheme document");
      await pool.query(`UPDATE policies SET group_policy_number=NULL WHERE id=$1`, [life]);
      assert.equal((await johnLife())?.state, "ended");
      // A link made by matching a scheme's reference carries nothing (Critic on #1387).
      await pool.query(`UPDATE policy_members SET source='scheme_reference_match' WHERE policy_id=$1 AND family_member_id=$2`, [life, jane]);
      assert.notEqual((await johnLife())?.state, "ended", "a scheme reference link");
      await pool.query(`UPDATE policy_members SET source=DEFAULT WHERE policy_id=$1 AND family_member_id=$2`, [life, jane]);
      assert.equal((await johnLife())?.state, "ended");
      // The notice goes on to say cover continues: nothing is ended for either.
      await pool.query(`UPDATE policy_pages SET text=text || E'\nYour policy has since been reinstated and remains in force.' WHERE policy_id=$1`, [notice]);
      assert.notEqual((await johnLife())?.state, "ended", "the notice says cover goes on");
      // Not linked to the schedule: John has no such policy, and nothing of his ends.
      await pool.query(`UPDATE policy_pages SET text=replace(text, E'\nYour policy has since been reinstated and remains in force.', '') WHERE policy_id=$1`, [notice]);
      await pool.query(`DELETE FROM policy_members WHERE policy_id=$1 AND family_member_id=$2`, [life, john]);
      assert.equal(await johnLife(), undefined);
      assert.ok(![...(await notRenewedDocumentIds(A, john))].length, "nothing of John's is ended");
    } finally {
      await pool.query(`UPDATE policies SET group_policy_number=NULL WHERE id=$1`, [life]);
      await pool.query(`DELETE FROM policy_members WHERE policy_id=$1 AND family_member_id=$2`, [life, john]);
      for (const t of ["policy_pages", "policy_members"]) await pool.query(`DELETE FROM ${t} WHERE policy_id=$1`, [notice]);
      await pool.query(`DELETE FROM policies WHERE id=$1`, [notice]);
    }
  });
  await test("E3 the same cancelled sentence on a policy wording (not a letter) leaves the in-force policy as it is (Critic, PR 1311)", async () => {
    asUser(ownerA);
    const wording = id("f9900000", 92);
    await pool.query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,document_role,processing_status,original_filename,storage_key,file_hash,quarantine_status)
      VALUES($1,$2,$3,'BW-2002','policy_wording','ready','Wording.pdf','k',$4,'scan_clean')`, [wording, A, jane, "sha256:" + wording]);
    await pool.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)`, [wording, jane, A]);
    await pool.query(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [A, wording,
      "Bluewater General Policy Wording\nPolicy Number: BW-2002\nYour policy was cancelled from the start on 05/12/2026 and is not in force."]);
    try {
      assert.equal(byName((await dates(A, jane)).policies, "Bluewater Term Life")?.state, "until");
    } finally {
      await pool.query(`DELETE FROM policy_pages WHERE policy_id=$1`, [wording]);
      await pool.query(`DELETE FROM policy_members WHERE policy_id=$1`, [wording]);
      await pool.query(`DELETE FROM policies WHERE id=$1`, [wording]);
    }
  });
  if (failures.length) { console.error(failures.join("\n\n")); console.error(`${failures.length} failed, ${passed} passed`); process.exit(1); }
  console.log(`policy-not-renewed: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
