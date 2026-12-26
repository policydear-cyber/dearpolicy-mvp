/** TE2 round 204: a letter that says the cover goes on past its printed end is quoted beside that end, on Home and Life stages;
 * and a newborn's own Home says what the parents' plan prints of a newborn and what a letter asks for them by name.
 * Made-up people and plans. DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgresql://... tsx scripts/policies/cover-continues-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { coverContinuesOf } from "@/lib/policies/cover-continues";
import { babyLinesOf, namesBaby } from "@/lib/policies/baby-plan-lines";
import { letterAskLine } from "@/lib/policies/lapse-notice-line";
import { dayOf } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
const test = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); passed += 1; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };
const END = dayOf("2026-12-31")!, SAID = "Your cover continues from 1 January 2027 to 31 December 2027.";
const of = (text: string, end = END) => coverContinuesOf([{ text }], end)?.sentence ?? null;

async function main() {
  await test("the letter's sentence is found, in several insurers' words", () => {
    for (const s of [SAID, "Your group cover has been renewed until 31/12/2027.", "Your policy will continue from 01/01/2027 to 31/12/2027.", "Your employer has renewed your group cover from 1 January 2027 to 31 December 2027.", "We have extended your cover to 30 June 2027."])
      assert.equal(of(`Dear Anders Holt\nYour benefits for 2027.\n${s}\nThank you.`), s, s);
  });
  await test("nothing is said of a condition, another period, an earlier day, or two days", () => {
    for (const s of ["Your cover continues from 1 January 2027 to 31 December 2027 if we receive the premium.", "Your cover continues from 1 June 2027 to 31 May 2028.", "Your cover continues until 30 November 2026.", "Your cover may be renewed until 31 December 2027.",
      `${SAID}\nThis is subject to payment of the premium.`, `${SAID}\nYour policy has been renewed until 30 June 2028.`, "Your cover does not continue from 1 January 2027 to 31 December 2027.",
      `Once we receive your premium, your documents follow.\n${SAID}`, `${SAID}\nPlease pay the premium of S$1,200.00 by 15 January 2027.`, `${SAID}\nThe renewal papers follow.\nTo keep this cover, you must pay your premium.`, `Renewal offer\n${SAID}`]) assert.equal(of(s), null, s);
  });
  const born = dayOf("2026-12-02")!, today = dayOf("2026-12-26")!, FREE = "A newborn is covered free for the first 30 days after birth.", ADD = "You can add your baby within 60 days of birth without health questions.";
  await test("the plan's sentences about a newborn, while their days run", () => {
    assert.deepEqual(babyLinesOf([`Notes\n${FREE}\n${ADD}`], born, today), [FREE, ADD]);
    assert.deepEqual(babyLinesOf([`Notes\n${FREE}\n${ADD}`], born, born + 45), [ADD]);
    assert.deepEqual(babyLinesOf([`Notes\n${FREE}\n${ADD}`], born, born + 61), []);
    assert.deepEqual(babyLinesOf([`${FREE}\nYou must add your baby within 60 days of birth.`], born, today).length, 2);
    for (const s of ["A newborn is not covered for the first 30 days after birth.", "A newborn is covered for the first 30 days after birth if you tell us.", `${FREE} This does not include care in intensive care.`, "Children are covered for the first 30 days after birth.", "Your baby is covered for 30 days of hospital stay.", `${FREE}\nPremature babies are not covered.`, `Optional newborn rider\n${FREE}`, `${FREE}\nCongenital conditions are excluded.`]) assert.deepEqual(babyLinesOf([s], born, today), [], s);
  });
  await test("a letter names this baby, never a word or another person", () => {
    const ask = "To add Milo to your plan, please send us the birth certificate by 31 January 2027.";
    assert.equal(namesBaby(ask, "Milo Holt", ["Anders Holt", "Sanna Holt"]), true);
    assert.equal(namesBaby("You may send us the form by 31 January 2027.", "May Holt", ["Anders Holt"]), false);
    assert.equal(namesBaby("Please send us the form for Mr Holt by 31 January 2027.", "Milo Holt", ["Anders Holt"]), false);
    assert.equal(namesBaby(ask, "Milo Holt", ["Milo Holt Senior"]), false);
    for (const [s, who] of [["Please send us the form by 31 May 2027.", "May Holt"], ["Please reply before the Grace Period ends on 3 June 2027.", "Grace Holt"], ["Please send us the claim form by 2 June 2027.", "June Holt"]]) assert.equal(namesBaby(s, who, ["Anders Holt"]), false, s);
    assert.equal(namesBaby("To add May to your plan, please send us the form by 31 May 2027.", "May Holt", ["Anders Holt"]), true);
    assert.equal(letterAskLine("Alder Care", `${FREE} ${ADD}`, null, undefined, true), `Alder Care prints: “${FREE} ${ADD}”`);
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client");
    const { GET: dates } = await import("@/app/api/policies/dates/route"), { GET: stages } = await import("@/app/api/policies/life-stages/route"), { GET: home } = await import("@/app/api/dashboard/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household cover continues')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string, dob: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,date_of_birth) VALUES($1,$2,$3,$4) RETURNING id", [id, name, rel, dob])).rows[0].id;
      const anders = await person("Anders Holt", "self", "1990-03-01"), sanna = await person("Sanna Holt", "spouse", "1991-05-02"), milo = await person("Milo Holt", "child", day(-24));
      const paper = async (who: string[], role: string, name: string, number: string, type: string, from: string | null, to: string | null, text: string) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,'Alder Life',$4,$5,'a.pdf',gen_random_uuid()::text,'ready',$6,$7,$8,true,95,'scan_clean') RETURNING id`, [id, who[0], name, number, type, role, from, to])).rows[0].id;
        for (const w of who) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, text]);
        return p;
      };
      const goesOn = `Your cover continues from ${words(day(6))} to ${words(day(370))}.`, ask = `To add Milo to your plan, please send us the birth certificate by ${words(day(36))}.`;
      await paper([anders], "personal_schedule", "Alder Group Life", "AG-40417", "Life", day(-359), day(5), "Policy Schedule\nAlder Life\nAlder Group Life\nPolicy Number: AG-40417\nEmployee: Anders Holt");
      await paper([anders], "personal_schedule", "Alder Term", "AT-90909", "Life", day(-359), day(5), "Policy Schedule\nAlder Life\nAlder Term\nPolicy Number: AT-90909\nInsured person: Anders Holt");
      await paper([anders], "insurer_letter", "Alder Group Life", "AG-40417", "Life", null, null, `Alder Life\nDate: ${words(day(-8))}\nPolicy Number: AG-40417\nDear Anders Holt\nYour employer has renewed your group cover for next year.\n${goesOn}`);
      await paper([anders, sanna], "personal_schedule", "Alder Family Hospital", "AH-55120", "Health", day(-300), day(65), `Policy Schedule\nAlder Life\nAlder Family Hospital\nPolicy Number: AH-55120\nInsured person: Anders Holt\nInsured person: Sanna Holt\n${FREE}\n${ADD}`);
      await paper([anders, sanna], "insurer_letter", "Alder Family Hospital", "AH-55120", "Health", null, null, `Alder Life\nDate: ${words(day(-12))}\nPolicy Number: AH-55120\nDear Anders Holt\nCongratulations on the birth of Milo Holt.\n${ask}\nThe premium for Milo will be S$64.00 a month.`);
      type P = { name: string; endsOn: string | null; continues?: string };
      const read = async (get: typeof dates, path: string): Promise<P[]> => { const r = await get(new NextRequest(`http://localhost/api/policies/${path}?member=${anders}`)); assert.equal(r.status, 200); return (await r.json()).policies; };
      for (const [name, get, path] of [["Home", dates, "dates"], ["Life stages", stages, "life-stages"]] as const) await test(`${name}: the letter's sentence beside that policy's end, and no other`, async () => {
        const all = await read(get, path), group = all.find((p) => p.name === "Alder Group Life")!;
        assert.deepEqual([group.endsOn, group.continues], [day(5), goesOn]);
        assert.deepEqual(all.filter((p) => p.name !== "Alder Group Life" && p.continues), []);
      });
      const asks = async (who: string) => { const r = await home(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${who}`)); assert.equal(r.status, 200); return ((await r.json()).letterAsks as { title: string | null; sentence: string; to?: string; paper?: true }[]).map((a) => letterAskLine(a.title, a.sentence, a.to, undefined, a.paper)); };
      await test("the baby's own Home says the letter's ask once and what the plan prints of a newborn", async () => {
        assert.deepEqual(await asks(milo), [`The insurer’s letter to Anders Holt about Alder Family Hospital says: “${ask}”`, `Alder Family Hospital prints: “${FREE} ${ADD}”`]);
        assert.equal((await asks(sanna)).some((l) => l.includes("newborn")), false);
      });
      await paper([anders], "insurer_letter", "Alder Group Life", "AG-40417", "Life", null, null, `Alder Life\nDate: ${words(day(-2))}\nPolicy Number: AG-40417\nDear Anders Holt\nYour policy will not be renewed.\nWe have cancelled your policy.`);
      await test("a later letter that ends it takes the sentence back", async () => { assert.equal((await read(dates, "dates")).find((p) => p.name === "Alder Group Life")?.continues, undefined); });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  } else console.log("database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  for (const f of failures) console.log("FAIL", f);
  console.log(`cover continues: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
