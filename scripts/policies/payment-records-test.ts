/** Premiums > Payment records lists a premium filed under no one only when its document is linked to someone in the family,
 * or it has no document (TE2 round 44 #1: a term life naming only a person not in the family was listed as "Shared family
 * payment" while Home said the document is not used until the owner says who that person is).
 * Runs the real query against a real, disposable PostgreSQL for a made-up household. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:payment-records-test */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("payment records: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { query } = await import("@/lib/db/client");
  const { PAYMENT_RECORDS_SQL } = await import("@/lib/policies/payment-records-sql");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household payment records')", [id]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Sam Reed','self') RETURNING id", [id])).rows[0].id;
    const gone = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,lifecycle_state) VALUES($1,'Old Member','other','soft_deleted') RETURNING id", [id])).rows[0].id;
    // The uploader is always on the document (policies.family_member_id); who it covers is policy_members.
    const doc = async (number: string, linked: string[]) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,document_role)
        VALUES($1,$2,$5,'Example Term Life','Example Life Co',$3,'Life',$4,$4,'ready','scan_clean','personal_schedule')`, [pid, id, number, `${pid}.pdf`, member]);
      for (const m of linked) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
      return pid;
    };
    const record = async (number: string, policy: string | null, who: string | null, source: string | null = policy) =>
      (await query<{ id: string }>(`INSERT INTO premium_records(account_id,policy_id,source_document_id,family_member_id,product_name,policy_number,amount,currency,frequency)
        VALUES($1,$2,$3,$4,'Example Term Life',$5,410,'SGD','yearly') RETURNING id`, [id, policy, source, who, number])).rows[0].id;
    const stranger = await record("TL-55120", await doc("TL-55120", []), null);
    const formerOnly = await record("TL-55121", await doc("TL-55121", [gone]), null);
    const shared = await record("TL-55122", await doc("TL-55122", [member]), null);
    const own = await record("TL-55123", await doc("TL-55123", []), member);
    const byHand = await record("TL-55124", null, null);
    // Critic #1005 LOW: a record filed under a removed member, from a document no active member is on, is not listed either.
    const removedOwn = await record("TL-55125", await doc("TL-55125", []), gone);
    const listed = (await query<{ id: string }>(PAYMENT_RECORDS_SQL, [id])).rows.map((r) => r.id);
    await test("a premium from a document naming no one in the family is not listed", async () => {
      assert.ok(!listed.includes(stranger), JSON.stringify(listed));
      assert.ok(!listed.includes(formerOnly), "linked only to a removed member");
      assert.ok(!listed.includes(removedOwn), "filed under a removed member");
    });
    await test("a shared premium of a document linked to the family, a person's own and one entered by hand are listed", async () => {
      for (const r of [shared, own, byHand]) assert.ok(listed.includes(r), JSON.stringify({ r, listed }));
      assert.equal(listed.length, 3);
    });
    await test("a record with no printed period starts when its document does (TE2 round 52 #2)", async () => {
      const ownDoc = (await query<{ policy_id: string }>("SELECT policy_id FROM premium_records WHERE id=$1", [own])).rows[0].policy_id;
      await query("UPDATE policies SET effective_date='2027-01-01' WHERE id=$1", [ownDoc]);
      const rows = (await query<{ id: string; starts_on: string | null }>(PAYMENT_RECORDS_SQL, [id])).rows;
      assert.equal(rows.find((r) => r.id === own)?.starts_on, "2027-01-01");
      assert.equal(rows.find((r) => r.id === byHand)?.starts_on, null, "no document, no period: nothing");
    });
    await test("a family plan's record filed under no one names the people its document covers (TE2 round 63 #4)", async () => {
      const kid = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ari Reed','child') RETURNING id", [id])).rows[0].id;
      const family = await record("PPO-4410938", await doc("PPO-4410938", [member, kid, gone]), null);
      const rows = (await query<{ id: string; covered_names: string | null; family_member_name: string | null }>(PAYMENT_RECORDS_SQL, [id])).rows;
      assert.equal(rows.find((r) => r.id === family)?.covered_names, "Ari Reed, Sam Reed", "active members only, once each");
      assert.equal(rows.find((r) => r.id === own)?.covered_names, null, "a person's own record keeps its own name");
      assert.equal(rows.find((r) => r.id === own)?.family_member_name, "Sam Reed");
      assert.equal(rows.find((r) => r.id === byHand)?.covered_names, null, "entered by hand: nobody to name");
      const page = readFileSync("app/records/page.tsx", "utf8");
      assert.match(page, /\[r\.family_member_name\?\?r\.covered_names,r\.policy_number\]\.filter\(Boolean\)\.join\(" · "\)/);
    });
  } finally {
    for (const t of ["premium_records", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`payment records: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
