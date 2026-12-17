/** A renewal Coverage folds into its latest schedule (same policy number, an earlier period) counts the latest schedule's
 * premium, never last period's, whichever was uploaded last (TE2 round 45 #1: last year's motor S$1,090 counted, this
 * year's S$1,180 not). Runs the real summarisePremiums against a real, disposable PostgreSQL for a made-up household.
 * No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:renewal-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("renewal premium: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household renewal premium')", [id]);
    const fm = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ada Example','self') RETURNING id", [id])).rows[0].id;
    const ada = { id: fm, display_name: "Ada Example", preferred_name: null, relationship: "self" };
    const doc = async (from: string, to: string, amount: number) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date)
        VALUES($1,$2,$3,'Example Motor','Example General','MT-90210','Motor',$4,$4,'ready','scan_clean',true,'personal_schedule',95,$5,$6)`, [pid, id, fm, `${pid}.pdf`, from, to]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, fm, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `MOTOR SCHEDULE\nPolicy no. MT-90210\nPeriod ${from} to ${to}\nAnnual premium S$${amount}`]);
      await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name,insurer) VALUES($1,$2,$3,$4,'SGD','annual',$2,1,'MT-90210','Example Motor','Example General')", [id, pid, fm, amount]);
      return pid;
    };
    // This year's schedule first, last year's uploaded after it (the newer record row).
    const current = await doc("2026-03-01", "2027-02-28", 1180);
    const earlier = await doc("2025-03-01", "2026-02-28", 1090);
    const cover = (documentId: string, earlierSchedules?: { documentId: string }[]) => ({ product: "Example Motor", cover: "Example Motor", plan: null, policyNumber: "MT-90210", premium: null, premiumFrequency: null,
      currency: "SGD", premiumCurrency: null, premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null, documentPeriodFrom: null, documentPeriodTo: null,
      documentKind: "personal_proof" as const, source: { documentId, document: "Motor schedule", page: 1, excerpt: "" }, premiumSource: null, ended: null,
      earlierSchedules: earlierSchedules?.map((e) => ({ ...e, document: "Motor schedule", page: 1, from: "2025-03-01", to: "2026-02-28" })) });
    const today = Math.floor(Date.parse("2026-12-17") / 86_400_000);
    const shown = (s: { items: { product_name: string | null; annual: number }[] }) => JSON.stringify(s.items.map((i) => [i.product_name, i.annual]));
    await test("the renewal's latest premium is counted, last period's is not", async () => {
      const s = await summarisePremiums(id, ada, { covers: [cover(current, [{ documentId: earlier }])] as never, today });
      assert.equal(Math.round(s.annual), 1180, shown(s));
      assert.ok(!s.items.some((i) => Math.round(i.annual) === 1090), "S$1,090 is last period's: " + shown(s));
    });
    await test("a document Coverage still shows a cover from keeps its premium", async () => {
      const s = await summarisePremiums(id, ada, { covers: [cover(current, [{ documentId: earlier }]), cover(earlier)] as never, today });
      assert.ok(s.items.length > 0, shown(s));
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`renewal premium: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  if (failures.length) process.exitCode = 1;
  process.exit();
}
void main();
