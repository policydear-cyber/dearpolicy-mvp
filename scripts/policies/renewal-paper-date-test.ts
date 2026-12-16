/** Home's Policy dates takes a policy's renewal date from a renewal notice or statement of the same policy when no document
 * of the policy's own prints an end date (TE2 round 39 #4: "End date not printed" beside a renewal statement of the same
 * policy number printing "renews on 1 March 2027").
 * Runs the real loadPolicyDates against a real, disposable PostgreSQL for a made-up household:
 *   - the schedule prints no end date; the renewal statement of the same policy number gives its date;
 *   - a renewal statement of another policy number, or from another insurer, never does.
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:renewal-paper-date-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("renewal paper date: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const { loadPolicyDates } = await import("@/lib/policies/policy-dates-load");
  const accounts: string[] = [];
  async function household(name: string, paper: { number: string; insurer: string; role: string }) {
    const id = randomUUID(); accounts.push(id);
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, name]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Sam Reed','self') RETURNING id", [id])).rows[0].id;
    const add = async (role: string, number: string, insurer: string, personal: boolean, authority: number, renews: string | null) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,renewal_or_expiry_date)
        VALUES($1,$2,$3,'Example Hospital Plan',$4,$5,'Health',$6,$6,'ready','scan_clean',$7,$8,$9,$10)`, [pid, id, member, insurer, number, `${pid}.pdf`, personal, role, authority, renews]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      return pid;
    };
    const schedule = await add("personal_schedule", "EH-31570", "Example Health Co", true, 95, null);
    const notice = await add(paper.role, paper.number, paper.insurer, false, 40, "2027-03-01");
    return { id, member, schedule, notice };
  }
  try {
    const same = await household("Test household renewal paper", { number: "EH 31570", insurer: "Example Health Co", role: "renewal_statement" });
    const otherNumber = await household("Test household renewal paper, other number", { number: "EH-99999", insurer: "Example Health Co", role: "renewal_statement" });
    const otherInsurer = await household("Test household renewal paper, other insurer", { number: "EH-31570", insurer: "Another Insurer Ltd", role: "renewal_notice" });
    await test("a renewal statement of the same policy dates it", async () => {
      const { policies } = await loadPolicyDates(same.id, same.member);
      assert.equal(policies.length, 1, JSON.stringify(policies));
      assert.equal(policies[0].state, "until");
      assert.equal(policies[0].endsOn, "2027-03-01");
      assert.deepEqual(policies[0].documentIds, [same.schedule]);
    });
    for (const [h, label] of [[otherNumber, "another policy number"], [otherInsurer, "another insurer"]] as const) await test(`a renewal paper of ${label} never dates it`, async () => {
      const { policies } = await loadPolicyDates(h.id, h.member);
      assert.equal(policies.find((p) => p.documentIds.includes(h.schedule))?.state, "no_date", JSON.stringify(policies));
    });
  } finally {
    for (const id of accounts) {
      for (const t of ["policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
      await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  }
  console.log(`renewal paper date: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
