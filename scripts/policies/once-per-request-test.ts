/** Home asked the database the same heavy question up to four times in one answer (live check, 26 Dec: 5.5 to 6 s). The
 * shared reads of lib/db/once-per-request.ts: once inside a request, never between requests, never after one. Invented
 * household; the database part runs only against a disposable local PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:once-per-request-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { oncePerRequest, sharingReads } from "@/lib/db/once-per-request";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  let reads = 0;
  const read = (...key: (string | null)[]) => oncePerRequest(key, async () => { reads++; await new Promise((r) => setTimeout(r, 1)); return { of: key.join("/"), n: reads }; });
  await test("inside a request a question is asked once, each household and person apart", async () => {
    reads = 0;
    const [a, b, other, person] = await sharingReads(async () => Promise.all([read("dates", "h1"), read("dates", "h1"), read("dates", "h2"), read("dates", "h1", "m")]));
    assert.equal(reads, 3); assert.equal(a, b); assert.equal(other.of, "dates/h2"); assert.equal(person.of, "dates/h1/m");
    await sharingReads(async () => { reads = 0; await read("a", null); await read("a", "null"); assert.equal(reads, 2, "no one and a person called null"); });
  });
  await test("two requests at once, a later request, and no request at all share nothing", async () => {
    reads = 0; await Promise.all([sharingReads(() => read("x", "h1")), sharingReads(() => read("x", "h1"))]); assert.equal(reads, 2);
    await sharingReads(() => read("x", "h1")); assert.equal(reads, 3);
    await read("x", "h1"); await read("x", "h1"); assert.equal(reads, 5);
  });
  await test("work left running after the answer reads afresh", async () => {
    reads = 0; let later: Promise<unknown> = Promise.resolve();
    await sharingReads(async () => { await read("x", "h1"); later = new Promise((r) => setTimeout(r, 5)).then(() => read("x", "h1")).then(() => read("x", "h1")); });
    await later; assert.equal(reads, 3);
  });
  await test("a read that failed is asked again, and its error reaches the caller", async () => {
    let tries = 0; const shaky = () => oncePerRequest(["shaky"], async () => { if (++tries === 1) throw new Error("lost"); return "ok"; });
    await sharingReads(async () => { await assert.rejects(shaky(), /lost/); assert.equal(await shaky(), "ok"); });
    await assert.rejects(sharingReads(async () => { throw new Error("the route failed"); }), /the route failed/);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query, pool } = await import("@/lib/db/client");
    const { GET: home } = await import("@/app/api/dashboard/route");
    const { GET: premiums } = await import("@/app/api/premiums/summary/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { loadPolicyDates } = await import("@/lib/policies/policy-dates-load");
    const id = randomUUID(), user = randomUUID();
    const real = pool.query; let asked: string[] = [];
    try {
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user, DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household one read')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const noor = await person("Noor Aziz", "self"), omar = await person("Omar Aziz", "spouse");
      const doc = async (role: string, who: string[], text: string) => {
        const p = (await query<{ id: string }>("INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status) VALUES($1,$2,'Kestrel Single Trip','Kestrel Insurance','KT-10022','Travel','a.pdf',gen_random_uuid()::text,'ready',$3,'2026-01-01','2026-01-09',true,95,'scan_clean') RETURNING id", [id, who[0], role])).rows[0].id;
        for (const w of who) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, text]);
      };
      await doc("personal_schedule", [noor, omar], "Kestrel Single Trip\nPolicy Number: KT-10022\nInsured: Noor Aziz\nPeriod: 1 January 2026 to 9 January 2026");
      await doc("insurer_letter", [noor], "Kestrel Insurance\nPolicy Number: KT-10022\nDear Noor Aziz,\nYour policy has been cancelled. Your cover ended on 9 January 2026.");
      // The searches through every page of the household's documents.
      const heavy = () => { const n = new Map<string, number>(); for (const q of asked) if (/policy_pages/.test(q) && /~\*/.test(q)) n.set(q, (n.get(q) ?? 0) + 1); return n; };
      (pool as { query: unknown }).query = (...a: unknown[]) => { asked.push(JSON.stringify([typeof a[0] === "string" ? a[0] : (a[0] as { text: string }).text, a[1]])); return (real as (...x: unknown[]) => unknown).apply(pool, a); };
      const ENDS = /SELECT m FROM \(SELECT d\.id/, LETTERS = /SELECT pg\.policy_id::text AS id,pg\.page_number,pg\.text/;
      const times = (re: RegExp) => [...heavy()].filter(([q]) => re.test(q)).reduce((t, [, n]) => t + n, 0);
      for (const [name, call] of [["Home", () => home(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${noor}&poll=1`))], ["Premiums", () => premiums(new NextRequest("http://localhost/api/premiums/summary"))],
        ["a cover's page", () => coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${noor}&category=Travel`))]] as const)
        await test(`${name} looks through the pages for an ended policy or person once`, async () => {
          asked = []; const r = await call(); assert.equal(r.status, 200, await r.text());
          assert.equal(times(ENDS), 1); assert.equal(times(LETTERS), 1);
          assert.equal(asked.filter((q) => /SELECT policy_id, reading FROM benefit_readings WHERE account_id=\$1/.test(q)).length, 1, "the benefit table is built once");
        });
      await test("each caller gets a benefit table of its own", async () => {
        const { tableFor } = await import("@/lib/benefit-table/service"), { appDb } = await import("@/lib/benefit-table/app");
        await sharingReads(async () => { const a = await tableFor(appDb, id), people = a.table.people.length; assert.ok(people); a.table.people = []; a.documents.length = 0;
          const b = await tableFor(appDb, id); assert.equal(b.table.people.length, people); assert.ok(b.documents.length); });
      });
      await test("without a request each call reads again, and one caller's change does not reach another", async () => {
        asked = []; await loadPolicyDates(id, noor); await loadPolicyDates(id, noor); assert.equal(times(LETTERS), 2);
        await sharingReads(async () => { const a = await loadPolicyDates(id, noor); a.policies = []; assert.ok((await loadPolicyDates(id, noor)).policies.length); });
      });
    } finally { (pool as { query: unknown }).query = real; await query("DELETE FROM accounts WHERE id=$1", [id]); }
  } else console.log("database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  for (const f of failures) console.log("FAIL", f);
  console.log(`once per request: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
