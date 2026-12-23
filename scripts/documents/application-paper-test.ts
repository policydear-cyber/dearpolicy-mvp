/** TE2 round 91 #2/#3: a baby's "Acknowledgement of Application", printing "cover has NOT started", was counted under
 * "Personal policies", labelled "Linked to your cover" and "Policy KH-APP-…", and her Home invited "What does her cover pay
 * for?". An application whose cover has not started is never cover: Documents counts it only under All and says "Cover not
 * started"; Home says cover shows once the insurer issues a schedule, with no cover questions. Pure cases always run; the
 * SQL cases (the same pattern in PostgreSQL) run against a real, disposable PostgreSQL. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s documents:application-paper-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { applicationPrinted } from "@/lib/documents/application-paper";
import { authorityLabel, documentFilter } from "@/lib/policies/document-filter";
import { applicationLine } from "@/lib/home/documents-on-file";

const ACK = "ACKNOWLEDGEMENT OF APPLICATION\nKestrel Health\nApplication no: KH-APP-0091245\nLife to be insured: Aisyah binte Ahmad Faizal\nPlease note that cover has NOT started. We will send your policy schedule once your application is accepted.";
const CASES: [string, boolean][] = [
  [ACK, true],
  ["Receipt of your proposal\nProposer: Lim Wei\nYour coverage is not yet in force.", true],
  ["Dear Mr Tan, Application received. Your plan is not yet in force while we review your health declaration.", true],
  ["Thank you for your application. We acknowledge receipt of your application. Your policy is now in force.", false],
  ["Confirmation of application\nYour cover has now started.", false],
  ["POLICY SCHEDULE\nApplication No: A123\nInsured: X\nCover will not start until the first premium is paid.", false],
  ["CERTIFICATE OF INSURANCE\nInsured: Mei\nPolicy No: C-77\nSum insured S$100,000", false],
  // Critic on PR 1234: a schedule or certificate with no role that prints its later start, or a condition, is a policy; a
  // letter about another application (a claim, a change, a fee) is no application paper; a terms sentence says nothing.
  ["Policy Schedule\nInsured: Mei\nCover has not yet started; it begins on 1 January 2027.", false],
  ["Certificate\nInsured: Mei\nYour plan is not yet in force until the first premium is received.", false],
  ["Welcome pack\nYour cover has not started yet.\nCommencement date: 01/01/2027", false],
  ["Claim Acknowledgement\nYour claim application received on 3 March.", false],
  ["Confirmation of your application for a change of address", false],
  ["Confirmation of application for endorsement: nominee change", false],
  ["Receipt of application fee S$20", false],
  ["If your cover has not started, we will refund the premium.", false],
  ["Your cover has not started renewal processing.", false],
  // Critic on PR 1234, second pass: under an application heading, a printed start is proposed or conditional: still an
  // application, never a policy.
  ...[" Your cover has not started. Once accepted, cover begins on 1 January 2027. We will send your policy schedule.", " If accepted, it will start on 01/01/2027 subject to payment.",
    " Proposed commencement date: 01/01/2027.", " Requested effective date: 01/01/2027. Cover is not in force until the policy is issued.",
    " Your cover has not started. Premiums start on 1 January 2027 after approval.", " Travel dates: trip starts on 14 March 2027. Your cover has not started.",
    " Cover will not start until we accept; if cover starts on 1 January 2027 you will be notified."].map((t): [string, boolean] => ["Acknowledgement of Application\nApplicant: Mei Tan." + t, true]),
];
const failures: string[] = []; let passed = 0;
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
for (const [text, want] of CASES) test(`pure: ${text.slice(0, 50)}`, () => assert.equal(applicationPrinted([{ text }]), want));
test("Documents: counted only under All, never as a personal policy, and never \"Linked to your cover\"", () => {
  const p = { personal_coverage_confirmed: false, document_role: null, processing_status: "ready", document_authority_label: null, linked_people: [{ source: "upload" }] };
  assert.equal(documentFilter({ ...p, application_paper: true }), null);
  assert.equal(documentFilter(p), "personal", "control");
  assert.equal(authorityLabel({ ...p, application_paper: true }), "Cover not started");
  assert.equal(authorityLabel(p), "Linked to your cover", "control");
});
test("Home: one plain line, no cover question", () => {
  assert.equal(applicationLine("Aisyah", 1, false), "Aisyah\u2019s document is an application, and cover has not started. Cover shows here once the insurer issues a policy schedule or certificate.");
  const page = readFileSync("app/page.tsx", "utf8");
  assert.match(page, /active\?\.cover_count===0&&\(active\?\.application_count\?\?0\)>0\?<>\{applicationLine\(/);
  assert.match(page, /noDocuments=\{personEmpty\|\|\(!covered\.length&&active\?\.cover_count===0\)\}/);
  const docs = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(docs, /policy\.application_paper \? "Application" : "Policy"/);
  assert.match(readFileSync("app/api/policies/route.ts", "utf8"), /\$\{APPLICATION_PAPER_SQL\("p"\)\} AS application_paper,/);
});

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) { console.log("application paper: database cases skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)"); return; }
  const { query } = await import("@/lib/db/client");
  const { APPLICATION_PAPER_SQL } = await import("@/lib/documents/application-paper");
  const { FAMILY_WITH_COUNTS_SQL } = await import("@/lib/family/opening-person");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household application paper')", [id]);
    const person = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'child') RETURNING id", [id, name])).rows[0].id;
    const doc = async (who: string, role: string | null, text: string) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'KestrelCare A','Kestrel Health','KH-1',$4,$4,'ready','scan_clean',false,$5,50)`, [pid, id, who, `${pid}.pdf`, role]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, who, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
      return pid;
    };
    const flags = new Map<string, boolean>();
    for (const [i, [text, want]] of CASES.entries()) { const who = await person(`Case ${i}`); flags.set(await doc(who, null, text), want); }
    const rows = (await query<{ id: string; a: boolean }>(`SELECT p.id::text AS id, ${APPLICATION_PAPER_SQL("p")} AS a FROM policies p WHERE p.account_id=$1`, [id])).rows;
    for (const r of rows) test(`sql agrees with pure for ${r.id.slice(0, 8)}`, () => assert.equal(r.a, flags.get(r.id)));
    // A schedule whose cover starts later is a policy whatever it prints.
    const later = await person("Later Start");
    await doc(later, "personal_schedule", "POLICY SCHEDULE\nPolicy No: KH-2\nInsured: Later Start\nYour cover has not yet started; it begins on 1 January 2027.");
    const baby = await person("Aisyah");
    await doc(baby, null, ACK);
    const fam = (await query<{ id: string; cover_count: number; application_count: number; policy_count: number }>(FAMILY_WITH_COUNTS_SQL(), [id])).rows;
    test("Home counts: the application is no cover; a later-starting schedule still is", () => {
      const b = fam.find((f) => f.id === baby)!, l = fam.find((f) => f.id === later)!;
      assert.deepEqual([b.policy_count, b.cover_count, b.application_count], [1, 0, 1]);
      assert.deepEqual([l.policy_count, l.cover_count, l.application_count], [1, 1, 0]);
    });
  } finally {
    for (const t of ["policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
}
void db().then(() => {
  console.log(`application paper: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
});
