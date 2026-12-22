/** A group certificate printing "The premium is paid by the employer." is said once to be employer-paid: never "no premium
 * is printed in the documents on file" with an upload ask, for any of the people it covers (TE2 round 44 #3). Runs the real
 * summarisePremiums against a real, disposable PostgreSQL for a made-up household. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:employer-paid-group-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("employer-paid group: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household employer-paid group')", [id]);
    const person = async (name: string, rel: string) => ({ id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id, display_name: name, preferred_name: null, relationship: rel });
    const ana = await person("Ana Reed", "self"), ben = await person("Ben Reed", "spouse");
    const cert = async (number: string, page: string) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Group Hospital and Surgical','Example Group Co',$4,'Health',$5,$5,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, ana.id, number, `${pid}.pdf`]);
      for (const m of [ana.id, ben.id]) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
      return pid;
    };
    const paid = await cert("GH-4410", "GROUP HOSPITAL AND SURGICAL CERTIFICATE\nPolicy no. GH-4410\nInsured: Ana Reed, Ben Reed\nRoom and board: up to S$300 a day\nHospital: up to S$20,000 a year for Ana Reed (employee).\nHospital: up to S$20,000 a year for Ben Reed (spouse).\nOutpatient: limit S$500 a year for each insured member.\nThe premium is paid by the employer.");
    const cover = (documentId: string, number: string) => ({ product: "Group Hospital and Surgical", cover: "Group Hospital and Surgical", plan: null, policyNumber: number, premium: null, premiumFrequency: null,
      currency: "SGD", premiumCurrency: null, premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null, documentPeriodFrom: null, documentPeriodTo: null,
      documentKind: "personal_proof" as const, source: { documentId, document: "Certificate", page: 1, excerpt: "" }, premiumSource: null, ended: null });
    const today = Math.floor(Date.parse("2026-12-17") / 86_400_000);
    for (const p of [ana, ben]) await test(`${p.display_name}: employer-paid, said once, no upload ask, never "no premium could be confirmed"`, async () => {
      const s = await summarisePremiums(id, p, { covers: [cover(paid, "GH-4410")] as never, today });
      assert.deepEqual(s.missing, [], JSON.stringify(s.missing));
      assert.doesNotMatch(s.note ?? "", /no premium could be confirmed/, s.note ?? "");
      assert.equal(s.employerPaidOnly, true, JSON.stringify(s));
      assert.equal(s.uploadCanHelp, false);
    });
    // The same certificate without the employer line is still "no premium could be confirmed", with the upload ask.
    const plain = await cert("GH-5520", "GROUP HOSPITAL AND SURGICAL CERTIFICATE\nPolicy no. GH-5520\nInsured: Ana Reed, Ben Reed\nRoom and board: up to S$300 a day");
    await test("without the employer line: still asked to upload", async () => {
      const s = await summarisePremiums(id, ana, { covers: [cover(paid, "GH-4410"), cover(plain, "GH-5520")] as never, today });
      assert.ok(s.missing.length === 1 && s.employerPaidOnly !== true, JSON.stringify({ missing: s.missing, note: s.note }));
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`employer-paid group: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
