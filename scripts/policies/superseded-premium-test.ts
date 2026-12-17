/** A premium read from a document that a newer version replaced is never counted (TE2 round 45 #1/#2: last year's motor
 * schedule, uploaded after this year's, was superseded at upload, yet its S$1,090 record won the policy-number match over
 * this year's S$1,180 on Premiums, and chat's total had no motor at all). Runs the real summarisePremiums against a real,
 * disposable PostgreSQL for a made-up household:
 *   - this year's premium is counted, last year's is not, whichever record was written last;
 *   - a policy whose only premium is on the superseded document is not counted from it, and is named as having no premium;
 *   - a premium on a document that is not superseded is unchanged.
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:superseded-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("superseded premium: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, "Test household superseded premium"]);
    const member = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, "Noor Ade"])).rows[0].id, display_name: "Noor Ade", preferred_name: null, relationship: "self" };
    async function policy(product: string, number: string, page: string, amount: number | null, superseded = false) {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,superseded_at)
        VALUES($1,$2,$3,$4,'Example General Co',$5,'Motor',$6,$6,'ready','scan_clean',true,'personal_schedule',95,$7)`, [pid, id, member.id, product, number, `${pid}.pdf`, superseded ? new Date().toISOString() : null]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
      if (amount != null) await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,$4,'SGD','annual',$2,1,$5,$6)", [id, pid, member.id, amount, number, product]);
      return pid;
    }
    // This year's schedule first, then last year's (superseded at upload): its record is the newer row.
    await policy("Example Motor", "MX-100", "Example Motor\nPolicy no. MX-100\nPeriod of insurance 1 Jan 2026 to 31 Dec 2026\nAnnual premium: S$1,180.00", 1180);
    await policy("Example Motor", "MX-100", "Example Motor\nPolicy no. MX-100\nPeriod of insurance 1 Jan 2025 to 31 Dec 2025\nAnnual premium: S$1,090.00", 1090, true);
    await policy("Example Home", "HX-200", "Example Home\nPolicy no. HX-200\nAnnual premium: S$260.00", 260);
    // A policy whose only premium was read from its superseded version: never counted from it.
    await policy("Example Travel Annual", "TX-300", "Example Travel Annual\nPolicy no. TX-300\nPeriod of insurance 1 Mar 2026 to 28 Feb 2027", null);
    await policy("Example Travel Annual", "TX-300", "Example Travel Annual\nPolicy no. TX-300\nPeriod of insurance 1 Mar 2025 to 28 Feb 2026\nAnnual premium: S$95.00", 95, true);

    for (const memo of [undefined, {}]) await test(`this year's premium is counted, never the replaced schedule's (${memo ? "household memo" : "one person"})`, async () => {
      const s = await summarisePremiums(id, member, undefined, memo);
      const items = s.items.map((i) => [i.product_name, i.annual]);
      assert.equal(Math.round(s.annual), 1180 + 260, JSON.stringify(items));
      assert.ok(items.some(([p, a]) => p === "Example Motor" && a === 1180), JSON.stringify(items));
      assert.ok(!items.some(([, a]) => a === 1090 || a === 95), "no superseded figure: " + JSON.stringify(items));
      assert.ok(s.missing.includes("Example Travel Annual"), "the policy with no current premium is named: " + JSON.stringify(s.missing));
    });
  } finally {
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  if (failures.length) { console.error(`superseded premium: ${passed} passed, ${failures.length} failed`); for (const f of failures) console.error("  FAIL " + f); process.exit(1); }
  console.log(`superseded premium: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
