/** Premiums: the row of a group plan's employee share says it is deducted from salary and the employer pays the rest, as its
 * certificate prints (TE2 round 144 #3); a plan whose page prints no such line, and a deleted document, say nothing.
 * Runs the real countedPremiums against a disposable local PostgreSQL for a made-up household. No model call, no network.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:salary-share-db-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("salary share: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
delete process.env.DEARPOLICY_BENEFIT_TABLE;
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { query } = await import("@/lib/db/client");
  const { countedPremiums } = await import("@/lib/policies/counted-premiums");
  const id = randomUUID();
  await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, "Test household salary share"]);
  const memberId = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Member One','spouse') RETURNING id", [id])).rows[0].id;
  const member = { id: memberId, display_name: "Member One", preferred_name: null, relationship: "spouse" };
  async function doc(o: { product: string; number: string; role: string; amount: number; text: string }) {
    const pid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,file_hash)
      VALUES($1,$2,$3,$4,'Example Insurance Co',$5,'Hospitalisation',$6,$6,'ready','scan_clean',true,$7,95,'2020-01-01',$8)`, [pid, id, memberId, o.product, o.number, `${pid}.pdf`, o.role, "sha256:" + pid]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, memberId, id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, o.text]);
    await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name,insurer) VALUES($1,$2,$3,$4,'SGD','Monthly',$2,1,$5,$6,'Example Insurance Co')",
      [id, pid, memberId, o.amount, o.number, o.product]);
    return pid;
  }
  try {
    await doc({ product: "Example Group Hospital Plan", number: "GH-55120", role: "certificate", amount: 25,
      text: "Certificate of Insurance\nExample Group Hospital Plan\nInsured Member: Member One\nCertificate no. GH-55120\nEmployee contribution: S$25.00 per month, deducted from salary\nThe employer pays the balance of the premium." });
    await doc({ product: "Example Term Plan", number: "TL-80431", role: "personal_schedule", amount: 40,
      text: "Policy Schedule\nExample Term Plan\nPolicy no. TL-80431\nPremium: S$40.00 per month" });
    const gone = await doc({ product: "Example Old Group Plan", number: "OG-11873", role: "certificate", amount: 30,
      text: "Certificate of Insurance\nEmployee contribution: S$30.00 per month, deducted from salary" });
    await query("UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=$1", [gone]);
    const c = await countedPremiums(id, member, null);
    await test("the group plan's row says salary and the employer's rest", async () => {
      const row = c.items.find((i) => i.product_name === "Example Group Hospital Plan");
      assert.ok(row, JSON.stringify(c.items.map((i) => i.product_name)));
      assert.equal((row as { salaryShare?: string }).salaryShare, "Deducted from salary. The employer pays the rest.");
    });
    await test("a plan whose page prints no salary line says nothing", async () => {
      const row = c.items.find((i) => i.product_name === "Example Term Plan");
      assert.ok(row);
      assert.equal((row as { salaryShare?: string }).salaryShare, undefined);
    });
    await test("a deleted document's page is never read", async () => {
      const row = c.items.find((i) => i.product_name === "Example Old Group Plan");
      assert.equal((row as { salaryShare?: string } | undefined)?.salaryShare, undefined);
    });
  } finally {
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`salary share (DB): ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error("FAIL " + f);
  process.exit(failures.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
