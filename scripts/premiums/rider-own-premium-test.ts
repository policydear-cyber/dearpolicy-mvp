/** A rider filed as its own document prints its own premium: that premium is the household's current cost, recorded like a
 * schedule's (TE2 round 36: a separate co-pay rider's S$310 a year was never counted and had no "Not counted" line). Only
 * when the rider prints a policy number and names exactly one household member; a rider's general wording, a rider that
 * names no one or several people, and a premium the page does not print are never recorded. Pure; no database or model.
 *   npm run -s premiums:rider-own-premium-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RIDER_OWN_PREMIUM_NOTE, currentPremiumBasis, riderPremiumCountedIn, settleRiderPremiums } from "../../lib/rag/ingest";
import { summariseRecords, tablePremiumItems, type PremiumRecordRow, type TablePremiumCover } from "../../lib/policies/premium-summary";
import { printedDay } from "../../lib/benefit-table/dates";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const PAGE = "SYNTHETIC CORAL ShieldCare Co-pay Rider\nPolicy number: CRL-77120\nLife insured: Priya Kumar\nRider premium: SGD 310 a year\nCo-payment cap per policy year: S$3,000";
const rider = (extra: Record<string, unknown> = {}) => ({ documentRole: "rider", personalCoverageConfirmed: false, policyNumber: "CRL-77120",
  premium: { amount: 310, currency: "SGD", frequency: "annual" }, paymentRecords: [], ...extra }) as never;

test("P1 a stand-alone rider naming one member under a printed policy number records its own printed premium", () => {
  assert.equal(currentPremiumBasis(rider(), PAGE, ["m-priya"]), "rider");
});
test("P2 personal proof is unchanged", () => {
  assert.equal(currentPremiumBasis(rider({ documentRole: "personal_schedule", personalCoverageConfirmed: true }), PAGE, ["m-priya"]), "personal");
  assert.equal(currentPremiumBasis(rider({ documentRole: "personal_schedule", personalCoverageConfirmed: true }), PAGE, []), "personal");
});
test("C1 control: a rider's wording (no policy number, or no member named) records nothing", () => {
  assert.equal(currentPremiumBasis(rider({ policyNumber: null }), PAGE, ["m-priya"]), null);
  assert.equal(currentPremiumBasis(rider(), PAGE, []), null);
});
test("C2 control: a rider naming two members is not given to either", () => {
  assert.equal(currentPremiumBasis(rider(), PAGE, ["m-priya", "m-daniel"]), null);
});
test("C3 control: a premium the page does not print, or a payment list, is never recorded this way", () => {
  assert.equal(currentPremiumBasis(rider({ premium: { amount: 410, currency: "SGD", frequency: "annual" } }), PAGE, ["m-priya"]), null);
  assert.equal(currentPremiumBasis(rider({ paymentRecords: [{ amount: 310 }] }), PAGE, ["m-priya"]), null);
});
test("C4 control: other non-personal roles stay as before (a wording, a product summary)", () => {
  for (const role of ["policy_wording", "product_summary", "brochure", "endorsement"]) assert.equal(currentPremiumBasis(rider({ documentRole: role }), PAGE, ["m-priya"]), null, role);
});

// ---- counted once (TE2 #954): pure decision, then the real settle step on a disposable PGlite with the repository schema.
const SCHEDULE_TOTAL = "Policy number CRL-88100\nBasic plan SGD 1,240\nCo-pay Rider SGD 310\nTotal annual premium SGD 1,550";
const SCHEDULE_BASIC = "Policy number CRL-77120\nAnnual premium SGD 1,240";
const R = (product = "Coral ShieldCare Co-pay Rider") => ({ amount: 310, currency: "SGD", product });
test("D1 a schedule that counts the rider in its total (S$1,550 = S$1,240 + S$310), or as its own rider row, already counts it", () => {
  assert.equal(riderPremiumCountedIn(R(), SCHEDULE_TOTAL, [{ amount: 1550, product: "Coral ShieldCare" }]), true);
  assert.equal(riderPremiumCountedIn(R(), SCHEDULE_TOTAL, [{ amount: 1240, product: "Coral ShieldCare" }, { amount: 310, product: "Co-pay Rider" }]), true, "its own rider row");
});
test("D2 control: a schedule that prints only the basic premium, or prints the rider's line but counts only the basic, does not", () => {
  assert.equal(riderPremiumCountedIn(R(), SCHEDULE_BASIC, [{ amount: 1240, product: "Coral ShieldCare" }]), false);
  assert.equal(riderPremiumCountedIn(R(), "Basic plan SGD 1,240\nCo-pay Rider SGD 310", [{ amount: 1240, product: "Coral ShieldCare" }]), false);
  assert.equal(riderPremiumCountedIn(R(), "Ward 310\nTotal annual premium SGD 1,550\nBasic SGD 1,240", [{ amount: 1550, product: "Coral ShieldCare" }]), false, "a bare 310 is not the rider's premium");
});
test("D2b control (Critic #954 MED 2): a basic plan and a rider that both cost S$310 are two premiums", () => {
  assert.equal(riderPremiumCountedIn(R(), "Basic plan SGD 310\nCo-pay Rider SGD 310", [{ amount: 310, product: "Coral ShieldCare" }]), false);
  assert.equal(riderPremiumCountedIn(R(), "Annual premium SGD 310", [{ amount: 310, product: "Coral ShieldCare" }]), false);
  assert.equal(riderPremiumCountedIn(R(), "Total annual premium SGD 1,550\nLoyalty bonus SGD 1,240\nBasic plan SGD 1,550", [{ amount: 1550, product: "Coral ShieldCare" }]), false, "no line names the rider");
});

// ---- the table side (Critic #954 MED 1): a rider's own record prints the base policy's number, but it is never the base
// plan's premium. Made-up schedule cover with no record of its own.
const TODAY = printedDay("28/10/2026")!;
const tcover = (product: string, premium: number, doc: string, cover = "Hospital and Surgical Benefit"): TablePremiumCover => ({ product, cover, plan: null, policyNumber: "HS-100200",
  premium, premiumFrequency: "Annual", currency: "SGD", premiumCurrency: "SGD", premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null,
  documentPeriodFrom: "01/03/2026", documentPeriodTo: "01/03/2027", documentKind: "personal_proof", source: { documentId: doc, document: doc + ".pdf", page: 1, excerpt: "Annual premium" } as never,
  premiumSource: null, ended: null });
const riderRecord = { policy_id: "rider-doc", policy_number: "HS-100200", product_name: "Harbour Shield Co-pay Rider", amount: "310", insurer: "Harbour", notes: RIDER_OWN_PREMIUM_NOTE };
test("S1 a plan's record and its rider's own record of the same amount, number and person are two premiums (TE2 #954 BasicCare)", () => {
  const rec = (id: string, policy: string, product: string, notes: string | null): PremiumRecordRow => ({ id, policy_id: policy, family_member_id: "grace", insurer: "Coral Assurance", product_name: product,
    policy_number: "CRL-99100", amount: "310", currency: "SGD", frequency: "yearly", payment_date: null, period_start: null, created_at: "2026-12-16", notes });
  const plan = rec("a", "doc-plan", "BasicCare", "Extracted current premium from personalised policy document");
  const rider = rec("b", "doc-rider", "BasicCare Ward Rider", RIDER_OWN_PREMIUM_NOTE);
  assert.deepEqual(summariseRecords([rider, plan]).map((i) => i.product_name).sort(), ["BasicCare", "BasicCare Ward Rider"]);
  assert.deepEqual(summariseRecords([plan, rider]).map((i) => i.product_name).sort(), ["BasicCare", "BasicCare Ward Rider"]);
  // Control: one policy filed twice under two plan names (no rider record) is still one premium, as before (#628).
  assert.equal(summariseRecords([plan, rec("c", "doc-plan2", "Basic Care Plan", "Extracted current premium from personalised policy document")]).length, 1);
  // Control: the rider's own record and the schedule's row for the same rider are one premium.
  assert.equal(summariseRecords([rider, rec("d", "doc-plan", "BasicCare Ward Rider", "Rider premium printed on the schedule of BasicCare")]).length, 1);
});
test("T1 the base plan's table premium still counts beside a rider's own record on the same number", () => {
  const r = tablePremiumItems([tcover("Harbour Shield", 900, "sched")], [riderRecord], { id: "m1" }, TODAY);
  assert.deepEqual(r.items.map((i) => Number(i.amount)), [900]);
  assert.deepEqual(r.leftOut, []);
});
test("T2 the schedule's own rider row is that record: not counted twice", () => {
  const r = tablePremiumItems([tcover("Harbour Shield", 900, "sched"), tcover("Co-pay Rider", 310, "sched", "Co-pay Rider")], [riderRecord], { id: "m1" }, TODAY);
  assert.deepEqual(r.items.map((i) => Number(i.amount)), [900]);
});
test("T3 control: any other record with the base policy's number still stands for the base plan", () => {
  const r = tablePremiumItems([tcover("Harbour Shield", 900, "sched")], [{ ...riderRecord, policy_id: "renewal-doc", product_name: "Harbour Shield", amount: "950", notes: null }], { id: "m1" }, TODAY);
  assert.deepEqual(r.items, []);
});

test("W1 every reading with a policy number settles rider premiums, after its premium records are written (TE2 #954 LOW)", () => {
  const src = readFileSync("lib/rag/ingest.ts", "utf8");
  const call = src.indexOf("if (extraction.policyNumber) await settleRiderPremiums(args.accountId, extraction.policyNumber);");
  assert.ok(call > 0, "processPolicy calls settleRiderPremiums");
  assert.equal(src.split("await settleRiderPremiums(").length - 1, 1, "called once");
  assert.ok(src.lastIndexOf("INSERT INTO premium_records", call) > src.indexOf("const premiumBasis = currentPremiumBasis("), "after the current premium is written");
  assert.ok(call < src.indexOf("await linkRelatedReferenceDocuments(args.accountId, args.policyId"), "before reference documents are linked");
});

async function settleOnDb() {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite/vector");
  const { pgcrypto } = await import("@electric-sql/pglite/contrib/pgcrypto");
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const { pool } = await import("../../lib/db/client");
  const db = new PGlite({ extensions: { vector, pgcrypto } });
  await db.waitReady;
  for (const f of ["sql/schema.sql", "sql/lifecycle.sql", "sql/chat-upgrade.sql"]) await db.exec(await readFile(path.resolve(f), "utf8"));
  const execute = async (text: string, params: unknown[] = []) => { const r = await db.query(text, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; };
  const original = pool.query;
  pool.query = execute as unknown as typeof pool.query;
  try {
    const account = "95400000-0000-4000-8000-000000000001", member = "95400000-0000-4000-8000-000000000002";
    await execute(`INSERT INTO accounts(id,name) VALUES($1,'Rider Test')`, [account]);
    await execute(`INSERT INTO family_members(id,account_id,display_name,relationship) VALUES($1,$2,'Grace Lee','self')`, [member, account]);
    const doc = async (id: string, number: string, text: string, amount: number, notes: string) => {
      await execute(`INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,processing_status,policy_number) VALUES($1::uuid,$2,$3,'x.pdf',$1::text,'ready',$4)`, [id, account, member, number]);
      await execute(`INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)`, [account, id, text]);
      await execute(`INSERT INTO premium_records(account_id,policy_id,family_member_id,policy_number,amount,currency,frequency,source_document_id,notes) VALUES($1,$2,$3,$4,$5,'SGD','annual',$2,$6)`, [account, id, member, number, amount, notes]);
    };
    const RIDER_TEXT = (n: string) => `Policy number ${n}\nLife insured: Grace Lee\nRider premium: SGD 310 a year`;
    // Same number, the schedule's total includes the rider: the rider document's record goes, read in either order.
    await doc("95400000-0000-4000-8000-000000000011", "CRL-88100", SCHEDULE_TOTAL, 1550, "Extracted current premium from personalised policy document");
    await doc("95400000-0000-4000-8000-000000000012", "CRL-88100", RIDER_TEXT("CRL-88100"), 310, RIDER_OWN_PREMIUM_NOTE);
    // Another number, the schedule prints only the basic premium: the rider's record stays.
    await doc("95400000-0000-4000-8000-000000000021", "CRL-77120", SCHEDULE_BASIC, 1240, "Extracted current premium from personalised policy document");
    await doc("95400000-0000-4000-8000-000000000022", "CRL-77120", RIDER_TEXT("CRL-77120"), 310, RIDER_OWN_PREMIUM_NOTE);
    await settleRiderPremiums(account, "CRL-88100");
    await settleRiderPremiums(account, "CRL 77120");
    const left = (await execute(`SELECT policy_number,amount::float8 amount FROM premium_records WHERE account_id=$1 ORDER BY policy_number,amount`, [account])).rows as { policy_number: string; amount: number }[];
    test("D3 on the database: the rider counted in its schedule's total is dropped; the rider its schedule does not count stays", () => {
      assert.deepEqual(left.map((r) => `${r.policy_number} ${r.amount}`), ["CRL-77120 310", "CRL-77120 1240", "CRL-88100 1550"]);
    });
  } finally { pool.query = original; await db.close(); }
}

settleOnDb().catch((e) => failures.push(`D3 database: ${e instanceof Error ? e.stack : String(e)}`)).finally(() => {
  console.log(`rider own premium: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  FAIL ${f}`);
  if (failures.length) process.exit(1);
});
