/** A child leaving a parent's plan (TE2 round 212): a birthday that ends their cover, in the ways an insurer writes it, and the plan of
 * their own with its day to apply. The rules first, then Policy dates and Life stages on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:first-job-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { printedPersonCoverEnds } from "@/lib/policies/person-cover-end";
import { dayOf } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const PLAN: [string, string, string, string] = ["Teal Family Health Plan", "Teal Health", "TF-7714-2", "Health"];

async function main() {
  const people = [{ id: "ada", names: ["Ada Brandt"], relationship: "self" }, { id: "finn", names: ["Finn Brandt"], relationship: "child" }, { id: "ivo", names: ["Ivo Brandt"], relationship: "child" }], today = dayOf("2026-12-26")!;
  const ends = (...lines: string[]) => printedPersonCoverEnds([{ page: 1, text: [PLAN[1], `Policy Number: ${PLAN[2]}`, "Date: 14/12/2026", "Dear Ada Brandt,", ...lines].join("\n") }], people, today, { number: PLAN[2], insurer: PLAN[1], product: PLAN[0] }).map((e) => `${e.memberId} ${e.on} ${e.convertBy ?? "-"}`);
  const YOURS = "Your own cover does not change.";
  await test("a birthday that ends their cover", () => {
    for (const s of ["Finn Brandt turns 25 on 20 January 2027 and will no longer be covered from that day.", "Finn Brandt will reach the age of 25 on 20 January 2027, and their cover under this plan will end on that day.", "Finn Brandt's cover ends on 20 January 2027, when Finn turns 25.", "Finn Brandt's cover will end on 20 January 2027 when they reach age 25.", "When Finn Brandt turns 25 on 20 January 2027, their cover will end.",
      "From 20 January 2027, Finn Brandt will no longer be covered under this plan.", "We will stop covering Finn Brandt on 20 January 2027.", "Finn Brandt will be too old for this plan from 20 January 2027."]) { assert.deepEqual(ends(s), ["finn 2027-01-20 -"], s); assert.deepEqual(ends(s, YOURS), ["finn 2027-01-20 -"], s); }
  });
  const E = "Finn Brandt turns 25 on 20 January 2027 and will no longer be covered from that day.", OWN = "Finn can move to a plan of their own without health questions.";
  await test("the plan of their own, and the day to apply in the next sentence", () => {
    for (const a of ["Please apply by 31 January 2027.", "They must apply by 31 January 2027.", "You need to apply before 31 January 2027."]) assert.deepEqual(ends(E, OWN, a, YOURS), ["finn 2027-01-20 2027-01-31"], a);
    assert.deepEqual(ends(E, OWN), ["finn 2027-01-20 -"]);
  });
  await test("two children leaving in one letter: each one's end, and only their own day to apply", () => {
    const I = "Ivo Brandt turns 21 on 3 February 2027 and will no longer be covered from that day.", IVO = "Ivo can move to a plan of their own.", A = "Please apply by 31 January 2027.", B = "Please apply by 14 February 2027.";
    for (const [l, want] of [[[E, I, OWN], ["finn 2027-01-20 -", "ivo 2027-02-03 -"]], [[E, OWN, A, I, IVO, B], ["finn 2027-01-20 2027-01-31", "ivo 2027-02-03 2027-02-14"]], [[E, I, OWN, A, IVO, B], ["finn 2027-01-20 2027-01-31", "ivo 2027-02-03 2027-02-14"]], [[E, I, IVO, B], ["finn 2027-01-20 -", "ivo 2027-02-03 2027-02-14"]],
      [[E, I, "He can take a plan of his own if he applies by 14 February 2027."], ["finn 2027-01-20 -", "ivo 2027-02-03 2027-02-14"]], [[E, IVO, B], ["finn 2027-01-20 -"]], [[E, "Ivo can stay on this plan until he is 25."], []]] as [string[], string[]][]) assert.deepEqual(ends(...l), want, l.join(" / "));
  });
  await test("and never a rule, a condition, a part of the cover or someone else's birthday", () => {
    for (const l of [["Finn Brandt turns 25 on 20 January 2027.", "The plan covers children until age 25."], ["Finn Brandt turns 25 on 20 January 2027 and will no longer be covered from that day unless you send us proof of study."], ["Finn Brandt's cover ends on 20 January 2027, when Finn turns 25, unless he is a student."], ["Finn Brandt turns 25 on 20 January 2027 and will no longer be covered for dental care from that day."],
      ["Finn Brandt turns 25 on 20 January 2027 and will still be covered from that day."], ["If Finn Brandt turns 25 on 20 January 2027, his cover will end."], [E, "This applies to the dental part only."], ["Finn Tan's cover ends on 20 January 2027, when Finn turns 25."], ["We will stop covering Finn Brandt's dental bills on 20 January 2027."]]) assert.deepEqual(ends(...l), [], l.join(" / "));
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET: datesOf } = await import("@/app/api/policies/dates/route"), { GET: lifeOf } = await import("@/app/api/policies/life-stages/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (n: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(n)}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household first job')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const ada = await person("Ada Brandt", "self"), finn = await person("Finn Brandt", "child");
      const paper = async (role: string, from: string | null, to: string | null, text: string[]) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,$4,$5,$6,'a.pdf',gen_random_uuid()::text,'ready',$7,$8,$9,true,95,'scan_clean') RETURNING id`, [id, ada, ...PLAN, role, from, to])).rows[0].id;
        for (const w of [ada, finn]) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, [PLAN[1], PLAN[0], `Policy Number: ${PLAN[2]}`, ...text].join("\n")]);
      };
      await paper("personal_schedule", day(-240), day(125), ["Insured persons: Ada Brandt, Finn Brandt"]);
      await paper("insurer_letter", null, null, [`Date: ${words(-12)}`, "Dear Ada Brandt,", `Finn Brandt turns 25 on ${words(25)} and will no longer be covered from that day.`, OWN, `Please apply by ${words(36)}.`, YOURS]);
      type P = { endsOn: string; personEnd?: { on: string; convertByText?: string } };
      const read = async (get: typeof datesOf, path: string, who: string) => { const r = await get(new NextRequest(`http://localhost/api/policies/${path}?member=${who}`)); assert.equal(r.status, 200); return ((await r.json()) as { policies: P[] }).policies[0]; };
      await test("Policy dates and Life stages: theirs ends on the birthday with the day to apply, the parent's does not", async () => {
        for (const [get, path] of [[datesOf, "dates"], [lifeOf, "life-stages"]] as const) {
          const his = await read(get, path, finn), hers = await read(get, path, ada);
          assert.equal(his.endsOn, day(25), path); assert.equal(his.personEnd?.on, day(25)); assert.ok(his.personEnd?.convertByText, JSON.stringify(his.personEnd));
          assert.equal(hers.endsOn, day(125), path); assert.equal(hers.personEnd, undefined);
        }
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined); }
  } else console.log("first job: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  console.log(`first job: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
