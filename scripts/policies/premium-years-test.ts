/** TE2 round 201, a retired pair: premiums paid for a printed number of years that are over, a letter's new premium "because of
 * your age", a choice of a cheaper plan lost after a day, and a funeral plan that pays back premiums at first. Made-up
 * papers. The route part uses a disposable PostgreSQL. No model call, no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:premium-years-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { newPolicyWaitNote } from "@/lib/coverage/new-policy-wait";
import { letterAsksOf } from "@/lib/policies/letter-asks";
import { dayOf } from "@/lib/policies/policy-dates";
import { premiumLetterOf } from "@/lib/policies/premium-letter";
import { premiumYears, premiumYearsOver } from "@/lib/policies/printed-lapse";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const pages = (text: string) => [{ page: 1, text }];
const POLICY = (line: string) => `Policy Document\nAlder With Profits Whole Life\nPolicy Number: AW-0088-1\nPremium: S$620.00 a year\n${line}`;
const THIRTY = "Premiums are payable for 30 years.", TODAY = dayOf("26/12/2026")!;
const RISE = "Your premium will change from S$540.00 to S$612.00 a month from 1 February 2027 because of your age.";
const MOVE = "You can move to a plan with a lower premium if you write to us by 20 January 2027.";
const LETTER = (...l: string[]) => `Alder Health\nYour renewal\nPolicy Number: AH-7720-4\n10 December 2026\nDear Harold Alder,\nYour plan renews on 1 February 2027.\n${l.join("\n")}`;
const BACK = "In the first 2 years we return the premiums you paid instead of the funeral benefit.";

async function main() {
  for (const [line, n] of [[THIRTY, 30], ["Premium payment term: 10 years", 10], ["Premium term: 20 years", 20], ["Premiums payable for 25 years from the policy start date.", 25], ["You pay premiums for 15 years.", 15], ["Annual premiums are payable for the first 10 policy years.", 10], ["Premium paying period 5 years", 5], ["Premiums payable: 30 years", 30]] as const)
    await test(`read: ${line}`, () => assert.equal(premiumYears(pages(POLICY(line))), n));
  for (const line of ["Rider premiums are payable for 10 years.", "Critical Illness Rider\nPremiums are payable for 10 years.", "Premiums are payable for 30 years or until age 65, whichever is later.", `${THIRTY}\nHowever, you may pay for longer.`, `${THIRTY}\nThen a lower premium is payable.`, `${THIRTY}\nNext premium due: 1 March 2027`, `${THIRTY}\nPremium term: 10 years`, `${THIRTY}\nPremiums for the waiver are payable for 40 years.`,
    `${THIRTY}\nThe hospital rider premium is payable for life.`, `${THIRTY}\nThe hospital cover's premium\nis payable for life.`, `${THIRTY}\nPremiums for the increase in sum assured in 2010 are payable until 2040.`, `${THIRTY}\nPremium for the extra cover: payable to age 85`, "Premium term: 10 years\nThis plan is renewable at the end of the term.", "If you choose limited pay,\npremiums are payable for 10 years.", "Premiums are guaranteed for 10 years.", "Premium paid for 2 years", "Policy term: 30 years", "Your premium has not changed for 10 years.", "Premiums are payable for life."])
    await test(`CONTROL not read: ${line.replace(/\n/g, " / ")}`, () => assert.equal(premiumYears(pages(POLICY(line))), null));
  await test("over only once the last year has passed, from a printed start", () => {
    assert.deepEqual([premiumYearsOver(30, "1988-03-01", TODAY), premiumYearsOver(30, "1996-11-01", TODAY), premiumYearsOver(30, "1996-12-15", TODAY), premiumYearsOver(30, "2010-01-01", TODAY), premiumYearsOver(30, null, TODAY), premiumYearsOver(null, "1988-03-01", TODAY)], [true, true, false, false, false, false]);
  });
  await test("the letter's new premium with its plain reason", () => { assert.deepEqual([premiumLetterOf(pages(LETTER(RISE, MOVE)))?.sentence, premiumLetterOf(pages(LETTER(RISE.replace("your age", "higher medical costs"))))?.amount], [RISE, 612]); });
  for (const why of ["because of your age if you stay on this plan", "because of your Dental rider", "unless you write to us"]) await test(`CONTROL no plain reason: ${why}`, () => assert.equal(premiumLetterOf(pages(LETTER(RISE.replace("because of your age", why)))), null));
  await test("the last day to move to a cheaper plan", () => {
    for (const s of [MOVE, "You may switch your plan to a plan with a lower premium by writing to us before 20/01/2027."]) assert.equal(letterAsksOf(pages(LETTER(RISE, s)), TODAY)[0]?.sentence, s);
    for (const s of [MOVE.replace("2027", "2026"), "You can upgrade to a higher plan if you write to us by 20 January 2027.", "You can move to a plan with a lower premium.", "You cannot move to another plan if you write to us by 20 January 2027.", "You can add a rider if you tell us by 20 January 2027."]) assert.deepEqual(letterAsksOf(pages(LETTER(s)), TODAY), [], s);
  });
  const doc = (line: string, start = "2025-09-01") => ({ id: "a", document_role: "personal_schedule", effective_date: start, policy_number: "AF-9053-6", wait_text: `Policy Schedule\nAlder Funeral Plan\nPolicy Number: AF-9053-6\nPeriod of insurance: 1 September 2025 to 31 August 2051\nFuneral benefit: S$10,000\n${line}` }) as Parameters<typeof newPolicyWaitNote>[1][number];
  const note = (line: string, c = "Death", start?: string) => newPolicyWaitNote(c, [doc(line, start)], [], TODAY, new Set(["a"]));
  await test("a funeral plan that pays back premiums at first says so beside Covered", () => {
    for (const s of [BACK, "If you die in the first two years, we only refund the premiums paid.", "If death occurs from natural causes within the first 24 months, we will return all premiums paid."]) assert.equal(note(s), `Printed on this policy: ${s.replace(/\.$/, "")}`, s);
    assert.equal(note(`${BACK}\nIf death is by accident we pay the full benefit.`), `Printed on this policy: ${BACK} If death is by accident we pay the full benefit`);
    for (const c of ["Hospitalisation", "Critical Illness"]) assert.equal(note(BACK, c), null, c);
    for (const s of ["In the first 2 years we return the premiums you paid if you cancel.", "We return the premiums you paid if you cancel in the first 14 days.", "In the first year we charge no premiums."]) assert.equal(note(s), null, s);
    assert.equal(note(BACK, "Death", "2024-09-01"), null, "the two years are over");
    assert.equal(newPolicyWaitNote("Death", [doc(BACK)], [], dayOf("02/09/2027")!, new Set(["a"])), null, "over");
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query } = await import("@/lib/db/client");
    const { GET: premiums } = await import("@/app/api/premiums/summary/route"), { GET: stages } = await import("@/app/api/policies/life-stages/route"), { GET: home } = await import("@/app/api/dashboard/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household premium years')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const harold = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Harold Alder','self') RETURNING id", [id])).rows[0].id;
      const paper = async (name: string, number: string, start: string, text: string, premium: number | null) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,'Alder Life',$4,'Life','a.pdf',gen_random_uuid()::text,'ready','personal_schedule',$5,true,95,'scan_clean') RETURNING id`, [id, harold, name, number, start])).rows[0].id;
        await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, harold]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, text]);
        await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified) VALUES($1,$2,$3,'Death',10000,'SGD',$4,1,'S$10,000',true,true)`, [id, p, harold, name]);
        if (premium != null) await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,source_page) VALUES($1,$2,$3,'Alder Life',$4,$5,$6,'SGD','annual',$2,1)", [id, p, harold, name, number, premium]);
      };
      await paper("Alder With Profits Whole Life", "AW-0088-1", "1988-03-01", POLICY(THIRTY), 620);
      await paper("Alder Later Life", "AL-2044-7", ago(3000), POLICY(THIRTY).replace("AW-0088-1", "AL-2044-7").replace("620", "410"), 410);
      const get = async <T,>(route: (r: NextRequest) => Promise<Response>, path: string): Promise<T> => { const r = await route(new NextRequest(`http://localhost/api/${path}`)); assert.equal(r.status, 200); return await r.json() as T; };
      await test("Premiums leaves the finished one out of the total and says why", async () => {
        const { people } = await get<{ people: { premiums: { annual: number; note: string | null; items: { product_name: string }[]; missing: string[] } }[] }>(premiums, "premiums/summary"), p = people[0].premiums;
        assert.deepEqual([p.annual, p.items.map((i) => i.product_name), p.missing], [410, ["Alder Later Life"], []]);
        assert.match(p.note ?? "", /Alder With Profits Whole Life: the years its document says premiums are paid for are over/);
      });
      await test("Life stages says the years are over", async () => {
        const { policies } = await get<{ policies: { name: string; premiumYearsOver?: number; premiumTerm: string | null }[] }>(stages, `policies/life-stages?member=${harold}`);
        assert.deepEqual(policies.flatMap((p) => p.premiumYearsOver ? [[p.name, p.premiumYearsOver, p.premiumTerm]] : []), [["Alder With Profits Whole Life", 30, "30 years"]]);
      });
      const edith = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Edith Alder','spouse') RETURNING id", [id])).rows[0].id;
      await paper("Alder Funeral Plan", "AF-9053-6", ago(480), `Policy Schedule\nAlder Funeral Plan\nPolicy Number: AF-9053-6\nPolicy start: ${ago(480)}\nFuneral benefit: S$10,000\n${BACK}`, null);
      await query("UPDATE policies SET family_member_id=$2 WHERE account_id=$1 AND policy_number='AF-9053-6'", [id, edith]);
      await query("UPDATE policy_members SET family_member_id=$2 WHERE account_id=$1 AND policy_id=(SELECT p.id FROM policies p WHERE p.account_id=$1 AND p.policy_number='AF-9053-6')", [id, edith]);
      await query("UPDATE policy_coverages SET family_member_id=$2 WHERE account_id=$1 AND product_name='Alder Funeral Plan'", [id, edith]);
      await test("Home: Covered, with what is paid in the first two years", async () => {
        const { coverages } = await get<{ coverages: { category: string; status: string; gapNote?: string | null }[] }>(home, `dashboard?poll=1&familyMemberId=${edith}`), t = coverages.find((c) => c.category === "Death" || /life/i.test(c.category))!;
        assert.deepEqual([t.status, t.gapNote], ["covered", `Printed on this policy: ${BACK.slice(0, -1)}`]);
      });
    } finally {
      for (const t of ["premium_records", "policy_coverages", "policy_members", "policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
      await query("DELETE FROM household_members WHERE household_id=$1", [id]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  } else console.log("route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  console.log(`premium years: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`- ${f}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
