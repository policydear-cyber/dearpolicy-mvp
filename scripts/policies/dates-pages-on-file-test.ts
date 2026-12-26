/** Home's Policy dates: a policy printing no end date whose one document stops short of its own printed "Page x of N" says
 * which pages are on file ("Only page 1 of 3 on file"), never "End date not printed" (TE2 round 93 #5).
 * Runs the real loadPolicyDates against a real, disposable PostgreSQL for a made-up household:
 *   - page 1 of 3 on file -> pagesOnFile { have [1], total 3 };
 *   - all pages of 2 on file, or no page count printed -> no pagesOnFile ("End date not printed" as before);
 *   - a policy with two documents -> no pagesOnFile (the other may be whole).
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:dates-pages-on-file-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { pagesOnFileChip } from "@/components/home-policy-dates";

assert.equal(pagesOnFileChip({ have: [1], total: 3 }), "Only page 1 of 3 on file");
assert.equal(pagesOnFileChip({ have: [1, 2], total: 4 }), "Only pages 1 and 2 of 4 on file");
assert.equal(pagesOnFileChip({ have: [1, 2, 4], total: 5 }), "Only pages 1, 2 and 4 of 5 on file");
const component = readFileSync("components/home-policy-dates.tsx", "utf8");
assert.match(component, /const noDate = \(p: PolicyDate\) => p\.state === "no_date" && !p\.lifeTerm && !p\.renewsYearly && !p\.lapsed && !p\.pagesOnFile && !p\.endsWithJob && !p\.renewalPayBy;/);
assert.match(component, /if \(p\.state === "no_date" && p\.pagesOnFile\) return <span className="home-date-chip unresolved" data-testid="home-date-pages-on-file">\{pagesOnFileChip\(p\.pagesOnFile\)\}<\/span>;/);

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("dates pages on file: chip passed; DB part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const { loadPolicyDates } = await import("@/lib/policies/policy-dates-load");
  const accounts: string[] = [];
  async function household(name: string, docs: string[][]) {
    const id = randomUUID(); accounts.push(id);
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, name]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Sam Reed','self') RETURNING id", [id])).rows[0].id;
    for (const [i, pages] of docs.entries()) {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Example Illness Plan','Example Life Co','EL-4410','Critical Illness',$4,$4,'ready','scan_clean',true,$5,$6)`, [pid, id, member, `${pid}.pdf`, i ? "certificate" : "personal_schedule", i ? 90 : 95]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      for (const [n, text] of pages.entries()) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)", [id, pid, n + 1, text]);
    }
    return { id, member };
  }
  try {
    const partial = await household("Test household pages on file, partial", [["Policy schedule\nSum assured S$100,000\nPage 1 of 3"]]);
    const whole = await household("Test household pages on file, whole", [["Policy schedule\nPage 1 of 2", "Benefits\nPage 2 of 2"]]);
    const none = await household("Test household pages on file, no count", [["Policy schedule\nSum assured S$100,000"]]);
    const two = await household("Test household pages on file, two documents", [["Policy schedule\nPage 1 of 3"], ["Certificate\nPage 1 of 1"]]);
    await test("page 1 of 3 on file says so", async () => {
      const { policies } = await loadPolicyDates(partial.id, partial.member);
      assert.equal(policies.length, 1, JSON.stringify(policies));
      assert.equal(policies[0].state, "no_date");
      assert.deepEqual(policies[0].pagesOnFile, { have: [1], total: 3 });
    });
    for (const [h, label] of [[whole, "every page on file"], [none, "no page count printed"], [two, "two documents"]] as const) await test(`${label}: no pages-on-file`, async () => {
      const { policies } = await loadPolicyDates(h.id, h.member);
      assert.ok(policies.length >= 1, JSON.stringify(policies));
      for (const p of policies) assert.equal(p.pagesOnFile, undefined, JSON.stringify(p));
    });
  } finally {
    for (const id of accounts) {
      for (const t of ["policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
      await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  }
  console.log(`dates pages on file: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
