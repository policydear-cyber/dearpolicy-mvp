/** A group long-term disability certificate printing "Premium: paid in full by the employer." with no benefit table on
 * file (the summary is read without table covers) is employer-paid, never "no premium could be confirmed" with an upload ask
 * (TE2 round 63). Beside premiums of
 * their own, an employer-paid plan is one plain line, not part of the left-out note (TE2 round 73 #4). Runs the real summarisePremiums against a real, disposable PostgreSQL. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:employer-paid-fallback-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("employer-paid fallback: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household employer-paid fallback')", [id]);
    const kai = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Kai Moreno','self') RETURNING id", [id])).rows[0].id, display_name: "Kai Moreno", preferred_name: null, relationship: "self" };
    const cert = async (number: string, page: string) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Group Long Term Disability','Example Group Co',$4,'Disability',$5,$5,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, kai.id, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, kai.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
      return pid;
    };
    await cert("LTD-7731", "GROUP LONG TERM DISABILITY CERTIFICATE\nPolicy no. LTD-7731\nInsured member: Kai Moreno\nMonthly benefit: 75% of monthly salary\nPremium: paid in full by the employer.");
    await test("no table: employer-paid, no upload ask, never \"no premium could be confirmed\"", async () => {
      const s = await summarisePremiums(id, kai);
      assert.deepEqual(s.missing, [], JSON.stringify(s.missing));
      assert.doesNotMatch(s.note ?? "", /no premium could be confirmed/, s.note ?? "");
      assert.equal(s.employerPaidOnly, true, JSON.stringify(s));
      assert.equal(s.uploadCanHelp, false);
    });
    await cert("LTD-8842", "GROUP LONG TERM DISABILITY CERTIFICATE\nPolicy no. LTD-8842\nInsured member: Kai Moreno\nMonthly benefit: 60% of monthly salary");
    await test("no table, without the employer line: still asked to upload", async () => {
      const s = await summarisePremiums(id, kai);
      assert.ok(s.missing.length === 1 && s.employerPaidOnly !== true, JSON.stringify({ missing: s.missing, note: s.note }));
    });
    // TE2 round 66 #1: a school's cover printing "Premium: paid by the school." names the school, with no upload ask.
    const isla = { ...kai, id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Isla Moreno','child') RETURNING id", [id])).rows[0].id, display_name: "Isla Moreno" };
    const sid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
      VALUES($1,$2,$3,'School Personal Accident','Example Mutual','SPA-2210','Personal Accident',$4,$4,'ready','scan_clean',true,'certificate',95)`, [sid, id, isla.id, `${sid}.pdf`]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [sid, isla.id, id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, sid, "SCHOOL PERSONAL ACCIDENT CERTIFICATE\nPolicy no. SPA-2210\nInsured pupil: Isla Moreno\nAccidental death: 10,000\nPremium: paid by the school."]);
    await test("no table: a school-paid premium names the school, no upload ask", async () => {
      const s = await summarisePremiums(id, isla);
      assert.deepEqual(s.missing, [], JSON.stringify(s.missing));
      assert.equal(s.employerPaidOnly, true, JSON.stringify(s));
      assert.match(s.employerPaidLine ?? s.note ?? "", /The school pays the premium for /, JSON.stringify(s));
      assert.doesNotMatch(s.employerPaidLine ?? "", /employer/);
    });
    // TE2 round 73 #4: beside a premium of their own, an employer-paid plan is said in the same plain line, never folded under
    // "Not counted in the total" (nor raised on Home as a premium missing from the total).
    const noor = { ...kai, id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Moreno','spouse') RETURNING id", [id])).rows[0].id, display_name: "Noor Moreno" };
    const own = randomUUID(), grp = randomUUID();
    for (const [pid, product, number, page] of [[own, "Term Life Plus", "TLP-5501", "TERM LIFE PLUS SCHEDULE\nPolicy no. TLP-5501\nLife insured: Noor Moreno\nMonthly premium: S$120.00"],
      [grp, "Group Hospital Plan", "GHP-3300", "GROUP HOSPITAL PLAN CERTIFICATE\nPolicy no. GHP-3300\nInsured member: Noor Moreno\nPremium: paid in full by the employer."]] as const) {
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Example Life',$5,'Life',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, noor.id, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, noor.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
    }
    await query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,notes)
      VALUES($1,$2,$3,'Example Life','Term Life Plus','TLP-5501',120,'SGD','monthly',$2,'Extracted current premium from personalised policy document')`, [id, own, noor.id]);
    await test("beside a premium of their own, the employer-paid plan is one plain line, not in the left-out note", async () => {
      const s = await summarisePremiums(id, noor);
      assert.equal(s.items.length, 1, JSON.stringify(s.items));
      assert.equal(s.paidByOthersLine, "The employer pays the premium for Group Hospital Plan, as its document prints.", JSON.stringify(s));
      assert.doesNotMatch(s.note ?? "", /employer/, s.note ?? "");
      assert.equal(s.employerPaidOnly, undefined);
      assert.equal(s.complete, true, "an employer-paid plan never makes the total \"so far\"");
    });
    await test("a person whose only premium the employer pays keeps the one headline line, as before", async () => {
      const s = await summarisePremiums(id, kai);
      assert.equal(s.paidByOthersLine, undefined);
    });
    // TE2 round 140 #3: an employer-paid plan beside a family plan whose premium is counted in another member's total is
    // its own plain line too, never "Premiums left out" under "Shares a premium counted in Kai's total".
    const ana = { ...kai, id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ana Moreno','child') RETURNING id", [id])).rows[0].id, display_name: "Ana Moreno" };
    const trip = randomUUID(), hosp = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
      VALUES($1,$2,$3,'Family Annual Travel','Example Life','FAT-6610','Travel',$4,$4,'ready','scan_clean',true,'personal_schedule',95)`, [trip, id, kai.id, `${trip}.pdf`]);
    for (const m of [kai.id, ana.id]) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [trip, m, id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, trip, "FAMILY ANNUAL TRAVEL SCHEDULE\nPolicy no. FAT-6610\nInsured: Kai Moreno, Ana Moreno\nAnnual premium: S$389.00"]);
    await query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,notes)
      VALUES($1,$2,$3,'Example Life','Family Annual Travel','FAT-6610',389,'SGD','annual',$2,'Shared/aggregate premium across linked insured people')`, [id, trip, kai.id]);
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
      VALUES($1,$2,$3,'Group Hospital Plan','Example Life','GHP-4400','Hospitalisation',$4,$4,'ready','scan_clean',true,'certificate',95)`, [hosp, id, ana.id, `${hosp}.pdf`]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [hosp, ana.id, id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, hosp, "GROUP HOSPITAL PLAN CERTIFICATE\nPolicy no. GHP-4400\nInsured dependant: Ana Moreno\nPremium: paid in full by the employer."]);
    await test("beside a family plan counted in another member's total, the employer-paid plan is one plain line", async () => {
      const s = await summarisePremiums(id, ana);
      assert.deepEqual((s.countedElsewhere ?? []).map((c) => c.name), ["Family Annual Travel"], JSON.stringify(s.countedElsewhere));
      assert.equal(s.paidByOthersLine, "The employer pays the premium for Group Hospital Plan, as its document prints.", JSON.stringify(s));
      assert.doesNotMatch(s.note ?? "", /employer/, s.note ?? "");
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`employer-paid fallback: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
