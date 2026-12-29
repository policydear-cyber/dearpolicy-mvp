/** A family moving house (TE2 round 211): the home plan the insurer ends early because the house was sold, a loan plan that waits
 * for the new loan agreement. The rules first, then Policy dates and Life stages on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:moving-house-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { printedEarlyEnd } from "@/lib/policies/early-policy-end";
import { letterAsksOf } from "@/lib/policies/letter-asks";
import { dayOf } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const HOME: [string, string, string, string] = ["Lark Home Plan", "Lark General", "LH-2290-4", "Home"];

async function main() {
  const end = (...lines: string[]) => printedEarlyEnd([{ text: [HOME[1], HOME[0], `Policy Number: ${HOME[2]}`, "Date: 10/12/2026", "Dear Mira Falk,", ...lines].join("\n") }], { number: HOME[2], insurer: HOME[1], products: [HOME[0]], people: ["Mira Falk", "Otto Falk"] });
  const E = "Your home plan ends on 15 January 2027.", SOLD = "You told us that you sold 12 Sample Road.", REFUND = "We will refund S$58.00 to your bank account.";
  await test("an end on a day to come, where the letter says why", () => {
    for (const l of [[SOLD, E, REFUND], [SOLD, E], [E, REFUND], ["You told us you have moved out of 12 Sample Road.", "Your policy will end on 15 January 2027."], ["You told us that you no longer live at 12 Sample Road.", "So your home insurance will stop on 15 January 2027."], ["You told us you are selling your flat.", "Your plan will be cancelled from 15 January 2027."],
      ["As you asked, your policy ends on 15 January 2027."], ["As you asked, we have cancelled your home plan.", "Your cover ends on 15 January 2027."], ["We have cancelled your home plan at your request.", "Your cover will end on 15 January 2027."], ["You asked us to cancel your home plan.", E], ["You asked us to cancel your home plan from 15 January 2027.", E], ["You asked us to cancel your home plan.", "Your cover ends on 15 January 2027.", REFUND], ["Your home plan is cancelled from 15 January 2027."]]) assert.equal(end(...l)?.on, "15 January 2027", l.join(" / "));
  });
  await test("under the title such a letter has, which alone ends nothing", () => {
    for (const t of ["Your home plan is ending", "About your home plan", "Your plan is coming to an end", "Cancellation of your home plan", "Confirmation of cancellation", "Re: End of your home insurance", "Important notice about your home plan", "Changes to your cover", "Lark Home Plan is ending"]) {
      const titled = (...l: string[]) => printedEarlyEnd([{ text: [t, HOME[1], HOME[0], `Policy Number: ${HOME[2]}`, "Date: 10/12/2026", "Dear Mira Falk,", ...l].join("\n") }], { number: HOME[2], insurer: HOME[1], products: [HOME[0]], people: ["Mira Falk"] });
      const below = (...l: string[]) => printedEarlyEnd([{ text: [HOME[1], HOME[0], `Policy Number: ${HOME[2]}`, "Date: 10/12/2026", t, "Dear Mira Falk,", ...l].join("\n") }], { number: HOME[2], insurer: HOME[1], products: [HOME[0]], people: ["Mira Falk"] });
      for (const read of [titled, below]) { assert.equal(read(SOLD, E, REFUND)?.on, "15 January 2027", t); assert.equal(read(E), null, t); assert.equal(read(SOLD, REFUND), null, t); }
    }
    for (const t of ["Your travel plan is ending", "Your home plan is ending unless you renew", "Your dental cover is ending"]) assert.equal(end(t, SOLD, E), null, t);
    assert.equal(end("You told us that you sold your car.", E), null, "another thing sold");
  });
  await test("and never a term's ordinary end, another policy's, a part's, or a letter that disagrees with itself", () => {
    for (const l of [[E], ["Your policy ends on 15 January 2027.", "To renew it, please pay S$220.00 by 15 January 2027."], [SOLD, REFUND], [SOLD, E, "Your cover for 4 Elm Road goes on."], ["You told us that you sold 12 Sample Road but still live there.", E], ["You told us that you sold 12 Sample Road and bought another home.", E], [SOLD, "Your travel plan ends on 15 January 2027."], [SOLD, "Your contents cover ends on 15 January 2027."],
      ["You asked us to cancel your home plan from 1 February 2027.", E], [SOLD, E, "Your home plan ends on 20 January 2027."], [SOLD, "If you do not reply, your home plan ends on 15 January 2027."], ["You asked us to cancel your home plan.", "We need your signature first."], ["You asked us to cancel policy LH-9999-1.", E]]) assert.equal(end(...l), null, l.join(" / "));
  });
  const TODAY = dayOf("2026-12-26")!, said = (...l: string[]) => letterAsksOf([{ page: 1, text: ["Dear Otto Falk,", ...l].join("\n") }], TODAY).map((a) => a.sentence);
  await test("a loan agreement is a paper, and cover that will not start without it is quoted with the request", () => {
    const LOAN = "Please send us your new loan agreement by 10 January 2027.", NOT = "If we do not receive it, your cover will not start on 15 January 2027.";
    assert.deepEqual(said("Your cover has not started yet.", LOAN, NOT), [`${LOAN} ${NOT}`]);
    for (const s of ["Please send us your tenancy agreement by 10 January 2027.", "Please send us a copy of the sale and purchase agreement by 10 January 2027.", "Please send us your employment contract by 10 January 2027."]) assert.deepEqual(said(s), [s], s);
    for (const s of ["Please send us your loan payment by 10 January 2027.", "Please send us your loan agreement.", "Your loan agreement ends by 10 January 2027."]) assert.deepEqual(said(s), [], s);
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET: datesOf } = await import("@/app/api/policies/dates/route"), { GET: lifeOf } = await import("@/app/api/policies/life-stages/route");
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1" });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (n: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(n)}T00:00:00Z`));
    const made: string[] = [];
    const household = async (later: [role: string, from: string | null, text: string[]][] = [], lines = [SOLD, `Your home plan ends on ${words(20)}.`, REFUND]) => {
      const id = randomUUID(), user = randomUUID(); made.push(id); process.env.DEV_ACCOUNT_ID = user;
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household moving house')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const mira = await person("Mira Falk", "self"), otto = await person("Otto Falk", "spouse");
      const paper = async (role: string, who: string[], from: string | null, to: string | null, text: string[]) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,$4,$5,$6,'a.pdf',gen_random_uuid()::text,'ready',$7,$8,$9,true,95,'scan_clean') RETURNING id`, [id, who[0], ...HOME, role, from, to])).rows[0].id;
        for (const w of who) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, [HOME[1], HOME[0], `Policy Number: ${HOME[2]}`, ...text].join("\n")]);
      };
      await paper("personal_schedule", [mira, otto], day(-270), day(95), ["Insured persons: Mira Falk, Otto Falk"]);
      await paper("insurer_letter", [mira], null, null, [`Date: ${words(-16)}`, "Dear Mira Falk,", ...lines]);
      for (const [role, from, text] of later) await paper(role, [mira], from, null, text);
      type P = { state: string; endsOn: string; endsEarly?: string };
      const read = async (get: typeof datesOf, path: string, who: string) => { const r = await get(new NextRequest(`http://localhost/api/policies/${path}?member=${who}`)); assert.equal(r.status, 200); return ((await r.json()) as { policies: P[] }).policies[0]; };
      return { hers: await read(datesOf, "dates", mira), his: await read(datesOf, "dates", otto), life: await read(lifeOf, "life-stages", mira) };
    };
    try {
      await test("Policy dates and Life stages end on the letter's day, for everyone on the policy", async () => {
        const h = await household();
        for (const p of [h.hers, h.his, h.life]) { assert.equal(p.endsOn, day(20), JSON.stringify(p)); assert.equal(p.endsEarly, `Your home plan ends on ${words(20)}.`); }
        assert.equal(h.hers.state, "ends_soon");
      });
      await test("an older letter changes nothing; a later or undated one, or a later schedule, keeps the schedule's day", async () => {
        assert.equal((await household([["insurer_letter", null, [`Date: ${words(-60)}`, "Dear Mira Falk,", "We have changed your address."]]])).hers.endsOn, day(20));
        for (const later of [["insurer_letter", null, [`Date: ${words(-3)}`, "Dear Mira Falk,", "Your home plan stays as it was."]], ["insurer_letter", null, ["Dear Mira Falk,", "Your home plan stays as it was."]], ["personal_schedule", day(-2), ["Insured person: Mira Falk"]]] as [string, string | null, string[]][]) {
          const h = await household([later]); assert.equal(h.hers.endsOn, day(95), JSON.stringify(later)); assert.equal(h.hers.endsEarly, undefined);
        }
      });
      await test("once the day has come the plan has ended, unless a letter or a schedule sent in between took it back", async () => {
        const PAST = [SOLD, `Your home plan ends on ${words(-2)}.`, REFUND];
        assert.equal((await household([], PAST)).hers.state, "ended");
        for (const later of [["insurer_letter", null, [`Date: ${words(-6)}`, "Dear Mira Falk,", "Your home plan stays as it was."]], ["personal_schedule", day(-6), ["Insured person: Mira Falk"]]] as [string, string | null, string[]][]) {
          const h = await household([later], PAST); assert.deepEqual([h.hers.state === "ended", h.hers.endsOn], [false, day(95)], JSON.stringify(later));
        }
      });
      await test("a letter that only names the term's end, or a later day, changes nothing", async () => {
        assert.equal((await household([], [`Your home plan ends on ${words(20)}.`])).hers.endsOn, day(95));
        assert.equal((await household([], [SOLD, `Your home plan ends on ${words(120)}.`])).hers.endsEarly, undefined);
      });
    } finally { for (const id of made) await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined); }
  } else console.log("moving house: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  console.log(`moving house: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
