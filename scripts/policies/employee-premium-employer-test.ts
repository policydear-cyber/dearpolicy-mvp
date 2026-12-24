/** TE2 round 116 #2: a group hospital certificate priced each role on its own line, "Employee premium: paid by the employer"
 * and "Spouse premium: S$612.00 a year, deducted from salary". The second payer made the whole document's payer unclear, so
 * the employee's plan sat under "Not counted in the total" with an upload ask. The employee printed on it is employer-paid
 * now; the spouse is never made employer-paid by the employee's line. Pure checks of rolePremiumPayer, then the real
 * summarisePremiums on a disposable PostgreSQL. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:employee-premium-employer-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rolePremiumPayer } from "@/lib/policies/role-premium-payer";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const PAGE = (lines: string) => `GROUP HOSPITAL PLAN 2 - CERTIFICATE OF INSURANCE\nPolicy no. GHP-40210\nEmployee: Jason Lim Wei\nSpouse: Michelle Tan Hui\nHospital: up to S$40,000 a year each, Ward B1\n${lines}`;
const BOTH = "Employee premium: paid by the employer\nSpouse premium: S$612.00 a year, deducted from salary";

async function main() {
  await test("P1 the employee printed on it: employer", () => assert.equal(rolePremiumPayer(PAGE(BOTH), ["Jason Lim Wei"]), "employer"));
  await test("P2 the spouse: never by the employee's line", () => assert.equal(rolePremiumPayer(PAGE(BOTH), ["Michelle Tan Hui"]), null));
  await test("P3 a hedged, shared or priced employee line: nothing", () => {
    for (const line of ["Employee premium: paid by the employer for the first year", "Employee premium: partly paid by the employer", "Employee premium: S$300 a year, paid by the employer",
      "Employee premium: paid by the employer unless you leave", "Employee premium: shared with the employer"])
      assert.equal(rolePremiumPayer(PAGE(line + "\nSpouse premium: S$612.00 a year"), ["Jason Lim Wei"]), null, line);
  });
  await test("P3b a condition on another line about the employer paying: nothing (Critic LOW)", () => {
    for (const note of ["Note: the employer pays the employee premium for the first year only", "Premiums are paid by the employer during probation", "The company covers the employee premium until 31/12/2027", "The employer pays 50% of the employee premium", "The employer pays half the employee premium", "Employer pays the premium up to S$300"])
      assert.equal(rolePremiumPayer(PAGE(BOTH + "\n" + note), ["Jason Lim Wei"]), null, note);
  });
  await test("P4 two employee premium lines: nothing", () => assert.equal(rolePremiumPayer(PAGE(BOTH + "\nEmployee premium (top-up): S$120 a year"), ["Jason Lim Wei"]), null));
  await test("P5 only part of the name, or another employee printed: nothing", () => {
    assert.equal(rolePremiumPayer(PAGE(BOTH), ["Jason Lim"]), null, "first two of three words still match the start, but a different person may share them");
  });
  await test("P6 two employees printed: nothing", () => assert.equal(rolePremiumPayer(PAGE(BOTH).replace("Spouse: Michelle Tan Hui", "Employee: Ravi Kumar"), ["Jason Lim Wei"]), null));
  await test("P8 \"Insured Member\" / \"Insured Employee\" labels and \"<name> (employee)\" rows (TE2 on PR 1296)", () => {
    const cert = (who: string) => `GROUP HOSPITAL CERTIFICATE\nPolicy no. GHP-1\n${who}\nMichelle Tan Hui (spouse): up to S$40,000 a year\n${BOTH}`;
    // An "Insured Member" entry alone can be any family member, so it never matches an "Employee premium" line (Critic);
    // TE2's certificate also prints the "(employee)" row, which does.
    assert.equal(rolePremiumPayer(cert("Insured Member: Jason Lim Wei"), ["Jason Lim Wei"]), null);
    assert.equal(rolePremiumPayer(cert("Insured Member: Jason Lim Wei\nJason Lim Wei (employee): up to S$40,000 a year"), ["Jason Lim Wei"]), "employer");
    assert.equal(rolePremiumPayer(cert("Insured Employee: Jason Lim Wei"), ["Jason Lim Wei"]), "employer");
    assert.equal(rolePremiumPayer(cert("Jason Lim Wei (employee): up to S$40,000 a year"), ["Jason Lim Wei"]), "employer");
    assert.equal(rolePremiumPayer(cert("Jason Lim Wei (employee): up to S$40,000 a year"), ["Michelle Tan Hui"]), null, "the spouse row is no employee");
  });
  await test("P9 a dependant printed as the insured member, or a table row with two people, is never the employee (Critic, PR 1296)", () => {
    const lines = "Employee premium: paid by the employer\nSpouse premium: S$612 a year";
    assert.equal(rolePremiumPayer(`Insured Member: Amy Lim\nRelationship to employee: Spouse\n${lines}`, ["Amy Lim"]), null);
    assert.equal(rolePremiumPayer(`Jason Lim  Employee\tAmy Lim  Member (Dependant)\n${lines}`, ["Amy Lim"]), null);
    assert.equal(rolePremiumPayer(`Insured Member: Amy Lim (Spouse)\n${lines}`, ["Amy Lim"]), null);
  });
  await test("P10 an \"Insured Member\" entry never stands in for the employee of an \"Employee premium\" line (Critic, PR 1296)", () => {
    const lines = "Employee premium: paid by the employer\nSpouse premium: S$612 a year";
    for (const detail of ["DOB 01/01/1990\nRelationship: Wife", "DOB 01/01/1990", "Category: Dependant", "Plan: Spouse cover", "Spouse of Jason Lim"]) {
      assert.equal(rolePremiumPayer(`Insured Member: Amy Lim\n${detail}\n${lines}`, ["Amy Lim"]), null, detail);
    }
    assert.equal(rolePremiumPayer("Insured Member: Jason Lim\nMember premium: paid by the employer", ["Jason Lim"]), "employer");
    assert.equal(rolePremiumPayer("Member: Amy Lim\nDOB 01/01/1990\nCategory: Dependant\nMember premium: paid by the employer", ["Amy Lim"]), null);
  });
  await test("P7 member and staff labels too", () => assert.equal(rolePremiumPayer("Member: Ana Reed\nMember premium: fully borne by your employer.\nChild premium: S$90 a year", ["Ana Reed"]), "employer"));

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    delete process.env.DEARPOLICY_BENEFIT_TABLE;
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client");
    const { summarisePremiums } = await import("@/lib/policies/premium-summary");
    const id = randomUUID();
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household employee premium')", [id]);
      const person = async (name: string, rel: string) => ({ id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id, display_name: name, preferred_name: null, relationship: rel });
      const jason = await person("Jason Lim Wei", "self"), michelle = await person("Michelle Tan Hui", "spouse");
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Group Hospital Plan 2','Example Group Co','GHP-40210','Hospitalisation',$4,$4,'ready','scan_clean',true,'certificate',95)`, [pid, id, jason.id, `${pid}.pdf`]);
      for (const m of [jason, michelle]) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, PAGE(BOTH)]);
      await test("D1 Premiums: the employee's plan is employer-paid, with no upload ask", async () => {
        const s = await summarisePremiums(id, jason);
        assert.deepEqual(s.missing, [], JSON.stringify(s.missing));
        assert.equal(s.employerPaidOnly, true, JSON.stringify({ note: s.note, missing: s.missing }));
      });
      await test("D2 Premiums: the spouse is never employer-paid by it", async () => {
        const s = await summarisePremiums(id, michelle);
        assert.notEqual(s.employerPaidOnly, true, JSON.stringify(s));
      });
    } finally {
      for (const t of ["policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
      await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  } else console.log("employee premium employer: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  if (failures.length) { console.error(failures.join("\n")); console.error(`${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`employee premium employer: ${passed} passed, 0 failed`); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
