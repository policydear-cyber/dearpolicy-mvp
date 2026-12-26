/** TE2 round 159 #3: a hospital plan that started 20 days ago prints "Waiting period: 30 days from the start date for any
 * illness" and Home said Covered with nothing of it. The tile now repeats the printed line while the days run. Real GET
 * /api/dashboard on a disposable PostgreSQL, made-up households; no model call, no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s coverage:new-policy-wait-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { newPolicyWait, newPolicyWaitNote, waitsOnTile, withoutOthersPolicy } from "@/lib/coverage/new-policy-wait";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

const START = Math.floor(Date.UTC(2026, 11, 1) / 86_400_000);
const page = (line: string, extra = "") => `Sable Health\nPOLICY SCHEDULE\nPolicy number SH-SG-90127\nPeriod of insurance: 1 Dec 2026 to 30 Nov 2027\nOverall limit: S$1,000,000 each policy year\nPre-existing conditions are not covered.\n${line}\n${extra}`;
const read = (line: string, extra = "") => newPolicyWait(page(line, extra), START);
async function pure() {
  for (const [line, said] of [
    ["Waiting period: 30 days from the start date for any illness.", "30 days from the start date for any illness"],
    ["Waiting period: 30 days for any illness from the policy start date", "30 days for any illness from the policy start date"],
    ["Waiting period: 90 days from commencement of the policy for critical illness", "90 days from commencement of the policy for critical illness"],
    ["A waiting period of 30 days from the policy commencement date applies to all illnesses.", "30 days from the policy commencement date applies to all illnesses"],
    ["Waiting period for critical illness: 3 months from the date of issue", "for critical illness: 3 months from the date of issue"],
  ]) await test(`read: ${line}`, () => assert.equal(read(line, "Renewal date: 30 Nov 2027\nRenewable yearly")?.said, said));
  const L = "Waiting period: 30 days from the start date for any illness.";
  for (const [why, line, extra] of [
    ["an exception on the line", "Waiting period: 30 days from the start date for any illness except accidents", ""],
    ["an exception on the next line", "Waiting period: 30 days from the start date for any illness", "except where caused by an accident"],
    ["the next sentence takes it back", L, "This does not apply to a transfer."],
    ["waived elsewhere", L, "Waiting periods are waived for the insured person."],
    ["a renewal schedule", L, "Renewal schedule"], ["an earlier start printed", L, "First issued 1 Dec 2019"], ["an earlier start date", L, "Original start date: 1 Dec 2019"], ["insured since", L, "Insured since 2019"],
    ["a cover start before the period", L, "Cover start: 01/12/2019"], ["continuous cover", L, "Continuous cover from your last plan"],
    ["a wait for each claim", "Waiting period: 7 days from the start date for each claim", ""], ["no start named", "Waiting period: 30 days for any illness", ""], ["two waits", L, "Waiting period: 90 days from the start date for critical illness."],
  ] as const) await test(`CONTROL nothing: ${why}`, () => assert.equal(read(line, extra), null));
  // Critic on #1487: whose wait it is, and every sign that the policy began before this schedule.
  for (const head of ["Cancer Plus Rider benefits", "Rider: Cancer Plus", "Dental benefits", "For Omar Aziz only:", "Maternity",
    "Section 3 Dental benefits", "3. Dental benefits", "3.2 Dental benefits", "Section 3: Dental", "Part B: Dental benefits", "Benefit 4 - Cancer Plus", "Add-on: Cancer Plus", "Dental benefits (S$500 a year)", "Dental benefits.",
    "Insured person 2: Omar Aziz", "Omar Aziz: Plan B"]) await test(`CONTROL nothing under: ${head}`, () => assert.equal(read(`${head}\n${L}`), null));
  for (const head of ["Section 1 Policy details", "2. General conditions", "Benefits (all amounts in S$)", "Benefits."]) await test(`still read under the policy's own heading: ${head}`, () => assert.ok(read(`${head}\n${L}`)));
  await test("a longer title above the policy's particulars is no heading", () => assert.ok(newPolicyWait(`Sable Health\nInsurance Limited\nHarbour Road\nSable Hospital Plan\nPolicy number: SH-SG-90127\nStart date: 1 Dec 2026\n${L}`, START)));
  await test("CONTROL a heading after the particulars still counts", () => assert.equal(newPolicyWait(`Sable Health\nPolicy number: SH-SG-90127\nStart date: 1 Dec 2026\nDental benefits\n${L}`, START), null));
  for (const head of ["Schedule of benefits", "GENERAL CONDITIONS", "Waiting period"]) if (head !== "Waiting period") await test(`read under: ${head}`, () => assert.ok(read(`${head}\n${L}`)));
  for (const extra of ["RENEWAL", "Renewal premium S$310.00", "Policy year 3", "Date joined: 1 Dec 2019", "Entry date: 01/12/2019", "Underwriting date 01/12/2019", "Transferred policy", "Your sixth year with us", "Issue date: 1 Dec 2019", "Issue date: 28 Nov 2025"]) await test(`CONTROL nothing beside: ${extra}`, () => assert.equal(read(L, extra), null));
  for (const extra of ["Issue date: 28 Nov 2026", "Date of birth: 04/05/1981", "Policy year 1", "Renewal date: 30 Nov 2027", "Limits apply each policy year", "Guaranteed renewal"]) await test(`read beside: ${extra}`, () => assert.ok(read(L, extra)));
  const d = (o: Record<string, unknown> = {}) => ({ id: "a", document_role: "personal_schedule", effective_date: "2026-12-01", policy_number: "SH-SG-90127", wait_text: page(L), ...o }) as Parameters<typeof newPolicyWaitNote>[1][number];
  const NOTE = "Waiting period printed on this policy: 30 days from the start date for any illness";
  await test("only tiles the wait is about", () => { assert.equal(newPolicyWaitNote("Hospitalisation", [d()], [d()], START + 20), NOTE); for (const c of ["Personal Accident", "Death", "Travel"]) assert.equal(newPolicyWaitNote(c, [d()], [d()], START + 20), null); });
  for (const [scope, on] of [["critical illness", true], ["any critical illness", true], ["non critical illness", false], ["your spouse critical illness", false], ["pre-existing critical illness", false]] as const) await test(`the cover it names: ${scope}`, () => assert.equal(!!newPolicyWaitNote("Critical Illness", [d({ wait_text: page(`Waiting period: 90 days from the start date for ${scope}`) })], [], START + 20), on));
  await test("only while it runs", () => { assert.equal(newPolicyWaitNote("Hospitalisation", [d()], [], START + 31), null); assert.equal(newPolicyWaitNote("Hospitalisation", [d()], [], START - 1), null); });
  // TE2 round 185 #1: a critical illness plan 16 days old, and what it prints as not paid yet.
  const ci = (line: string, o: Record<string, unknown> = {}) => d({ wait_text: page(line), ...o }), CI = "Critical Illness", H = "Hospitalisation", one = new Set(["a"]), at = START + 16;
  const say = (c: string, line: string, only = one, today = at, o = {}) => newPolicyWaitNote(c, [ci(line, o)], [], today, only);
  // TE2 round 204 #3: the hospital card of a plan whose maternity benefits have not started yet; not a child's.
  for (const line of ["Maternity benefits start after 10 months of cover", "Maternity cover begins after 10 months from the start date", "Pregnancy and childbirth are covered only after 300 days of continuous cover"]) await test(`maternity: ${line}`, () => {
    assert.equal(say(H, `${line}.`), `Printed on this policy: ${line}`); assert.equal(say(H, `${line}.`, one, START + 320), null); assert.equal(say(CI, `${line}.`), null);
    assert.equal(newPolicyWaitNote(H, [ci(`${line}.`)], [], at, one, true), null); });
  for (const line of ["Maternity benefits start after 10 months of cover if both parents are insured.", "Maternity benefits start after birth.", "Maternity benefits start after 10 months of cover.\nThis does not apply to a transfer."]) await test(`CONTROL maternity: ${line.replace(/\n/g, " / ")}`, () => assert.equal(say(H, line), null));
  await test("under the paper's list of everyone it covers, it is the whole policy's (TE2 rounds 204 and 205)", () => {
    const M = "Maternity benefits start after 10 months of cover", A = "Insured person: Selby Corrin", B = "Insured person: Tove Corrin", C = "Insured person: Ana Corrin";
    for (const t of [`${A}\n${B}`, `${A}\n\n${B}\n${C}`]) assert.equal(say(H, `${t}\n${M}.`), `Printed on this policy: ${M}`, t);
    const BORN = "A newborn is covered free for the first 30 days after birth.\nYou can add your baby within 60 days of birth without health questions.";
    for (const t of [`${A}\n${B}\n${M}.\nWe cover your new baby from birth.`, `${A}\n${B}\n${M}.\n${BORN}`, `${A}\n${M}.\n${BORN}`]) assert.equal(say(H, t), `Printed on this policy: ${M}`, t);
    assert.equal(say(H, `${A}\n${B}\n${M}.\nA newborn is covered if your spouse is insured.`), null);
    for (const t of [`${A}\nPlan A\n${B}\n${M}.`, `${A}\n${B}\n${M}.\n${C}`, `${A}\n${M}.\n${B}`, `Spouse Tove Corrin\n${A}\n${C}\n${M}.`, `Insured person: Selby Corrin and Tove Corrin\n${C}\n${M}.`, `Member: Selby Corrin\n${B}\n${M}.`, `${A}\n${B}\n${M}.\nDependants are covered from birth.`]) assert.equal(say(H, t), null, t);
  });
  for (const line of ["No benefit is paid for an illness found before 10/03/2027", "We do not pay for any illness found in the first 90 days", "Illness is not covered in the first 30 days", "Any illness is not covered during the first 30 days of the policy", "You are not covered for illness until 10/03/2027", "We will not pay for any illness that starts within the first 30 days from the start date"]) {
    await test(`a sentence: ${line}`, () => { assert.equal(say(H, `${line}.`, new Set()), `Printed on this policy: ${line}`); assert.equal(say(CI, `${line}.`), `Printed on this policy: ${line}`); assert.equal(say(CI, `${line}.`, new Set()), null, "another kind of cover on the document: whose illness is not sure"); assert.equal(say("Death", `${line}.`), null); });
  }
  await test("a sentence that names its cover", () => { for (const line of ["You are not covered for cancer until 10/03/2027", "We will not pay a claim for cancer diagnosed within 90 days of the start date", "Cover for cancer begins on 10/03/2027", "No benefit is payable for critical illness diagnosed in the first 90 days"]) { assert.equal(say(CI, line, new Set()), `Printed on this policy: ${line}`); assert.equal(say(H, line), null); } });
  await test("a period that names no benefit is said on a plan with one kind of cover, never on income cover", () => {
    const L2 = "Waiting period: 90 days from the start date", N2 = "Waiting period printed on this policy: 90 days from the start date";
    assert.equal(say(CI, L2), N2); assert.equal(say(CI, L2, new Set()), null); assert.equal(say("Disability Income", L2), null); assert.equal(say("Personal Accident", L2), null);
    assert.equal(say(CI, `${L2}\nNo benefit is paid for an illness found before 10/03/2027.`), "Printed on this policy: No benefit is paid for an illness found before 10/03/2027");
    assert.equal(say(CI, `Waiting periods\n${L2}`), N2);
  });
  await test("only while the sentence is true", () => {
    const B = "No benefit is paid for an illness found before 10/03/2027.", D10 = Math.floor(Date.UTC(2027, 2, 10) / 86_400_000);
    assert.ok(say(CI, B, one, D10 - 1)); assert.equal(say(CI, B, one, D10), null); assert.equal(say(CI, "We do not pay for any illness found in the first 30 days.", one, START + 31), null); assert.equal(say(CI, B, one, START - 1), null);
  });
  for (const line of ["We do not pay for any illness in the first 3 days.", "We do not pay for any illness found in the first 90 days of each stay.", "We do not pay for any illness found in the first 90 days, unless caused by an accident.", "We do not pay for any illness found in the first 90 days\nThis does not apply to accidents or to cancer.", "Dental benefits\nWe do not pay for any illness found in the first 90 days.", "Omar Aziz: Plan B\nIllness is not covered in the first 30 days.",
    "We do not pay for any illness found in the first 90 days.\nWaiting periods are waived for the insured person.", "We do not pay for any illness found in the first 90 days.\nFirst issued 1 Dec 2019", "We do not pay for any illness found in the first 90 days.\nCovered in 2019", "We do not pay for any illness found in the first 90 days.\nRenewal schedule", "We do not pay for illness if found in the first 90 days.", "Waiting period: 90 days", "Waiting period: 90 days from the start date except accidents", "Waiting period: 90 days from the start date of each claim",
    "Claims are not covered before 10/03/2027.", "We will not pay a claim for illness within 90 days of the claim date.", "Cover for illness begins on 01/12/2026.", "You are covered for illness until 10/03/2027.", "Cancer Plus Rider: we do not pay for any illness found in the first 90 days."])
    await test(`CONTROL no sentence: ${line.replace(/\n/g, " / ")}`, () => { for (const c of [CI, H]) assert.equal(say(c, line), null); });
  const S90 = "We do not pay for any illness found in the first 90 days.", P90 = "Waiting period: 90 days from the start date";
  for (const line of [`${S90}\nThe 90 days do not apply to heart attack.`, `${S90}\nHeart attack and stroke are covered from day one.`, `If you are over 50:\n${S90}`, `Members aged 60 and over\n${S90}`, `${P90}\n\nNot applicable to accidents`, `${P90}\nWaiting period: 30 days from the start date`])
    await test(`CONTROL bounded elsewhere (Critic): ${line.replace(/\n/g, " / ")}`, () => { for (const c of [CI, H]) assert.equal(say(c, line), null); });
  await test("an exception for accidents alone is quoted with the wait (TE2 on #1552)", () => {
    assert.equal(say(CI, `${P90}\nThis waiting period does not apply to accidents.`), "Waiting period printed on this policy: 90 days from the start date. This waiting period does not apply to accidents");
    for (const x of ["Accidents are covered from day one.", "This does not apply to accidental injury.", "Except for accidents.", "No waiting period applies to accidents."]) for (const gap of ["\n", "\n\n", " "]) assert.equal(say(H, `${S90}${gap}${x}`), `Printed on this policy: ${S90} ${x.slice(0, -1)}`, x);
    for (const t of [`${S90}\nAccidents are covered from day one, except sports injuries.`, `${S90}\nWe pay for a room.\nAccidents are covered from day one.`, `${S90}\nAccidents are covered from day one.\nHeart attack is covered from day one.`, `${S90}\nAccidents and heart attacks are covered from day one.`, `${S90}\nAccidents are covered immediately\nif you tell us within 30 days.`, `${S90}\nAccidents are covered immediately.\nOnly if you tell us within 30 days.`, "Accidents are covered from day one."]) assert.equal(say(H, t), null, t);
  });
  await test("a period that names nothing, under a row for another benefit (Critic)", () => {
    for (const above of ["Maternity benefit: S$5,000", "Maternity benefit S$5,000", "Dental: S$500 a year", "Pre-existing conditions: not covered"]) assert.equal(say(H, `${above}\n${P90}`), null, above);
    for (const above of ["Critical illness benefit: S$100,000", "Cover start date: 01/12/2026"]) assert.ok(say(CI, `${above}\n${P90}`), above);
  });
  await test("never on income cover, whichever way it is said (Critic)", () => assert.equal(say("Disability Income", "No benefit is paid for disability income in the first 90 days."), null));
  await test("the label, then the sentence (TE2 round 199 #3)", () => {
    for (const x of ["Waiting period: no payment for cancer found in the first 90 days", "Waiting period: we do not pay for cancer found in the first 90 days", "No payment is made for cancer found in the first 90 days"]) assert.equal(say(CI, `${x}.`), `Printed on this policy: ${x}`, x);
    for (const x of ["Waiting period: no payment for cancer found in the first 7 days", "Waiting period: no payment for claims found in the first 90 days", "Waiting period: no payment for cancer"]) assert.equal(say(CI, `${x}.`), null, x);
  });
  await test("two sentences are both said (Critic)", () => assert.equal(say(CI, "No benefit is paid for cancer found in the first 90 days.\nNo benefit is paid for critical illness found in the first 30 days."), "Printed on this policy: No benefit is paid for cancer found in the first 90 days. No benefit is paid for critical illness found in the first 30 days"));
  await test("CONTROL an earlier paper of the same policy", () => assert.equal(newPolicyWaitNote(CI, [ci("Illness is not covered in the first 30 days.")], [d({ id: "b", effective_date: "2025-12-01" })], at, one), null));
  await test("another insurer's policy replaced, and accidents excepted on the wait's own line (TE2 round 196 #2)", () => {
    const REPLACED = "This policy replaces your policy FE-3301-8 with Fern Health.", W = "Waiting period: 30 days from the start date, except for accidents";
    assert.equal(say(H, `${REPLACED}\n${W}.`), "Waiting period printed on this policy: 30 days from the start date, except for accidents");
    assert.equal(say(H, `${W.replace(",", "")}.`), "Waiting period printed on this policy: 30 days from the start date except for accidents");
    // The same insurer's older policy may have served the wait; so may one with no insurer named, or a cover carried over.
    for (const t of ["This policy replaces your policy FE-3301-8 with Sable Health.", "This policy replaces your policy FE-3301-8.", "This policy replaces your policy FE-3301-8 with effect from 1 December 2026.", "This policy replaces your policy FE-3301-8 with Enhanced Shield.",
      `${REPLACED}\nYour continuous cover with Fern Health is recognised.`, `${REPLACED}\nTransferred from Fern Health`]) assert.equal(say(H, `${t}\n${W}.`), null, t);
    for (const t of ["Waits already served are honoured.", "Time you already served counts.", "This is a switch of insurer with no break in cover.", "We credit the waiting time you have served."]) assert.equal(say(H, `${REPLACED}\n${t}\n${W}.`), null, `${t} (Critic)`);
    // "Insured person: ..." right above is the policy's own when nobody else is named (TE2 on #1600).
    const ONE = "Insured person: Selby Corrin", SAYS = "Waiting period printed on this policy: 30 days from the start date, except for accidents";
    for (const t of [`${ONE}\n${REPLACED}`, ONE, `Life assured: Selby Corrin\n${ONE}`]) assert.equal(say(H, `${t}\n${W}.`), SAYS, t);
    assert.equal(read(`${ONE}\n${L}`)?.said, "30 days from the start date for any illness");
    for (const t of [`Insured person: Tove Corrin\nPlan A\n${ONE}`, "Insured person: Selby Corrin and Tove Corrin", "Insured persons: Selby Corrin", "Insured person 1: Selby Corrin", `Spouse Tove Corrin\n${ONE}`, "Selby Corrin: Plan A"]) assert.equal(say(H, `${t}\n${W}.`), null, t);
    for (const t of ["Husband: Tove Corrin", "Additional insured person: Tove Corrin", "Also covered: Tove Corrin", "Main insured: Tove Corrin", "Daughter Ana Corrin joins on 1 January 2027."]) assert.equal(say(H, `${ONE}\n${W}.\n${t}`), null, `${t} (Critic)`);
    for (const t of [`${W} and emergencies.`, `${W}.\nThis does not apply to accidents.`, "Waiting period: 30 days from the start date, except for cancer."]) assert.equal(say(H, t), null, t);
    assert.equal(withoutOthersPolicy(`${REPLACED}\nPlan: Basic`), "Plan: Basic");
  });
  await test("a hospital plan that also pays cash says its wait once, on the first of the two", () => {
    assert.deepEqual(["Hospitalisation", "Hospital Cash"].map((c) => waitsOnTile(["Hospital Cash", "Hospitalisation"], c)), [true, false]);
    assert.equal(waitsOnTile(["Hospital Cash"], "Hospital Cash"), true);
    for (const kinds of [["Hospitalisation", "Critical Illness"], ["Death", "Hospital Cash"]]) for (const c of kinds) assert.equal(waitsOnTile(kinds, c), false, `${kinds}`);
  });
  await test("a wording never says it", () => assert.equal(newPolicyWaitNote("Hospitalisation", [d({ document_role: "policy_wording" })], [], START + 20), null));
}

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("reinstatement gap: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)"); return;
  }
  const ACCOUNT = randomUUID(), USER = randomUUID();
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
  delete process.env.DEARPOLICY_BENEFIT_TABLE;
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
  const localFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) throw new Error("no network");
    return localFetch(input, init);
  }) as typeof fetch;
  const { query } = await import("@/lib/db/client");
  const { GET: home } = await import("@/app/api/dashboard/route");
  await query("INSERT INTO accounts(id,name) VALUES($1,'Reinstatement test household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const person = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [ACCOUNT, name])).rows[0].id;
  const doc = async (o: { product: string; member: string; number: string; role: string; text: string; cover?: boolean }) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
      VALUES($1,$2,$3,'Harbourline Assurance',$4,$5,$6,$7,'ready','ready','scan_clean',true,$8)`, [id, ACCOUNT, o.member, o.product, o.number, `${o.product}.pdf`, `test/${id}`, o.role]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [ACCOUNT, id, o.text]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [id, o.member, ACCOUNT]);
    if (o.cover !== false) await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
      VALUES($1,$2,$3,'Critical Illness',100000,'SGD',$4,1,'Sum assured S$100,000',true,true)`, [ACCOUNT, id, o.member, o.product]);
    return id;
  };
  const ciTile = async (member: string) => {
    const res = await home(new NextRequest(`http://localhost/api/dashboard?poll=1&familyMemberId=${member}`));
    const body = await res.json() as { coverages: { category: string; status: string; gapNote?: string | null }[] }; assert.equal(res.status, 200, JSON.stringify(body));
    return body.coverages.find((c) => c.category === "Critical Illness")!;
  };
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const LINE = "Waiting period: 30 days from the start date for critical illness.";
  const sched = (no: string, start: string, extra = LINE) => `POLICY SCHEDULE\nPolicy number ${no}\nPeriod of insurance: ${start} to 2099-01-01\nCritical illness sum assured S$100,000\n${extra}`;
  const dated = async (o: Parameters<typeof doc>[0] & { start: string }) => query("UPDATE policies SET effective_date=$1 WHERE id=$2", [o.start, await doc(o)]);
  try {
    const ray = await person("Raymond Teo"), ann = await person("Ann Lim"), kim = await person("Kim Ong"), bo = await person("Bo Tan");
    await dated({ product: "CI Secure", member: ray, number: "CI-22318840", role: "personal_schedule", start: day(20), text: sched("CI-22318840", day(20)) });
    await test("D1 day 20 of 30: Covered, with the printed waiting period", async () => { const t = await ciTile(ray); assert.equal(t.status, "covered"); assert.equal(t.gapNote, "Waiting period printed on this policy: 30 days from the start date for critical illness"); });
    await dated({ product: "CI Secure", member: ann, number: "CI-22318841", role: "personal_schedule", start: day(45), text: sched("CI-22318841", day(45)) });
    await test("D2 day 45 of 30: nothing", async () => assert.equal((await ciTile(ann)).gapNote ?? null, null));
    await dated({ product: "CI Secure", member: kim, number: "CI-22318842", role: "personal_schedule", start: day(385), text: sched("CI-22318842", day(385)) });
    await dated({ product: "CI Secure", member: kim, number: "CI-22318842", role: "personal_schedule", start: day(20), text: sched("CI-22318842", day(20)) });
    await test("D3 last year's schedule of the same policy is on file: nothing", async () => assert.equal((await ciTile(kim)).gapNote ?? null, null));
    await dated({ product: "CI Secure", member: bo, number: "CI-22318843", role: "personal_schedule", start: day(20), text: sched("CI-22318843", day(20)) });
    await dated({ product: "Old CI", member: bo, number: "OC-7710", role: "personal_schedule", start: day(900), text: sched("OC-7710", day(900), "Premium S$20 a month") });
    await test("D4 another policy also stands behind the tile: nothing", async () => assert.equal((await ciTile(bo)).gapNote ?? null, null));
    const eli = await person("Eli Koh"), until = day(-60).split("-").reverse().join("/"), SENT = `No benefit is paid for an illness found before ${until}.`;
    await dated({ product: "CI Secure", member: eli, number: "CI-22318844", role: "personal_schedule", start: day(16), text: sched("CI-22318844", day(16), SENT) });
    await test("D5 a plan with one kind of cover: the printed sentence beside Covered (TE2 round 185)", async () => { const t = await ciTile(eli); assert.equal(t.status, "covered"); assert.equal(t.gapNote, `Printed on this policy: ${SENT.slice(0, -1)}`); });
  } finally {
    for (const t of ["policy_coverages", "policy_members", "policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
}

async function main() {
  await pure(); await db();
  if (failures.length) { console.error(failures.join("\n")); console.error(`new policy wait: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`new policy wait: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
