/** A cost printed only in points ("Cost: 120 flex points", "Premium (yearly): 300 points") is said as printed, "The cost of X
 * is printed in points, not money.", never "no premium could be confirmed" with an upload ask (TE2 round 85 #3). A cost also
 * paid another way (cash, a top-up, salary) or a money premium beside it is never read as points. The pure cases always run;
 * the summarisePremiums cases run against a real, disposable PostgreSQL for a made-up household. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:points-cost-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { premiumPayer, employerPaidLine, tableLeftOutNote, POINTS_PAYER } from "@/lib/policies/premium-summary";

for (const [text, want] of [
  ["Flexible Benefits - Enrolment Confirmation\nInsured Person: Ethan Wong\nPersonal Accident: S$50,000\nCost: 120 flex points", POINTS_PAYER],
  ["Premium (yearly): 300 points", POINTS_PAYER],
  ["Optional dental\nPrice: 45 benefit credits", POINTS_PAYER],
  ["Cost: 120 flex points\nAny shortfall is paid in cash", null],
  ["Cost: 120 flex points; top-up S$20 by salary deduction", null],
  ["Premium: S$120 a year\nCost: 120 flex points", null],
  ["Points balance: 380\nLoyalty points earned: 120", null],
  ["Sum insured: 120 points", null],
  ["Cost: 120 flex points\nPremium is paid by the employer.", "employer"],
  // TE2 on PR 1216: the round 85 line, its points taken from the flex allowance.
  ["Flexible Benefits - Enrolment Confirmation\nCost: 120 flex points (deducted from your flex allowance)", POINTS_PAYER],
  ["Cost: 120 flex points, deducted from your flex allowance", POINTS_PAYER],
  ["Cost: 120 flex points (from your flex allowance)\nDeath benefit: S$50,000", POINTS_PAYER],
  ["Cost: 120 flex points or S$12.00 cash", null],
  ["Cost: 120 flex points\nAny shortfall is deducted from salary", null],
  // Critic on PR 1216: another cost line beside the points line is money the household may pay.
  ["Cost: 120 points\nDependants: premium payable by the employee", null],
  ["Cost: 120 points\nSpouse cover premium is paid by the spouse", null],
  ["Premium: 80 credits\nPremium for dependants: borne by the member", null],
  ["Cost: 120 points\nExtra units: member pays the premium monthly", null],
  ["Plan A cost: 120 points\nPlan B premium: 300", null],
  ["Cost: 120 points\nTotal premium: 1,200", null],
  ["Cost: 120 points\nCost beyond points: charged to your payslip", null],
  ["Cost: 120 points\nExcess points are charged at 1 point = 1 dollar", null],
  ["Loyalty programme\nPremium: 5000 points to redeem", null],
  ["Points: 120 points earned\nCost: 120 points", null],
  ["Cost: 120 points\nPlan B: S$40 a month", null],
  ["Cost: 120 points\nPlan B: S$40 per year", null],
  ["Premium: 80 benefit credits (deducted from your flex allowance)\nPersonal accident: S$50,000", POINTS_PAYER],
] as const) assert.equal(premiumPayer(text), want, text);
assert.equal(employerPaidLine(["Accident Shield"], POINTS_PAYER), "The cost of Accident Shield is printed in points, not money.");
assert.equal(employerPaidLine(["A", "B"], POINTS_PAYER), "The costs of A and B are printed in points, not money.");
assert.equal(tableLeftOutNote([{ name: "Accident Shield", why: "employer_paid", payer: POINTS_PAYER }, { name: "GTL", why: "employer_paid" }], new Map(), false),
  "The total leaves out Accident Shield: its document prints its cost in points, not money. It also leaves out GTL: its document prints that the employer pays the premium.");
console.log("points cost: pure cases passed");

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("points cost: database cases skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household points cost')", [id]);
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
    const flex = await cert("FB-7710", "FLEXIBLE BENEFITS - ENROLMENT CONFIRMATION\nPolicy no. FB-7710\nInsured: Ana Reed, Ben Reed\nPersonal accident: S$50,000\nCost: 120 flex points");
    const cover = (documentId: string, number: string) => ({ product: "Group Hospital and Surgical", cover: "Group Hospital and Surgical", plan: null, policyNumber: number, premium: null, premiumFrequency: null,
      currency: "SGD", premiumCurrency: null, premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null, documentPeriodFrom: null, documentPeriodTo: null,
      documentKind: "personal_proof" as const, source: { documentId, document: "Certificate", page: 1, excerpt: "" }, premiumSource: null, ended: null });
    const today = Math.floor(Date.parse("2026-12-23") / 86_400_000);
    for (const p of [ana, ben]) await test(`${p.display_name}: points cost said as printed, no upload ask`, async () => {
      const s = await summarisePremiums(id, p, { covers: [cover(flex, "FB-7710")] as never, today });
      assert.deepEqual(s.missing, [], JSON.stringify(s.missing));
      assert.equal(s.employerPaidOnly, true, JSON.stringify(s));
      assert.equal(s.employerPaidLine, "The cost of Group Hospital and Surgical is printed in points, not money.", JSON.stringify(s));
      assert.equal(s.uploadCanHelp, false);
    });
    // TE2 on PR 1216: a document the table holds no cover of is read through employerPaidDocuments, whose page prefilter
    // must find a points page that never says "employer".
    await test("a points document with no table cover: no upload ask either", async () => {
      const s = await summarisePremiums(id, ben, { covers: [] as never, today });
      assert.deepEqual(s.missing, [], JSON.stringify({ missing: s.missing, note: s.note }));
      assert.equal(s.employerPaidOnly, true, JSON.stringify(s));
    });
    const topUp = await cert("FB-8820", "FLEXIBLE BENEFITS - ENROLMENT CONFIRMATION\nPolicy no. FB-8820\nInsured: Ana Reed, Ben Reed\nCost: 120 flex points\nAny cost above your points is paid in cash");
    await test("a cost also paid in cash: still asked to upload", async () => {
      const s = await summarisePremiums(id, ana, { covers: [cover(flex, "FB-7710"), cover(topUp, "FB-8820")] as never, today });
      assert.ok(s.missing.length === 1 && s.employerPaidOnly !== true, JSON.stringify({ missing: s.missing, note: s.note }));
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`points cost: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
