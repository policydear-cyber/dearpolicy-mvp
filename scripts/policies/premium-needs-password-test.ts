/** Payments: a person whose only unread document waits for its password is told to enter it, never "Upload a policy
 * schedule, renewal notice or receipt" (TE2 round 60 #3). A person whose unread document could not be read, or who has
 * nothing on file, is still asked to upload. Real route (GET /api/premiums/summary), made-up Hong Kong household,
 * disposable PostgreSQL, no model call.
 *
 * Refuses to run unless DEARPOLICY_DISPOSABLE_DB=1 and DATABASE_URL points at localhost; deletes only what it creates.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:premium-needs-password-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("premium needs password: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const { GET: summary } = await import("@/app/api/premiums/summary/route");
  const { PDF_PASSWORD_REQUIRED_MESSAGE } = await import("@/lib/documents/processing-errors");
  const { personNotRead } = await import("@/lib/format/home-view");
  const { asksToUpload } = await import("@/lib/policies/left-out-upload");
  await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [ACCOUNT, "Test household HKD"]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  const owner = await person("Chan Tai Man", "self"), mother = await person("Chan Siu Ying", "parent"), son = await person("Chan Ka Ho", "child");
  async function failed(member: string, error: string) {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,original_filename,storage_key,processing_status,processing_stage,processing_error,quarantine_status,document_role)
      VALUES($1,$2,$3,NULL,NULL,'scan.pdf',$4,'failed','failed',$5,'scan_clean','unknown')`, [id, ACCOUNT, member, `test/${id}`, error]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [id, member, ACCOUNT]);
  }
  try {
    await failed(mother, PDF_PASSWORD_REQUIRED_MESSAGE);
    await failed(son, "This file could not be read.");
    const pay = await (await summary(new NextRequest("http://localhost/api/premiums/summary"))).json() as { people: { id: string; display_name: string; notRead: { count: number; locked: number }; premiums: Parameters<typeof asksToUpload>[0] }[] };
    const of = (id: string) => pay.people.find((p) => p.id === id)!;
    const line = (id: string, owns = true) => { const p = of(id); return p.notRead.locked >= p.notRead.count ? personNotRead(p.display_name, p.notRead.count, p.notRead.locked, p.notRead.locked, owns) : null; };
    await test("the mother's only document waits for its password, and that is her step", () => {
      assert.deepEqual(of(mother).notRead, { count: 1, locked: 1, failed: 1 });
      assert.ok(asksToUpload(of(mother).premiums), "nothing of hers is counted");
      assert.equal(`${line(mother)!.title} ${line(mother)!.step}`, "Chan Siu Ying’s document needs its password. Enter it on Documents.");
      assert.equal(line(mother, false)!.step, "The household owner can enter it on Documents.");
    });
    await test("an unreadable document is not a password step: the page says it could not be read", () => {
      assert.deepEqual(of(son).notRead, { count: 1, locked: 0, failed: 1 });
      assert.equal(line(son), null);
    });
    await test("nothing on file: the upload is still asked for", () => {
      assert.deepEqual(of(owner).notRead, { count: 0, locked: 0, failed: 0 });
      assert.equal(line(owner), null);
    });
    // A PDF uploaded for no one ("Not sure") waits for its password: a person with nothing on file is told it may be
    // theirs, as Home says; a person with their own unread document keeps that step (TE2 round 81 #4).
    const { mayBeLockedUnowned } = await import("@/lib/policies/left-out-upload");
    const { lockedUnownedLine } = await import("@/lib/format/home-view");
    await test("before any unowned PDF: the count is 0 and the owner is still asked to upload", () => {
      assert.equal((pay as unknown as { unownedLocked: number }).unownedLocked, 0);
      assert.equal(lockedUnownedLine(of(owner).display_name, 0), null);
    });
    const unowned = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,original_filename,storage_key,processing_status,processing_stage,processing_error,quarantine_status,document_role,reading_cache)
      VALUES($1,$2,$3,NULL,NULL,'locked.pdf',$4,'failed','failed',$5,'scan_clean','unknown',jsonb_build_object('upload_owner_unsure',true))`, [unowned, ACCOUNT, owner, `test/${unowned}`, PDF_PASSWORD_REQUIRED_MESSAGE]);
    const pay2 = await (await summary(new NextRequest("http://localhost/api/premiums/summary"))).json() as typeof pay & { unownedLocked: number };
    const of2 = (id: string) => pay2.people.find((p) => p.id === id)!;
    await test("an unowned PDF waiting for its password: the person with nothing on file is told it may be theirs", () => {
      assert.equal(pay2.unownedLocked, 1);
      assert.ok(mayBeLockedUnowned(of2(owner)));
      const l = lockedUnownedLine(of2(owner).display_name, pay2.unownedLocked)!;
      assert.equal(`${l.text} ${l.step}`, "One PDF on file needs its password. It may be Chan Tai Man’s. Enter it on Documents.");
    });
    await test("a person with an unread document of their own keeps their own step", () => {
      assert.ok(!mayBeLockedUnowned(of2(mother)), "her own document waits for its password");
      assert.ok(!mayBeLockedUnowned(of2(son)), "his own document could not be read");
    });
    const page = (await import("node:fs")).readFileSync("app/records/page.tsx", "utf8");
    await test("the page shows the may-be-theirs line in place of the upload row", () => {
      assert.ok(page.includes("const lockedUnowned=mayBeLockedUnowned(person)?lockedUnownedLine(person.display_name,unownedLocked,step===\"owner\"):null;"));
      assert.ok(page.includes("asksToUpload(p)&&!applicationOnly?(p.reading?<div className=\"empty-row\" data-testid=\"premium-still-reading\">{readingPremiumLine(person.display_name,p.reading)}</div>:lockedUnowned?<div className=\"empty-row\" data-testid=\"premium-locked-unowned\">"));
    });
    await test("the page shows the password step in place of the upload row", () => {
      assert.match(page, /waitsForPassword\?<div className="empty-row" data-testid="premium-needs-password">/);
      assert.match(page, /person\.notRead\.locked>=person\.notRead\.count\?personNotRead\(/);
    });
  } finally {
    await query("DELETE FROM policy_members WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM policies WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM family_members WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`premium needs password: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
