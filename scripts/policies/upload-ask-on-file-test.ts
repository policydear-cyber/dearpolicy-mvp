/** A premium left out because it could not be confirmed, while the policy's premium receipt or renewal notice is already
 * on file, asks for no upload: another receipt adds nothing (TE2 on PR 1148). A policy with only its schedule on file is
 * still asked for one: the schedule may print no premium. Runs the real summarisePremiums against a disposable PostgreSQL.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:upload-ask-on-file-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("upload ask on file: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const { summarisePremiums } = await import("@/lib/policies/premium-summary");
  const { asksToUpload } = await import("@/lib/policies/left-out-upload");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household upload ask on file')", [id]);
    const ana = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ana Moreno','self') RETURNING id", [id])).rows[0].id, display_name: "Ana Moreno", preferred_name: null, relationship: "self" };
    const doc = async (number: string, role: string, product: string, page: string) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Example Mutual',$5,'Health',$6,$6,'ready','scan_clean',true,$7,95)`, [pid, id, ana.id, product, number, `${pid}.pdf`, role]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, ana.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
      return pid;
    };
    await doc("HL-5521", "personal_schedule", "Harbour Health Plan", "POLICY SCHEDULE\nPolicy no. HL-5521\nInsured: Ana Moreno\nHospital cover");
    await test("schedule only, no premium confirmed: still asked to upload", async () => {
      const s = await summarisePremiums(id, ana);
      assert.equal(s.missing.length, 1, JSON.stringify(s.missing));
      assert.equal(s.uploadCanHelp, true);
      assert.equal(asksToUpload({ ...s, uploadCanHelp: Boolean(s.uploadCanHelp as unknown) }), true);
    });
    await doc("HL-5521", "premium_receipt", "Harbour Health Plan", "PREMIUM RECEIPT\nPolicy no. HL-5521\nReceived from Ana Moreno\nAmount received: 4 2 0 . 0 0");
    await test("its premium receipt is on file too: no upload ask, the note still says it could not be confirmed", async () => {
      const s = await summarisePremiums(id, ana);
      assert.equal(s.missing.length, 1, JSON.stringify(s.missing));
      assert.match(s.note ?? "", /no premium could be confirmed|no premium is printed/);
      assert.equal(s.uploadCanHelp, false);
      assert.equal(asksToUpload({ ...s, uploadCanHelp: Boolean(s.uploadCanHelp as unknown) }), false);
    });
    // A second plan with only its schedule: the ask comes back (one plan with paper, one without; TE2 on #1153).
    await doc("TL-88120", "personal_schedule", "Harbour Term Plan", "POLICY SCHEDULE\nPolicy no. TL-88120\nInsured: Ana Moreno\nDeath cover");
    await test("mixed: one plan with its receipt, one with only its schedule: still asked to upload", async () => {
      const s = await summarisePremiums(id, ana);
      assert.equal(s.missing.length, 2, JSON.stringify(s.missing));
      assert.equal(s.uploadCanHelp, true);
    });
    // A family plan's receipt linked only to the payer counts for the others on the plan (same number and insurer).
    const ben = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ben Moreno','child') RETURNING id", [id])).rows[0].id, display_name: "Ben Moreno", preferred_name: null, relationship: "child" };
    const benDoc = async (number: string, role: string, product: string, page: string) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Example Mutual Ltd',$5,'Health',$6,$6,'ready','scan_clean',true,$7,95)`, [pid, id, ben.id, product, number, `${pid}.pdf`, role]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, ben.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
    };
    await benDoc("HL 5521", "personal_schedule", "Harbour Health Plan", "POLICY SCHEDULE\nPolicy no. HL 5521\nInsured: Ben Moreno\nHospital cover");
    await test("a family plan's receipt filed under the payer: no ask for the other person on the plan", async () => {
      const s = await summarisePremiums(id, ben);
      assert.equal(s.missing.length, 1, JSON.stringify(s.missing));
      assert.equal(s.uploadCanHelp, false);
    });
    await benDoc("DN-44190", "personal_schedule", "Harbour Dental", "POLICY SCHEDULE\nPolicy no. DN-44190\nInsured: Ben Moreno");
    await query("INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority) VALUES($1,$2,$3,'Harbour Dental','Example Mutual','DN-44190','Health','x.pdf','x.pdf','ready','scan_clean',true,'premium_receipt',95)", [randomUUID(), id, ana.id]);
    const partial = (await query<{ id: string }>("SELECT id::text FROM policies WHERE account_id=$1 AND policy_number='DN-44190' AND document_role='premium_receipt'", [id])).rows[0].id;
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,'PREMIUM RECEIPT\nPolicy no. DN-44190\nPage 1 of 2')", [id, partial]);
    await test("a premium paper with pages missing (Page 1 of 2) does not count: the rest may print it", async () => {
      const s = await summarisePremiums(id, ben);
      assert.equal(s.missing.length, 2, JSON.stringify(s.missing));
      assert.equal(s.uploadCanHelp, true);
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`upload ask on file: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
