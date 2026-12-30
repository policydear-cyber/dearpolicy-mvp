/**
 * What is kept to learn from reading mistakes (lib/reading-quality/store.ts, sql/reading-quality.sql), on a made-up
 * household whose documents go through the real reading pipeline with its offline stand-in. PGlite, no network, no keys.
 *   npm run reading:store-test
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";

process.env.DEV_AUTH_ENABLED = "1";
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY|STRIPE/i.test(k)) delete process.env[k];
type Fixture = typeof import("../r6/fixture");
let F: Fixture, db: PGlite, docs: Record<string, string>, T: typeof import("@/lib/reading-quality/tables"), S: typeof import("@/lib/reading-quality/store"), I: typeof import("@/lib/inputs/record");
const rows = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<R>(sql, params)).rows;
const readAgain = async (key: string, member: string, account = F.ACCOUNT) => {
  const { processPolicy } = await import("@/lib/rag/ingest");
  const [d] = await rows<{ storage_key: string }>("SELECT storage_key FROM policies WHERE id=$1", [docs[key]]);
  await processPolicy({ accountId: account, familyMemberId: member, policyId: docs[key], storageKey: d.storage_key, linkUploadMember: true });
};
const noted: string[] = [];
const { warn } = console;

before(async () => {
  console.warn = (...a: unknown[]) => { noted.push(a.map(String).join(" ")); };
  F = await import("../r6/fixture");
  ({ db, docs } = await F.buildHousehold());
  T = await import("@/lib/reading-quality/tables"); S = await import("@/lib/reading-quality/store"); I = await import("@/lib/inputs/record");
});
after(() => { console.warn = warn; });

test("before recording is started every document is read as before, nothing is kept and nothing fails", async () => {
  assert.equal(await T.recordingStarted(), false);
  assert.deepEqual((await rows("SELECT DISTINCT processing_status FROM policies WHERE id=ANY($1::uuid[])", [[docs.shield, docs.term, docs.travel]])), [{ processing_status: "ready" }]);
  await S.saveReportCard(F.ACCOUNT, docs.shield, { outcome: "read", fileKind: "pdf", pageCount: 1, scannedPages: 0, problems: [] });
  await S.forgetOldReadingRecords();
  assert.equal(noted.some((l) => /reading quality/.test(l)), false, "a missing table is not an error");
});

test("reports are refused before recording and never fall back to logging private notes or resource IDs", async () => {
  const R = await import("@/app/api/reading-reports/route");
  const { requireCurrentUser } = await import("@/lib/auth/session");
  const { ACTIVE_HOUSEHOLD_COOKIE } = await import("@/lib/auth/request-context");
  const { REPORT_UNAVAILABLE_CODE, REPORT_UNAVAILABLE_MESSAGE } = await import("@/lib/reading-quality/problems");
  const user = await requireCurrentUser();
  await db.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'member') ON CONFLICT DO NOTHING", [F.ACCOUNT, user.id]);
  const request = (body?: unknown) => {
    const req = new NextRequest("http://localhost/api/reading-reports", body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    req.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT);
    return req;
  };
  const privateMarker = "SYNTHETIC_PRIVATE_REPORT_42";
  noted.length = 0;
  assert.equal(await T.recordingStarted(), false);
  assert.deepEqual(await (await R.GET(request())).json(), { kept: false, fixed: { documents: [], people: [] } });
  const errors: string[] = [], oldError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.map(String).join(" ")); };
  try {
    for (const about of [{ documentId: docs.shield }, { personId: F.WEIJIE }, { documentId: docs.other }]) {
      const res = await R.POST(request({ ...about, kind: "wrong_amount", message: privateMarker }));
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { code: REPORT_UNAVAILABLE_CODE, error: REPORT_UNAVAILABLE_MESSAGE });
    }
    assert.equal((await R.POST(request({ documentId: "nope", kind: "wrong_amount", message: privateMarker }))).status, 400);
  } finally { console.error = oldError; }
  const logs = noted.concat(errors).join("\n");
  for (const forbidden of [privateMarker, F.ACCOUNT, docs.shield, docs.other, F.WEIJIE, "reading.report"]) assert.ok(!logs.includes(forbidden), "report route must not log private data or its fallback");
  assert.equal(await T.recordingStarted(), false, "a report request must never create tables");
});

test("BETA-REP-01..03: unavailable reports decline without plaintext, ids, tables or success", async () => {
  const R = await import("@/app/api/reading-reports/route");
  const { ACTIVE_HOUSEHOLD_COOKIE } = await import("@/lib/auth/request-context");
  const { requireCurrentUser } = await import("@/lib/auth/session");
  const { setTelemetryAdapter } = await import("@/lib/telemetry");
  const { CapturingTelemetryAdapter } = await import("@/lib/telemetry/adapters");
  const user = await requireCurrentUser();
  await db.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'member') ON CONFLICT DO NOTHING", [F.ACCOUNT, user.id]);
  const mark = "SYNTHETIC-DPTEST-RAW-REPORT-NO-LEAK-27DEC27";
  const observed: string[] = [];
  const old = { warn: console.warn, error: console.error, log: console.log };
  const capture = (...items: unknown[]) => observed.push(items.map(x => x instanceof Error ? x.stack || x.message : typeof x === "string" ? x : JSON.stringify(x)).join(" "));
  const adapter = new CapturingTelemetryAdapter();
  const previous = setTelemetryAdapter(adapter);
  const errors: string[] = [];
  console.warn = capture; console.error = capture; console.log = capture;
  try {
    assert.equal(await T.recordingStarted(), false);
    const get = new NextRequest("http://localhost/api/reading-reports");
    get.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT);
    assert.deepEqual(await (await R.GET(get)).json(), { kept:false, fixed:{documents:[],people:[]} });
    for (const about of [{documentId:docs.shield},{personId:F.WEIJIE},{documentId:docs.other},{personId:F.OTHER_PERSON}]) {
      const req = new NextRequest("http://localhost/api/reading-reports", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({...about,kind:"something_else",message:mark}) });
      req.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT);
      const response = await R.POST(req), body = await response.json();
      if (response.status !== 503 || body.code !== "reading_reports_unavailable" || body.error !== "Reports aren’t available just now. Please try again later." || body.ok === true) errors.push("incorrect unavailable result, status="+response.status);
    }
    assert.equal(await T.recordingStarted(), false, "reporting must not create schema");
    const table = await rows<{present:boolean}>("SELECT to_regclass('public.reading_problem_reports') IS NOT NULL AS present");
    assert.equal(table[0].present, false);
    await new Promise(resolve => setImmediate(resolve));
    const emitted = observed.join(" ") + JSON.stringify(adapter.events);
    for (const value of [mark,F.ACCOUNT,docs.shield,F.WEIJIE,docs.other,F.OTHER_PERSON]) if (emitted.includes(value)) errors.push("sensitive synthetic marker/identifier emitted");
  } finally {
    console.warn=old.warn; console.error=old.error; console.log=old.log;
    setTelemetryAdapter(previous);
  }
  assert.deepEqual(errors, [], "unavailable route must refuse without logging or false success");
});

test("starting makes the tables of the migration file, closed to browsers; starting twice is harmless", async () => {
  const strip = (s: string) => s.replace(/--.*$/gm, "").replace(/\s+/g, " ").trim();
  assert.equal(strip(T.READING_QUALITY_DDL), strip(readFileSync("sql/reading-quality.sql", "utf8")));
  await T.startRecording(); await T.startRecording();
  // Simulate an older installation, then explicitly re-run the idempotent admin upgrade.
  await db.exec("ALTER TABLE input_outcomes DROP CONSTRAINT input_outcomes_outcome_check; ALTER TABLE input_outcomes ADD CONSTRAINT input_outcomes_outcome_check CHECK (outcome IN ('answered','not_found','asked_back','saved','refused','failed'));");
  await T.startRecording(); await T.startRecording();
  await db.query("INSERT INTO input_outcomes(account_id,input,place,outcome) VALUES($1,'question','ask','cancelled')",[F.ACCOUNT]);
  await db.query("DELETE FROM input_outcomes WHERE account_id=$1 AND outcome='cancelled'",[F.ACCOUNT]);
  assert.equal(await T.recordingStarted(), true);
  for (const t of ["reading_report_cards", "reading_problem_reports", "household_reading_choices", "reading_layouts", "feedback_notes", "input_outcomes"]) {
    assert.deepEqual(await rows("SELECT relrowsecurity AS rls, has_table_privilege('authenticated', oid, 'SELECT') AS seen FROM pg_class WHERE oid=$1::regclass", [t]), [{ rls: true, seen: false }], t);
  }
});

test("a document read for real leaves one card, in codes only, replaced when it is read again", async () => {
  await readAgain("shield", F.MEILING);
  await readAgain("shield", F.MEILING);
  const cards = await rows<Record<string, unknown>>("SELECT * FROM reading_report_cards");
  assert.equal(cards.length, 1);
  const [c] = cards;
  assert.equal(c.policy_id, docs.shield); assert.equal(c.file_kind, "pdf"); assert.ok(Number(c.page_count) > 0);
  const { isReadingProblem } = await import("@/lib/reading-quality/problems");
  assert.ok((c.problems as string[]).every(isReadingProblem));
  assert.deepEqual(Object.keys(c).sort(), ["account_id", "file_kind", "outcome", "page_count", "policy_id", "problems", "read_at", "scanned_pages"], "no column for a name, a figure or wording");
});

test("a document that can't be opened leaves a card saying so", async () => {
  const { savePolicyFile } = await import("@/lib/storage");
  const { processPolicy } = await import("@/lib/rag/ingest");
  const id = F.uuid(900); docs.broken = id;
  const storageKey = await savePolicyFile({ accountId: F.ACCOUNT, familyMemberId: F.MEILING, policyId: id, filename: "broken.pdf", bytes: new TextEncoder().encode("%PDF-1.7\nnot really a pdf") });
  await db.query("INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,file_hash,processing_status,quarantine_status) VALUES($1,$2,$3,'broken.pdf',$4,'sha256:broken','queued','scan_clean')", [id, F.ACCOUNT, F.MEILING, storageKey]);
  await assert.rejects(processPolicy({ accountId: F.ACCOUNT, familyMemberId: F.MEILING, policyId: id, storageKey, linkUploadMember: true }));
  assert.deepEqual(await rows("SELECT outcome, file_kind, problems FROM reading_report_cards WHERE policy_id=$1", [id]), [{ outcome: "not_read", file_kind: "pdf", problems: ["not_read"] }]);
});

const bad = { outcome: "read" as const, fileKind: "pdf" as const, pageCount: 2, scannedPages: 0, problems: ["insurer" as const] };
const layouts = () => rows<{ policy_id: string; layout: string }>("SELECT policy_id::text, layout FROM reading_layouts ORDER BY policy_id, page_number");

test("no layout is kept unless it is offered AND the owner said yes to this wording AND the reading had a problem", async () => {
  await S.saveReportCard(F.ACCOUNT, docs.shield, bad, true);
  assert.equal((await layouts()).length, 0, "nobody said yes");
  await S.chooseSharing(F.ACCOUNT, true);
  await S.saveReportCard(F.ACCOUNT, docs.shield, bad, false);
  assert.equal((await layouts()).length, 0, "not offered");
  await S.saveReportCard(F.ACCOUNT, docs.shield, bad);
  assert.equal((await layouts()).length, 0, "not offered by the deployment's own settings today");
  await S.saveReportCard(F.ACCOUNT, docs.shield, { ...bad, problems: [] }, true);
  assert.equal((await layouts()).length, 0, "read with no problem");
  await db.query("UPDATE household_reading_choices SET wording_version='older'");
  await S.saveReportCard(F.ACCOUNT, docs.shield, bad, true);
  assert.equal((await layouts()).length, 0, "a yes to older wording doesn't count");
  await S.chooseSharing(F.ACCOUNT, true);
  await S.saveReportCard(F.OTHER_ACCOUNT, docs.other, bad, true);
  assert.equal((await layouts()).length, 0, "another household's yes doesn't count");
});

test("a kept layout holds no name, number or product of the document; a clean re-read removes it", async () => {
  await S.saveReportCard(F.ACCOUNT, docs.shield, bad, true);
  const kept = await layouts();
  assert.ok(kept.length > 0 && kept.every((l) => l.policy_id === docs.shield));
  const text = kept.map((l) => l.layout).join("\n");
  const printed = (await rows<{ text: string }>("SELECT text FROM policy_pages WHERE policy_id=$1", [docs.shield])).map((p) => p.text).join("\n");
  assert.match(printed, /Tan Mei Ling|TAN MEI LING/); assert.match(printed, /ShieldCare/i);
  assert.doesNotMatch(text, /mei|ling|\btan\b|shieldcare|[0-8]/i);
  assert.match(text, /insured|policy|benefit/i, "the labels stay, or it would be no use");
  await S.saveReportCard(F.ACCOUNT, docs.shield, { ...bad, problems: [] }, true);
  assert.equal((await layouts()).length, 0);
  // A name the family goes by is hidden too, even one that is also a kept label.
  await db.query("UPDATE family_members SET preferred_name='Policy' WHERE id=$1", [F.MEILING]);
  await S.saveReportCard(F.ACCOUNT, docs.shield, bad, true);
  await db.query("UPDATE family_members SET preferred_name=NULL WHERE id=$1", [F.MEILING]);
  assert.doesNotMatch((await layouts()).map((l) => l.layout).join("\n"), /\bpolicy\b/i);
  await S.saveReportCard(F.ACCOUNT, docs.shield, { ...bad, problems: [] }, true);
  // The benefit table is read last: a problem found then is added to the card and keeps the layout too.
  await S.addReadingProblems(F.ACCOUNT, docs.shield, ["benefit_amount", "benefit_amount"], true);
  assert.deepEqual(await rows("SELECT problems FROM reading_report_cards WHERE policy_id=$1", [docs.shield]), [{ problems: ["benefit_amount"] }]);
  assert.ok((await layouts()).length > 0);
});

test("turning it off deletes every layout of that household at once, and none is kept after", async () => {
  await S.chooseSharing(F.OTHER_ACCOUNT, true);
  await S.saveReportCard(F.OTHER_ACCOUNT, docs.other, bad, true);
  await S.chooseSharing(F.ACCOUNT, false);
  const left = await layouts();
  assert.ok(left.length > 0 && left.every((l) => l.policy_id === docs.other), "the other household's stay");
  await S.saveReportCard(F.ACCOUNT, docs.shield, bad, true);
  assert.ok((await layouts()).every((l) => l.policy_id === docs.other));
});

test("a report is kept for a document or person of the sender's own household only, and its words are never logged", async () => {
  const R = await import("@/app/api/reading-reports/route");
  const { requireCurrentUser } = await import("@/lib/auth/session");
  const user = await requireCurrentUser();
  await db.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'member') ON CONFLICT DO NOTHING", [F.ACCOUNT, user.id]);
  const { ACTIVE_HOUSEHOLD_COOKIE } = await import("@/lib/auth/request-context");
  const post = async (body: unknown) => {
    const req = new NextRequest("http://localhost/api/reading-reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    req.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT);
    return (await R.POST(req)).status;
  };
  const get = new NextRequest("http://localhost/api/reading-reports"); get.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT);
  assert.equal((await (await R.GET(get)).json()).kept, true, "the form may say how long a note is kept");
  noted.length = 0;
  assert.equal(await post({ documentId: docs.shield, kind: "wrong_amount", message: "Private words here" }), 200);
  assert.equal(await post({ personId: F.WEIJIE, kind: "missing_benefit" }), 200);
  assert.equal(await post({ documentId: docs.other, kind: "wrong_amount" }), 404, "another household's document");
  assert.equal(await post({ personId: F.OTHER_PERSON, kind: "wrong_amount" }), 404, "another household's person");
  for (const b of [{}, { documentId: docs.shield }, { documentId: docs.shield, personId: F.WEIJIE, kind: "wrong_date" }, { documentId: docs.shield, kind: "something_else", message: " " }, { documentId: docs.shield, kind: "wrong_date", message: "x".repeat(1001) }, { documentId: "nope", kind: "wrong_date" }])
    assert.equal(await post(b), 400, JSON.stringify(b).slice(0, 60));
  assert.equal(noted.some((l) => l.includes("Private words")), false);
  assert.deepEqual(await rows("SELECT account_id::text, kind, message, status FROM reading_problem_reports ORDER BY created_at"), [
    { account_id: F.ACCOUNT, kind: "wrong_amount", message: "Private words here", status: "open" }, { account_id: F.ACCOUNT, kind: "missing_benefit", message: "", status: "open" }]);
});

test("a report-store failure never leaks private exception details or confirms a report was sent", async () => {
  const R = await import("@/app/api/reading-reports/route");
  const { ACTIVE_HOUSEHOLD_COOKIE } = await import("@/lib/auth/request-context");
  const { REPORT_UNAVAILABLE_CODE, REPORT_UNAVAILABLE_MESSAGE } = await import("@/lib/reading-quality/problems");
  const privateMarker = "SYNTHETIC_PRIVATE_REPORT_DB_EXCEPTION_42";
  assert.equal(await T.recordingStarted(), true);
  const countBefore = (await rows("SELECT 1 FROM reading_problem_reports")).length;
  // This is the disposable in-process PGlite fixture, not a production migration.
  await db.exec("CREATE FUNCTION synthetic_report_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_PRIVATE_REPORT_DB_EXCEPTION_42'; END; $$; CREATE TRIGGER synthetic_report_failure BEFORE INSERT ON reading_problem_reports FOR EACH ROW EXECUTE FUNCTION synthetic_report_failure();");
  const errors: string[] = [], oldError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.map(String).join(" ")); };
  noted.length = 0;
  try {
    const req = new NextRequest("http://localhost/api/reading-reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ documentId: docs.shield, kind: "wrong_amount", message: privateMarker }) });
    req.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT);
    const res = await R.POST(req);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { code: REPORT_UNAVAILABLE_CODE, error: REPORT_UNAVAILABLE_MESSAGE });
    assert.equal((await rows("SELECT 1 FROM reading_problem_reports")).length, countBefore);
    const logs = noted.concat(errors).join("\n");
    for (const forbidden of [privateMarker, F.ACCOUNT, docs.shield]) assert.ok(!logs.includes(forbidden));
  } finally {
    console.error = oldError;
    await db.exec("DROP TRIGGER synthetic_report_failure ON reading_problem_reports; DROP FUNCTION synthetic_report_failure();");
  }
});

test("the admin list ranks by households, and Fixed tells that household until the document is read again", async () => {
  const A = await import("@/lib/admin/reading-problems");
  const admin = { id: "71000000-0000-4000-8000-0000000000aa", email: "owner@example.com" };
  await S.saveReportCard(F.ACCOUNT, docs.shield, { ...bad, problems: ["insurer", "premium"] });
  await S.saveReportCard(F.ACCOUNT, docs.term, { ...bad, fileKind: "scan", problems: ["premium"] });
  await S.saveReportCard(F.ACCOUNT, docs.broken, { ...bad, problems: ["premium"] });
  await S.saveReportCard(F.OTHER_ACCOUNT, docs.other, { ...bad, problems: ["insurer"] });
  const v = await A.readReadingProblems(); assert.ok(v.started);
  assert.deepEqual(v.problems.map((p) => [p.code, p.households, p.documents]), [["insurer", 2, 2], ["premium", 1, 3]]);
  assert.deepEqual(v.problems[1].fileKinds, [{ kind: "pdf", documents: 2 }, { kind: "scan", documents: 1 }]);
  assert.equal(v.documents, 4); assert.equal(v.clean, 0); assert.equal(v.openReports, 2);
  const report = v.reports.find((r) => r.documentId === docs.shield)!;
  assert.deepEqual(await S.fixedReports(F.ACCOUNT), { documents: [], people: [] });
  assert.equal((await A.settleReport(report.id, "fixed", admin)).ok, true);
  assert.equal((await A.settleReport(report.id, "deleted", admin)).ok, false);
  assert.equal((await A.settleReport(F.uuid(1), "fixed", admin)).ok, false, "no such report");
  assert.deepEqual(await S.fixedReports(F.ACCOUNT), { documents: [docs.shield], people: [] });
  assert.deepEqual(await S.fixedReports(F.OTHER_ACCOUNT), { documents: [], people: [] });
  const aboutWeiJie = v.reports.find((r) => r.documentId === null)!;
  assert.equal((await A.settleReport(aboutWeiJie.id, "fixed", admin)).ok, true);
  await readAgain("shield", F.MEILING);
  assert.deepEqual(await S.fixedReports(F.ACCOUNT), { documents: [], people: [F.WEIJIE] }, "read again: nothing more to say about it");
  await readAgain("term", F.WEIJIE);
  assert.deepEqual(await S.fixedReports(F.ACCOUNT), { documents: [], people: [] }, "one of that person's documents was read again");
  await S.saveReportCard(F.OTHER_ACCOUNT, docs.other, { ...bad, problems: ["insurer"] });
});

test("the sharing choice: a member can't change it, and nobody can say yes while it isn't offered", async () => {
  const C = await import("@/app/api/household/reading-choice/route");
  const { ACTIVE_HOUSEHOLD_COOKIE } = await import("@/lib/auth/request-context");
  const put = async (share: unknown) => {
    const req = new NextRequest("http://localhost/api/household/reading-choice", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ share }) });
    req.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT);
    return (await C.PUT(req)).status;
  };
  const get = async () => { const req = new NextRequest("http://localhost/api/household/reading-choice"); req.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT); return (await C.GET(req)).json(); };
  assert.equal(await put(true), 403, "a member");
  const role = (r: string) => db.query("UPDATE household_members SET role=$2 WHERE household_id=$1 AND user_id<>$1", [F.ACCOUNT, r]);
  await db.query("UPDATE household_members SET role='member' WHERE household_id=$1", [F.ACCOUNT]); await role("owner");
  assert.deepEqual(await get(), { offered: false, share: false });
  assert.equal(await put("yes"), 400); assert.equal(await put(true), 503, "the notice isn't published");
  await S.chooseSharing(F.ACCOUNT, true);
  assert.deepEqual(await get(), { offered: true, share: true }, "a yes can always be taken back");
  assert.equal(await put(false), 200);
  assert.deepEqual(await get(), { offered: false, share: false });
});

test("a deleted document is no longer counted and keeps nothing new", async () => {
  await db.query("UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=$1", [docs.term]);
  await db.query("DELETE FROM reading_report_cards WHERE policy_id=$1", [docs.term]);
  await S.saveReportCard(F.ACCOUNT, docs.term, bad, true);
  assert.equal((await rows("SELECT 1 FROM reading_report_cards WHERE policy_id=$1", [docs.term])).length, 0);
  assert.equal(await S.saveProblemReport(F.ACCOUNT, { documentId: docs.term }, "wrong_date", ""), "not_found");
});

test("reports go after 90 days, layouts and cards after 180", async () => {
  await db.query("UPDATE reading_problem_reports SET created_at=now()-interval '91 days' WHERE policy_id IS NOT NULL");
  await S.chooseSharing(F.OTHER_ACCOUNT, true); await S.saveReportCard(F.OTHER_ACCOUNT, docs.other, bad, true);
  await db.query("UPDATE reading_layouts SET created_at=now()-interval '181 days' WHERE page_number=1");
  const beforeCount = (await layouts()).length, cards = (await rows("SELECT 1 FROM reading_report_cards")).length;
  await S.forgetOldReadingRecords();
  assert.equal((await rows("SELECT 1 FROM reading_problem_reports")).length, 1);
  assert.equal((await layouts()).length, beforeCount - 1);
  assert.equal((await rows("SELECT 1 FROM reading_report_cards")).length, cards);
  await db.query("UPDATE reading_report_cards SET read_at=now()-interval '181 days' WHERE policy_id=$1", [docs.other]);
  await S.forgetOldReadingRecords();
  assert.equal((await rows("SELECT 1 FROM reading_report_cards")).length, cards - 1);
});

test("layouts kept under a wording the owner's yes no longer covers go with the next daily pass (Critic)", async () => {
  await S.chooseSharing(F.OTHER_ACCOUNT, true); await S.saveReportCard(F.OTHER_ACCOUNT, docs.other, () => bad, true);
  assert.ok((await rows("SELECT 1 FROM reading_layouts WHERE account_id=$1", [F.OTHER_ACCOUNT])).length > 0);
  await db.query("UPDATE household_reading_choices SET wording_version='older' WHERE account_id=$1", [F.OTHER_ACCOUNT]);
  await S.forgetOldReadingRecords();
  assert.equal((await rows("SELECT 1 FROM reading_layouts WHERE account_id=$1", [F.OTHER_ACCOUNT])).length, 0);
});

test("making the card can't fail an upload (Critic)", async () => {
  await S.saveReportCard(F.OTHER_ACCOUNT, docs.other, () => { throw new Error("x"); });
});

test("one household can't fill the table", async () => {
  for (let i = 0; i < S.MAX_REPORTS_PER_DAY; i++) await S.saveProblemReport(F.ACCOUNT, { personId: F.MEILING }, "wrong_date", "");
  assert.equal(await S.saveProblemReport(F.ACCOUNT, { personId: F.MEILING }, "wrong_date", ""), "too_many");
  assert.equal(await S.saveProblemReport(F.OTHER_ACCOUNT, { personId: F.OTHER_PERSON }, "wrong_date", ""), "saved", "another household can still report");
});

test("feedback: any member's note is kept without its words being logged, shown in admin, marked done, and gone after 90 days", async () => {
  const R = await import("@/app/api/feedback/route"), A = await import("@/lib/admin/feedback"), W = await import("@/lib/feedback/store");
  const { ACTIVE_HOUSEHOLD_COOKIE } = await import("@/lib/auth/request-context");
  const req = (init: { method: string; body?: string }) => { const r = new NextRequest("http://localhost/api/feedback", init); r.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, F.ACCOUNT); return r; };
  const post = async (body: unknown) => (await R.POST(req({ method: "POST", body: JSON.stringify(body) }))).status;
  assert.deepEqual(await (await R.GET(req({ method: "GET" }))).json(), { open: true });
  noted.length = 0;
  assert.equal(await post({ kind: "idea", message: "  Remind me before renewals  " }), 200);
  for (const b of [{}, { kind: "idea" }, { kind: "idea", message: "  " }, { kind: "rude", message: "x" }, { kind: "like", message: "x".repeat(2001) }]) assert.equal(await post(b), 400);
  assert.equal(noted.some((l) => l.includes("Remind me")), false);
  assert.equal(await W.saveFeedback(F.OTHER_ACCOUNT, "like", "Clear answers"), "saved");
  const view = await A.readFeedback();
  assert.ok(view.open); assert.equal(view.total, 2); assert.equal(view.households, 2); assert.equal(view.unread, 2);
  const mine = view.notes.find((n) => n.householdId === F.ACCOUNT)!;
  assert.equal(mine.message, "Remind me before renewals"); assert.equal(mine.kind, "An idea");
  const admin = { id: F.uuid(990), email: "admin@example.com" };
  assert.equal((await A.markFeedback(mine.id, "done", admin)).ok, true);
  assert.equal((await A.markFeedback("------------------------------------", "done", admin)).ok, false);
  const after = await A.readFeedback(); assert.ok(after.open); assert.equal(after.unread, 1); assert.equal(after.notes[1].id, mine.id, "open ones first");
  for (let i = 1; i < W.MAX_FEEDBACK_PER_DAY; i++) await W.saveFeedback(F.ACCOUNT, "idea", "x");
  assert.equal(await post({ kind: "idea", message: "one more" }), 429);
  await db.query("UPDATE feedback_notes SET created_at=now()-interval '91 days' WHERE account_id=$1", [F.ACCOUNT]);
  await W.forgetOldFeedback();
  assert.deepEqual(await rows("SELECT account_id::text FROM feedback_notes"), [{ account_id: F.OTHER_ACCOUNT }]);
});

test("how an input went: the answer's kinds and the response's status, never a word of it", () => {
  const q = (answer: object, before: object = {}, after: object = {}) => I.questionOutcome(answer, before, after);
  assert.deepEqual(q({ mode: "answer", statements: [{ kind: "amount" }, { kind: "not_found" }] }), { outcome: "answered", problems: [] });
  assert.equal(q({ mode: "answer", statements: [{ kind: "not_found" }] }).outcome, "not_found");
  assert.equal(q({ mode: "answer", confidence: "insufficient_evidence", questions: [] }).outcome, "not_found");
  assert.equal(q({ mode: "fact_finding", questions: [{}] }).outcome, "asked_back");
  assert.equal(q({ mode: "answer", questions: [] }).outcome, "answered");
  const before = { simpleChat: { turns: [{ report: { dropped: [{}] } }] } };
  assert.deepEqual(q({}, before, { simpleChat: { turns: [{ report: { dropped: [{ notFit: true }], sentencesLeftOut: ["x"] } }], superseded: ["a"] } }).problems, ["wording_removed", "earlier_answer_replaced"]);
  assert.deepEqual(q({}, before, { simpleChat: { turns: [{ report: { dropped: [{}] } }] } }).problems, ["amount_removed"]);
  assert.deepEqual(q({ bottomLine: "Hospital cash is covered. I\u2019ve left out an amount I couldn\u2019t match to your documents." }, before, before).problems, ["amount_removed"], "the older checker says so only in the answer (TE2)");
  assert.deepEqual(q({}, before, before).problems, [], "a turn that ran no checks doesn't repeat the last one's");
  assert.deepEqual([200, 202, 400, 409, 429, 500, 503, 401, 403, 404, 302].map(I.outcomeOf), ["saved", "saved", "refused", "refused", "refused", "failed", "failed", null, null, null, null]);
});

test("a typed detail is recorded for the caller's own household only once membership is checked, and holds none of it", async () => {
  await db.query("DELETE FROM input_outcomes");
  const R = await import("@/app/api/family/route"), C = await import("@/app/api/chat/route");
  const { ACTIVE_HOUSEHOLD_COOKIE } = await import("@/lib/auth/request-context");
  await db.query("UPDATE household_members SET role='owner' WHERE household_id=$1", [F.ACCOUNT]);
  const req = (path: string, body: unknown, household = F.ACCOUNT) => { const r = new NextRequest(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); r.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, household); return r; };
  assert.equal((await R.POST(req("/api/family", { displayName: "Tan Mei Ling", relationship: "" }))).status, 400);
  assert.ok((await R.POST(req("/api/family", { displayName: "Lim Jun Hao", relationship: "Cousin" }))).ok);
  assert.equal((await C.POST(req("/api/chat", { familyMemberId: null, question: "What is Mei Ling covered for?" }))).status, 400);
  const kept = await rows("SELECT account_id::text, input, place, outcome, problems FROM input_outcomes ORDER BY created_at");
  assert.deepEqual(kept, [["detail", "family", "refused"], ["detail", "family", "saved"], ["question", "ask", "refused"]].map(([input, place, outcome]) => ({ account_id: F.ACCOUNT, input, place, outcome, problems: [] })));
});

test("a saved answer leaves one record; the conversation is saved whether or not records can be kept", async () => {
  await db.query("DELETE FROM input_outcomes");
  const C = await import("@/lib/chat/store");
  const ask = async (words: string) => {
    const conversation = await C.openConversation({ accountId: F.ACCOUNT, memberId: F.MEILING, title: words });
    const token = await C.historyToken(F.ACCOUNT, F.MEILING);
    await C.saveTurn({ conversation, token, state: conversation.state, message: words, answer: { mode: "answer", summary: "Not found in the documents you uploaded.", details: [], claimItems: [], nextSteps: [], confidence: "insufficient_evidence", citations: [], disclaimer: "", claimSessionId: null, questions: [], knownFacts: [], missingFacts: [] } });
  };
  await ask("Is my spectacles repair covered?");
  assert.deepEqual(await rows("SELECT input, outcome FROM input_outcomes"), [{ input: "question", outcome: "not_found" }]);
  await db.query("ALTER TABLE input_outcomes RENAME TO input_outcomes_away");
  noted.length = 0;
  await ask("Another question");
  assert.equal(noted.length, 0);
  await db.query("ALTER TABLE input_outcomes_away RENAME TO input_outcomes");
});

test("a record never fails or holds up what it records, and a page's own request is no input (Critic on #1582)", async () => {
  await db.query("DELETE FROM input_outcomes");
  for (const [answer, before, after] of [[{}, null, {}], [{ statements: [null] }, {}, {}], [{}, {}, { simpleChat: { turns: [{ report: { dropped: {} } }] } }]]) await I.recordQuestion(F.ACCOUNT, answer as never, before as never, after as never);
  assert.equal((await rows("SELECT 1 FROM input_outcomes")).length, 0);
  const { pool } = await import("@/lib/db/client"), real = pool.query, started = Date.now();
  (pool as { query: unknown }).query = () => new Promise(() => undefined);
  try { await I.recordInput(F.ACCOUNT, "question", "ask", "answered"); } finally { (pool as { query: unknown }).query = real; }
  assert.ok(Date.now() - started < I.RECORD_WAIT_MS + 500);
  const { notAnInput, recordedRequest } = await import("@/lib/inputs/context");
  const handler = (auto: boolean) => I.recorded("detail", "cover", async () => { recordedRequest.getStore()!.householdId = F.ACCOUNT; if (auto) notAnInput(); return new Response("{}"); });
  await handler(true)(); assert.equal((await rows("SELECT 1 FROM input_outcomes")).length, 0);
  await handler(false)(); assert.equal((await rows("SELECT 1 FROM input_outcomes")).length, 1);
  const { anotherHouseholdIsOpen } = await import("@/lib/household/shown-household");
  await I.recorded("detail", "family", async () => { recordedRequest.getStore()!.householdId = F.ACCOUNT; return anotherHouseholdIsOpen(F.ACCOUNT, F.OTHER_ACCOUNT)!; })();
  assert.equal((await rows("SELECT 1 FROM input_outcomes")).length, 1, "a change meant for another household is not this one's");
  const ledger = await import("node:fs").then((fs) => fs.readFileSync("app/api/ledger/route.ts", "utf8"));
  assert.match(ledger, /body\?\.action==="read"\)\{\s*notAnInput\(\);/, "Coverage asks for this by itself on opening");
});

test("admin: every input and how it went, problems by households, and whether a live fix made one rarer", async () => {
  const A = await import("@/lib/admin/inputs");
  await db.query("DELETE FROM input_outcomes");
  const add = (account: string, input: string, place: string, outcome: string, daysAgo: number, times = 1, problems: string[] = []) => db.query(
    "INSERT INTO input_outcomes(account_id,input,place,outcome,problems,created_at) SELECT $1,$2,$3,$4,$5::text[],now()-make_interval(days=>$6) FROM generate_series(1,$7::int)", [account, input, place, outcome, problems, daysAgo, times]);
  // Before the fix 5 of 10 questions found nothing; since, 2 of 12.
  await add(F.ACCOUNT, "question", "ask", "answered", 20, 5); await add(F.ACCOUNT, "question", "ask", "not_found", 20, 5);
  await add(F.ACCOUNT, "question", "ask", "answered", 3, 10, ["amount_removed"]); await add(F.OTHER_ACCOUNT, "question", "ask", "not_found", 3, 2);
  await add(F.ACCOUNT, "correction", "benefit", "saved", 2, 3); await add(F.ACCOUNT, "detail", "family", "refused", 45, 9);
  const since = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
  const v = await A.readInputs([{ problem: "question.ask.not_found", what: "Said more plainly.", state: "live", since }, { problem: "answer.amount_removed", what: "x", state: "fixing", since }, { problem: "detail.family.refused", what: "x", state: "live", since }]);
  assert.ok(v.started);
  const q = v.inputs.find((i) => i.input === "Questions")!;
  assert.equal(q.total, 22); assert.equal(q.well, 15);
  assert.deepEqual(q.outcomes, [{ label: "Answered", count: 15 }, { label: "Not in their documents", count: 7 }]);
  const top = v.problems.filter((p) => !p.key.startsWith("reading."))[0];
  assert.equal(top.key, "question.ask.not_found"); assert.equal(top.households, 2); assert.equal(top.times, 7); assert.equal(top.trend, "down"); assert.equal(v.problems.find((p) => p.key === "correction.benefit.saved")?.trend, "few");
  assert.equal(top.fix?.verdict, "rarer"); assert.equal(top.fix?.before, 0.5);
  assert.equal(v.problems.find((p) => p.key === "answer.amount_removed")?.fix?.verdict, undefined);
  assert.equal(v.problems.find((p) => p.key === "correction.benefit.saved")?.label, "People corrected a benefit");
  assert.deepEqual(v.settled.map((p) => [p.key, p.fix?.verdict]), [["detail.family.refused", "too_early"]], "not seen in 30 days");
  assert.equal(v.problems.find((p) => p.key === "answer.amount_removed")?.trend, "up", "none of 10 earlier questions, 10 of the 12 since");
  await db.query("DELETE FROM input_outcomes WHERE created_at < now() - interval '15 days'");
  const fresh = await A.readInputs([]);
  assert.ok(fresh.started);
  assert.equal(fresh.problems.find((p) => p.key === "answer.amount_removed")?.trend, "few", "nothing earlier to compare with (TE2)");
  const { PROBLEM_FIXES } = await import("@/lib/inputs/fixes");
  for (const f of PROBLEM_FIXES) { assert.ok(A.problemLabel(f.problem), f.problem); assert.match(f.since, /^\d{4}-\d{2}-\d{2}$/); }
  await add(F.ACCOUNT, "detail", "family", "saved", 181);
  const n = (await rows("SELECT 1 FROM input_outcomes")).length;
  await I.forgetOldInputRecords();
  assert.equal((await rows("SELECT 1 FROM input_outcomes")).length, n - 1);
});

test("terminal chat outcomes are one per attempt, including neutral cancellation, preparation failure and healing", async () => {
  const C = await import("@/lib/chat/store");
  const J = await import("@/lib/chat/jobs");
  const { pool } = await import("@/lib/db/client");
  const { enqueueJob } = await import("@/lib/jobs/queue");
  await db.query("DELETE FROM input_outcomes");
  await C.ensureChatSchema();
  const own = F.ACCOUNT, other = F.OTHER_ACCOUNT;
  const outcomes = () => rows("SELECT outcome FROM input_outcomes WHERE account_id=$1 AND input='question' ORDER BY created_at,id", [own]);
  const seed = async () => {
    const [r] = await rows<{id:string}>("INSERT INTO chat_analysis_jobs(account_id,request_json) VALUES($1,$2::jsonb) RETURNING id", [own, JSON.stringify({accountId: own, familyMemberId: F.MEILING, question: "Synthetic question"})]);
    return r.id;
  };
  const cancelled = await seed();
  await J.cancelChatJob(other, cancelled);
  assert.equal((await J.getChatJob(own, cancelled))?.status, "queued");
  await J.cancelChatJob(own, cancelled); await J.cancelChatJob(own, cancelled);
  assert.deepEqual(await outcomes(), [{outcome:"cancelled"}]);
  assert.equal((await J.getChatJob(own, cancelled))?.status, "cancelled");

  const id = await seed();
  const {row:job} = await enqueueJob(pool, {jobType:J.CHAT_ANALYSIS_JOB_TYPE,idempotencyKey:id,accountId:own,payload:{chatJobId:id}});
  // Synthetic fault at preparation, no workflow/provider called. Other SQL runs on actual PGlite.
  const original = pool.query;
  const failPreparation = async (terminal:boolean) => {
    pool.query = (async (sql:string, params:unknown[]=[]) => {
      if (sql.includes("SELECT id,display_name,preferred_name,relationship FROM family_members")) {
        throw new Error(terminal ? "synthetic non-retryable preparation" : "synthetic network timeout");
      }
      return Reflect.apply(original,pool,[sql,params]);
    }) as typeof pool.query;
    try {
      await assert.rejects(J.processChatAnalysisJob({...job,attempt_count:1,max_attempts:5}), /synthetic/);
    } finally { pool.query=original; }
  };
  await failPreparation(false);
  assert.equal((await J.getChatJob(own,id))?.status,"queued");
  assert.deepEqual(await outcomes(), [{outcome:"cancelled"}]);
  await failPreparation(true);
  assert.equal((await J.getChatJob(own,id))?.status,"failed");
  await assert.rejects(J.processChatAnalysisJob(job));
  assert.deepEqual(await outcomes(), [{outcome:"cancelled"},{outcome:"failed"}]);

  // Explicit cancellation wins while the worker is handling a synthetic preparation error.
  const race = await seed();
  const {row:raceJob} = await enqueueJob(pool,{jobType:J.CHAT_ANALYSIS_JOB_TYPE,idempotencyKey:race,accountId:own,payload:{chatJobId:race}});
  pool.query = (async (sql:string, params:unknown[]=[]) => {
    if (sql.includes("SELECT id,display_name,preferred_name,relationship FROM family_members")) {
      await J.cancelChatJob(own,race);
      throw new Error("synthetic non-retryable preparation");
    }
    return Reflect.apply(original,pool,[sql,params]);
  }) as typeof pool.query;
  try { await assert.rejects(J.processChatAnalysisJob(raceJob), /synthetic/); }
  finally { pool.query=original; }
  assert.equal((await J.getChatJob(own,race))?.status,"cancelled");
  assert.deepEqual(await outcomes(), [{outcome:"cancelled"},{outcome:"failed"},{outcome:"cancelled"}]);

  const stale = await seed();
  await db.query("UPDATE chat_analysis_jobs SET updated_at=now()-interval '11 minutes' WHERE id=$1",[stale]);
  assert.equal(await J.getChatJob(other,stale),null);
  assert.equal((await J.getChatJob(own,stale))?.status,"failed");
  assert.equal((await J.getChatJob(own,stale))?.status,"failed");
  assert.deepEqual(await outcomes(), [{outcome:"cancelled"},{outcome:"failed"},{outcome:"cancelled"},{outcome:"failed"}]);
  assert.deepEqual(await rows("SELECT outcome FROM input_outcomes WHERE account_id=$1",[other]), []);
  assert.deepEqual(await rows("SELECT distinct place,problems FROM input_outcomes"), [{place:"ask",problems:[]}]);
});

test("synthetic improvement round ranks by households and judges only eligible outcomes", async () => {
  const A = await import("@/lib/admin/inputs");
  const { PROBLEM_FIXES } = await import("@/lib/inputs/fixes");
  await db.query("DELETE FROM input_outcomes");
  const add = async (account:string, outcome:import("@/lib/inputs/kinds").InputOutcome, n:number, problems:import("@/lib/inputs/kinds").AnswerProblem[] = []) => {
    for(let i=0;i<n;i++) await I.recordInput(account,"question","ask",outcome,problems);
  };
  // Existing offline fixtures cover two invented insurers across two households.
  const insurers = await rows<{insurer:string}>("SELECT insurer FROM policies WHERE id IN ($1,$2)",[docs.shield,docs.other]);
  assert.equal(new Set(insurers.map(r=>r.insurer)).size,2);
  // Synthetic counts from the actual recording service, no question, insurer or policy wording in the outcome rows.
  await add(F.ACCOUNT,"failed",8); await add(F.ACCOUNT,"answered",3,["amount_removed"]);
  await add(F.OTHER_ACCOUNT,"answered",1,["amount_removed"]);
  await add(F.ACCOUNT,"not_found",1); await add(F.OTHER_ACCOUNT,"not_found",1);
  await add(F.ACCOUNT,"cancelled",20);
  let view = await A.readInputs(PROBLEM_FIXES); assert.ok(view.started);
  const q = view.inputs.find(r=>r.input==="Questions")!;
  assert.equal(q.total,34); assert.equal(q.eligible,14); assert.equal(q.well,4);
  assert.equal(q.outcomes.find(r=>r.label==="Cancelled")?.count,20);
  assert.deepEqual(view.problems.filter(p=>p.key.startsWith("question.")||p.key.startsWith("answer.")).map(p=>[p.key,p.households,p.times]),
    [["answer.amount_removed",2,4],["question.ask.not_found",2,2],["question.ask.failed",1,8]]);
  // Register a general fixing/live rule in the existing registry interface, never change production registry.
  await db.query("DELETE FROM input_outcomes");
  await add(F.ACCOUNT,"not_found",5); await add(F.OTHER_ACCOUNT,"answered",5); await add(F.ACCOUNT,"cancelled",12);
  await db.query("UPDATE input_outcomes SET created_at=now()-interval '20 days'");
  await add(F.OTHER_ACCOUNT,"not_found",2); await add(F.ACCOUNT,"answered",7); await add(F.OTHER_ACCOUNT,"cancelled",20);
  const since = new Date(Date.now()-10*864e5).toISOString().slice(0,10);
  const fix:import("@/lib/inputs/fixes").ProblemFix = {problem:"question.ask.not_found",what:"Use the same preparation and terminal-result rule for every household.",state:"fixing",since};
  const fixLine = async (state:"fixing"|"live") => {
    const v=await A.readInputs([{...fix,state}]); assert.ok(v.started);
    return v.problems.find(p=>p.key===fix.problem)?.fix;
  };
  assert.equal((await fixLine("fixing"))?.verdict,undefined);
  assert.equal((await fixLine("live"))?.verdict,"too_early", "9 eligible post-fix inputs; cancellations cannot meet threshold");
  await add(F.OTHER_ACCOUNT,"answered",1);
  const rare=await fixLine("live"); assert.equal(rare?.verdict,"rarer"); assert.equal(rare?.before,.5); assert.equal(rare?.after,.2);
  await add(F.OTHER_ACCOUNT,"not_found",6);
  const worse=await fixLine("live"); assert.equal(worse?.verdict,"not_rarer"); assert.equal(worse?.after,.5);
  // Following pre-existing cascade regression verifies other household's outcome rows disappear on deletion.
});

test("deleting the household leaves nothing of it", async () => {
  await db.query("DELETE FROM accounts WHERE id=$1", [F.OTHER_ACCOUNT]);
  for (const t of ["reading_report_cards", "reading_problem_reports", "household_reading_choices", "reading_layouts", "feedback_notes", "input_outcomes"])
    assert.equal((await rows(`SELECT 1 FROM ${t} WHERE account_id=$1`, [F.OTHER_ACCOUNT])).length, 0, t);
});
