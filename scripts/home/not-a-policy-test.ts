/** Home's "no cover card yet" line never sends someone to ask what a claim letter covers (TE2 round 57 #4: "Their document
 * is on file: ask DearPolicy what it covers" for a child whose only paper was a claim decision letter). The family count
 * keeps every document (policy_count) and adds how many can hold cover (cover_count). Made-up data in a rolled-back
 * transaction on a local disposable database; the page wiring is checked always.
 *   node --import tsx scripts/home/not-a-policy-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { FAMILY_WITH_COUNTS_SQL, NOT_A_POLICY_ROLES } from "../../lib/family/opening-person";
import { notAPolicyLine } from "../../lib/home/documents-on-file";

let passed = 0; const failures: string[] = [];
const test = async (name: string, fn: () => unknown) => { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

async function main() {
  await test("claim letters, receipts and forms are not policies; schedules and unknown kinds are", () => {
    for (const r of ["claim_decision", "claim_form", "claim_receipt", "premium_receipt", "insurer_letter", "medical_bill"]) assert.ok(NOT_A_POLICY_ROLES.includes(r), r);
    for (const r of ["personal_schedule", "certificate", "policy_wording", "endorsement", "rider"]) assert.ok(!NOT_A_POLICY_ROLES.includes(r), r);
  });
  await test("Home says the paper on file is not a policy, and never offers to ask what it covers", () => {
    const page = readFileSync("app/page.tsx", "utf8");
    assert.match(page, /active\?\.cover_count===0\?\(\(\)=>\{const l=notAPolicyLine\(name\?\?"This person",active\.policy_count,role==="owner"&&active\.relationship==="self",canManage,data\?\.letterAsks\?\.some\(a=>a\.added\)\)/);
    assert.match(page, /\{l\.upload&&<Link href="\/policies"/);
  });
  await test("the owner is asked to upload; a member is told the owner can, with no link", () => {
    assert.deepEqual(notAPolicyLine("Dewi Santoso", 1, false, true), { text: "Dewi Santoso\u2019s only document is not a policy schedule or certificate. ", upload: "Upload one to see what covers Dewi Santoso." });
    assert.deepEqual(notAPolicyLine("Dewi Santoso", 1, false, false), { text: "Dewi Santoso\u2019s only document is not a policy schedule or certificate. The household owner can upload a policy schedule or certificate.", upload: null });
    assert.deepEqual(notAPolicyLine("Budi", 2, true, true), { text: "None of your 2 documents is a policy schedule or certificate. ", upload: "Upload one to see what covers you." });
    assert.equal(notAPolicyLine("Budi", 1, true, true).text, "Your only document is not a policy schedule or certificate. ");
    assert.ok(!/on file.*on file/.test(notAPolicyLine("Dewi", 3, false, false).text));
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { Client } = await import("pg");
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    await db.query("BEGIN");
    try {
      const account = randomUUID(), dewi = randomUUID(), budi = randomUUID(), hendra = randomUUID();
      await db.query(`INSERT INTO accounts(id,name) VALUES ($1,'Example Household')`, [account]);
      await db.query(`INSERT INTO family_members(id,account_id,display_name,relationship) VALUES ($1,$4,'Budi Santoso','self'),($2,$4,'Dewi Santoso','child'),($3,$4,'Hendra Santoso','parent')`, [budi, dewi, hendra, account]);
      const doc = async (member: string, role: string | null) => {
        const id = randomUUID();
        await db.query(`INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,document_role,processing_status,processing_stage,quarantine_status,updated_at)
          VALUES ($1::uuid,$2,$3,'paper.pdf','k/'||$1::text,$4,'ready','done','scan_clean',now())`, [id, account, member, role]);
        await db.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES ($1,$2,$3)`, [id, member, account]);
      };
      await doc(dewi, "claim_decision");
      await doc(budi, "personal_schedule"); await doc(budi, "premium_receipt"); await doc(budi, null);
      const rows = (await db.query<{ display_name: string; policy_count: number; cover_count: number }>(FAMILY_WITH_COUNTS_SQL(), [account])).rows;
      const of = (n: string) => rows.find((r) => r.display_name === n)!;
      await test("a child with only a claim letter: one document, no policy", () => assert.deepEqual([of("Dewi Santoso").policy_count, of("Dewi Santoso").cover_count], [1, 0]));
      await test("a schedule and an unread document count; a receipt does not", () => assert.deepEqual([of("Budi Santoso").policy_count, of("Budi Santoso").cover_count], [3, 2]));
      await test("nothing on file: both zero", () => assert.deepEqual([of("Hendra Santoso").policy_count, of("Hendra Santoso").cover_count], [0, 0]));
    } finally {
      await db.query("ROLLBACK").catch(() => undefined);
      await db.end();
    }
  } else console.log("(Postgres part skipped: set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");

  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`not a policy: ${passed} passed`);
}
void main();
