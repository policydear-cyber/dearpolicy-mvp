/** An employer's scheme is "Cover through work" on Documents, never "Personal policy" (TE2 round 156 #3). Pure cases, and the
 * same cases through the SQL when a disposable database is given:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:employer-plan-test
 * Invented people, products and insurers. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { employerPlanPrinted } from "@/lib/policies/employer-plan";
import { authorityLabel, documentFilter } from "@/lib/policies/document-filter";

const CASES: [string, boolean][] = [
  ["CERTIFICATE OF INSURANCE\nEmployee: Omar Haddad\nInsured dependants: Lina Haddad", true],
  ["Certificate\n  Insured employee : Omar Haddad\nPremium: S$18.40 per month, deducted from your salary.", true],
  ["Name of employee: Omar Haddad\nDeath: S$288,000", true],
  ["Insured person: Lina Haddad\nPremiums are paid by the employer.", true],
  ["Sum assured: 36 times salary. The premium is fully paid by your employer.", true],
  ["Insured: Lina Haddad\nPremium: paid by the employer", true],
  // A line break inside the sentence.
  ["Insured: Lina Haddad\nPremiums are paid\nby the employer.", true],
  // Personal policies.
  ["POLICY SCHEDULE\nLife assured: Lina Haddad\nPremium: S$40.00 per month", false],
  ["POLICY SCHEDULE\nLife assured: Lina Haddad\nIf premiums are paid by the employer, tax relief is not given.", false],
  ["POLICY SCHEDULE\nLife assured: Lina Haddad\nOccupation: Employee", false],
  ["POLICY SCHEDULE\nLife assured: Lina Haddad\nPremiums are paid by the policyholder.", false],
  ["Employee ID: 7731\nInsured: Lina Haddad", false],
  ["Employee:\n\nEmployer:", false],
  // Critic: a definition, a tick box, a wrapped condition, or an employer who pays only some of the time.
  ["Definitions\nEmployee: any person under a contract of service", false],
  ["Employee: No\nInsured: Lina Haddad", false], ["Employee: N/A", false], ["Employee: Not applicable", false], ["Employee: Yes", false],
  ["Tax relief is not given if the\npremiums are paid by the employer.", false],
  ["Premiums are paid by the employer or by you.", false], ["Premiums are paid by the employer until 31 Mar 2026, then by you.", false],
  ["Premium: paid by the employer (tick if this applies)", false],
  ["Employee: Haddad, Omar", true], ["Employee: An Nguyen", true],
  // TE2 on 1460: words, not a name, also in capitals; and more ways a scheme names its employee.
  ["Employee: Full-time staff only", false], ["Employee: Full-Time Staff Only", false], ["Employee: Refers to staff", false], ["Employee: Please tick", false], ["Employee: Discount applies", false],
  ["Employee: NOT APPLICABLE", false], ["EMPLOYEE: OMAR HADDAD", true], ["Employee: Omar bin Haddad", true], ["Employee: Nadia Haddad D/O Omar", true], ["Employee: Nadia d/o Omar Haddad", true],
  ["Employee: Omar Haddad   Plan: A", true], ["Employee: Omar Haddad (Plan A)", true], ["Employee: Siân O'Brien-Lée", true], ["Employee: Anyi Notting", true],
  ["Employee (Member): Omar Haddad", true], ["Insured member (employee): Omar Haddad", true], ["Employee's name: Omar Haddad", true],
  ["Your employer pays the premium for this cover.", true], ["Your employer pays the premium for your spouse only.", false], ["Ask whether your employer pays the premium.", false],
  // Critic: a name in any of its printed forms, with an ID, a date of birth or a plan after it; never a heading in capitals.
  ["Employee: Ravi A/L Kumar", true], ["Employee: Maria da Silva", true], ["Employee: See Kok Wah", true], ["Employee: A. Rahman bin Ali", true],
  ["Employee: Omar Haddad S1234567A", true], ["Employee: Omar Haddad NRIC: S1234567A", true], ["Employee: Omar Haddad Date of birth: 1 Jan 1980", true], ["Employee: Omar Haddad - Manager", true], ["Employee: Omar Haddad | Plan: A", true],
  ["Employee: Group Term Life", false], ["Employee: Sum Insured", false], ["Employee: Contact HR", false], ["Employee: To Be Confirmed", false], ["Employee: See Schedule", false], ["Employee: Basic Salary", false],
  // A school's or a union's group cover is not through work.
  ["Group policy: GP-20\nInsured student: Lina Haddad\nPremium: paid by the school", false],
  // Someone the household or a business employs.
  ["DOMESTIC HELPER INSURANCE\nEmployer: Omar Haddad\nEmployee: Sari Dewi", false],
  ["Maid insurance schedule\nName of employee: Sari Dewi", false],
  ["WORKMEN'S COMPENSATION\nEmployee: Omar Haddad", false],
];
const failures: string[] = []; let passed = 0;
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
for (const [text, want] of CASES) test(`pure: ${text.replace(/\n/g, " / ").slice(0, 60)}`, () => assert.equal(employerPlanPrinted([{ text }]), want));
test("a helper's policy is not one when another page says so", () => assert.equal(employerPlanPrinted([{ text: "Employee: Sari Dewi" }, { text: "Benefits for your helper" }]), false));

test("Documents: the badge", () => {
  const card = { personal_coverage_confirmed: true, document_role: "certificate", processing_status: "ready", document_authority_label: "Personal proof", linked_people: [{ source: "upload" }] };
  assert.equal(authorityLabel({ ...card, employer_plan: true }), "Cover through work");
  assert.equal(authorityLabel({ ...card, employer_plan: true }, true), "Cover through work", "a member reads the same");
  assert.equal(authorityLabel(card), "Personal policy", "control");
  assert.equal(authorityLabel({ ...card, group_policy_number: "GP-20" }), "Group cover", "a school's or a union's scheme");
  assert.equal(authorityLabel({ ...card, group_policy_number: "GP-20", employer_plan: true }), "Cover through work");
  assert.equal(authorityLabel({ ...card, group_policy_number: " " }), "Personal policy");
  assert.equal(authorityLabel({ ...card, personal_coverage_confirmed: false, document_role: "policy_wording", employer_plan: true }), "Product info", "a booklet stays product info");
  assert.equal(documentFilter(card), "personal");
  assert.equal(authorityLabel({ ...card, document_role: "premium_receipt", document_authority_label: "Current account record", employer_plan: true }), "A statement or receipt from your insurer");
});
test("the card and its Details say the same", () => {
  assert.match(readFileSync("app/api/policies/[id]/route.ts", "utf8"), /=== "Personal proof" \? ownCoverKind\(/);
  assert.match(readFileSync("app/api/policies/route.ts", "utf8"), /\$\{EMPLOYER_PLAN_SQL\("p"\)\} AS employer_plan/);
});

async function db() {
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1") { console.log("(database part skipped: DEARPOLICY_DISPOSABLE_DB is not 1)"); return; }
  const { query } = await import("@/lib/db/client");
  const { EMPLOYER_PLAN_SQL } = await import("@/lib/policies/employer-plan");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household cover through work')", [id]);
    const who = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Omar Haddad','self') RETURNING id", [id])).rows[0].id;
    const want = new Map<string, boolean>();
    const doc = async (pages: string[], expected: boolean) => {
      const pid = randomUUID(); want.set(pid, expected);
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Fennel Group Care','Fennel Assurance','FG-1',$4,$4,'ready','scan_clean',true,'certificate',90)`, [pid, id, who, `${pid}.pdf`]);
      for (const [i, text] of pages.entries()) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)", [id, pid, i + 1, text]);
    };
    for (const [text, expected] of CASES) await doc([text], expected);
    await doc(["Employee: Sari Dewi", "Benefits for your helper"], false);
    const rows = (await query<{ id: string; a: boolean; t: string }>(`SELECT p.id::text AS id, ${EMPLOYER_PLAN_SQL("p")} AS a, (SELECT text FROM policy_pages x WHERE x.policy_id=p.id AND x.page_number=1) AS t FROM policies p WHERE p.account_id=$1`, [id])).rows;
    test("every case was read from the database", () => assert.equal(rows.length, CASES.length + 1));
    for (const r of rows) test(`sql: ${r.t.replace(/\n/g, " / ").slice(0, 60)}`, () => assert.equal(r.a, want.get(r.id)));
  } finally {
    for (const t of ["policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
}
void db().then(() => {
  console.log(`cover through work: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
});
