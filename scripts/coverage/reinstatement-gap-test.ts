/** TE2 round 126 #1: a critical illness policy lapsed on 1 Jun and was reinstated on 1 Sep; its reinstatement letter prints
 * "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are not covered". Home's CI tile said Covered with nothing of
 * that window. The tile now repeats the window as printed, from any document of the same policy number that says the
 * policy was reinstated. Real GET /api/dashboard on a disposable PostgreSQL, made-up households; no model call, no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s coverage:reinstatement-gap-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { gapDocumentsFor, gapTileNote, reinstatementGap, reinstatementWait, waitTileNote } from "@/lib/coverage/reinstatement-gap";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function pure() {
  await test("G1 the window and what it leaves out, as printed", () => {
    assert.deepEqual(reinstatementGap("Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are not covered"), { what: "illnesses first diagnosed", from: 20605, to: 20696 });
    assert.equal(reinstatementGap("Please note: any critical illness first diagnosed between 1 June 2026 and\n31 August 2026 will not be covered under this policy")?.what, "critical illness first diagnosed");
    assert.equal(reinstatementGap("Accidents occurring from 1 Jun 2026 to 31 Aug 2026 are excluded")?.what, "accidents occurring");
    assert.equal(reinstatementGap("Any illness first diagnosed between 01/06/2026 and 31/08/2026 will not be covered under this policy.")?.what, "illness first diagnosed");
  });
  await test("G2 CONTROLS: nothing unclear is repeated", () => {
    for (const s of [
      "Your policy was reinstated on 1 Sep 2026",
      "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are covered",
      "Between 01/06/2026 and 31/08/2026 nothing is covered",
      "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 or on 15/09/2026 are not covered",
      "Illnesses first diagnosed between 31/08/2026 and 01/06/2026 are not covered",
      "Illnesses first diagnosed on 01/06/2026 are not covered",
      "The premiums due between 01/06/2026 and 31/08/2026 were not paid",
      "Not covered: illnesses first diagnosed between 01/06/2026 and 31/08/2026",
      // Critic on PR 1308: a negated exclusion, a covered window, another clause's verdict, past or resolved wording, a
      // condition or a narrower exclusion after the window, a qualifier inside it.
      "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are not excluded",
      "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 will not be excluded from cover",
      "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are covered and not excluded",
      "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are covered, but pre-existing conditions are not covered",
      "Hospitalisation between 01/06/2026 and 31/08/2026 is payable, however other treatments are not covered",
      "Events between 01/06/2026 and 31/08/2026 were not covered under your lapsed policy but are covered now",
      "Claims between 01/06/2026 and 31/08/2026 are not payable as the policy had lapsed, and this has now been reinstated",
      "Claims for events between 01/06/2026 and 31/08/2026 are not covered unless the reinstatement fee is paid",
      "Claims for events between 01/06/2026 and 31/08/2026 are not covered until we receive the premium",
      "Claims between 01/06/2026 and 31/08/2026 will not be paid unless you pay the overdue premium",
      "Illnesses diagnosed between 01/06/2026 and 31/08/2026 are not covered during the waiting period only",
      "Illnesses diagnosed between 01/06/2026 and 31/08/2026 are not covered for the first 90 days only",
      "Claims for accidents between 1 Jan 2026 and 31 Dec 2026 are not covered for overseas treatment",
      "Injuries from 01/06/2026 to 31/08/2026 caused by self-inflicted acts are excluded",
      "Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are covered; any claim made after 31/08/2026 is not covered",
      "Overseas claims between 01/06/2026 and 31/08/2026 are not covered",
      "Claims other than hospitalisation between 01/06/2026 and 31/08/2026 are not covered",
      "The hospitalisation of a dependant between 01/06/2026 and 31/08/2026 is not covered",
      "A spouse's illness first diagnosed between 01/06/2026 and 31/08/2026 is not covered",
    ]) assert.equal(reinstatementGap(s), null, s);
  });
  await test("G3 the tile line: one window, named by the policy only when the tile has two", () => {
    const docs = [{ policy_number: "CI-2231 8840", gap_sentences: ["Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are not covered"] }];
    assert.equal(gapTileNote(["CI22318840"], docs, () => null), "Not covered: illnesses first diagnosed 1 Jun 2026 to 31 Aug 2026");
    assert.equal(gapTileNote(["CI22318840", "LP-55102"], docs, () => "CI Secure 100"), "CI Secure 100: not covered: illnesses first diagnosed 1 Jun 2026 to 31 Aug 2026");
    assert.equal(gapTileNote(["CI22318840", "LP-55102"], docs, () => null), null, "no name: no line that can't say which");
    assert.equal(gapTileNote(["LP-55102"], docs, () => "X"), null, "another policy's window is not this tile's");
    const two = [...docs, { policy_number: "CI22318840", gap_sentences: ["Illnesses first diagnosed between 01/02/2025 and 30/04/2025 are not covered"] }];
    assert.equal(gapTileNote(["CI22318840"], two, () => null), null, "two different windows: nothing");
  });
  // TE2 round 158 #2: a reinstated critical illness policy said Covered with no word of its new waiting period.
  const BACK = "Example Life\nDear Helen Tay,\nYour policy has been reinstated with effect from 15/10/2026", at = (iso: string) => Math.floor(Date.parse(iso) / 86_400_000);
  await test("W1 a waiting period that starts again, and from which day", () => {
    for (const s of ["Cover for critical illness starts again after a new waiting period of 90 days from that date", "A new waiting period of 90 days applies from 15 October 2026", "A new 90-day waiting period applies from the date of reinstatement.",
      "The waiting period of 90 days for critical illness starts again from that date", "Your cover will begin again after a new waiting period of 90 days"]) {
      const w = reinstatementWait([BACK, s]); assert.deepEqual([w?.days.replace(/s$/, ""), w?.from, w?.until], ["90 day", at("2026-10-15"), at("2027-01-13")], s);
    }
    assert.equal(reinstatementWait([BACK, "A new waiting period of 3 months applies from that date"])?.until, at("2027-01-15"));
    // TE2 on #1478: the period not called new runs from the reinstatement, or it isn't one.
    for (const s of ["A 90-day waiting period applies from the reinstatement date", "A waiting period of 90 days applies from the date of reinstatement", "The 90-day waiting period restarts from 15/10/2026", "The 90-day waiting period will start again from that date", "A new waiting period of 90 days will apply", "A new 90-day waiting period applies to critical illness", "Any critical illness diagnosed within 90 days from the date of reinstatement is not covered", "Critical illness first diagnosed within 90 days of reinstatement will not be covered"]) {
      const w = reinstatementWait([BACK, s]); assert.deepEqual([w?.days, w?.from, w?.until], ["90 days", at("2026-10-15"), at("2027-01-13")], s);
    }
    for (const s of ["A 90-day waiting period applies from 01/02/2020", "A 90-day waiting period applies", "A waiting period of 90 days applies to critical illness", "Any critical illness diagnosed within 90 days from 01/02/2020 is not covered", "Any critical illness diagnosed within 90 days from the date of reinstatement is covered", "Any critical illness diagnosed within 90 days of birth is not covered", "A 90-day waiting period applies from the reinstatement date unless you were insured elsewhere", "The waiting period will start again from the reinstatement date"]) assert.equal(reinstatementWait([BACK, s]), null, s);
    const twice = [BACK, "A new waiting period of 90 days applies from that date", "Any critical illness diagnosed within 90 days from the date of reinstatement is not covered"];
    assert.equal(reinstatementWait(twice)?.cover, "critical illness"); assert.equal(reinstatementWait([...twice, "A new waiting period of 90 days applies to hospital stays from that date"]), null);
    assert.equal(waitTileNote("Death", ["KL-1200"], [{ policy_number: "KL-1200", gap_sentences: [BACK, "Any critical illness diagnosed within 90 days from the date of reinstatement is not covered"] }], at("2026-12-25"), () => null), null, "an illness's wait is not another cover's");
  });
  await test("W2 anything else says nothing", () => {
    const W = "A new waiting period of 90 days applies from that date";
    for (const s of ["The waiting period of 90 days does not start again from that date", "A new waiting period of 90 days may apply from that date", "If you claim, a new waiting period of 90 days applies from that date", "No new waiting period applies", "The waiting period is 90 days", "A new waiting period of 90 days applies from that date for overseas treatment"])
      assert.equal(reinstatementWait([BACK, s]), null, s);
    for (const b of ["Your policy will be reinstated from 15/10/2026", "If your policy is reinstated on 15/10/2026", "Your policy was not reinstated on 15/10/2026", "Your other policy was reinstated on 15/10/2026", "Your cover for hospital stays was reinstated on 15/10/2026", "Your policy cover for Omar has been reinstated on 15/10/2026", "Your policy was reinstated"]) assert.equal(reinstatementWait([b, W]), null, b);
    assert.equal(reinstatementWait([BACK, W, "A new waiting period of 30 days applies from that date"]), null, "two lengths");
    assert.equal(reinstatementWait([BACK, "Your policy was reinstated on 01/02/2020", W]), null, "two reinstatements");
  });
  // Critic on #1478.
  await test("W2b any other word of the waiting period or the reinstatement, in this letter or another, says nothing", () => {
    const W = "A new waiting period of 90 days applies from that date", at0 = at("2026-12-25");
    const more = ["We have waived this waiting period for you.", "You have already served this waiting period.", "The waiting period is for critical illness only.", "This waiting period does not apply to accidents.", "The reinstatement was cancelled on 01/11/2026.", "We have waived the new waiting period on your reinstated policy."];
    for (const s of more) {
      assert.equal(reinstatementWait([BACK, W, s]), null, s);
      assert.equal(waitTileNote("Critical Illness", ["KL-1200"], [{ policy_number: "KL-1200", gap_sentences: [BACK, W] }, { policy_number: "KL-1200", document_role: "insurer_letter", gap_sentences: [s] }], at0, () => null), null, `another letter: ${s}`);
    }
    for (const s of ["You may apply to reinstate it within 3 years of that date.", "Reinstatement of your policy", "Thank you for your reinstatement application."]) {
      assert.ok(reinstatementWait([BACK, W, s]), s);
      assert.ok(waitTileNote("Critical Illness", ["KL-1200"], [{ policy_number: "KL-1200", gap_sentences: [BACK, W] }, { policy_number: "KL-1200", document_role: "insurer_letter", gap_sentences: [s] }], at0, () => null), `the lapse letter: ${s}`);
    }
    assert.ok(reinstatementWait(["Your policy KL-CC-2207741 lapsed on 1 June 2026 and was reinstated on 1 September 2026", W]));
  });
  await test("W2c a group number's letter speaks only to the person it is linked to", () => {
    const d = (linked: string[], n = "GP-700811") => ({ policy_number: n, linked });
    assert.deepEqual(gapDocumentsFor([d(["a"]), d(["b"])], "b").length, 1);
    assert.deepEqual(gapDocumentsFor([d([]), d(["a"]), d(["b"])], "b").length, 1, "linked to no one, a shared number");
    assert.deepEqual(gapDocumentsFor([d([]), d(["b"]), d(["a"], "ZZ-1000")], "b").length, 2, "linked to no one, this person's number only");
  });
  // Critic on #1484: a cover's name inside a phrase that says something else names no cover.
  await test("W2d a phrase that only holds a cover's name says nothing", () => {
    const note = (s: string) => waitTileNote("Critical Illness", ["KL-1200"], [{ policy_number: "KL-1200", gap_sentences: [BACK, s] }], at("2026-12-25"), () => null);
    for (const w of ["Any critical illness except cancer", "Any non critical illness", "Any child critical illness", "Your spouse critical illness", "Any pre-existing critical illness", "No critical illness", "Previously the critical illness"]) assert.equal(note(`${w} diagnosed within 90 days of reinstatement is not covered`), null, w);
    for (const w of ["your spouse critical illness", "optional critical illness cover", "any increase in cover"]) assert.equal(note(`A new waiting period of 90 days applies to ${w} from that date`), null, w);
    for (const s of ["Any critical illness diagnosed within 90 days of reinstatement is not covered", "Critical illnesses diagnosed within 90 days of reinstatement are not covered", "A new waiting period of 90 days applies to your critical illness cover from that date"]) assert.equal(note(s), "New waiting period of 90 days from 15 Oct 2026", s);
  });
  await test("W3 on the cover it names, and only while it runs", () => {
    const docs = [{ policy_number: "KL-CC-2207741", gap_sentences: [BACK, "Cover for critical illness starts again after a new waiting period of 90 days from that date"] }], n = ["KL-CC-2207741"];
    assert.equal(waitTileNote("Critical Illness", n, docs, at("2026-12-25"), () => null), "New waiting period of 90 days from 15 Oct 2026");
    assert.equal(waitTileNote("Critical Illness", n, docs, at("2027-01-14"), () => null), null, "over");
    assert.equal(waitTileNote("Death", n, docs, at("2026-12-25"), () => null), null, "another cover");
    assert.equal(waitTileNote("Critical Illness", [...n, "XX-90001"], docs, at("2026-12-25"), () => "Kestrel Critical Care"), "Kestrel Critical Care: new waiting period of 90 days from 15 Oct 2026");
    assert.equal(waitTileNote("Critical Illness", ["XX-90001"], docs, at("2026-12-25"), () => null), null, "another policy");
  });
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
  const SCHED = (n: string) => `POLICY SCHEDULE\nPolicy number ${n}\nLife assured Raymond Teo\nCritical illness sum assured S$100,000`;
  const LETTER = (n: string, body: string) => `Harbourline Assurance\nPolicy number ${n}\nDear Raymond Teo,\n${body}`;
  try {
    const ray = await person("Raymond Teo");
    await doc({ product: "CI Secure 100", member: ray, number: "CI-22318840", role: "personal_schedule", text: SCHED("CI-22318840") });
    await doc({ product: "CI Secure 100", member: ray, number: "CI-22318840", role: "other", cover: false, text: LETTER("CI-22318840", "Your policy lapsed on 1 June 2026 and was reinstated on 1 September 2026. Illnesses first diagnosed between 01/06/2026 and\n31/08/2026 are not covered. All other terms are unchanged.") });
    await test("D1 a reinstatement letter of the same policy number: the CI tile stays Covered and repeats its window", async () => {
      const t = await ciTile(ray); assert.equal(t.status, "covered", JSON.stringify(t));
      assert.equal(t.gapNote, "Not covered: illnesses first diagnosed 1 Jun 2026 to 31 Aug 2026", JSON.stringify(t));
    });
    const ann = await person("Ann Lim");
    await doc({ product: "CareFirst CI", member: ann, number: "CF-77120031", role: "personal_schedule", text: SCHED("CF-77120031") });
    await doc({ product: "CareFirst CI", member: ann, number: "CF-77120031", role: "other", cover: false, text: LETTER("CF-77120031", "Thank you for your payment. Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are not covered.") });
    await test("D2 CONTROL: a window on a letter that never says the policy was reinstated says nothing", async () => assert.equal((await ciTile(ann)).gapNote ?? null, null));
    const kim = await person("Kim Ong"), from = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10).split("-").reverse().join("/");
    await doc({ product: "SureCI", member: kim, number: "SC-4410027", role: "personal_schedule", text: SCHED("SC-4410027") });
    await doc({ product: "SureCI", member: kim, number: "SC-4410027", role: "insurer_letter", cover: false, text: LETTER("SC-4410027", `Your policy has been reinstated with effect from ${from}.\nCover for critical illness starts again after a new waiting period of 90 days from that date.`) });
    await test("D4 the CI tile stays Covered and says the new waiting period", async () => { const t = await ciTile(kim); assert.equal(t.status, "covered"); assert.match(t.gapNote ?? "", /^New waiting period of 90 days from \d{1,2} \w{3} \d{4}$/); });
    const lee = await person("Lee Ong");
    await doc({ product: "SureCI", member: lee, number: "SC-4410027", role: "personal_schedule", text: SCHED("SC-4410027") });
    await doc({ product: "SureCI", member: kim, number: "SC-4410027", role: "insurer_letter", cover: false, text: LETTER("SC-4410027", "Your policy lapsed. Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are not covered. You may apply to reinstate it within 3 years of that date.") });
    await test("D5 another person under the same number: neither the window nor the waiting period of the first", async () => {
      assert.equal((await ciTile(lee)).gapNote ?? null, null); assert.match((await ciTile(kim)).gapNote ?? "", /^Not covered: illnesses .+\. New waiting period of 90 days from /);
    });
    const bo = await person("Bo Tan");
    await doc({ product: "VitalCI", member: bo, number: "VC-30012", role: "personal_schedule", text: SCHED("VC-30012") });
    await doc({ product: "VitalCI", member: bo, number: "VC-30012", role: "policy_wording", cover: false, text: "POLICY WORDING\nVC-30012\nIf the policy is reinstated, illnesses first diagnosed between 01/01/2020 and 31/12/2020 are not covered." });
    await doc({ product: "Other Plan", member: bo, number: "OP-99001", role: "other", cover: false, text: LETTER("OP-99001", "Your policy was reinstated. Illnesses first diagnosed between 01/06/2026 and 31/08/2026 are not covered.") });
    await test("D3 CONTROL: a general wording, or another policy's letter, says nothing on this tile", async () => assert.equal((await ciTile(bo)).gapNote ?? null, null));
  } finally {
    for (const t of ["policy_coverages", "policy_members", "policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
}

async function main() {
  await pure(); await db();
  if (failures.length) { console.error(failures.join("\n")); console.error(`reinstatement gap: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`reinstatement gap: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
