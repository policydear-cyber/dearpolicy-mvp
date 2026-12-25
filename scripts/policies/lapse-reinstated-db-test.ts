/** Home's lapse line is dropped when a later paper of the same policy prints it reinstated (TE2 round 139 #2: a
 * "Confirmation of Reinstatement" read as a schedule sat beside the lapse notice, and Home still said it lapsed). Runs the
 * real lapseNoticesFor against a real, disposable PostgreSQL for a made-up household. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:lapse-reinstated-db-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("lapse reinstated: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const NOTICE = "Notice of Lapse\nPolicy No.: GY-118204\nYour policy lapsed on 01/09/2026 because the premium was not paid.";

async function main() {
  const { query } = await import("@/lib/db/client");
  const { lapseNoticesFor } = await import("@/lib/policies/lapse-notice");
  const accounts: string[] = [];
  async function household(name: string) {
    const id = randomUUID(); accounts.push(id);
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, "Test household " + name]);
    const memberId = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'spouse') RETURNING id", [id, name])).rows[0].id;
    return { id, memberId };
  }
  async function doc(h: { id: string; memberId: string }, o: { number: string; role: string; text: string; insurer?: string }) {
    const pid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,file_hash)
      VALUES($1,$2,$3,'Harbour CI Cover',$4,$5,'Critical illness',$6,$6,'ready','scan_clean',true,$7,95,'2020-01-01',$8)`, [pid, h.id, h.memberId, o.insurer ?? "Harbour Life", o.number, `${pid}.pdf`, o.role, "sha256:" + pid]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, h.memberId, h.id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [h.id, pid, o.text]);
    return pid;
  }
  try {
    await test("a lapse notice alone still gives its line", async () => {
      const h = await household("Wren");
      await doc(h, { number: "GY-118204", role: "other", text: NOTICE });
      assert.deepEqual((await lapseNoticesFor(h.id, h.memberId)).map((n) => n.printed), ["01/09/2026"]);
    });
    await test("a later reinstatement letter of the same policy, read as a schedule, undoes it", async () => {
      const h = await household("Ines");
      await doc(h, { number: "GY-118204", role: "other", text: NOTICE });
      await doc(h, { number: "gy 118204", role: "personal_schedule", text: "Confirmation of Reinstatement\nYour policy has been reinstated with effect from 15/10/2026." });
      assert.deepEqual(await lapseNoticesFor(h.id, h.memberId), []);
    });
    await test("another policy's reinstatement, another insurer's, an earlier one or an undated one keeps the line", async () => {
      const h = await household("Odile");
      await doc(h, { number: "GY-118204", role: "other", text: NOTICE });
      await doc(h, { number: "GY-555000", role: "insurer_letter", text: "Your policy has been reinstated with effect from 15/10/2026." });
      await doc(h, { number: "GY-118204", role: "insurer_letter", insurer: "Bayleaf Assurance", text: "Your policy has been reinstated with effect from 15/10/2026." });
      await doc(h, { number: "GY-118204", role: "personal_schedule", text: "The policy was reinstated on 15/03/2025." });
      await doc(h, { number: "GY-118204", role: "insurer_letter", text: "Confirmation of Reinstatement\nYour policy has been reinstated." });
      assert.deepEqual((await lapseNoticesFor(h.id, h.memberId)).map((n) => n.printed), ["01/09/2026"]);
    });
    await test("a notice that itself says cover goes on carries that, so Home says so beside the lapse (TE2 on #1387)", async () => {
      const { lapseNoticeLine } = await import("@/lib/policies/lapse-notice-line");
      const h = await household("Maren");
      await doc(h, { number: "GY-118204", role: "other", text: NOTICE + "\nWe have since received your payment and the policy is back in force." });
      const [n] = await lapseNoticesFor(h.id, h.memberId);
      assert.equal(n?.goesOn, "cover", JSON.stringify(n));
      assert.equal(n.sentence, undefined, "it never ends the policy");
      assert.equal(lapseNoticeLine("Harbour CI Cover", n), "Harbour CI Cover lapsed on 01/09/2026, as printed in the insurer's notice. The same notice says cover continues.");
      // CONTROL: an offer is not cover going on.
      const k = await household("Petra");
      await doc(k, { number: "GY-118204", role: "other", text: NOTICE + "\nYou may apply to reinstate it within 2 years." });
      const [m] = await lapseNoticesFor(k.id, k.memberId);
      assert.equal(m?.goesOn, undefined);
      assert.equal(lapseNoticeLine("Harbour CI Cover", m), "Harbour CI Cover lapsed on 01/09/2026, as printed in the insurer's notice. The notice says it may be reinstated.");
    });
    await test("(Critic) a notice that only says a payment was received says that, never 'cover continues'", async () => {
      const { lapseNoticeLine } = await import("@/lib/policies/lapse-notice-line");
      const h = await household("Signe");
      await doc(h, { number: "GY-118204", role: "other", text: NOTICE + "\nWe have since received your premium." });
      const [n] = await lapseNoticesFor(h.id, h.memberId);
      assert.equal(n?.goesOn, "received", JSON.stringify(n));
      assert.equal(n.sentence, undefined, "it still never ends the policy");
      assert.equal(lapseNoticeLine("Harbour CI Cover", n), "Harbour CI Cover lapsed on 01/09/2026, as printed in the insurer's notice. The same notice says a payment was since received.");
    });
  } finally {
    for (const id of accounts) await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`lapse reinstated: ${passed} passed`);
  process.exit(0);
}
void main();
