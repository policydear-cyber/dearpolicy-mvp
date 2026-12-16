/** A receipt for a premium the policy's schedule already prints is that premium paid, not a second premium (TE2 round 38
 * #1: a family plan's S$2,140 a year was counted from its schedule and again from its receipt, so Payments said S$4,280).
 * Part 1 runs the pure rule (lib/policies/receipt-premium.ts) everywhere. Part 2 runs the real summarisePremiums against a
 * disposable local PostgreSQL (DEARPOLICY_DISPOSABLE_DB=1), for made-up households only: no model call, no paid call.
 *   npm run -s premiums:receipt-counted-once-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { receiptsOfSchedulePremiums } from "@/lib/policies/receipt-premium";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

const schedule = { id: "s1", policy_number: "LMN-88402", insurer: "Lumen Health Insurance Pte Ltd", amount: "2140", currency: "SGD", source_role: "personal_schedule" };
const receipt = { id: "r1", policy_number: "LMN 88402", insurer: "Lumen Health", amount: "2140.00", currency: "SGD", source_role: "premium_receipt" };

async function pure() {
  await test("P1 a receipt with the schedule's number and amount is that premium", () => {
    assert.equal(receiptsOfSchedulePremiums([receipt], [schedule]).get("r1")?.id, "s1");
  });
  await test("P2 a receipt that prints no currency is still that premium", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, currency: null }], [schedule]).size, 1);
  });
  await test("P3 a different amount is another premium", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, amount: "2200" }], [schedule]).size, 0);
  });
  await test("P4 a different policy number is another premium", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, policy_number: "LMN-88403" }], [schedule]).size, 0);
  });
  await test("P5 a different stated currency is another premium", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, currency: "USD" }], [schedule]).size, 0);
  });
  await test("P6 another insurer's same number is another premium", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, insurer: "Harbour Life" }], [schedule]).size, 0);
  });
  await test("P7 only payment evidence is folded, never a schedule into a schedule", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, source_role: "personal_schedule" }], [schedule]).size, 0);
    assert.equal(receiptsOfSchedulePremiums([receipt], [{ ...schedule, source_role: "premium_receipt" }]).size, 0);
    assert.equal(receiptsOfSchedulePremiums([receipt], [{ ...schedule, source_role: null }]).size, 0);
  });
  await test("P8 a short or missing number never matches", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, policy_number: "1" }], [{ ...schedule, policy_number: "1" }]).size, 0);
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, policy_number: null }], [schedule]).size, 0);
  });
  await test("P10 two receipts paid the same day are two premiums: only one is the schedule's (Critic #974 M2)", () => {
    const r2 = { ...receipt, id: "r2" }, one = { ...receipt, payment_date: "2026-02-03" };
    assert.equal(receiptsOfSchedulePremiums([one, { ...r2, payment_date: "2026-02-03" }], [schedule]).size, 1);
    assert.equal(receiptsOfSchedulePremiums([one, { ...r2, payment_date: "2025-02-04" }], [schedule]).size, 2);
  });
  await test("P11 a rider's own number with a suffix is not the base policy's (Critic #974 M2)", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, policy_number: "LMN-88402-R" }], [schedule]).size, 0);
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, policy_number: "LMN088402" }], [schedule]).size, 1, "leading zeros and dashes are one number");
  });
  await test("P12 a year's statement of a monthly premium is that premium (TE2 #974 A)", () => {
    const monthly = { ...schedule, amount: "80.70", per_year: 12 }, year = { ...receipt, amount: "968.40" };
    assert.equal(receiptsOfSchedulePremiums([{ ...year, source_role: "annual_statement" }], [monthly]).size, 1);
    assert.equal(receiptsOfSchedulePremiums([{ ...year, per_year: 1 }], [monthly]).size, 1, "a receipt printing a yearly frequency");
    assert.equal(receiptsOfSchedulePremiums([year], [monthly]).size, 0, "a receipt with no frequency is not known to be a year's");
    assert.equal(receiptsOfSchedulePremiums([{ ...year, source_role: "annual_statement", per_year: 12 }], [monthly]).size, 0, "a statement printing monthly");
    assert.equal(receiptsOfSchedulePremiums([{ ...year, amount: "900", source_role: "annual_statement" }], [monthly]).size, 0);
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, amount: "80.70" }], [monthly]).size, 1, "one month's receipt");
  });
  await test("P13 an undated receipt folds only into a schedule no other receipt took (Critic #974 LOW)", () => {
    assert.equal(receiptsOfSchedulePremiums([receipt, { ...receipt, id: "r2" }], [schedule]).size, 1);
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, payment_date: "2026-02-03" }, { ...receipt, id: "r2" }], [schedule]).size, 1);
  });
  await test("P9 a renewal or annual statement counts as payment evidence too", () => {
    assert.equal(receiptsOfSchedulePremiums([{ ...receipt, source_role: "renewal_statement" }], [schedule]).size, 1);
  });
}

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("receipt counted once: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
    return;
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const { query } = await import("@/lib/db/client");
  const { summarisePremiums } = await import("@/lib/policies/premium-summary");
  const accounts: string[] = [];
  async function household(opts: { receiptUnder: "holder" | "child"; receipt?: Partial<{ amount: number; currency: string; number: string; insurer: string }>; scheduleCurrency?: string | null; twoReceipts?: boolean; scheduleLapsed?: boolean; scheduleUnder?: "wei"; monthly?: boolean; receiptRole?: string }) {
    const id = randomUUID(); accounts.push(id);
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household receipt')", [id]);
    const person = async (n: string, rel: string) => ({ id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, n, rel])).rows[0].id, display_name: n, preferred_name: null, relationship: rel });
    const wei = await person("Wei Lim", "spouse"), kofi = await person("Kofi Lim", "child");
    const doc = async (owner: string, members: string[], role: string, product: string | null) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Lumen Health Insurance','LMN-88402','Health',$5,$5,'ready','scan_clean',true,$6,95)`, [pid, id, owner, product, `${pid}.pdf`, role]);
      for (const m of members) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
      return pid;
    };
    const sched = await doc(wei.id, [wei.id, kofi.id], "personal_schedule", "Example FamilyShield");
    if (opts.scheduleLapsed) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, sched, "Policy number: LMN-88402\nThis policy lapsed on 1 January 2026."]);
    await query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,source_page,notes)
      VALUES($1,$2,${opts.scheduleUnder ? "'" + wei.id + "'" : "NULL"},'Lumen Health Insurance','Example FamilyShield','LMN-88402',$4,$3,$5,$2,1,'Shared/aggregate premium')`, [id, sched, opts.scheduleCurrency === undefined ? "SGD" : opts.scheduleCurrency, opts.monthly ? 80.7 : 2140, opts.monthly ? "monthly" : "annual"]);
    const under = opts.receiptUnder === "holder" ? wei : kofi;
    const rec = await doc(under.id, [under.id], opts.receiptRole ?? "premium_receipt", null);
    const r = { amount: 2140, currency: "SGD", number: "LMN-88402", insurer: "Lumen Health Insurance", ...opts.receipt };
    const receiptRow = (date: string) => query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,payment_date,period_start,period_end,source_document_id,source_page)
      VALUES($1,$2,$3,$4,NULL,$5,$6,$7,NULL,$8,'2026-03-01','2027-02-28',$2,1)`, [id, rec, under.id, r.insurer, r.number, r.amount, r.currency, date]);
    await receiptRow("2026-02-03");
    if (opts.twoReceipts) await receiptRow("2025-02-04");
    return { id, wei, kofi };
  }
  try {
    await test("D1 receipt under the holder: the plan is counted once, with the date it was paid", async () => {
      const h = await household({ receiptUnder: "holder" });
      const s = await summarisePremiums(h.id, h.wei);
      assert.equal(s.annual, 2140);
      assert.equal(s.items.length, 1);
      assert.match(s.items[0].detail ?? "", /^Paid 3 February 2026$/);
      assert.equal((await summarisePremiums(h.id, h.kofi)).annual, 0);
    });
    await test("D2 receipt under the other person: counted once across the household", async () => {
      const h = await household({ receiptUnder: "child" });
      const a = (await summarisePremiums(h.id, h.wei)).annual, b = (await summarisePremiums(h.id, h.kofi)).annual;
      assert.equal(a + b, 2140);
    });
    await test("D3 two receipts of the same premium: still once, latest date said", async () => {
      const h = await household({ receiptUnder: "holder", twoReceipts: true });
      const s = await summarisePremiums(h.id, h.wei);
      assert.equal(s.annual, 2140);
      assert.equal(s.items[0].detail, "Paid 3 February 2026");
    });
    await test("D4 a receipt of another amount is still counted as before", async () => {
      const h = await household({ receiptUnder: "holder", receipt: { amount: 2200 } });
      assert.equal((await summarisePremiums(h.id, h.wei)).annual, 4340);
    });
    await test("D5 a receipt with another number is still counted", async () => {
      const h = await household({ receiptUnder: "holder", receipt: { number: "LMN-99001" } });
      assert.equal((await summarisePremiums(h.id, h.wei)).annual, 4280);
    });
    await test("D7 a lapsed schedule's premium is in no total, so its receipt stays counted (Critic #974 M1)", async () => {
      const h = await household({ receiptUnder: "child", scheduleLapsed: true });
      const s = await summarisePremiums(h.id, h.kofi);
      assert.equal(s.annual, 2140);
      assert.ok(s.items.some((i) => i.source_role === "premium_receipt"));
    });
    await test("D8 a schedule filed under a member no longer active is in no total, so the receipt stays (Critic #974 M1)", async () => {
      const h = await household({ receiptUnder: "child", scheduleUnder: "wei" });
      await query("UPDATE family_members SET lifecycle_state='soft_deleted' WHERE id=$1", [h.wei.id]);
      assert.equal((await summarisePremiums(h.id, h.kofi)).annual, 2140);
    });
    await test("D9 a monthly schedule and the year's annual statement are one premium (TE2 #974 A)", async () => {
      const h = await household({ receiptUnder: "holder", monthly: true, receiptRole: "annual_statement", receipt: { amount: 968.4 } });
      assert.equal(Math.round((await summarisePremiums(h.id, h.wei)).annual * 100) / 100, 968.4);
    });
    await test("D6 a schedule premium with no stated currency is not in a total, so the receipt is kept", async () => {
      const h = await household({ receiptUnder: "holder", scheduleCurrency: null });
      const s = await summarisePremiums(h.id, h.wei);
      assert.ok(s.items.some((i) => i.source_role === "premium_receipt" && i.currencyStated));
      assert.ok(s.items.some((i) => i.source_role !== "premium_receipt" && !i.currencyStated));
    });
  } finally {
    for (const id of accounts) await query("DELETE FROM accounts WHERE id=$1", [id]);
  }
}

async function main() {
  await pure();
  await db();
  if (failures.length) { console.error(failures.join("\n")); console.error(`receipt counted once: ${failures.length} failed, ${passed} passed`); process.exit(1); }
  console.log(`receipt counted once: ${passed} passed`);
  process.exit(0);
}
void main();
