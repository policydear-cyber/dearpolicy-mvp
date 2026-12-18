/** Home's "Whose documents are these?" never asks about a document whose every named person the household answered
 * "Not in my family" for (a domestic helper's policy the employer uploaded): there is nobody in the family to choose, and
 * choosing someone would count its premium in their total (TE2 round 60 #1). A document with a name still unanswered, or
 * with no name read at all, is still asked about. Real route (GET /api/dashboard), made-up Hong Kong household,
 * disposable PostgreSQL, no model call.
 *
 * Refuses to run unless DEARPOLICY_DISPOSABLE_DB=1 and DATABASE_URL points at localhost; deletes only what it creates.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:whose-dismissed-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("whose dismissed: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
const ACCOUNT = randomUUID(), USER = randomUUID();
Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
const localFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) throw new Error("outbound request refused");
  return localFetch(input, init);
}) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [ACCOUNT, "Test household HKD"]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const owner = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Kwan Ho Lam','self') RETURNING id", [ACCOUNT])).rows[0].id;
  async function doc(product: string, names: { name: string; dismissed?: boolean; matched?: string }[]) {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
      VALUES($1,$2,$3,'Harbour Mutual',$4,$5,$6,'ready','ready','scan_clean',true,'personal_schedule')`, [id, ACCOUNT, owner, product, `${product}.pdf`, `test/${id}`]);
    for (const n of names) {
      await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name,matched_family_member_id) VALUES($1,$2,$3,$4)", [ACCOUNT, id, n.name, n.matched ?? null]);
      if (n.dismissed) await query("INSERT INTO policy_name_dismissals(policy_id,account_id,name_key,detected_name) VALUES($1,$2,$3,$4)", [id, ACCOUNT, n.name.toLowerCase().replace(/\s+/g, " ").trim(), n.name]);
    }
    return id;
  }
  try {
    const helper = await doc("Domestic Helper Cover", [{ name: "Ayu  Lestari", dismissed: true }]);
    const helperTwo = await doc("Helper Plus", [{ name: "Ayu Lestari", dismissed: true }, { name: "Rina Sari", dismissed: true }]);
    const halfAnswered = await doc("Family Travel", [{ name: "Ayu Lestari", dismissed: true }, { name: "Mei Lam" }]);
    const noNames = await doc("Hospital Plan", []);
    const matchedName = await doc("Term Life", [{ name: "Kwan Ho Lam", matched: owner }]);
    const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${owner}&poll=1`))).json() as { unclaimed: { id: string }[]; reminders: { title: string; detail: string }[] };
    const asked = new Set(home.unclaimed.map((d) => d.id));
    await test("a document whose only named person is not in the family is not asked about", () => assert.ok(!asked.has(helper)));
    await test("nor one whose every named person is not in the family", () => assert.ok(!asked.has(helperTwo)));
    await test("a document with a name still unanswered is asked about", () => assert.ok(asked.has(halfAnswered)));
    await test("a document with no name read is asked about", () => assert.ok(asked.has(noNames)));
    await test("a document whose named person matches a family member is asked about", () => assert.ok(asked.has(matchedName)));
    await test("the reminder counts only the documents asked about", () => {
      const r = home.reminders.find((x) => /^Say whose/.test(x.title));
      assert.match(r?.detail ?? "", /^3 uploaded documents are not linked/);
    });
    await test("the documents left out are not named as unread uploads either", () =>
      assert.ok(!home.reminders.some((x) => /^(An upload was|Some uploads were) not fully read/.test(x.title)), JSON.stringify(home.reminders)));
  } finally {
    await query("DELETE FROM policy_name_dismissals WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM policy_detected_people WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM policies WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM family_members WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`whose dismissed: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
