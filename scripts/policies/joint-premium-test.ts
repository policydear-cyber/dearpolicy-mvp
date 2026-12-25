/** A joint policy's one premium, filed under one of its holders, is said to be counted in that holder's total for the other
 * holder: never "no premium could be read from its documents" with an upload ask (TE2 round 45 #3: a joint home policy,
 * S$260 counted under one spouse, the other told to upload a schedule). Runs the real summarisePremiums against a real,
 * disposable PostgreSQL for a made-up household. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:joint-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("joint premium: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household joint premium')", [id]);
    const person = async (name: string, rel: string) => ({ id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id, display_name: name, preferred_name: null, relationship: rel });
    const ana = await person("Ana Reed", "self"), ben = await person("Ben Reed", "spouse");
    // Uploaded with "Not sure": matched to both holders by name, not yet confirmed (so in neither holder's inventory).
    const pid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
      VALUES($1,$2,$3,'Example Home Contents','Example General','HC-55120','Home',$4,$4,'ready','scan_clean',false,'personal_schedule',95)`, [pid, id, ana.id, `${pid}.pdf`]);
    for (const m of [ana.id, ben.id]) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, "HOME CONTENTS SCHEDULE\nPolicy no. HC-55120\nPolicyholders: Ana Reed and Ben Reed\nContents sum insured S$80,000\nAnnual premium S$260"]);
    await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name,insurer) VALUES($1,$2,$3,260,'SGD','annual',$2,1,'HC-55120','Example Home Contents','Example General')", [id, pid, ana.id]);
    const cover = { product: "Example Home Contents", cover: "Contents", plan: null, policyNumber: "HC-55120", premium: null, premiumFrequency: null,
      currency: "SGD", premiumCurrency: null, premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null, documentPeriodFrom: null, documentPeriodTo: null,
      documentKind: "personal_proof" as const, source: { documentId: pid, document: "Home schedule", page: 1, excerpt: "" }, premiumSource: null, ended: null };
    const today = Math.floor(Date.parse("2026-12-17") / 86_400_000);
    await test("the holder it is filed under counts it once", async () => {
      const s = await summarisePremiums(id, ana, { covers: [cover] as never, today });
      assert.equal(Math.round(s.annual), 260, JSON.stringify(s.items.map((i) => [i.product_name, i.annual])));
    });
    await test("the other holder is told where it is counted, with no upload ask", async () => {
      const s = await summarisePremiums(id, ben, { covers: [cover] as never, today });
      assert.doesNotMatch(s.note ?? "", /no premium could be read/, s.note ?? "");
      assert.ok((s.countedElsewhere ?? []).some((c) => c.owner === "Ana Reed"), JSON.stringify(s.countedElsewhere));
      assert.equal(s.uploadCanHelp, false);
      assert.equal(Math.round(s.annual), 0, "never counted twice");
    });
    // TE2 round 148 #2: its renewal notice, linked to both, is the next premium of the policy counted under Ana. For Ben
    // it was "left out of the total", which never held it; now it replaces the one counted in Ana's total.
    const renewal = async (number: string) => {
      const rid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
        VALUES($1,$2,$3,'Example Home Contents','Example General',$5,'Home',$4,$4,'ready','scan_clean',true,'renewal_statement',95,'2099-03-01')`, [rid, id, ana.id, `${rid}.pdf`, number]);
      for (const m of [ana.id, ben.id]) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [rid, m, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, rid, `RENEWAL NOTICE\nPolicy no. ${number}\nPremium from 1 March 2099: S$284.00 a year`]);
      await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name,insurer) VALUES($1,$2,$3,284,'SGD','annual',$2,1,$4,'Example Home Contents','Example General')", [id, rid, ben.id, number]);
      return rid;
    };
    const same = await renewal("HC 55120");
    await test("its renewal replaces the one counted in the holder's total; it is not 'left out' of this total (round 148 #2)", async () => {
      const s = await summarisePremiums(id, ben, { covers: [cover] as never, today });
      const note = s.note ?? "";
      assert.match(note, /The premium for Example Home Contents is S\$284\.00 a year from 1 March 2099: it replaces the one counted in Ana Reed\u2019s total\./, note);
      assert.doesNotMatch(note, /leaves out Example Home Contents/, note);
      assert.equal(Math.round(s.annual), 0);
    });
    await query("DELETE FROM policies WHERE id=$1", [same]);
    await renewal("HC-99999");
    await test("CONTROL (Critic) a renewal of another policy of that product (another number) only starts after today", async () => {
      const s = await summarisePremiums(id, ben, { covers: [cover] as never, today });
      const note = s.note ?? "";
      assert.doesNotMatch(note, /replaces the one counted in/, note);
      assert.match(note, /leaves out Example Home Contents at S\$284\.00 a year from 1 March 2099: that premium starts after today\./, note);
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`joint premium: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  if (failures.length) process.exitCode = 1;
  process.exit();
}
void main();
