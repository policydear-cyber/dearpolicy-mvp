/** A premium that starts after today is the next premium, not today's cost (TE2 round 47 #1: a renewal notice printing
 * "Renewal premium from 1 February 2027: S$90.00 monthly (now: S$85.00)" replaced the S$85.00 paid now on Premiums in
 * December). Runs the real summarisePremiums against a real, disposable PostgreSQL for a made-up household:
 *   - while the schedule's started premium is on file, it is counted and the renewal's is named with its start, on
 *     Premiums and in chat's total (old workflow);
 *   - the renewal's premium is never taken for the policy's premium, whichever record was written last;
 *   - a policy whose only premium starts later keeps it (nothing to count in its place), as before;
 *   - a renewal whose start has passed is the current premium, as before;
 *   - a different policy number is a different policy: never held back.
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:upcoming-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("upcoming premium: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
delete process.env.DEARPOLICY_BENEFIT_TABLE;
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
// Dates far from today, so the test reads the same on any day it runs.
const PAST = "2020-02-01", FUTURE = "2099-02-01";

async function main() {
  const { query } = await import("@/lib/db/client");
  const { summarisePremiums } = await import("@/lib/policies/premium-summary");
  const { noteParts } = await import("@/lib/format/premium-note");
  const { premiumAnswer } = await import("@/lib/chat/premium-answer");
  const { withProvenanceScope, attachProvenance, verifyAnswerFigures } = await import("@/lib/chat/answer-verification");
  // The answer as the chat route checks it: every figure a sentence states must be bound to a printed row.
  const checked = (accountId: string, ask: () => ReturnType<typeof premiumAnswer>) => withProvenanceScope(async () => {
    const a = await ask();
    const answer = { summary: a.summary, details: a.details ?? [] } as Parameters<typeof attachProvenance>[0];
    await attachProvenance(answer, accountId);
    // ... and the answer gate keeps every sentence: nothing is cut as "an amount I couldn't match" (round 72: the rise was cut).
    const gate = { mode: "answer", summary: a.summary, details: [...(a.details ?? [])], citations: a.citations ?? [], nextSteps: [], claimItems: [], figureBindings: answer.figureBindings, computations: answer.computations, sourceHints: (answer as { sourceHints?: unknown }).sourceHints } as unknown as Parameters<typeof verifyAnswerFigures>[0];
    const problems = await verifyAnswerFigures(gate, { accountId, userText: "premium", report: true });
    return { a, text: [a.summary, ...(a.details ?? [])].join("\n"), bound: (answer.figureBindings ?? []).map((b) => [b.value, b.sentence]), problems: problems.map((p) => p.reason + " :: " + p.sentence) };
  });
  async function household(name: string) {
    const id = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, "Test household " + name]);
    const memberId = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'spouse') RETURNING id", [id, name])).rows[0].id;
    return { id, member: { id: memberId, display_name: name, preferred_name: null, relationship: "spouse" } };
  }
  async function doc(h: { id: string; member: { id: string } }, o: { product: string; number: string; role: string; start: string; amount: number; notes?: string }) {
    const pid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,file_hash)
      VALUES($1,$2,$3,$4,'Example Life Co',$5,'Critical illness',$6,$6,'ready','scan_clean',true,$7,95,$8,$9)`, [pid, h.id, h.member.id, o.product, o.number, `${pid}.pdf`, o.role, o.start, "sha256:" + pid]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, h.member.id, h.id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [h.id, pid, `${o.product}\nPolicy no. ${o.number}\nPremium: S$${o.amount.toFixed(2)} monthly`]);
    await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name,insurer,notes) VALUES($1,$2,$3,$4,'SGD','Monthly',$2,1,$5,$6,'Example Life Co',$7)",
      [h.id, pid, h.member.id, o.amount, o.number, o.product, o.notes ?? null]);
    return pid;
  }
  const accounts: string[] = [];
  try {
    for (const order of ["schedule first", "renewal first"] as const) {
      const h = await household("Lena " + order); accounts.push(h.id);
      const schedule = () => doc(h, { product: "Example CI Plan", number: "CI-77310", role: "personal_schedule", start: PAST, amount: 85 });
      const renewal = () => doc(h, { product: "Example CI Plan", number: "CI-77310", role: "renewal_statement", start: FUTURE, amount: 90 });
      if (order === "schedule first") { await schedule(); await renewal(); } else { await renewal(); await schedule(); }
      await test(`today's premium counts and next year's is named, not counted (${order})`, async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.items.map((i) => [i.amount, Math.round(i.annual)]), [[85, 1020]], JSON.stringify(s.items.map((i) => [i.amount, i.source_role])));
        assert.equal(Math.round(s.annual), 1020);
        assert.deepEqual((s.upcoming ?? []).map((i) => i.amount), [90]);
        assert.ok(s.note && noteParts(s.note).some((p) => p.names === "Example CI Plan at S$90.00 a month from 1 February 2099" && /^: it replaces the current premium from then\.$/.test(p.rest)), String(s.note));
        assert.deepEqual(s.missing, []);
      });
      await test(`chat's total is today's premium and names next year's with its start, bound to its page (${order})`, async () => {
        const { a, text, bound, problems } = await checked(h.id, () => premiumAnswer({ accountId: h.id, people: [h.member], question: "How much does Lena pay in premiums a year?" }));
        assert.deepEqual(problems, [], "the answer gate cut: " + JSON.stringify(problems));
        assert.match(a.summary, /S\$1,020/, text);
        assert.match(text, /Not included:[^\n]*Example CI Plan — its next premium, S\$90(?:\.00)? a month from 1 February 2099, which has not started yet/, text);
        assert.ok(!/S\$1,080/.test(text), text);
        // Bound to the renewal's printed row, so the answer checker keeps the line (TE2 on #1022: cut live as unmatched).
        assert.ok(bound.some(([v, sentence]) => v === 90 && /not started yet/.test(String(sentence))), JSON.stringify(bound));
      });
      await test(`a question about the plan says today's premium and the next one with its start (${order})`, async () => {
        const { text, bound, problems } = await checked(h.id, () => premiumAnswer({ accountId: h.id, people: [h.member], question: "How much will the Example CI Plan cost next year?" }));
        assert.deepEqual(problems, [], "the answer gate cut: " + JSON.stringify(problems));
        assert.match(text, /Example CI Plan premium is S\$1,020 a year/, text);
        assert.match(text, /From 1 February 2099 its premium is S\$90(?:\.00)? a month/, text);
        assert.ok(bound.some(([v, sentence]) => v === 90 && /From 1 February 2099 its premium is/.test(String(sentence))), JSON.stringify(bound));
      });
    }
    {
      // TE2 round 143 #5: the next premium keeps the MediSave part its notice prints, so it is not read as all cash.
      const h = await household("Mei"); accounts.push(h.id);
      await doc(h, { product: "Example Care Plan", number: "CI-44120", role: "personal_schedule", start: PAST, amount: 85 });
      await doc(h, { product: "Example Care Plan", number: "CI-44120", role: "renewal_statement", start: FUTURE, amount: 90, notes: "Renewal premium S$90.00, of which MediSave pays S$40.00" });
      await test("a next premium's MediSave part stays beside it in the note (round 143 #5)", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.ok(s.note && noteParts(s.note).some((p) => p.names === "Example Care Plan at S$90 a month from 1 February 2099 (of which MediSave pays S$40)"), String(s.note) + JSON.stringify([s.items.map((i) => [i.amount, i.product_name]), (s.upcoming ?? []).map((i) => [i.amount, i.medisave])]));
      });
    }
    {
      // The renewal's figure is cited on the page that prints it, never one where "90" is only part of another number
      // ("Ref 6290 1234"), even when the record says it was read from that page (Critic on #1024).
      const h = await household("Dee"); accounts.push(h.id);
      await doc(h, { product: "Example CI Plan", number: "CI-55120", role: "personal_schedule", start: PAST, amount: 85 });
      const renewal = await doc(h, { product: "Example CI Plan", number: "CI-55120", role: "renewal_statement", start: FUTURE, amount: 90 });
      await query("UPDATE policy_pages SET text=$2 WHERE policy_id=$1 AND page_number=1", [renewal, "Example CI Plan renewal notice\nPolicy no. CI-55120\nReference 6290 1234, printed 1990"]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,2,$3)", [h.id, renewal, "Renewal premium from 1 February 2099: S$90.00 monthly"]);
      await test("next year's premium is cited on the page that prints it as a figure", async () => {
        const { a, text, bound, problems } = await checked(h.id, () => premiumAnswer({ accountId: h.id, people: [h.member], question: "How much will the Example CI Plan cost next year?" }));
        assert.deepEqual(problems, [], "the answer gate cut: " + JSON.stringify(problems));
        assert.match(text, /From 1 February 2099 its premium is S\$90(?:\.00)? a month \(renewal notice, page 2\)/, text);
        assert.ok(a.citations.some((c) => c.policyId === renewal && c.pageStart === 2) && !a.citations.some((c) => c.policyId === renewal && c.pageStart === 1), JSON.stringify(a.citations));
        assert.ok(bound.some(([v, sentence]) => v === 90 && /From 1 February 2099 its premium is/.test(String(sentence))), JSON.stringify(bound));
      });
    }
    {
      // TE2 round 148 #1: a renewal beside a premium that only starts later keeps "replaces"; each is said by what it is.
      const h = await household("Noor"); accounts.push(h.id);
      await doc(h, { product: "Example CI Plan", number: "CI-77310", role: "personal_schedule", start: PAST, amount: 85 });
      await doc(h, { product: "Example CI Plan", number: "CI-77310", role: "renewal_statement", start: FUTURE, amount: 90 });
      await doc(h, { product: "Example Home Plan", number: "HM-11111", role: "personal_schedule", start: PAST, amount: 30 });
      await doc(h, { product: "Example Home Plan", number: "HM-99999", role: "renewal_statement", start: FUTURE, amount: 35 });
      await test("a renewal beside a premium that only starts later: each is said by what it is (round 148 #1)", async () => {
        const s = await summarisePremiums(h.id, h.member);
        const parts = noteParts(String(s.note));
        assert.ok(parts.some((p) => p.names === "Example CI Plan at S$90.00 a month from 1 February 2099" && p.rest === ": it replaces the current premium from then."), String(s.note));
        assert.ok(parts.some((p) => p.lead === "It also leaves out " && p.names === "Example Home Plan at S$35.00 a month from 1 February 2099" && p.rest === ": that premium starts after today."), String(s.note));
      });
    }
    {
      const h = await household("Ari"); accounts.push(h.id);
      await doc(h, { product: "Example Term", number: "TM-55001", role: "personal_schedule", start: FUTURE, amount: 40 });
      await test("a policy whose only premium starts later keeps it, as before", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.items.map((i) => i.amount), [40]);
        assert.equal(s.upcoming, undefined);
      });
    }
    {
      // TE2 round 101: a renewal notice alone, its record carrying the printed later start of its new premium. That premium
      // is next year's; today's is not on file, so nothing of it is counted now, and it is named with its start.
      const h = await household("Faye"); accounts.push(h.id);
      const pid = await doc(h, { product: "Example CI Care", number: "CI-70042", role: "renewal_statement", start: PAST, amount: 51 });
      await query("UPDATE premium_records SET period_start=$2 WHERE policy_id=$1", [pid, FUTURE]);
      await test("a renewal notice alone: its later premium is named with its start, never counted today", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.items.map((i) => i.amount), [], JSON.stringify(s.items.map((i) => i.amount)));
        assert.equal(Math.round(s.annual), 0);
        assert.deepEqual((s.upcoming ?? []).map((i) => i.amount), [51]);
        assert.ok(s.note && noteParts(s.note).some((p) => p.names === "Example CI Care at S$51.00 a month from 1 February 2099" && /starts after today/.test(p.rest)), String(s.note));
        assert.equal(s.laterOnly, true, "Premiums says no current premium was found (TE2 round 138 #1)");
      });
      // Beside it, a current premium left out because its frequency is unclear: a current premium is on file, so never
      // "No current premium could be confirmed" (Critic on #1336).
      const other = await doc(h, { product: "Example Accident Plan", number: "PA-31002", role: "personal_schedule", start: PAST, amount: 30 });
      await query("UPDATE premium_records SET frequency='Per instalment' WHERE policy_id=$1", [other]);
      await test("a later premium beside a current one left out for its unclear frequency: not later-only", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.unclear.map((i) => i.amount), [30], JSON.stringify({ unclear: s.unclear.map((i) => i.amount), items: s.items.map((i) => i.amount) }));
        assert.equal(s.laterOnly, undefined);
      });
    }
    {
      // TE2 round 124 #4: a renewal notice alone that prints its coming period's end too ("1 Jan to 31 Dec") is still next
      // year's premium, never today's.
      const h = await household("Hal"); accounts.push(h.id);
      const pid = await doc(h, { product: "Example Care Plan", number: "SH-70044", role: "renewal_statement", start: PAST, amount: 60 });
      await query("UPDATE premium_records SET period_start=$2, period_end=$3, payment_date=NULL WHERE policy_id=$1", [pid, FUTURE, "2100-01-31"]);
      await test("a renewal notice alone printing its coming period's start and end: named with its start, never counted today", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.items.map((i) => i.amount), [], JSON.stringify(s.items.map((i) => i.amount)));
        assert.deepEqual((s.upcoming ?? []).map((i) => i.amount), [60]);
      });
    }
    {
      // TE2 on #1306 (the real path): the reader stores only amount, currency and frequency, so the renewal notice's record
      // has no period; the notice's own document starts after today. Next year's premium, never today's.
      const h = await household("Jo"); accounts.push(h.id);
      await doc(h, { product: "Example Care Plan", number: "SH-70046", role: "renewal_statement", start: FUTURE, amount: 65 });
      await test("a renewal notice alone whose record prints no period and whose document starts after today: named, never counted", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.items.map((i) => i.amount), [], JSON.stringify(s.items.map((i) => i.amount)));
        assert.deepEqual((s.upcoming ?? []).map((i) => i.amount), [65]);
      });
    }
    {
      // Critic on #1306: the usual Shield pair, a schedule in force whose premium is only its printed line (no record) and a
      // renewal notice of the same number for the coming period. The schedule's premium is counted; the renewal is named.
      const h = await household("Ida"); accounts.push(h.id);
      const sid = await doc(h, { product: "Example Care Plan", number: "SH-70045", role: "personal_schedule", start: PAST, amount: 70 });
      await query("DELETE FROM premium_records WHERE policy_id=$1", [sid]);
      const rid = await doc(h, { product: "Example Care Plan", number: "SH-70045", role: "renewal_statement", start: PAST, amount: 75 });
      await query("UPDATE premium_records SET period_start=$2, period_end=$3 WHERE policy_id=$1", [rid, FUTURE, "2100-01-31"]);
      const cover = { product: "Example Care Plan", cover: "Example Care Plan", plan: null, policyNumber: "SH-70045", premium: 70, premiumFrequency: "Monthly", currency: "SGD", premiumCurrency: "SGD",
        premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: PAST, endDate: null, documentPeriodFrom: PAST, documentPeriodTo: null, documentKind: "personal_proof",
        source: { documentId: sid, page: 1 }, premiumSource: null, ended: false };
      await test("a schedule in force (printed line only) beside a renewal notice of the same number: the schedule counts, the renewal is named", async () => {
        const s = await summarisePremiums(h.id, h.member, { covers: [cover as never], today: Math.floor(Date.now() / 86_400_000) });
        assert.deepEqual(s.items.map((i) => i.amount), [70], JSON.stringify(s.items.map((i) => i.amount)));
        assert.deepEqual((s.upcoming ?? []).map((i) => i.amount), [75]);
      });
    }
    {
      // A payment record for a coming period (start and end printed) that is the policy's only premium is still counted.
      const h = await household("Gus"); accounts.push(h.id);
      const pid = await doc(h, { product: "Example Home Plan", number: "HM-70043", role: "premium_receipt", start: PAST, amount: 20 });
      await query("UPDATE premium_records SET period_start=$2, period_end=$3 WHERE policy_id=$1", [pid, FUTURE, "2100-01-31"]);
      await test("a payment record for a coming period, the policy's only premium, is counted as before (Critic on #1265)", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.items.map((i) => i.amount), [20], JSON.stringify(s.items.map((i) => i.amount)));
      });
    }
    {
      const h = await household("Bo"); accounts.push(h.id);
      await doc(h, { product: "Example CI Plan", number: "CI-88001", role: "personal_schedule", start: "2019-02-01", amount: 85 });
      await doc(h, { product: "Example CI Plan", number: "CI-88001", role: "renewal_statement", start: PAST, amount: 90 });
      await test("a renewal whose start has passed is the current premium, as before", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.ok(s.items.some((i) => i.amount === 90), JSON.stringify(s.items.map((i) => i.amount)));
        assert.equal(s.upcoming, undefined);
      });
    }
    {
      const h = await household("Cy"); accounts.push(h.id);
      await doc(h, { product: "Example CI Plan", number: "CI-91001", role: "personal_schedule", start: PAST, amount: 85 });
      await doc(h, { product: "Example Hospital Plan", number: "HP-91002", role: "personal_schedule", start: FUTURE, amount: 30 });
      await test("a later-starting premium of a different policy is never held back by another policy's", async () => {
        const s = await summarisePremiums(h.id, h.member);
        assert.deepEqual(s.items.map((i) => i.amount).sort(), [30, 85]);
        assert.equal(s.upcoming, undefined);
      });
    }
  } finally {
    for (const id of accounts) await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  if (failures.length) { console.error(`upcoming premium: ${passed} passed, ${failures.length} failed`); for (const f of failures) console.error("  FAIL " + f); process.exit(1); }
  console.log(`upcoming premium: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
