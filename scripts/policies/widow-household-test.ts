/** A household after a death (TE2 round 207): the policy that paid the claim ends, the late husband's cover on the family plan
 * ends though the same letter keeps the others on, his Home calls nothing "Covered", and the widow is told until when she stays
 * covered and by when she can take a plan of her own. The rules first, then the routes on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:widow-household-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { coverContinuesOf, greetedBy } from "@/lib/policies/cover-continues";
import { printedEarlyEnd } from "@/lib/policies/early-policy-end";
import { letterAsksOf } from "@/lib/policies/letter-asks";
import { printedPersonCoverEnds } from "@/lib/policies/person-cover-end";
import { dayOf } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const SORRY = "We are sorry for the loss of your husband, Petter Lund, who died on 3 October 2026.", APPROVED = "We have approved the death claim under this policy.", TO_HER = "We paid S$250,000.00 to Greta Lund on 20 November 2026.", OVER = "This policy has now ended and no more premiums are due.";
const PAID = "We paid the death claim of S$250,000.00 on 20 November 2026.";

async function main() {
  const early = (...lines: string[]) => printedEarlyEnd([{ text: ["Tarn Mutual", "Tarn Term Life", "Policy Number: TT-5520-7", "Date: 20/11/2026", ...(lines[0] === "Your claim has been paid" ? [lines.shift()!] : []), "Dear Greta Lund", ...lines].join("\n") }], { number: "TT-5520-7", insurer: "Tarn Mutual", products: ["Tarn Term Life"], people: ["Greta Lund", "Petter Lund", "Nils Lund"] });
  await test("a paid death claim ends the policy, in the words such letters use", () => {
    for (const lines of [[PAID, OVER], ["Your claim has been paid", PAID, OVER], [SORRY, PAID, OVER], [APPROVED, PAID, OVER], [APPROVED, TO_HER, OVER], ["Your claim has been paid", SORRY, APPROVED, TO_HER, OVER], ["We are sorry to hear that your husband, Petter Lund, has died.", PAID, OVER], [APPROVED, "We paid S$250,000.00 to Mdm Greta Lund on 20 November 2026.", OVER]])
      assert.equal(early(...lines)?.on, "20 November 2026", lines.join(" / "));
  });
  await test("and nothing less does", () => {
    for (const lines of [[TO_HER, OVER], [SORRY, APPROVED, TO_HER], [APPROVED, "We paid S$2,500.00 to Greta Lund for the hospital stay on 20 November 2026.", OVER], [APPROVED, "We paid S$2,500.00 to Greta Lund as part payment on 20 November 2026.", OVER], [APPROVED, "We paid S$250,000.00 to Greta Lund still covered on 20 November 2026.", OVER],
      [APPROVED, TO_HER, OVER, "Cover for Nils Lund is not affected."], ["We have approved the death claim under this policy only.", TO_HER, OVER], ["We have approved the death claim under your other policy.", TO_HER, OVER], ["We are sorry for the loss of your husband, Petter Lund, who is still insured.", PAID, OVER],
      ["We are sorry to hear that one of the two insured persons has died.", PAID, OVER], ["We are sorry to hear that this policy stays in force and Petter Lund has died.", PAID, OVER]])
      assert.equal(early(...lines), null, lines.join(" / "));
  });

  const family = [{ id: "g", names: ["Greta Lund"], relationship: "self" }, { id: "p", names: ["Petter Lund"], relationship: "spouse" }, { id: "n", names: ["Nils Lund"], relationship: "son" }], today = dayOf("2026-12-26")!;
  const ends = (...lines: string[]) => printedPersonCoverEnds([{ page: 1, text: ["Alder Health", "Policy Number: AH-6093-8", "Date: 02/11/2026", "Change to your family plan", "Dear Greta Lund", ...lines].join("\n") }], family, today, { number: "AH-6093-8", insurer: "Alder Health" }).map((e) => `${e.memberId} ${e.on}`);
  const END = "Petter Lund's cover under this plan ended on 3 October 2026.", HOLDER = "Greta Lund is now the policyholder.", STAY = "Cover for Greta Lund and Nils Lund continues until 31 March 2027.";
  await test("one person's end, beside the new holder and those who stay on", () => {
    for (const lines of [[END], [END, HOLDER], [END, STAY], [END, "We are sorry that Petter Lund has died."], [END, HOLDER, STAY, "The new premium is S$2,210.00 a year from 1 April 2027."], ["We were sorry to learn of the death of Petter Lund.", END],
      ["Petter Lund's cover under this plan ended on 3 October 2026, the date of his death."], ["Cover for Petter Lund ended when he died on 3 October 2026."]]) assert.deepEqual(ends(...lines), ["p 2026-10-03"], lines.join(" / "));
  });
  await test("not when he is kept on, or the letter is not understood", () => {
    for (const lines of [[END, "Cover for Petter Lund and Nils Lund continues until 31 March 2027."], [END, "Petter Lund is now the policyholder."], [END, "Cover for Greta Lund and Nils Lund continues for the hospital part only."], [STAY], [HOLDER], ["Petter Lund's dental cover under this plan ended on 3 October 2026, the date of his death."], ["Cover for Petter Lund ended when he retired on 3 October 2026."]])
      assert.deepEqual(ends(...lines), [], lines.join(" / "));
  });

  const WIFE = "As his wife you stay covered under the staff plan until 31 January 2027.", OWN = "You can buy your own plan without health questions if you apply by 28 February 2027.", last = dayOf("2026-12-31")!;
  const stays = (s: string, toThem = true) => coverContinuesOf([{ text: `Dear Greta Lund\n${s}\n${OWN}` }], last, toThem)?.sentence ?? null;
  await test("she stays covered past the printed end, said only to the one greeted", () => {
    for (const s of [WIFE, "You will remain covered under the staff plan until 31 January 2027.", "You are still covered until 31 January 2027.", "You will still be insured under your plan until 31 January 2027."]) assert.equal(stays(s), s);
    assert.equal(stays(WIFE, false), null);
    for (const s of ["You can stay covered under the staff plan until 31 January 2027.", "You stay covered under the staff plan until 30 November 2026.", "You stay covered until 31 January 2027 if you pay the premium.", "You are not covered until 31 January 2027.", "You stay covered under the staff plan for dental care until 31 January 2027."]) assert.equal(stays(s), null, s);
    const people = [{ id: "g", display_name: "Greta Lund" }, { id: "n", display_name: "Nils Lund" }];
    assert.equal(greetedBy([{ text: "Dear Mrs Greta Lund,\nHello" }], people), "g"); assert.equal(greetedBy([{ text: "Dear Mrs Lund,\nHello" }], people), null); assert.equal(greetedBy([{ text: "Dear Greta Lund and Nils Lund,\nHello" }], people), null);
  });
  await test("a plan of her own with no health questions, by its day", () => {
    const asks = (...s: string[]) => letterAsksOf([{ page: 1, text: ["Dear Greta Lund", ...s].join("\n") }], today).map((a) => [a.sentence, a.byText]);
    for (const s of [OWN, "You may take out a personal plan with no medical checks by 28 February 2027.", "You can apply for your own hospital plan by 28 February 2027 without any health questions."]) assert.deepEqual(asks(WIFE, s), [[s, "28 February 2027"]], s);
    for (const s of ["You can buy your own plan if you apply by 28 February 2027.", "You can buy your own plan without health questions if you apply by 1 December 2026.", "You can add a rider without health questions if you apply by 28 February 2027.", "You can buy your own travel plan by 28 February 2027 and get a voucher without health questions."]) assert.deepEqual(asks(s), [], s);
    for (const l of ["Nils Lund's cover ends on 31 January 2027.", "We were sorry to learn that Petter Lund has died."]) assert.deepEqual(asks(l, OWN), [[OWN, "28 February 2027"]], l);
    for (const l of ["Save 10% this month.", "Thank you for being our customer."]) for (const s of [OWN, "You can buy a new personal accident plan without health questions by 28 February 2027.", "You can get your own pet plan with no health checks by 28 February 2027."]) assert.deepEqual(asks(l, s), [], `an advertisement: ${s}`);
    assert.deepEqual(asks("Your cover under this plan ended on 30 November 2026.", OWN), [], "its end already says the day");
  });
  await test("Home calls nothing of theirs Covered, and prints no date as cover to come", () => {
    const home = readFileSync("app/page.tsx", "utf8"), dates = readFileSync("components/home-policy-dates.tsx", "utf8");
    assert.ok(home.includes(':data?.saidDied===true||planNotCover(c.category)?<strong')); assert.ok(home.includes('data-testid="home-said-died"'));
    assert.match(dates, /saidDied && \(p\.state === "until" \|\| p\.state === "ends_soon"\) && p\.endsText \? <p data-testid="home-date-printed-end">Printed end date:/);
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET: datesOf } = await import("@/app/api/policies/dates/route"), { GET: homeOf } = await import("@/app/api/dashboard/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (n: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(n)}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household after a death')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const greta = await person("Greta Lund", "self"), petter = await person("Petter Lund", "spouse"), nils = await person("Nils Lund", "son");
      const paper = async (role: string, plan: [string, string, string, string], who: string[], from: string | null, to: string | null, text: string[]) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,$4,$5,$6,'a.pdf',gen_random_uuid()::text,'ready',$7,$8,$9,true,95,'scan_clean') RETURNING id`, [id, who[0], plan[0], plan[1], plan[2], plan[3], role, from, to])).rows[0].id;
        for (const w of who) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, [plan[1], plan[0], `Policy Number: ${plan[2]}`, ...text].join("\n")]);
      };
      const TERM: [string, string, string, string] = ["Tarn Term Life", "Tarn Mutual", "TT-5520-7", "Life"], HOSP: [string, string, string, string] = ["Alder Family Hospital Plan", "Alder Health", "AH-6093-8", "Health"], STAFF: [string, string, string, string] = ["Sable Staff Family Plan", "Sable Assurance", "SG-3107-4", "Health"];
      await paper("personal_schedule", TERM, [petter], "2015-06-01", "2040-05-31", ["Insured person: Petter Lund"]);
      await paper("insurer_letter", TERM, [petter], null, null, [`Date: ${words(-36)}`, "Your claim has been paid", "Dear Greta Lund", `We are sorry for the loss of your husband, Petter Lund, who died on ${words(-84)}.`, APPROVED, `We paid S$250,000.00 to Greta Lund on ${words(-36)}.`, OVER]);
      await paper("personal_schedule", HOSP, [petter, greta, nils], day(-270), day(95), ["Insured persons: Petter Lund, Greta Lund, Nils Lund"]);
      await paper("insurer_letter", HOSP, [greta, nils], null, null, [`Date: ${words(-54)}`, "Change to your family plan", "Dear Greta Lund", `Petter Lund's cover under this plan ended on ${words(-84)}.`, HOLDER, `Cover for Greta Lund and Nils Lund continues until ${words(95)}.`]);
      await paper("certificate", STAFF, [petter, greta], day(-360), day(5), ["Employee: Petter Lund", "Insured persons: Petter Lund, Greta Lund"]);
      const stay = `As his wife you stay covered under the staff plan until ${words(36)}.`, own = `You can buy your own plan without health questions if you apply by ${words(64)}.`;
      await paper("insurer_letter", STAFF, [greta], null, null, [`Date: ${words(-72)}`, "Dear Greta Lund", "We were sorry to learn that Petter Lund has died.", stay, own]);
      type P = { name: string; state: string; continues?: string; personEnd?: { on: string }; endedPrinted?: { early?: boolean } };
      const dates = async (who: string) => { const r = await datesOf(new NextRequest(`http://localhost/api/policies/dates?member=${who}`)); assert.equal(r.status, 200); return (await r.json()).policies as P[]; };
      const home = async (who: string) => { const r = await homeOf(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${who}`)); assert.equal(r.status, 200); return await r.json() as { saidDied?: boolean; letterAsks: { sentence: string }[] }; };
      await test("his dates: the paid policy and the family plan have ended", async () => {
        const his = await dates(petter), term = his.find((p) => p.name === TERM[0]), hosp = his.find((p) => p.name === HOSP[0]);
        assert.equal(term?.state, "ended"); assert.equal(hosp?.state, "ended"); assert.equal(hosp?.personEnd?.on, day(-84)); assert.equal((await home(petter)).saidDied, true);
        assert.equal(his.find((p) => p.name === STAFF[0])?.continues, undefined, "said to his wife, not to him");
      });
      await test("hers: the family plan runs on, the staff plan until the day the letter says, and the plan of her own", async () => {
        const hers = await dates(greta), hosp = hers.find((p) => p.name === HOSP[0]);
        assert.notEqual(hosp?.state, "ended"); assert.equal(hosp?.personEnd, undefined); assert.equal(hers.find((p) => p.name === STAFF[0])?.continues, stay);
        const h = await home(greta); assert.notEqual(h.saidDied, true); assert.deepEqual(h.letterAsks.map((a) => a.sentence), [own]);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  }
  console.log(`widow household: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(f);
  process.exit(failures.length ? 1 : 0);
}
void main();
