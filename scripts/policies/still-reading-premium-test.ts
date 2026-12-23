/** Premiums for a policy whose every document is still being read (the benefit table's "waiting"): it is held back from
 * "missing" and counted as reading, never "no premium could be confirmed" with an upload ask (TE2 on #1288); beside a
 * counted premium the total is not complete and the note names it (Critic on #1288). Runs the real summarisePremiums
 * against a disposable PostgreSQL.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:still-reading-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("still reading premium: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const { singaporeDay } = await import("@/lib/benefit-table/dates");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household still reading premium')", [id]);
    const ana = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ana Moreno','self') RETURNING id", [id])).rows[0].id, display_name: "Ana Moreno", preferred_name: null, relationship: "self" };
    const doc = async (number: string, product: string, page: string) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Example Mutual',$5,'Health',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, ana.id, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, ana.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
      return pid;
    };
    const table = (waiting: string[]) => ({ covers: [], today: singaporeDay(new Date()), waiting: new Set(waiting) });
    const term = await doc("TL-88120", "Harbour Term Plan", "POLICY SCHEDULE\nPolicy no. TL-88120\nInsured: Ana Moreno\nDeath cover");
    await test("its only document is still being read: held back, counted as reading, no 'could not be confirmed'", async () => {
      const s = await summarisePremiums(id, ana, table([term]));
      assert.equal(s.missing.length, 0, JSON.stringify(s.missing));
      assert.equal(s.reading, 1);
      assert.doesNotMatch(s.note ?? "", /no premium could be confirmed/);
      assert.equal(s.complete, false, "never a whole total while a policy is being read");
      assert.equal(asksToUpload({ ...s, uploadCanHelp: Boolean(s.uploadCanHelp as unknown) }), true, "the page's reading row stands in for the upload row");
    });
    await test("the same policy once read: missing again, no reading count", async () => {
      const s = await summarisePremiums(id, ana, table([]));
      assert.equal(s.missing.length, 1, JSON.stringify(s.missing));
      assert.equal(s.reading, undefined);
      assert.match(s.note ?? "", /no premium could be confirmed/);
    });
    const health = await doc("HL-5521", "Harbour Health Plan", "POLICY SCHEDULE\nPolicy no. HL-5521\nInsured: Ana Moreno\nPremium: S$85.00 monthly");
    await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,85,'SGD','monthly',$2,1,'HL-5521','Harbour Health Plan')", [id, health, ana.id]);
    await test("beside a counted premium: the total is not complete and the note names the policy being read", async () => {
      const s = await summarisePremiums(id, ana, table([term]));
      assert.equal(s.items.length, 1, JSON.stringify(s.items));
      assert.equal(s.reading, 1);
      assert.equal(s.missing.length, 0);
      assert.equal(s.complete, false);
      assert.match(s.note ?? "", /The total leaves out Harbour Term Plan: it is still being read\./);
    });
    await test("a policy with a document read and one still being read is not held back", async () => {
      const renewal = await doc("TL-88120", "Harbour Term Plan", "RENEWAL NOTICE\nPolicy no. TL-88120\nInsured: Ana Moreno");
      const s = await summarisePremiums(id, ana, table([renewal]));
      assert.equal(s.reading, undefined);
      assert.equal(s.missing.length, 1, JSON.stringify(s.missing));
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`still reading premium: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
