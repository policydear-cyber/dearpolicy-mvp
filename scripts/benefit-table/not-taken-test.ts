/** An optional cover the schedule prints as not taken up is never counted as cover: "Dental: S$500 (not taken up)" stood as
 * S$500 on Coverage (wording probe, 26 Dec). Pure cases, then Home, Coverage and Schedule on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run benefit-table:not-taken-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { shortFigure } from "@/lib/benefit-table/headline";
import type { TableModel } from "@/lib/benefit-table/model";
import { notInForceNote, notTakenOnPage } from "@/lib/benefit-table/row-status";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
type Link = { section: string; cover: string; why: string };
const standIn = (links: Link[]): TableModel => ({ choice: { provider: "anthropic", model: "test-model" }, async call() { return { json: { links }, stopReason: "end_turn", model: "test-model", input: 1, output: 1, ms: 1 }; } });
const PRODUCT = "Heron Term Secure", PERSON = "Noor Aziz", DEATH = "Death benefit: S$200,000";

async function main() {
  await test("the words that end a cover's own row", () => {
    for (const [row, words] of [["Dental: S$500 (not taken up)", "not taken up"], ["Critical illness rider: S$100,000 - declined", "declined"], ["Critical illness rider\tS$100,000\tNot selected", "Not selected"], ["Maternity: S$3,000, not taken", "not taken"], ["Outpatient: not purchased", "not purchased"], ["Personal accident  S$50,000  Opted out", "Opted out"], ["Dental cover: S$500 (not selected by you)", "not selected by you"], ["Dental (not taken up): S$500", "not taken up"], ["Dental: S$500 [declined]", "declined"], ["Hospital cash: S$150 a day - not taken up", "not taken up"]] as const)
      assert.equal(notTakenOnPage(`Policy Schedule\n${row}\n${DEATH}`, row), words, row);
    for (const row of ["Dental: S$500", "Dental: S$500 (GST not included)", "Maternity: S$3,000, not covered if pregnant at the start", "Outpatient: S$500 (if not taken elsewhere)", "Leave not taken: S$500 a day", "Critical illness\tS$100,000\tS$200,000\tNot selected", "Dental\tS$500\tNot covered\tNot covered", "Dental: S$500 (optional)", "Claims declined: S$500 for the appeal", "Dental: S$500 not subject to a limit",
      // Another subject's words, or words that make no choice (Critic and TE2 on #1601).
      "Dental\tS$500\tNot covered", "Hospital: S$100,000 (not required)", "Surgery: S$5,000, pre-existing conditions: declined", "Surgery: S$5,000; outpatient: not taken up", "Baggage: S$3,000, cash, declined", "Room and board: S$500\tMeals\tNot selected", "Claim for dental: S$500 - declined"])
      assert.equal(notTakenOnPage(`Policy Schedule\n${row}\n${DEATH}`, row), null, row);
    const row = "Dental\tS$500\tNot selected";
    for (const head of ["Benefit\tPlan A\tPlan B", "Plan A\tPlan B", "Benefit\tEmployee\tSpouse", "Benefit\tYou\tYour child", "Benefit\tLimit\tReferral letter", "Benefit\tYou (S$90 a month)\tSpouse (S$80 a month)", "Benefit\tPlan A S$50,000\tPlan B S$100,000", "Benefit You Spouse", "Benefit\nPlan A\nPlan B", "Benefit\tLimit\tSpouse's choice", "Benefit\tPlan A\tPlan B selected", "Benefit\tPlan 1\tPlan 2\nHospital\tS$300\tS$400\nOptional covers"]) assert.equal(notTakenOnPage(`${head}\n${row}`, row), null, head);
    for (const head of ["Benefit\tSum insured\tStatus", "Benefit\tLimit\tSelected", "Benefit\tSum insured\tTaken up?", "Optional covers", "Benefits", "Benefit\tLimit\tSelected (Yes/No)", "Benefit\tLimit\tStatus\nPhysiotherapy\tS$300\tDeclined"]) assert.equal(notTakenOnPage(`${head}\n${row}`, row), "Not selected", head);
    assert.equal(notTakenOnPage("Maternity: S$3,000 - not taken\nin the first 10 months", "Maternity: S$3,000 - not taken"), null);
    for (const next of ["(for crowns)", "- crowns only", "For pre-existing conditions"]) assert.equal(notTakenOnPage(`Dental: S$500 - declined\n${next}`, "Dental: S$500 - declined"), null, next);
    assert.equal(notTakenOnPage("- Dental: S$500 - declined\n- Optical: S$200", "- Dental: S$500 - declined"), "declined");
    // The same row printed twice, once taken: which one is this cover's is not known.
    assert.equal(notTakenOnPage("Dental rider: S$500 (not taken up)\nDental rider: S$500", "Dental rider: S$500"), null);
    assert.match(notInForceNote("not taken up"), /isn\u2019t part of the policy/); assert.match(notInForceNote("Manual Lapse"), /may no longer be in force/);
  });
  await test("the same after a range, a share or a most (Critic on #1614), never after two benefits' amounts", () => {
    for (const row of ["Dental: S$500 - S$5,000 per visit (not selected)", "Dental: between S$50 and S$400 per visit - not selected", "Dental: 80% of the bill (not selected)", "Dental: 80% of the bill, up to S$500 a year (not selected)", "Dental: S$300 a visit, up to S$3,000 a year: not selected", "Critical illness: S$100,000 up to age 65 (not selected)", "Dental: S$300 per tooth (not selected)", "Dental (not selected): S$500 to S$5,000 per visit"]) assert.equal(notTakenOnPage(`Policy Schedule\n${row}\n${DEATH}`, row), "not selected", row);
    for (const row of ["Surgery: S$5,000, outpatient S$500 (not selected)", "Dental: S$500, crowns up to S$900 (not selected)", "Dental: S$500 or S$1,000 (not selected)", "Surgery: S$5,000 plus S$500 a day (not selected)", "Hospital S$500 - Dental S$300 (not selected)", "Room: S$500 a day, up to 30 days (not selected)", "Dental\tS$500\tS$900\tNot selected"]) assert.equal(notTakenOnPage(`Policy Schedule\n${row}\n${DEATH}`, row), null, row);
  });
  await test("a cover its own row says has stopped", () => {
    for (const [row, words] of [["Critical illness: S$50,000 (cancelled)", "cancelled"], ["Critical illness rider\tS$50,000\tSuspended", "Suspended"], ["Dental: S$500 a year - removed", "removed"], ["Dental: S$500, no longer in force", "no longer in force"], ["Accident rider: S$90,000 (benefit withdrawn)", "benefit withdrawn"], ["Wisdom teeth: S$300 (no longer covered)", "no longer covered"], ["Wisdom teeth: S$300 (cover removed)", "cover removed"]]) assert.equal(notTakenOnPage(`Policy Schedule\n${row}\n${DEATH}`, row), words, row);
    for (const row of ["Trip: S$3,000 (cancelled)", "Event tickets: S$500 (cancelled)", "Trip cancellation: S$3,000", "Dental: S$500 (cancelled visits)", "Dental: S$500 (cancelled if unpaid)", "Flight (cancelled): S$500", "Dental - cancelled", "Dental\tS$500\tS$900\tCancelled", "Claim for dental: S$500 - withdrawn", "Driving licence: S$500 (suspended)", "Wisdom teeth: S$300 (removed)", "Operation: S$500 (cancelled)", "Loss of job: S$900 a month (terminated)", "Lost card: S$500 (cancelled)", "Wedding: S$5,000 (cancelled)", "Annual limit: S$100,000 (removed)", "Dental limit: S$500 (removed)", "Dental: S$500 (ended 1 Jan 2026)"]) assert.equal(notTakenOnPage(`Policy Schedule\n${row}\n${DEATH}`, row), null, row);
    assert.match(notInForceNote("cancelled"), /may no longer be in force/);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("not taken: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
    return;
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const ids = Array.from({ length: 32 }, () => randomUUID());
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const { PROMPT_VERSION, relink, tableFor } = await import("@/lib/benefit-table/service");
  const { appDb } = await import("@/lib/benefit-table/app");
  const { coverKeyOf, sectionKeyOf } = await import("@/lib/benefit-table/assemble");
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  async function household(id: string, rows: [benefit: string, value: number, line: string, cover?: string][], heading = "") {
    const user = randomUUID(), pid = randomUUID(), number = "HL-TS-8901", links: Link[] = [];
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household not taken')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, PERSON])).rows[0].id;
    const { GET: schedule } = await import("@/app/api/benefits/route"), { GET: coverage } = await import("@/app/api/coverage/route");
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
      VALUES($1,$2,$3,$4,'Example Health',$5,'Term Life',$6,$6,'ready','scan_clean',true,'certificate',95,$7)`, [pid, id, member, PRODUCT, number, `${pid}.pdf`, iso(-200)]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${PRODUCT}\nPolicy no. ${number}\nInsured: ${PERSON}\n${heading}${rows.map((r) => r[2]).join("\n")}`]);
    const covers = rows.filter((r) => r[3]);
    const document = { document: { kind: "personal_proof", product: PRODUCT, insurer: "Example Health", namedPeople: [PERSON], plan: null, periodFrom: iso(-200), periodTo: iso(4000) },
      covers: covers.map((r, i) => ({ person: PERSON, product: i ? r[0] : PRODUCT, cover: r[3], plan: null, riderOf: i ? PRODUCT : null, policyNumber: number, sumInsured: r[1], asOf: null, premium: null, premiumFrequency: null, startDate: iso(-200), endDate: iso(4000), page: 1, quote: r[2] })),
      benefits: rows.map((r) => ({ section: null, column: null, benefit: r[0], pays: "amount", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: r[2], _link: Math.max(0, covers.indexOf(r)) })) };
    links.push({ section: sectionKeyOf(pid, { section: null, column: null }), cover: coverKeyOf({ product: PRODUCT, cover: "Death", plan: null }), why: "its own cover" });
    await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
    for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,'fixed',$4,'SGD',1,$5)", [id, pid, r[0], r[1], r[2]]);
    for (const r of covers) await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
      VALUES($1,$2,$3,$4,$5,'SGD',$6,1,$7,true,true)`, [id, pid, member, r[3], r[1], r[0], r[2]]);
    await relink(appDb, standIn(links), id);
    process.env.DEV_ACCOUNT_ID = user;
    const get = async (GET: (r: NextRequest) => Promise<Response>, path: string) => (await GET(new NextRequest(`http://localhost${path}familyMemberId=${member}`))).json();
    const home = await get(dashboard as never, "/api/dashboard?") as { coverages: Record<string, unknown>[] };
    const listed = await get(schedule as never, "/api/benefits?") as { benefits: { benefitName: string; pays: string }[] };
    const page = await get(coverage as never, "/api/coverage?category=Critical%20Illness&") as { confirmed: { amount: string | null }[] };
    const me = (await tableFor(appDb, id)).table.people.find((p) => p.id === member)!;
    return { tile: (c: string) => (home.coverages.find((x) => x.category === c) ?? {}) as { status?: string; amount?: number | null }, page: page.confirmed.map((c) => Number(c.amount)), listed: listed.benefits,
      covers: me.covers.map((c) => [c.cover, c.sumInsured, c.notInForce ?? null]), rows: me.rows.map((r) => `${r.benefit}: ${shortFigure(r).text}`) };
  }
  const CI = (tail: string): [string, number, string, string] => ["Critical illness rider", 100000, `Critical illness rider: S$100,000${tail}`, "Critical Illness"];
  const D: [string, number, string, string] = ["Death benefit", 200000, DEATH, "Death"];
  try {
    for (const [i, tail] of [" (not taken up)", " - declined", "\tNot selected"].entries()) await test(`no critical illness cover: ${tail.trim()}`, async () => {
      const h = await household(ids[i], [D, CI(tail), ["Dental benefit", 500, `Dental benefit: S$500${tail}`]]);
      if (process.env.SHOW) console.log(JSON.stringify([h.covers, h.rows, h.tile("Critical Illness"), h.page, h.listed], null, 1));
      assert.equal(h.tile("Death").amount, 200000);
      assert.notEqual(h.tile("Critical Illness").status, "covered"); assert.equal(h.tile("Critical Illness").amount ?? null, null);
      assert.deepEqual(h.page, []);
      const listed = Object.fromEntries(h.listed.map((b) => [b.benefitName, b.pays]));
      assert.match(listed["Critical illness rider"], /^(?:Not taken up|Declined|Not selected)$/); assert.equal(listed["Dental benefit"], listed["Critical illness rider"]); assert.equal(listed["Death benefit"], "S$200,000");
      assert.ok(!h.rows.some((r) => /S\$(?:100,000|500)$/.test(r)), h.rows.join(" | "));
    });
    await test("a range that was not selected is no cover on Coverage or Benefits", async () => {
      const h = await household(ids[5], [D, ["Critical illness rider", 100000, "Critical illness rider: S$100,000 up to age 65 (not selected)", "Critical Illness"], ["Dental benefit", 500, "Dental benefit: S$500 - S$5,000 per visit (not selected)"]]);
      assert.equal(h.tile("Death").amount, 200000); assert.notEqual(h.tile("Critical Illness").status, "covered"); assert.deepEqual(h.page, []);
      for (const n of ["Critical illness rider", "Dental benefit"]) assert.equal(h.listed.find((b) => b.benefitName === n)?.pays, "Not selected", n);
      assert.ok(!h.rows.some((r) => /S\$(?:100,000|500)/.test(r)), h.rows.join(" | "));
    });
    await test("under another person's column the words are not this row's: Benefits and Coverage keep the amount", async () => {
      const h = await household(ids[4], [D, ["Dental benefit", 500, "Dental benefit\tS$500\tNot selected"]], "Benefit\tYou\tSpouse\n");
      assert.equal(h.listed.find((b) => b.benefitName === "Dental benefit")?.pays, "S$500.00"); assert.ok(h.rows.includes("Dental benefit: S$500"), h.rows.join(" | "));
    });
    await test("a cancelled rider is no cover on Home, Coverage or Benefits", async () => {
      const h = await household(ids[6], [D, CI(" (cancelled)"), ["Dental benefit", 500, "Dental benefit: S$500 - no longer covered"]]);
      assert.equal(h.tile("Death").amount, 200000); assert.notEqual(h.tile("Critical Illness").status, "covered"); assert.equal(h.tile("Critical Illness").amount ?? null, null); assert.deepEqual(h.page, []);
      const listed = Object.fromEntries(h.listed.map((b) => [b.benefitName, b.pays]));
      assert.equal(listed["Critical illness rider"], "Cancelled"); assert.equal(listed["Dental benefit"], "No longer covered"); assert.equal(listed["Death benefit"], "S$200,000");
    });
    await test("control: a rider that is taken counts", async () => {
      const h = await household(ids[3], [D, CI("")]);
      assert.equal(h.tile("Critical Illness").amount, 100000); assert.equal(h.tile("Critical Illness").status, "covered");
    });
  } finally {
    for (const id of ids.slice(0, 7)) await query("UPDATE accounts SET name='Test household not taken (done)' WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`not taken: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
