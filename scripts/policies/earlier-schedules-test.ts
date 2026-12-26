/** Last year's schedule after a renewal can be found and opened (TE2 round 103 #3): a schedule that a later-ending schedule
 * of the same policy number replaced is listed apart on Documents, read-only, with its period, and its file opens. Never a
 * current schedule, a copy set aside for the same period (listed once), another policy's schedule, a deleted one, or another
 * household's. Runs the real SQL on a real, disposable PostgreSQL for made-up households; plus source pins for the routes
 * and the page. No model call, no network, no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:earlier-schedules-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

let passed = 0;
const ok = (fn: () => void) => { fn(); passed++; };

// Source pins: the list, the file route and the page all use the one rule.
const route = readFileSync("app/api/policies/route.ts", "utf8");
ok(() => assert.match(route, /FROM policies p WHERE p\.account_id=\$1 AND \$\{activePredicate\("p"\)\} AND \$\{which\} \$\{memberClause\}/));
ok(() => assert.match(route, /return \{ earlier: await listed\(earlierScheduleSql\("p"\)\), coming: await listed\(comingScheduleSql\("p"\)\) \};/));
ok(() => assert.match(route, /FROM policies p WHERE p\.account_id=\$1 AND p\.superseded_at IS NULL AND p\.lifecycle_state='active'/, "the main list still leaves superseded documents out"));
const file = readFileSync("app/api/policies/[id]/file/route.ts", "utf8");
ok(() => assert.match(file, /AND \(superseded_at IS NULL OR \$\{earlierScheduleSql\("policies"\)\} OR \$\{comingScheduleSql\("policies"\)\}\)/));
const page = readFileSync("app/policies/page.tsx", "utf8");
ok(() => assert.match(page, /\{loaded && earlier\.length > 0 && <EarlierSchedules items=\{earlier\} remove=\{canManage \? \{ confirmId: confirmDeleteId, deletingId, ask: setConfirmDeleteId, go: deleteConfirmed \} : null\}\/>\}/));
// The owner can delete one uploaded by mistake, on a second press only (TE2 round 182).
ok(() => assert.match(page, /onClick=\{\(\) => remove\.confirmId === e\.id \? void remove\.go\(e, `Deleted \$\{named\(e\)\}\.`\) : remove\.ask\(e\.id\)\}/));

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log(`earlier schedules: ${passed} source pins passed; database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)`);
  process.exit(0);
}
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

async function main() {
  const { query } = await import("@/lib/db/client");
  const { earlierScheduleSql, oneEachPeriod } = await import("@/lib/policies/earlier-schedules");
  const members = new Map<string, string>();
  async function household() {
    const id = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household')", [id]);
    members.set(id, (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Mei','self') RETURNING id", [id])).rows[0].id);
    return id;
  }
  async function doc(account: string, o: { number: string; role?: string; from: string; to: string; superseded?: boolean; state?: string; status?: string }) {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,document_role,effective_date,renewal_or_expiry_date,file_hash,superseded_at,lifecycle_state)
      VALUES($1,$2,$12,'Harbour Shield','Example Mutual',$3,$4,$4,$5,'scan_clean',$6,$7,$8,$9,$10,$11)`,
      [id, account, o.number, `${id}.pdf`, o.status ?? "ready", o.role ?? "personal_schedule", o.from, o.to, "sha256:" + id, o.superseded ? new Date() : null, o.state ?? "active", members.get(account)]);
    return id;
  }
  const listed = async (account: string) => oneEachPeriod((await query<{ id: string; policy_number: string | null; effective_date: string | null; renewal_or_expiry_date: string | null }>(
    `SELECT p.id::text,p.policy_number,p.effective_date::text AS effective_date,p.renewal_or_expiry_date::text AS renewal_or_expiry_date FROM policies p WHERE p.account_id=$1 AND ${earlierScheduleSql("p")}`, [account])).rows).map((r) => r.id);
  const opens = async (account: string, id: string) => (await query(`SELECT 1 FROM policies WHERE id=$1 AND account_id=$2 AND lifecycle_state='active' AND (superseded_at IS NULL OR ${earlierScheduleSql("policies")})`, [id, account])).rows.length === 1;

  const h = await household();
  const now = await doc(h, { number: "HS-4410021", from: "2026-03-01", to: "2027-02-28" });
  const last = await doc(h, { number: "HS 4410021", from: "2025-03-01", to: "2026-02-28", superseded: true });
  const lastCopy = await doc(h, { number: "HS-4410021", from: "2025-03-01", to: "2026-02-28", superseded: true });
  const twoAgo = await doc(h, { number: "hs-4410021", from: "2024-03-01", to: "2025-02-28", superseded: true });
  // A copy of this year's schedule set aside: same period as the current one, so never "earlier".
  const copyNow = await doc(h, { number: "HS-4410021", from: "2026-03-01", to: "2027-02-28", superseded: true });
  // Another policy's old schedule with nothing later of its own.
  const other = await doc(h, { number: "KS-9900112", from: "2025-07-01", to: "2026-06-30", superseded: true });
  const deleted = await doc(h, { number: "HS-4410021", from: "2023-03-01", to: "2024-02-28", superseded: true, state: "soft_deleted" });
  const receipt = await doc(h, { number: "HS-4410021", role: "premium_receipt", from: "2025-03-01", to: "2026-02-28", superseded: true });
  // One that was never read (TE2 on #1274: a mutant without the read check survived).
  const unread = await doc(h, { number: "HS-4410021", from: "2022-03-01", to: "2023-02-28", superseded: true, status: "failed" });

  const ids = await listed(h);
  ok(() => assert.equal(ids.length, 2, "last year's and the year before, once each"));
  ok(() => assert.ok(ids[0] === last || ids[0] === lastCopy, "latest first"));
  ok(() => assert.equal(ids[1], twoAgo));
  for (const x of [now, copyNow, other, deleted, receipt, unread]) ok(() => assert.ok(!ids.includes(x)));
  // Deleting one takes that one off and leaves the year before and the current schedule (TE2 round 182).
  {
    const { requestPolicyDocumentDeletion } = await import("@/lib/lifecycle/coordinator");
    const { createUserSupabaseClient } = await import("@/lib/db/authz-client");
    const k = await household(), user = randomUUID();
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [k, user]);
    const cur = await doc(k, { number: "HS-7710021", from: "2026-03-01", to: "2027-02-28" }), a = await doc(k, { number: "HS-7710021", from: "2025-03-01", to: "2026-02-28", superseded: true }), b = await doc(k, { number: "HS-7710021", from: "2024-03-01", to: "2025-02-28", superseded: true });
    const before = await listed(k);
    const said = await createUserSupabaseClient(user, (client) => requestPolicyDocumentDeletion({ client, accountId: k, actorUserId: user, policyId: a, reasonCategory: "user_requested", idempotencyKey: `delete:${a}` }));
    const after = await listed(k), still = await opens(k, cur);
    ok(() => assert.deepEqual([before, said.status, after, still], [[a, b], "accepted", [b], true]));
  }
  // Another household never sees or opens them.
  const g = await household();
  const gList = await listed(g), gOpens = await opens(g, last);
  ok(() => assert.deepEqual(gList, []));
  ok(() => assert.equal(gOpens, false));
  for (const [x, want] of [[now, true], [last, true], [twoAgo, true], [copyNow, false], [other, false], [deleted, false], [unread, false]] as const) { const got = await opens(h, x); ok(() => assert.equal(got, want, x)); }
  console.log(`earlier-schedules-test: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
