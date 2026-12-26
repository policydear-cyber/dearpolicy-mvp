/** Next year's schedule uploaded before it starts leaves this year's in force until that day (TE2 round 190 #1): the real
 * settling rule, Home, the Documents list and the swap on a disposable PostgreSQL, for made-up households. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:coming-schedules-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { readingFinishedSummary } from "@/lib/documents/upload-problems";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  await test("the line said once reading ends gives the start, never \"matched a document already on file\"", () => {
    const done = { processing_status: "ready", processing_message: null };
    assert.equal(readingFinishedSummary([done], () => "Plan", 0, [{ name: "Heron Term", from: "2027-01-15" }]).text, "Heron Term starts on 15 January 2027. Until then, DearPolicy uses the schedule in force now.");
    assert.match(readingFinishedSummary([done], () => "Plan", 1, []).text, /matched a document/);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log(`coming schedules: ${passed} passed; database part skipped`); process.exit(failures.length ? 1 : 0);
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const ids = Array.from({ length: 9 }, () => randomUUID());
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
  const { query } = await import("@/lib/db/client");
  const { settleStoredSchedule } = await import("@/lib/rag/ingest");
  const { bringInComing, bringInComingEverywhere } = await import("@/lib/policies/coming-schedules");
  const { singaporeToday } = await import("@/lib/policies/record-when");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const { GET: library } = await import("@/app/api/policies/route");
  const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
  const today = singaporeToday(), day = (n: number) => new Date(Date.parse(today + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

  async function household(id: string) {
    const user = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household coming')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Amara Lim','self') RETURNING id", [id])).rows[0].id;
    /** A schedule read just now, settled as intake settles it. */
    const upload = async (number: string, sum: number, from: string | null, to: string, product = "Tern Yearly Term") => {
      const pid = randomUUID(), death = `Death benefit: S$${sum.toLocaleString("en-US")}`;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date,extracted_json)
        VALUES($1,$2,$3,$4,'Example Mutual',$5,'Term Life',$6,$6,'ready','scan_clean',true,'personal_schedule',95,$7,$8,'{}'::jsonb)`, [pid, id, member, product, number, `${pid}.pdf`, from, to]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: Amara Lim\n${from ? `Start date: ${from}\n` : ""}End date: ${to}\n${death}`]);
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ pages: [], document: {
        document: { kind: "personal_proof", product, insurer: "Example Mutual", namedPeople: ["Amara Lim"], plan: null, periodFrom: from, periodTo: to },
        covers: [{ person: "Amara Lim", product, cover: "Death", plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote: death }],
        benefits: [{ section: null, column: null, benefit: "Death benefit", pays: "amount", value: sum, period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: death, _link: 0 }] } }), PROMPT_VERSION]);
      await settleStoredSchedule(id, pid);
      return pid;
    };
    const current = async () => (await query<{ id: string }>("SELECT id::text FROM policies WHERE account_id=$1 AND lifecycle_state='active' AND superseded_at IS NULL ORDER BY created_at", [id])).rows.map((r) => r.id);
    const lists = async () => { process.env.DEV_ACCOUNT_ID = user; const j = await (await library(new NextRequest("http://localhost/api/policies"))).json() as Record<"policies" | "earlier" | "coming", { id: string; from?: string; processing_message?: string | null }[]>; return { policies: j.policies.map((p) => p.id), earlier: j.earlier.map((p) => p.id), coming: j.coming.map((p) => [p.id, p.from]) }; };
    const death = async () => { process.env.DEV_ACCOUNT_ID = user; const j = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string; status?: string; amount?: number | null }[] }; return j.coverages.find((c) => c.category === "Death"); };
    return { upload, current, lists, death };
  }

  for (const [i, order] of [[0, "this year's first"], [1, "next year's first"]] as const) await test(`next year's schedule waits, whichever is uploaded first (${order})`, async () => {
    const h = await household(ids[i]), n = `TY-55010${i}`;
    let now: string, next: string;
    if (i === 0) { now = await h.upload(n, 200000, day(-340), day(20)); next = await h.upload(n, 250000, day(21), day(386)); }
    else { next = await h.upload(n, 250000, day(21), day(386)); assert.deepEqual(await h.current(), [next]); now = await h.upload(n, 200000, day(-340), day(20)); }
    assert.deepEqual(await h.current(), [now]);
    const l = await h.lists();
    assert.deepEqual(l, { policies: [now], earlier: [], coming: [[next, day(21)]] });
    const d = await h.death(); assert.equal(d?.status, "covered"); assert.equal(d?.amount, 200000);
    assert.deepEqual(await bringInComing(ids[i], settleStoredSchedule), []);
    assert.deepEqual(await bringInComing(ids[i], settleStoredSchedule, day(20)), []);
  });
  await test("on its day it takes over, once, and this year's is the earlier schedule", async () => {
    const h = await household(ids[2]);
    const now = await h.upload("TY-660200", 200000, day(-340), day(20)), next = await h.upload("TY-660200", 250000, day(21), day(386));
    // The day comes: the stored start is moved to today, so every reader's own "today" agrees.
    await query("UPDATE policies SET effective_date=$2::date,extracted_json=jsonb_set(extracted_json,'{startsLater,from}',to_jsonb($3::text)) WHERE id=$1", [next, today, today]);
    assert.ok(await bringInComingEverywhere(settleStoredSchedule) >= 1);
    assert.deepEqual(await h.current(), [next]);
    assert.deepEqual(await h.lists(), { policies: [next], earlier: [now], coming: [] });
    assert.deepEqual(await bringInComing(ids[2], settleStoredSchedule), []);
    const row = (await query<{ m: string | null; j: Record<string, unknown> }>("SELECT processing_message AS m,extracted_json AS j FROM policies WHERE id=$1", [next])).rows[0];
    assert.ok(!("startsLater" in row.j)); assert.doesNotMatch(`${row.m} ${JSON.stringify(row.j.documentNotes)}`, /Until then/);
  });
  await test("this year's schedule deleted: the waiting one comes in, and a still later one goes on waiting", async () => {
    const h = await household(ids[3]);
    const now = await h.upload("TY-770300", 200000, day(-340), day(20)), next = await h.upload("TY-770300", 250000, day(21), day(386)), after = await h.upload("TY-770300", 300000, day(387), day(750));
    assert.deepEqual((await h.lists()).coming.map((c) => c[0]).sort(), [next, after].sort());
    await query("UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=$1", [now]);
    assert.deepEqual(await bringInComing(ids[3], settleStoredSchedule), [next]);
    assert.deepEqual(await h.current(), [next]);
    // The right schedule of this year uploaded again: the later one waits once more.
    const again = await h.upload("TY-770300", 200000, day(-340), day(20));
    assert.deepEqual(await h.current(), [again]);
  });
  await test("controls: a renewal already started replaces at once; one with no printed start as before; another policy untouched", async () => {
    const a = await household(ids[4]);
    const old = await a.upload("TY-880400", 200000, day(-400), day(-35)), now = await a.upload("TY-880400", 250000, day(-34), day(331));
    assert.deepEqual(await a.lists(), { policies: [now], earlier: [old], coming: [] });
    const b = await household(ids[5]);
    await b.upload("TY-880500", 200000, day(-340), day(20)); const noStart = await b.upload("TY-880500", 250000, null, day(386));
    assert.deepEqual(await b.current(), [noStart]);
    const c = await household(ids[6]);
    const x = await c.upload("TY-880600", 200000, day(-340), day(20)), y = await c.upload("QX-119922", 250000, day(21), day(386), "Kestrel Plan");
    assert.deepEqual(await c.current(), [x, y]);
    assert.deepEqual((await c.lists()).coming, []);
  });
  await test("a schedule read while it waited gets its sections linked once it comes in", async () => {
    const h = await household(ids[7]);
    await h.upload("TY-990700", 200000, day(-340), day(20)); const next = await h.upload("TY-990700", 250000, day(21), day(386));
    await bringInComing(ids[7], settleStoredSchedule, day(21));
    const jobs = (await query<{ n: number }>("SELECT count(*)::int AS n FROM background_jobs WHERE account_id=$1 AND idempotency_key LIKE $2", [ids[7], `${next}:table-reading:%:link-1`])).rows[0].n;
    assert.equal(jobs, 1);
  });
  console.log(`coming schedules: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
