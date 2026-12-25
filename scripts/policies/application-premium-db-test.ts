/** Premiums' "cover has not started" line counts only a person whose read papers that could print a premium are all
 * applications (TE2 round 121 #3), never one with a read schedule beside a pending application (Critic on #1301).
 * Disposable database only:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgresql://...@127.0.0.1/... node --import tsx scripts/policies/application-premium-db-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) { console.log("application premium: skipped (no disposable DB)"); return; }
  const { query } = await import("@/lib/db/client");
  const { personApplications } = await import("@/lib/policies/person-documents-read");
  const { NO_PREMIUM_ROLES } = await import("@/lib/documents/paper-kinds");
  const acct = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household application premium')", [acct]);
    const add = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'child') RETURNING id", [acct, name])).rows[0].id;
    const baby = await add("Ava Reed"), sister = await add("Mia Reed");
    const doc = async (member: string, role: string | null, text: string) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Example Shield','Example Life Co',$4,$4,'ready','scan_clean',false,$5,50)`, [id, acct, member, `${id}.pdf`, role]);
      await query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [acct, id, member]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [acct, id, text]);
    };
    const ack = "Acknowledgement of Application\nWe have received your application. Your cover has not started.";
    await doc(baby, "insurer_letter", ack);
    assert.equal(await personApplications(acct, baby, NO_PREMIUM_ROLES), 1, "an application alone: cover has not started");
    await doc(sister, "insurer_letter", ack);
    await doc(sister, "personal_schedule", "Policy Schedule\nLife Assured: Mia Reed\nSum Assured: S$50,000");
    assert.equal(await personApplications(acct, sister, NO_PREMIUM_ROLES), 0, "a read schedule beside the application keeps its own line");
    // Policies linked to no one whose premium was read (TE2 round 176 #5).
    const { unlinkedPremiums } = await import("@/lib/policies/unlinked-premiums");
    const { unlinkedPremiumLine } = await import("@/lib/policies/unlinked-premium-line");
    const loose = async (product: string, name: string, amount: number | null) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$5,$3,'Example General',$4,$4,'ready','scan_clean',true,'personal_schedule',50)`, [id, acct, product, `${id}.pdf`, baby]);
      await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name) VALUES($1,$2,$3)", [acct, id, name]);
      if (amount != null) await query("INSERT INTO premium_records(account_id,policy_id,source_document_id,product_name,amount,currency,frequency) VALUES($1,$2,$2,$3,$4,'SGD','single')", [acct, id, product, amount]);
      return id;
    };
    assert.deepEqual(await unlinkedPremiums(acct), []);
    const helper = await loose("Example Helper Care", "Rosa Cruz", 392.4);
    await loose("Example Home Cover", "Lee Reed", null);
    assert.deepEqual(await unlinkedPremiums(acct), ["Example Helper Care"], "only one whose premium was read");
    await query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [acct, helper, sister]);
    assert.deepEqual(await unlinkedPremiums(acct), [], "linked: counted under its person");
    await query("DELETE FROM policy_members WHERE policy_id=$1", [helper]);
    // Its receipt is linked to no one, but the schedule of the same number is linked: the policy is someone's (Critic).
    const schedule = await loose("Example Helper Care Schedule", "Mia Reed", null);
    await query("UPDATE policies SET policy_number=CASE id WHEN $1 THEN 'HC-100 200' ELSE 'hc100200' END WHERE id IN ($1,$2)", [helper, schedule]);
    assert.deepEqual(await unlinkedPremiums(acct), ["Example Helper Care"], "no paper of the policy is linked");
    await query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [acct, schedule, sister]);
    assert.deepEqual(await unlinkedPremiums(acct), [], "another paper of the same policy is linked");
    await query("DELETE FROM policy_members WHERE policy_id=$1", [schedule]);
    const { dismissalsReady } = await import("@/lib/policies/name-dismissals");
    if (await dismissalsReady()) {
      await query("INSERT INTO policy_name_dismissals(account_id,policy_id,name_key,detected_name) VALUES($1,$2,'rosa cruz','Rosa Cruz')", [acct, helper]);
      assert.deepEqual(await unlinkedPremiums(acct), [], "answered Not in my family: not said again");
    }
    assert.equal(unlinkedPremiumLine(["A Plan"]), "The premium for A Plan is not counted here, because the policy is not linked to anyone in the family yet.");
    assert.match(unlinkedPremiumLine(["A", "B", "C", "D", "E"]), /^The premium for A, B, C, D and 1 more is not counted here, because the policies are /);
    console.log("application premium: 3 passed");
  } finally {
    for (const tbl of ["premium_records", "policy_detected_people", "policy_name_dismissals", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${tbl} WHERE account_id=$1`, [acct]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [acct]).catch(() => undefined);
  }
}
void main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
