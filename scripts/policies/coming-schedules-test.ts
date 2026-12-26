/** Next year's schedule uploaded before it starts leaves this year's in force until that day (TE2 round 190 #1): the real
 * settling rule, Home, the Documents list and the swap on a disposable PostgreSQL, for made-up households. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:coming-schedules-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { saysItReplaces } from "@/lib/policies/replaces-earlier";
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
  const ids = Array.from({ length: 44 }, () => randomUUID());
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
    const upload = async (number: string, sum: number, from: string | null, to: string, product = "Tern Yearly Term", says = "", role = "personal_schedule", benefit = "Death benefit", named: string | null = "Amara Lim") => {
      const pid = randomUUID(), death = `${benefit}: S$${sum.toLocaleString("en-US")}`;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date,extracted_json)
        VALUES($1,$2,$3,$4,'Example Mutual',$5,'Term Life',$6,$6,'ready','scan_clean',true,$9,95,$7,$8,'{}'::jsonb)`, [pid, id, member, product, number, `${pid}.pdf`, from, to, role]);
      if (named) await query("UPDATE policies SET extracted_json=jsonb_set(extracted_json,'{insuredPeople}',$2::jsonb) WHERE id=$1", [pid, JSON.stringify([{ name: named }])]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: Amara Lim\n${from ? `Start date: ${from}\n` : ""}End date: ${to}\n${death}${says ? `\n${says}` : ""}`]);
      await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,'fixed',$4,'SGD',1,$5)", [id, pid, benefit, sum, death]);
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
    return { upload, current, lists, death, member };
  }

  for (const [i, order] of [[0, "this year's first"], [1, "next year's first"]] as const) await test(`next year's schedule waits, whichever is uploaded first (${order})`, async () => {
    const h = await household(ids[i]), n = `TY-55010${i}`;
    let now: string, next: string;
    if (i === 0) { now = await h.upload(n, 200000, day(-340), day(20)); next = await h.upload(n, 250000, day(21), day(386)); }
    else { next = await h.upload(n, 250000, day(21), day(386)); assert.deepEqual(await h.current(), [next]); now = await h.upload(n, 200000, day(-340), day(20)); }
    assert.deepEqual(await h.current(), [now]);
    const l = await h.lists();
    assert.deepEqual(l, { policies: [now], earlier: [], coming: [[next, day(21)]] });
    // Ask is told of it behind the schedule in force, and of nothing behind another document or in another household.
    const { schedulesWaitingOf } = await import("@/lib/simple-chat/coming-schedule-note");
    assert.deepEqual(await schedulesWaitingOf(ids[i], [now]), [{ current: now, from: day(21), people: [h.member] }]);
    // Moved to somebody else, or linked by a scheme's number alone, it is no longer Amara's next schedule.
    const bruno = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Bruno Lim','spouse') RETURNING id", [ids[i]])).rows[0].id;
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [next, bruno, ids[i]]);
    await query("UPDATE policy_members SET source='scheme_reference_match' WHERE policy_id=$1 AND family_member_id=$2", [next, h.member]);
    assert.deepEqual((await schedulesWaitingOf(ids[i], [now]))[0].people, [bruno]);
    await query("DELETE FROM policy_members WHERE policy_id=$1 AND family_member_id=$2", [next, bruno]);
    await query("UPDATE policy_members SET source='upload' WHERE policy_id=$1 AND family_member_id=$2", [next, h.member]);
    assert.deepEqual([await schedulesWaitingOf(ids[i], [next]), await schedulesWaitingOf(ids[i + 2], [now])], [[], []]);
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
    await query("UPDATE policies SET effective_date=$2::date,extracted_json=jsonb_set(extracted_json,'{startsLater,from}',to_jsonb($3::text)) WHERE id=$1", [next, today, today]);
    assert.deepEqual(await bringInComing(ids[7], settleStoredSchedule), [next]);
    const jobs = (await query<{ n: number }>("SELECT count(*)::int AS n FROM background_jobs WHERE account_id=$1 AND idempotency_key LIKE $2", [ids[7], `${next}:table-reading:%:link-1`])).rows[0].n;
    assert.equal(jobs, 1);
  });
  await test("a swap that stops halfway is finished by the next daily run", async () => {
    const h = await household(ids[8]);
    const now = await h.upload("TY-110800", 200000, day(-340), day(20)), next = await h.upload("TY-110800", 250000, day(21), day(386));
    await query("UPDATE policies SET effective_date=$2::date,extracted_json=jsonb_set(extracted_json,'{startsLater,from}',to_jsonb($3::text)) WHERE id=$1", [next, today, today]);
    let calls = 0;
    const failsOnce = async (a: string, p: string) => { if (calls++ === 0) throw new Error("database gone"); await settleStoredSchedule(a, p); };
    await assert.rejects(() => bringInComing(ids[8], failsOnce), /database gone/);
    assert.deepEqual(await bringInComing(ids[8], failsOnce), [next]);
    assert.deepEqual(await h.current(), [next]);
    assert.deepEqual(await h.lists(), { policies: [next], earlier: [now], coming: [] });
    assert.deepEqual(await bringInComing(ids[8], failsOnce), []);
  });
  await test("a write that fails while a schedule is set aside never loses it: both stay on file, and the next settle sets it aside", async () => {
    const h = await household(ids[9]);
    const now = await h.upload("TY-120900", 200000, day(-340), day(20));
    // The key can't be written: the whole write fails, so the schedule isn't set aside either.
    await query(`CREATE OR REPLACE FUNCTION coming_test_refuse() RETURNS trigger AS $f$ BEGIN IF NEW.account_id='${ids[9]}' AND NEW.extracted_json ? 'startsLater' THEN RAISE EXCEPTION 'refused'; END IF; RETURN NEW; END $f$ LANGUAGE plpgsql`);
    await query("CREATE OR REPLACE TRIGGER coming_test_refuse BEFORE UPDATE ON policies FOR EACH ROW EXECUTE FUNCTION coming_test_refuse()");
    try { await h.upload("TY-120900", 250000, day(21), day(386)).catch(() => undefined); }
    finally { await query("DROP TRIGGER coming_test_refuse ON policies"); await query("DROP FUNCTION coming_test_refuse()"); }
    const both = await h.current(); assert.equal(both.length, 2);
    const next = both.find((x) => x !== now)!;
    await settleStoredSchedule(ids[9], next);
    assert.deepEqual(await h.current(), [now]);
    assert.deepEqual((await h.lists()).coming, [[next, day(21)]]);
  });
  await test("a schedule that ended two years ago is not the one in force: the coming one replaces it", async () => {
    const h = await household(ids[10]);
    const old = await h.upload("TY-131000", 200000, day(-1100), day(-735)), next = await h.upload("TY-131000", 250000, day(21), day(386));
    assert.deepEqual(await h.lists(), { policies: [next], earlier: [old], coming: [] });
  });
  await test("the kept schedule carries no note that the waiting one contradicts it", async () => {
    const h = await household(ids[11]);
    const row = (pid: string, sum: number) => query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,'Death benefit','fixed',$3,'SGD',1,'Death benefit')", [ids[11], pid, sum]);
    const now = await h.upload("TY-141100", 200000, day(-340), day(20)); await row(now, 200000);
    // Read with both on file as current, as intake does: the notes are written before the later one is set aside.
    const next = await h.upload("TY-141101", 250000, day(21), day(386)); await row(next, 250000);
    await query("UPDATE policies SET policy_number='TY-141100' WHERE id=$1", [next]);
    const { markConflicts } = await import("@/lib/documents/evidence-store");
    await markConflicts(ids[11], next);
    const note = async () => (await query<{ c: string | null }>("SELECT conflict_note AS c FROM policy_benefits WHERE policy_id=$1", [now])).rows[0].c;
    assert.match(String(await note()), /Conflicting statements/);
    await settleStoredSchedule(ids[11], next);
    assert.deepEqual(await h.current(), [now]);
    assert.equal(await note(), null);
  });
  await test("through the real upload reading (scripted model stand-in): next year's read second waits; asked to read it again, intake leaves a schedule set aside alone", async () => {
    Object.assign(process.env, { STORAGE_DRIVER: "local", LOCAL_STORAGE_DIR: mkdtempSync(join(tmpdir(), "coming-")), DEARPOLICY_DETERMINISTIC_MODEL: "synthetic-e2e", E2E_RUN_ID: "coming" });
    const { processPolicy } = await import("@/lib/rag/ingest"), { savePolicyFile } = await import("@/lib/storage");
    const { PDFDocument, StandardFonts } = await import("pdf-lib");
    const h = await household(ids[12]);
    const member = (await query<{ id: string }>("SELECT id FROM family_members WHERE account_id=$1", [ids[12]])).rows[0].id;
    const read = async (sum: number, from: string, to: string) => {
      const extraction = { documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Example Mutual", productName: "Tern Yearly Term", productsMentioned: [], policyNumber: "TY-151200", groupPolicyNumber: null, policyType: "Term Life",
        policyholder: "Amara Lim", personalCoverageConfirmed: true, startDate: from, renewalOrExpiryDate: to, insuredPeople: [{ name: "Amara Lim", relationshipHint: null, coverages: [] }], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null },
        paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [] };
      const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica), page = pdf.addPage([595, 842]);
      const lines = ["Policy Schedule", "Example Mutual", "Tern Yearly Term", "Policy No: TY-151200", "Life insured: Amara Lim", `Policy start date: ${from}`, `Policy end date: ${to}`, `Death benefit: S$${sum.toLocaleString("en-US")}`,
        "This schedule sets out the cover we provide to the life insured named above for the period shown."];
      lines.forEach((l, i) => page.drawText(l, { x: 40, y: 800 - i * 18, size: 11, font }));
      const marker = `DPTEST-EXTRACTION:${Buffer.from(JSON.stringify(extraction)).toString("base64")}:DPTEST-END`;
      (marker.match(/.{1,120}/g) ?? []).forEach((l, i) => page.drawText(l, { x: 40, y: 600 - i * 8, size: 6, font }));
      const bytes = await pdf.save(), policyId = randomUUID();
      const storageKey = await savePolicyFile({ accountId: ids[12], familyMemberId: member, policyId, filename: "schedule.pdf", bytes });
      await query(`INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,processing_status,quarantine_status) VALUES($1,$2,$3,'schedule.pdf',$4,'queued','scan_clean')`, [policyId, ids[12], member, storageKey]);
      const run = () => processPolicy({ accountId: ids[12], familyMemberId: member, policyId, storageKey, linkUploadMember: true });
      await run();
      return { policyId, run };
    };
    const now = await read(80000, day(-340), day(20)), next = await read(85000, day(21), day(386));
    const stored = (await query<{ s: string; n: string }>("SELECT effective_date::text AS s,policy_number AS n FROM policies WHERE id=$1", [next.policyId])).rows[0];
    assert.deepEqual([stored.s, stored.n], [day(21), "TY-151200"], "the stand-in's reading was kept");
    assert.deepEqual(await h.current(), [now.policyId]);
    assert.deepEqual(await h.lists(), { policies: [now.policyId], earlier: [], coming: [[next.policyId, day(21)]] });
    await next.run();
    assert.deepEqual(await h.lists(), { policies: [now.policyId], earlier: [], coming: [[next.policyId, day(21)]] });
  });
  await test("asked to read a waiting schedule again, the server refuses and it goes on waiting (Critic)", async () => {
    const h = await household(ids[15]);
    const now = await h.upload("TY-171500", 200000, day(-340), day(20)), next = await h.upload("TY-171500", 250000, day(21), day(386));
    await h.lists();
    const { POST } = await import("@/app/api/policies/reprocess/route");
    const res = await POST(new NextRequest("http://localhost/api/policies/reprocess", { method: "POST", body: JSON.stringify({ policyId: next }) }));
    assert.equal(res.status, 409, await res.clone().text());
    assert.deepEqual(await h.lists(), { policies: [now], earlier: [], coming: [[next, day(21)]] });
  });
  for (const [i, scope] of [[13, ""], [14, "?scope=policy"]] as const) await test(`deleting this year's schedule brings the waiting one in (${scope || "one document, as the Documents page does"})`, async () => {
    const h = await household(ids[i]);
    const now = await h.upload(`TY-16130${i}`, 200000, day(-340), day(20)), next = await h.upload(`TY-16130${i}`, 250000, day(21), day(386));
    assert.deepEqual((await h.lists()).coming, [[next, day(21)]]);
    const { DELETE } = await import("@/app/api/policies/[id]/route");
    const res = await DELETE(new NextRequest(`http://localhost/api/policies/${now}${scope}`, { method: "DELETE" }), { params: Promise.resolve({ id: now }) });
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(await h.lists(), { policies: [next], earlier: [], coming: [] });
  });
  const said = (d: string) => `This schedule replaces the one dated ${new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.`;
  const FROM = day(-150), END = day(210), CHANGED = day(-20);
  for (const [i, order] of [[16, "old first"], [17, "new first"]] as const) await test(`a plan changed mid-year is one cover, the new one (${order}; TE2 round 195)`, async () => {
    const h = await household(ids[i]), n = `TY-18020${i}`;
    const older = () => h.upload(n, 120000, FROM, END), newer = () => h.upload(n, 200000, CHANGED, END, "Tern Yearly Term Plus", said(FROM));
    let a: string, b: string; if (i === 16) { a = await older(); b = await newer(); } else { b = await newer(); a = await older(); }
    assert.deepEqual(await h.lists(), { policies: [b], earlier: [a], coming: [] }); assert.equal((await h.death())?.amount, 200000);
  });
  await test("a mid-year change that has not started waits for its day", async () => {
    const h = await household(ids[18]), a = await h.upload("TY-190300", 120000, FROM, END), b = await h.upload("TY-190300", 200000, day(15), END, "Tern Yearly Term", said(FROM));
    assert.deepEqual(await h.lists(), { policies: [a], earlier: [], coming: [[b, day(15)]] }); assert.equal((await h.death())?.amount, 120000);
    await bringInComing(ids[18], settleStoredSchedule, day(15));
    // The day itself is not today for the settling rule here, so only today's answer is checked above.
  });
  await test("control: without those words, naming another day, a part only, or two schedules it could mean, nothing is set aside", async () => {
    for (const [i, words] of ["", said(day(-90)), `${said(FROM).slice(0, -1)} for the dental benefit only.`, "If you accept, this schedule replaces the one before.", "This endorsement is added to your schedule."].entries()) {
      const h = await household(ids[19 + i]), n = `TY-20040${i}`, a = await h.upload(n, 120000, FROM, END), b = await h.upload(n, 200000, CHANGED, END, "Tern Yearly Term", words);
      assert.deepEqual((await h.lists()).policies.sort(), [a, b].sort(), words);
    }
    const h = await household(ids[24]), n = "TY-210500", all = [await h.upload(n, 120000, FROM, END), await h.upload(n, 30000, FROM, END, "Tern Rider"), await h.upload(n, 200000, CHANGED, END, "Tern Yearly Term", said(FROM))];
    assert.deepEqual((await h.lists()).policies.sort(), all.sort(), "two it could mean");
    const e = await household(ids[25]), both = [await e.upload("TY-220600", 120000, FROM, END, "Tern Yearly Term", "", "endorsement"), await e.upload("TY-220600", 200000, CHANGED, END, "Tern Yearly Term", "This schedule replaces all previous schedules.")];
    assert.deepEqual((await e.lists()).policies.sort(), both.sort(), "an endorsement is not the schedule meant");
  });
  const ALL = "This schedule replaces all previous schedules.";
  await test("control: a rider's or top-up's own schedule with the same words leaves the plan's schedule in force (Critic on #1590)", async () => {
    // Its own earlier schedule isn't on file, so the plan's is the only one it could seem to mean.
    for (const [i, [product, sum, words, benefit]] of ([["Tern Accident Rider", 50000, ALL, "Accidental death benefit"], ["Tern Top-up", 30000, ALL, "Death benefit"], ["Tern Care Rider", 50000, said(FROM), "Critical illness benefit"], ["Tern Yearly Term", 30000, ALL, "Death benefit"]] as const).entries()) {
      const h = await household(ids[27 + i]), n = `TY-24080${i}`, plan = await h.upload(n, 120000, FROM, END), rider = await h.upload(n, sum, CHANGED, END, product, words, "personal_schedule", benefit);
      assert.deepEqual((await h.lists()).policies.sort(), [plan, rider].sort(), `${product}: ${words}`);
    }
    // The plan's change first, then the rider's own schedule: it is not taken as well.
    const h = await household(ids[31]), a = await h.upload("TY-250900", 120000, FROM, END), b = await h.upload("TY-250900", 200000, CHANGED, END, "Tern Yearly Term Plus", ALL), rider = await h.upload("TY-250900", 30000, FROM, END, "Tern Accident Rider", "", "personal_schedule", "Accidental death benefit");
    const l = await h.lists(); assert.deepEqual([l.policies.sort(), l.earlier], [[b, rider].sort(), [a]]);
  });
  await test("control: whose schedule it is must be known on both", async () => {
    for (const [i, [first, second]] of ([[null, "Omar Lim"], ["Amara Lim", null], ["Amara Lim", "Omar Lim"]] as const).entries()) {
      const h = await household(ids[32 + i]), n = `TY-26010${i}`, a = await h.upload(n, 120000, FROM, END, "Tern Yearly Term", "", "personal_schedule", "Death benefit", first), b = await h.upload(n, 200000, CHANGED, END, "Tern Yearly Term", ALL, "personal_schedule", "Death benefit", second);
      assert.deepEqual((await h.lists()).policies.sort(), [a, b].sort(), `${first} then ${second}`);
    }
  });
  await test("the same plan: every benefit the earlier schedule gives an amount for", async () => {
    const { takesThePlaceOf } = await import("@/lib/policies/replaces-earlier");
    const paper = (names: string[], start: string, says = "", value = 1000) => ({ id: start, text: `Policy Schedule\nStart date: ${start}\n${says}`, start, end: "2027-01-31", endorsement: false, product: "Tern Care", benefits: names.map((name) => ({ name, value })) });
    const names = ["Death benefit", "Critical illness benefit", "Daily hospital cash"], plan = paper(names, "2026-02-01"), one = "This schedule replaces the one dated 1 February 2026.";
    const takes = (n: string[], says: string, value = 1000, older = plan) => takesThePlaceOf(paper(n, "2026-08-01", says, value), older);
    assert.deepEqual([takes(names, ALL), takes([...names, "Dental benefit"], ALL), takes(names, one, 500), takes(names, ALL, 500), takes(names.slice(1), one), takes(names, one, 1000, { ...plan, benefits: [] })], [true, true, true, false, false, false]);
  });
  await test("a benefit kept without a figure of its own is known by the amount its line prints (TE2 round 202)", async () => {
    const h = await household(ids[43]), n = "TY-310600", a = await h.upload(n, 200, FROM, END, "Tern Hospital Plan", "", "personal_schedule", "Hospital cash");
    await query("UPDATE policy_benefits SET formula_kind='none',formula_value=NULL,quote='Hospital cash: S$200 a day' WHERE policy_id=$1", [a]);
    const b = await h.upload(n, 300, CHANGED, END, "Tern Hospital Plan", ALL, "personal_schedule", "Hospital cash");
    assert.deepEqual(await h.lists(), { policies: [b], earlier: [a], coming: [] });
    const { statedAmounts } = await import("@/lib/policies/replaces-earlier");
    assert.deepEqual(statedAmounts([{ name: "Hospital bills", value: null, line: "Hospital bills: up to S$120,000 a year" }, { name: "Ward", value: null, line: "Ward: private" }, { name: "Death", value: "50000.00", line: null }]), [{ name: "Hospital bills", value: 120000 }, { name: "Death", value: 50000 }]);
  });
  for (const [i, scope] of [[35, ""], [36, "?scope=policy"]] as const) await test(`deleting the new schedule brings the one it replaced back (${scope || "one document"})`, async () => {
    const h = await household(ids[i]), n = `TY-27020${i}`, a = await h.upload(n, 120000, FROM, END), b = await h.upload(n, 200000, CHANGED, END, "Tern Yearly Term", ALL);
    assert.deepEqual(await h.lists(), { policies: [b], earlier: [a], coming: [] });
    const { DELETE } = await import("@/app/api/policies/[id]/route");
    const res = await DELETE(new NextRequest(`http://localhost/api/policies/${b}${scope}`, { method: "DELETE" }), { params: Promise.resolve({ id: b }) });
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(await h.lists(), { policies: [a], earlier: [], coming: [] }); assert.equal((await h.death())?.amount, 120000);
    const left = (await query<{ m: string | null; j: string }>("SELECT processing_message m,extracted_json::text j FROM policies WHERE id=$1", [a])).rows[0];
    assert.ok(!/replaced/i.test(`${left.m ?? ""}${left.j}`), left.j);
  });
  await test("changed twice: deleting the middle one changes nothing, deleting the last brings only the middle one back", async () => {
    const { DELETE } = await import("@/app/api/policies/[id]/route");
    const three = async (k: number) => { const h = await household(ids[k]), n = `TY-28030${k}`; return { h, all: [await h.upload(n, 120000, FROM, END), await h.upload(n, 200000, day(-60), END, "Tern Yearly Term", ALL), await h.upload(n, 250000, CHANGED, END, "Tern Yearly Term", ALL)] }; };
    const drop = async (id: string) => assert.equal((await DELETE(new NextRequest(`http://localhost/api/policies/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) })).status, 200);
    const x = await three(37); await x.h.lists(); await drop(x.all[2]); assert.deepEqual((await x.h.lists()).policies, [x.all[1]]); assert.equal((await x.h.death())?.amount, 200000);
    const y = await three(38); await y.h.lists(); await drop(y.all[1]); assert.deepEqual((await y.h.lists()).policies, [y.all[2]]); assert.equal((await y.h.death())?.amount, 250000);
    // … and with the last one deleted as well, the first is all that is left.
    await drop(y.all[2]); assert.deepEqual(await y.h.lists(), { policies: [y.all[0]], earlier: [], coming: [] });
    // A rider that started after the plan, and another person's paper under the number, don't keep the plan set aside.
    const h = await household(ids[39]), n = "TY-290400", a = await h.upload(n, 120000, FROM, END), b = await h.upload(n, 200000, CHANGED, END, "Tern Yearly Term", ALL);
    const rider = await h.upload(n, 30000, day(-10), END, "Tern Accident Rider", "", "personal_schedule", "Accidental death benefit"), omar = await h.upload(n, 90000, day(-10), END, "Tern Yearly Term", "", "personal_schedule", "Death benefit", "Omar Lim");
    await h.lists(); await drop(b); assert.deepEqual((await h.lists()).policies.sort(), [a, rider, omar].sort());
  });
  await test("another policy's number on a paper is a mention, not the same policy (TE2 round 202)", async () => {
    const { onePolicy } = await import("@/lib/policies/replaces-earlier");
    for (const [i, [end, words]] of ([[day(390), "Other policies you told us about: Fennel Health TY-300500"], [END, "Other policies you told us about: Fennel Health TY-300500. This schedule replaces all previous schedules."], [day(390), "Previous insurer: Fennel Health, policy TY-300500"]] as const).entries()) {
      const h = await household(ids[40 + i]), a = await h.upload("TY-300500", 120000, FROM, END, "Fennel Care"), b = await h.upload("WB-9034-6", 300000, CHANGED, end, "Wren Life", words);
      assert.deepEqual((await h.lists()).policies.sort(), [a, b].sort(), words);
    }
    const p = (number: string | null, text: string, product = "Wren Life") => ({ number, text, product });
    assert.deepEqual([onePolicy(p("AB-10000-1", "AB-10000-1"), p("AB 10000 1", "AB-10000-1")), onePolicy(p("AB-1OOOO-1", "AB-1OOOO-1"), p("AB-10000-1", "AB-10000-1")), onePolicy(p(null, "Policy AB-10000-1"), p("AB-10000-1", "AB-10000-1"))], [true, true, true], "written another way, a scan's letters, one not read");
    const both = "Policy AB-10000-1 Certificate CT-200002";
    assert.deepEqual([onePolicy(p("AB-10000-1", both), p("CT-200002", both)), onePolicy(p("AB-10000-1", both), p("CT-200002", both, "Wren Health")), onePolicy(p("AB-10000-1", "AB-10000-1"), p("CT-200002", both))], [true, false, false], "a policy and a certificate number");
    const named = (x: string, y: string) => onePolicy(p("AB-10000-1", both, x), p("CT-200002", both, y));
    assert.deepEqual([named("Tern Yearly Term", "Tern Yearly Term Plan A"), named("Tern Yearly Term", ""), named("Tern Yearly Term", "Tern Yearly Term Rider"), named("Tern Term", "Tern Terminal Care")], [true, true, false, false]);
  });
  await test("two on file since before this rule are settled by the daily run", async () => {
    const { settleEndedEverywhere } = await import("@/lib/policies/coming-schedules");
    const h = await household(ids[26]), a = await h.upload("TY-230700", 120000, FROM, END), b = await h.upload("TY-230700", 200000, CHANGED, END);
    assert.equal((await h.lists()).policies.length, 2);
    await query("UPDATE policy_pages SET text=text||$2 WHERE policy_id=$1", [b, "\nThis schedule replaces all previous schedules."]);
    await settleEndedEverywhere(settleStoredSchedule);
    assert.deepEqual(await h.lists(), { policies: [b], earlier: [a], coming: [] });
  });
  await test("the words: whole sentences only", () => {
    for (const t of ["This Schedule replaces the one dated 1 February 2026.", "Change of plan.\nThis schedule replaces\nthe schedule dated 01/02/2026", "This certificate supersedes the certificate issued on 1 Feb 2026.", "Please note that this schedule replaces the one dated 1 February 2026.", "This document replaces the schedule dated 1 February 2026.", "It replaces your schedule dated 1 February 2026.", "The schedule dated 1 February 2026 is replaced by this one.", "This certificate cancels and replaces certificate dated 01/02/2026."]) assert.deepEqual(saysItReplaces(t), { dated: "2026-02-01", all: false }, t);
    for (const t of ["This policy schedule cancels and replaces all previous schedules.", "This schedule supersedes any earlier schedule issued to you under this policy.", "This schedule replaces the previous one with effect from 1 July 2026."]) assert.deepEqual(saysItReplaces(t), { dated: null, all: true }, t);
    for (const t of ["This schedule replaces lost luggage.", "It replaces the previous one.", "This document replaces all previous brochures.", "This certificate replaces certificate.", "The schedule dated 1 February 2026 is replaced by this one for the dental benefit.", "The schedule dated 1 February 2026 will be replaced by this one.", "This rider replaces the one dated 1 February 2026.", "Your card replaces the one dated 1 February 2026.", "This schedule replaces the one dated 1 February 2026 if you pay by 1 March.", "Until this schedule replaces the one dated 1 February 2026.", "This schedule does not replace the one dated 1 February 2026."]) assert.equal(saysItReplaces(t), null, t);
  });
  console.log(`coming schedules: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
