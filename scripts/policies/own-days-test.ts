/** A child's birthday that ends their cover, the last day to change a plan, and what a maturity letter pays and asks (TE2
 * round 199). lib/policies/own-days.ts, maturity-notice.ts, letter-asks.ts. Invented people and policies. With a disposable
 * local database it also asks Home's dates and Life stages:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:own-days-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { printedAgeLimits } from "@/lib/policies/age-limit-rules";
import { changeByLines, mayStayLonger, withChildBirthday } from "@/lib/policies/own-days";
import { letterAsksOf } from "@/lib/policies/letter-asks";
import { maturityNoticeOf } from "@/lib/policies/maturity-notice";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";
import { pastBirthdayLine, personEndLine } from "@/lib/policies/person-end-words";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const RULE = "A child's cover ends on the child's 21st birthday.";
const TODAY = dayOf("2026-12-26")!;
const LEO = { id: "leo", name: "Leo", relationship: "child", dateOfBirth: "2006-02-14" };
const policy = (o: Partial<PolicyDate> = {}): PolicyDate => ({ key: "k", name: "Family Plan", insurer: null, documentIds: ["d"], state: "until", endsOn: "2027-04-30", endsText: "30 Apr 2027", daysLeft: 125, startedOn: "2026-05-01", sooner: [], renewal: null, ...o } as PolicyDate);
const of = (text: string, person = LEO, p = policy()) => withChildBirthday([p], new Map([["d", printedAgeLimits([`Policy Schedule\nLarch Health\nFamily Plan\n${text}`], "Family Plan", "Larch Health")]]), person, TODAY)[0];

async function main() {
  await test("the birthday comes before the policy's end: it is the child's last day", () => {
    const p = of(RULE);
    assert.deepEqual([p.endsOn, p.endsText, p.state], ["2027-02-14", "14 Feb 2027", "ends_soon"]);
    assert.equal(personEndLine(p.personEnd!, p.endsOn), `Also printed: “${RULE}” Leo turns 21 then.`);
  });
  await test("other wordings that name the birthday itself", () => { for (const r of ["Cover for a dependent child ends on the child's 21st birthday.", "Children are covered until their 21st birthday."]) assert.equal(of(r).endsOn, "2027-02-14", r); });
  await test("a birthday already past changes no date and is said beside the sentence", () => {
    const p = of(RULE, { ...LEO, dateOfBirth: "2005-10-02" });
    assert.deepEqual([p.endsOn, p.personEnd], ["2027-04-30", undefined]); assert.equal(pastBirthdayLine(p.pastBirthday!), `Also printed: “${RULE}” Leo turned 21 on 2 Oct 2026.`);
  });
  await test("a renewed policy ends for the child on the birthday too", () => {
    const p = of(RULE, LEO, policy({ state: "renewed", endsOn: "2026-04-30", renewal: { paidOn: null, paidText: null, until: "2027-04-30", untilText: "30 Apr 2027", documentId: null } }));
    assert.equal(p.endsOn, "2027-02-14");
  });
  for (const [why, text, person, p] of [
    ["an anniversary after the birthday", "A child is covered until the policy anniversary after the child's 21st birthday.", LEO, policy()],
    ["an age, not the birthday", "Children are covered up to age 21.", LEO, policy()],
    ["a student may stay longer", `${RULE}\nA full-time student may stay on until age 25.`, LEO, policy()],
    ["two rules", `${RULE}\nChildren are covered until their 25th birthday.`, LEO, policy()],
    ["not a child", RULE, { ...LEO, relationship: "spouse" }, policy()],
    ["no birth date", RULE, { ...LEO, dateOfBirth: null as unknown as string }, policy()],
    ["the policy ends first", RULE, LEO, policy({ endsOn: "2027-01-31" })],
    ["on after the birthday already", RULE, { ...LEO, dateOfBirth: "2004-02-14" }, policy()],
    ["one benefit's", `Dental\n${RULE}`, LEO, policy()],
    ["several policies on one paper", RULE, LEO, policy({ severalPolicies: true })],
    ["already ended", RULE, LEO, policy({ state: "ended" })],
  ] as const) await test(`CONTROL ${why}`, () => { const r = of(text, person, p); assert.deepEqual([r.endsOn, r.personEnd, r.pastBirthday], [p.endsOn, undefined, undefined]); });

  await test("a paper that may let a child stay settles no birthday, whatever its words or page (Critic 2)", () => {
    for (const s of ["Children in national service stay covered until 25.", "An incapacitated child stays covered after that age.", "This does not apply to a child who is still in school.", "The cover may be extended to age 25 on request.", "However, it goes on if you ask us.", "If the child is not married, cover carries on to age 23.", "You may extend a child's cover to age 25 by writing to us.", "An unmarried child who is 23 or under is looked after too.", "A child who lives with you is on the plan to 25.", "Leo may stay on the plan until he turns 24.", "Your son or daughter in full-time study remains insured up to 25."]) assert.equal(mayStayLonger([`${RULE}\n${s}`]), true, s);
    assert.equal(mayStayLonger([RULE, "Your daughter remains insured up to 25 while at university."]), true, "another page");
    for (const s of ["Premium: S$540.00 a year", "Child cover: S$20 a month from 15 May 2026", "Your child joined on 21 March 2026.", "Insured child: Leo Sorrel", "This policy renews each year on 1 May.", ""]) assert.equal(mayStayLonger([`${RULE}\n${s}`]), false, s);
  });
  await test("the paper's own heading is not a section's title (TE2 on PR 1611)", () => {
    const sees = (text: string) => printedAgeLimits([text], "Larch Family Plan", "Larch Assurance").map((l) => !!l.onBirthday);
    for (const t of [`Policy Schedule\nHealth\nPolicy Number: LH-33018\n${RULE}`, `Larch Assurance\nHealth insurance\nPolicy no: LH-33018\n${RULE}`]) assert.deepEqual(sees(t), [true], t);
    for (const t of [`Policy Schedule\nDental\nPolicy Number: LH-33018\n${RULE}`, `Policy Number: LH-33018\nDental\n${RULE}`, `Policy Number: LH-33018\nOther benefits\nHealth\n${RULE}`]) assert.deepEqual(sees(t), [], t);
  });
  const CHANGE = "You can change this plan to a whole life plan without health questions until 28 February 2027.";
  await test("the last day to change a plan is quoted while it is ahead", () => {
    for (const s of [CHANGE, "You may convert this policy to any whole life plan we offer by 28/02/2027."]) assert.deepEqual(changeByLines([`Policy Schedule\n${s}\nPremium: S$540.00 a year`], TODAY), [s]);
    assert.deepEqual(changeByLines([CHANGE], dayOf("2027-03-01")!), []);
  });
  await test("CONTROL no last day to change", () => { for (const s of ["You can change this plan to a whole life plan at any time.", `${CHANGE}\nThis option ends if you claim.`, "You can change your payment method to GIRO until 28 February 2027.",
    "You can change the spouse rider to a whole life plan until 28 February 2027.", "For example, you can change this plan to a whole life plan until 28 February 2027."]) assert.deepEqual(changeByLines([s], TODAY), [], s); });

  const LETTER = "Your policy is about to mature\nDear Victor Sorrel\nYour policy matures on 1 February 2027.\nWe will pay you S$42,380.00.\nPlease tell us which bank account to use by 15 January 2027.";
  const pages = (text: string) => [{ page: 1, text }];
  await test("a maturity letter: what will be paid, and the day to answer by", () => {
    assert.deepEqual(maturityNoticeOf(pages(LETTER))?.payout, ["We will pay you S$42,380.00."]);
    assert.deepEqual(letterAsksOf(pages(LETTER), TODAY), [{ sentence: "Please tell us which bank account to use by 15 January 2027.", byText: "15 January 2027" }]);
  });
  await test("what is taken off the payout, and who may change the plan, are quoted too (TE2 on PR 1611)", () => {
    assert.deepEqual(maturityNoticeOf(pages(LETTER.replace("We will pay you S$42,380.00.", "We will pay you S$42,380.00.\nA policy loan of S$2,000.00 will be taken off this.")))?.payout, ["We will pay you S$42,380.00.", "A policy loan of S$2,000.00 will be taken off this."]);
    assert.deepEqual(changeByLines([`${CHANGE}\nYou must be under 60 to do this.`], TODAY), [`${CHANGE} You must be under 60 to do this.`]);
  });
  await test("CONTROL a payment that is not the maturity's, or an account to take a premium from", () => {
    for (const t of ["Death benefit", "Survival benefit"]) assert.deepEqual(maturityNoticeOf(pages(`${LETTER}\n${t}\nWe will pay you S$100,000.`))?.payout, ["We will pay you S$42,380.00."], t);
    for (const s of ["We will pay you S$42,380.00 if you do not claim.", "We will pay you up to S$42,380.00.", "We will pay you S$200.00 for each night."]) assert.deepEqual(maturityNoticeOf(pages(LETTER.replace("We will pay you S$42,380.00.", s)))?.payout, [], s);
    for (const s of ["Your premium is due.\nPlease tell us which bank account to use by 15 January 2027.", "Please tell us which bank account to use for your GIRO by 15 January 2027.", "Please tell your employer which bank account to use by 15 January 2027.", "Please tell us which bank account to use by 15 January 2026."])
      assert.deepEqual(letterAsksOf(pages(s), TODAY), [], s);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query } = await import("@/lib/db/client");
    const { GET: dates } = await import("@/app/api/policies/dates/route"), { GET: stages } = await import("@/app/api/policies/life-stages/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number, years = 0) => { const d = new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000); d.setUTCFullYear(d.getUTCFullYear() + years); return d.toISOString().slice(0, 10); };
    const words = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household own days')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string, born: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,date_of_birth) VALUES($1,$2,$3,$4) RETURNING id", [id, name, rel, born])).rows[0].id;
      const nadia = await person("Nadia Sorrel", "self", "1974-03-01"), leo = await person("Leo Sorrel", "child", day(50, -21));
      const change = `You can change this plan to a whole life plan without health questions until ${words(day(60))}.`;
      const paper = async (who: string[], name: string, number: string, text: string) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,'Larch Health',$4,'Health','a.pdf',gen_random_uuid()::text,'ready','personal_schedule',$5,$6,true,95,'scan_clean') RETURNING id`, [id, who[0], name, number, day(-200), day(120)])).rows[0].id;
        for (const w of who) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, text]);
      };
      await paper([nadia, leo], "Larch Family Plan", "LH-33018", `Policy Schedule\nLarch Health\nLarch Family Plan\nPolicy Number: LH-33018\nInsured person: Nadia Sorrel\nInsured person: Leo Sorrel\n${RULE}`);
      await paper([nadia], "Larch Ten Year Term", "LT-60925", `Policy Schedule\nLarch Health\nLarch Ten Year Term\nPolicy Number: LT-60925\nInsured person: Nadia Sorrel\n${change}`);
      await paper([leo], "Larch Student Plan", "LS-10077", `Policy Schedule\nLarch Health\nLarch Student Plan\nPolicy Number: LS-10077\nPolicyholder: Leo Sorrel\n${RULE}`);
      await query("UPDATE policies SET extracted_json=jsonb_build_object('policyholder','LEO SORREL') WHERE account_id=$1 AND policy_number='LS-10077'", [id]);
      await paper([nadia, leo], "Larch Care Plan", "LC-20088", `Policy Schedule\nLarch Health\nLarch Care Plan\nPolicy Number: LC-20088\nInsured person: Leo Sorrel\n${RULE}`);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) SELECT account_id,id,2,'A daughter or son at university remains insured up to 25.' FROM policies WHERE account_id=$1 AND policy_number='LC-20088'", [id]);
      type P = { name: string; endsOn: string | null; personEnd?: { byAge?: { age: number } }; changeBy?: string };
      const read = async (get: typeof dates, path: string, who: string): Promise<P[]> => { const r = await get(new NextRequest(`http://localhost/api/policies/${path}?member=${who}`)); assert.equal(r.status, 200); return (await r.json()).policies; };
      for (const [name, get, path] of [["Home", dates, "dates"], ["Life stages", stages, "life-stages"]] as const) await test(`${name}: the child's own last day, the parent's policy day, and the change by its day`, async () => {
        const his = (await read(get, path, leo)).find((p) => p.name === "Larch Family Plan")!, hers = await read(get, path, nadia);
        assert.deepEqual([his.endsOn, his.personEnd?.byAge?.age], [day(50), 21]);
        for (const n of ["Larch Student Plan", "Larch Care Plan"]) assert.deepEqual((await read(get, path, leo)).filter((p) => p.name === n).map((p) => [p.endsOn, p.personEnd]), [[day(120), undefined]], n);
        assert.deepEqual(hers.filter((p) => p.name === "Larch Family Plan").map((p) => [p.endsOn, p.personEnd]), [[day(120), undefined]]);
        assert.equal(hers.find((p) => p.name === "Larch Ten Year Term")?.changeBy, change); assert.equal(his.changeBy, undefined);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  } else console.log("database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  for (const f of failures) console.log("FAIL", f);
  console.log(`own days: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
