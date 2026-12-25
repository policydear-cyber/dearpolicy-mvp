/** A critical illness claim that paid part of the sum: the insurer's letter says "Your remaining sum assured is S$70,000."
 * and Home, Coverage and the full list still gave the schedule's S$100,000 (TE2 round 162 #1). Made-up documents; the route
 * part uses a disposable PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:paid-part-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { paidPartOf, paidPartWords, printedPaidPart } from "@/lib/documents/paid-part";
import { noSumText } from "@/lib/benefit-table/headline";
import { printedDay } from "@/lib/benefit-table/dates";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const PAID = "We have paid your early stage critical illness claim of S$30,000.00.", LEFT = "Your remaining sum assured is S$70,000.";
const LETTER = (body: string, date = "Date: 08/12/2026") => `Example Life Co\nHeron Stage Cover\nPolicy Number: HL-SC-2093\n${date}\nDear Noor Aziz,\n${body}\nYour policy continues and your premiums stay the same.`;
const read = (body: string, date?: string) => printedPaidPart([{ text: LETTER(body, date) }]);
const cover = (name: string, sum: number | null, o: Partial<{ person: string; currency: string; number: string }> = {}) => ({ person: o.person ?? "Noor Aziz", cover: name, policyNumber: o.number ?? "HL-SC-2093", sumInsured: sum, currency: o.currency ?? "SGD" });
const letter = (body: string, o: { date?: string; number?: string; role?: string } = {}) => ({ id: randomUUID(), number: o.number ?? "HL-SC-2093", role: o.role ?? "insurer_letter", pages: [{ text: LETTER(body, o.date) }] });
const BOTH = `${PAID}\n${LEFT}`;

async function pure() {
  for (const [body, left] of [[BOTH, 70000], [`${PAID}\nYour reduced sum insured is now S$70,000.`, 70000], [`${PAID}\nRemaining sum assured: S$70,000`, 70000], [`Your critical illness claim of S$30,000 was paid on 07/12/2026.\nThe sum assured of your policy has been reduced from S$100,000 to S$70,000.`, 70000],
    [`${PAID}\nS$70,000 of your sum assured remains.`, 70000], [`${PAID}\nThe balance sum assured of S$70,000 stays in force.`, 70000], [`Your claim for early stage critical illness has been approved and S$30,000.00 was paid on 07/12/2026.\nYour remaining sum assured is S$70,000.`, 70000],
    [`We paid S$30,000 for your critical illness claim.\nAfter this payment, your remaining critical illness cover is S$70,000.`, 70000], [`${PAID}\nThe sum assured remaining is S$70,000 after this payment.`, 70000]] as const)
    await test(`read: ${body.split("\n")[1]}`, () => assert.equal(read(body)?.remaining, left));
  for (const [why, body, date] of [["no claim was paid", LEFT], ["no figure is left printed", PAID], ["the claim is only accepted", `We have accepted your critical illness claim.\n${LEFT}`], ["a condition", `${PAID}\nYour remaining sum assured is S$70,000 if the claim is accepted.`],
    ["it would be", `${PAID}\nYour remaining sum assured would be S$70,000.`], ["it comes back", `${BOTH}\nYour full sum assured will be restored after 12 months.`], ["a rider's letter", `Critical Illness Rider\n${BOTH}`], ["two sums left", `${BOTH}\nYour remaining critical illness cover is S$50,000.`],
    ["it would be, if they claim again", `${PAID}\nYour critical illness benefit would be S$70,000 if you claim again.`], ["another benefit stays", `${PAID}\nYour death benefit stays S$70,000.`], ["a bill for an illness", `We have paid your illness claim of S$300.\n${LEFT}`],
    ["the letter has no date", BOTH, "Your claim"], ["a past letter was wrong", `${BOTH}\nThis replaces our last letter, which was sent in error.`], ["the premium left", `${PAID}\nYour remaining premium is S$70.00.`]] as const)
    await test(`nothing when ${why}`, () => assert.equal(read(body, date), null));
  // TE2 round 179: the illness named, not the cover, and the balance said other ways.
  for (const claim of ["We have paid S$30,000.00 for your early stage illness claim on 07/12/2026.", "We paid S$30,000.00 for your early stage cancer claim.", "We have paid your heart attack claim of S$30,000.00.", "Your claim for early stage cancer has been paid.", "Your stroke claim of S$30,000 was paid on 07/12/2026."])
    await test(`claim read: ${claim}`, () => { const r = read(`${claim}\n${LEFT}`); assert.equal(r?.remaining, 70000); assert.equal(r?.kind, "Critical Illness"); });
  for (const left of ["Your critical illness benefit is now S$70,000.", "Your critical illness cover is now S$70,000 after this payment.", "Your sum assured is now S$70,000.", "The balance of your critical illness benefit is S$70,000.", "You now have S$70,000 of critical illness cover left."])
    await test(`balance read: ${left}`, () => assert.equal(read(`${PAID}\n${left}`)?.remaining, 70000));
  const CLAIMED = "We have paid your early stage cancer claim of S$30,000.", NOW = "Your critical illness benefit is now S$70,000.";
  // The paid claim always stands: the schedule's sum is never given back as the plain amount, and the letter is quoted whole.
  // Where it prints another amount for the cover, our own words give no figure (Critic on #1535, both ways).
  const BALANCES = [NOW, "Your remaining sum assured is S$70,000."];
  for (const [other, lines] of [[true, ["This is for early stage illnesses only. Your cover for advanced stages stays S$100,000.", "We still pay S$100,000 for a severe stage illness.", "Other illnesses are still covered for S$100,000.", "If this is your first claim it stays S$100,000.", "It goes back to S$100,000 on 01/01/2028."]],
    [undefined, ["Your full cover returns after 12 months.", "This is for this policy year only.", "We are still checking these figures.", "Your sum assured was S$100,000 before this claim.", "Your new premium is S$60.00 per month.",
      "Your cover continues from 11/12/2026.", "Please call 1800 123 4567 for help with this.", "Your policy ends after 20 years.", "We paid it within 14 days.", "Your next review is in March 2027.",
      "Your sum assured of S$100,000 has been reduced by S$30,000.", "We took S$30,000 from your S$100,000 sum assured.", "This is 30% of your S$100,000 sum assured.", "Sum assured: S$100,000", "Your schedule shows S$100,000.", "You had S$100,000 of cover.",
      "Your excess is S$500.", "You can buy extra cover of up to S$50,000.", "Our hotline costs S$0.10 a minute.", "If you have another policy with us, please send us its number.", "Your child can still be added to this policy.", "We paid it to your parent's bank account."]]] as const)
    for (const more of lines) for (const balance of BALANCES) await test(`the paid claim stands: ${more} (${balance})`, () => { const r = read(`${CLAIMED}\n${balance}\n${more}`); assert.equal(r?.remaining, 70000); assert.ok(r!.words.includes(more) && r!.words.includes(CLAIMED), r!.words); assert.equal(r!.cut, undefined); assert.equal(r!.other, other); });
  for (const more of ["This was paid from your other policy.", "The claim was for your husband.", "This claim was made under another policy."]) for (const balance of BALANCES) await test(`another's claim: ${more}`, () => assert.equal(read(`${CLAIMED}\n${balance}\n${more}`), null));
  await test("with another amount for the cover the card gives no figure of its own", () => { const c = { cover: "Critical Illness", notionalSum: 100000, currency: "SGD" }; assert.equal(noSumText({ ...c, paidPart: { remaining: 70000, currency: "SGD", other: true } }), "S$100,000 printed, but part of it has been paid on a claim"); assert.match(noSumText({ ...c, paidPart: { remaining: 70000, currency: "SGD" } }), /S\$70,000 is left/); });
  await test("a letter too long to quote is said to be read in part", () => { const r = read([CLAIMED, NOW, ...Array.from({ length: 9 }, (_, i) => `This is note ${"abcdefghi"[i]} about your plan.`)].join("\n")); assert.equal(r?.words, NOW); assert.equal(r?.cut, true); assert.match(paidPartWords(r!), /Read the whole letter/); });
  const on = (covers: ReturnType<typeof cover>[], letters = [letter(BOTH)], from: number | null = null, o: Parameters<typeof paidPartOf>[3] = {}) => paidPartOf(covers, from, letters, o);
  await test("the critical illness cover, never an equal death sum", () => assert.equal(on([cover("Death", 100000), cover("Critical Illness", 100000)])?.covers.map((c) => c.cover).join(), "Critical Illness"));
  await test("a death sum the illness cover is paid out of is reduced with it", () => assert.deepEqual(on([cover("Death", 100000), cover("Critical Illness", 100000)], undefined, null, { paysFrom: (c) => c.cover === "Critical Illness" })?.covers.map((c) => c.cover), ["Critical Illness", "Death"]));
  await test("a number on two people's papers: only the person the letter prints as insured", () => {
    const named = [letter(`Insured person: Noor Aziz\n${BOTH}`)];
    assert.ok(on([cover("Critical Illness", 100000)], named, null, { shared: true })); assert.equal(on([cover("Critical Illness", 100000, { person: "Omar Aziz" })], named, null, { shared: true }), null); assert.equal(on([cover("Critical Illness", 100000, { person: "Omar Aziz" })], named), null);
    assert.equal(on([cover("Critical Illness", 100000)], undefined, null, { shared: true }), null);
  });
  const PA = [cover("Personal Accident", 100000)], CI = [cover("Critical Illness", 100000)], DEATH = [cover("Death", 100000)];
  for (const [why, covers, body] of [["a bill's balance", PA, "We have paid your accident claim of S$500.\nYour remaining benefit is S$1,500."], ["an accident benefit's balance", PA, "We have paid your accident claim of S$500.\nYour remaining accident benefit is S$1,500."], ["an illness claim, a death cover alone", DEATH, `We have paid your heart attack claim of S$30,000.\n${LEFT}`], ["a cover's balance with no kind", DEATH, "We have paid your claim of S$500.\nYour remaining cover is S$1,500."],
    ["the early benefit's balance", CI, `${PAID}\nYour remaining early critical illness benefit is S$20,000.`], ["an accident claim, a critical illness cover", CI, `We have paid your accident claim of S$500.\n${LEFT}`], ["a disability claim, an accident cover", PA, `We have paid your disability claim of S$500.\n${LEFT}`], ["another person's claim", CI, `We have paid your claim for Kiran Aziz.\n${LEFT}`],
    ["a claim that takes nothing off", CI, `${BOTH}\nThis does not reduce your sum assured.`], ["only if they accept", CI, `${BOTH}\nThis is only if you accept this payment.`], ["another kind's sum", [...DEATH], `We have paid your claim of S$500.\nYour remaining critical illness sum assured is S$70,000.`]] as const)
    await test(`nothing on ${why}`, () => assert.equal(on([...covers], [letter(body)]), null));
  for (const later of ["Your sum assured was increased to S$150,000.", "Your remaining sum assured is S$100,000. Please ignore our last letter."]) await test(`nothing once a later letter says: ${later}`, () => assert.equal(on(CI, [letter(BOTH), letter(later, { date: "Date: 20/12/2026" })]), null));
  await test("the policy's one cover when no kind of its own is named", () => assert.equal(on([cover("Death", 100000)], [letter(`We have paid your claim of S$30,000.\n${LEFT}`)])?.part.remaining, 70000));
  await test("the latest letter counts", () => assert.equal(on([cover("Critical Illness", 100000)], [letter(BOTH), letter(`${PAID}\nYour remaining sum assured is S$40,000.`, { date: "Date: 20/12/2026" })])?.part.remaining, 40000));
  for (const [why, r] of [["two critical illness covers", () => on([cover("Critical Illness", 100000), cover("Critical Illness", 50000)])], ["no kind named and two covers", () => on([cover("Death", 100000), cover("Critical Illness", 100000)], [letter(`We have paid your claim.\n${LEFT}`)])],
    ["another policy number", () => on([cover("Critical Illness", 100000)], [letter(BOTH, { number: "HL-SC-2094" })])], ["two people on the policy", () => on([cover("Critical Illness", 100000), cover("Death", 100000, { person: "Omar Aziz" })])], ["the schedule already prints what is left", () => on([cover("Critical Illness", 70000)])],
    ["a schedule issued after the letter", () => on([cover("Critical Illness", 100000)], undefined, printedDay("10/12/2026"))], ["another currency", () => on([cover("Critical Illness", 100000, { currency: "USD" })])], ["a wording", () => on([cover("Critical Illness", 100000)], [letter(BOTH, { role: "policy_wording" })])],
    ["a yearly hospital limit", () => on([cover("Hospitalisation", 100000)], [letter(`We have paid your claim of S$30,000.\nYour remaining benefit is S$70,000.`)])], ["a later letter that puts the sum back", () => on([cover("Critical Illness", 100000)], [letter(BOTH), letter("Your sum assured has been restored to S$100,000.", { date: "Date: 20/12/2026" })])]] as const)
    await test(`nothing on ${why}`, () => assert.equal(r(), null));
}

const LINES = ["Critical illness benefit: S$100,000", "Death benefit: S$100,000"] as const;
const SCHEDULE = `Policy Schedule\nHeron Stage Cover\nPolicy Number: HL-SC-2093\nInsured person: Noor Aziz\n${LINES.join("\n")}\nPremium: S$95.00 per month`;
const KINDS = ["Critical Illness", "Death"] as const;
const reading = { document: { kind: "personal_proof", product: "Heron Stage Cover", insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: "2016-03-01", periodTo: "2046-02-28" },
  covers: KINDS.map((k, i) => ({ person: "Noor Aziz", product: "Heron Stage Cover", cover: k, plan: null, riderOf: null, policyNumber: "HL-SC-2093", sumInsured: 100000, asOf: null, premium: null, premiumFrequency: null, startDate: "2016-03-01", endDate: "2046-02-28", page: 1, quote: LINES[i] })),
  benefits: KINDS.map((k, i) => ({ section: null, column: null, benefit: LINES[i].split(":")[0], pays: "amount", value: 100000, percentOf: null, baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: LINES[i] })) };

async function main() {
  await pure();
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("paid part: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { GET: list } = await import("@/app/api/benefit-table/route");
    const { GET: benefits } = await import("@/app/api/benefits/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    async function household(id: string, body: string | null, schedule = SCHEDULE, conditions: string[] = []) {
      const user = randomUUID();
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household paid part')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      const add = async (role: string, type: string, text: string) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,'Heron Stage Cover','Example Life Co','HL-SC-2093',$4,$5,$5,'ready','scan_clean',$7,$6,95)`, [pid, id, member, type, `${pid}.pdf`, role, role === "personal_schedule"]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        return pid;
      };
      const pid = await add("personal_schedule", "Critical Illness", schedule);
      await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ document: { ...reading, benefits: reading.benefits.map((b, i) => (i ? b : { ...b, conditions })) }, pages: [] }), PROMPT_VERSION]);
      for (const [i, k] of KINDS.entries()) await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
          VALUES($1,$2,$3,$4,100000,'SGD','Heron Stage Cover',1,$5,true,true)`, [id, pid, member, k, LINES[i]]);
      for (const [i, line] of [...LINES, "Heart attack: 20% of the critical illness sum assured"].entries()) await query(`INSERT INTO policy_benefits(id,account_id,policy_id,product_name,benefit_name,formula_kind,formula_value,currency,source_page,quote,needs_review)
          VALUES($1,$2,$3,'Heron Stage Cover',$4,$5,$6,$7,1,$8,false)`, [randomUUID(), id, pid, line.split(":")[0], i < 2 ? "fixed" : "percent_of_sum_insured", i < 2 ? 100000 : 20, i < 2 ? "SGD" : null, line]);
      if (body) await add("insurer_letter", "Critical Illness", LETTER(body));
      process.env.DEV_ACCOUNT_ID = user;
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string }[] };
      const page = async (k: string) => (await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=${encodeURIComponent(k)}`))).json()) as { confirmed: { amount: string | null; notes: string | null }[]; verdict: string };
      const data = await (await list(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const printed = (await (await benefits(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; pays: string; conditions: string[]; paidClaim: string | null; calculatedAgainst: { amount: string | null }[] }[] }).benefits;
      return { printed, tile: (k: string) => JSON.stringify(home.coverages.find((c) => c.category === k)), ci: await page("Critical Illness"), death: await page("Death"), list: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
    }
    try {
      await test("after a part-paid claim no page gives the full critical illness sum; the equal death sum stays", async () => {
        const h = await household(ids[0], BOTH);
        assert.doesNotMatch(h.tile("Critical Illness"), /100000/); assert.match(h.tile("Critical Illness"), /"covered"/); assert.match(h.tile("Death"), /100000/);
        assert.equal(h.ci.confirmed[0].amount, null); assert.ok(h.ci.confirmed[0].notes?.includes(LEFT), String(h.ci.confirmed[0].notes)); assert.equal(h.ci.verdict, "covered");
        assert.equal(Number(h.death.confirmed[0].amount), 100000); assert.equal(h.death.confirmed[0].notes, null);
        assert.match(h.list, /S\$100,000 printed, but S\$70,000 is left after a paid claim/); assert.ok(h.list.includes(PAID) && h.list.includes(LEFT), h.list);
        const row = (n: string) => h.printed.find((b) => b.benefitName === n)!;
        assert.ok(row("Critical illness benefit").conditions.at(-1)?.includes(LEFT), JSON.stringify(h.printed)); assert.deepEqual(row("Death benefit").conditions, []);
        // Beside the amount on the Schedule page, not only inside the closed "Source" part (TE2 round 179).
        assert.ok(row("Critical illness benefit").paidClaim?.includes(LEFT)); assert.equal(row("Death benefit").paidClaim, null);
        assert.match(readFileSync("app/schedule/page.tsx", "utf8"), /data-testid="schedule-paid-claim">\{benefit\.paidClaim\}/);
        assert.doesNotMatch(JSON.stringify(row("Heart attack").calculatedAgainst), /100,000/);
      });
      await test("paid out of the death sum, as the schedule prints: neither full sum is shown", async () => {
        const says = "The critical illness benefit is an accelerated benefit: it is paid out of the death benefit.";
        const h = await household(ids[2], BOTH, `${SCHEDULE}\n${says}`, [says]);
        assert.doesNotMatch(h.tile("Critical Illness"), /100000/); assert.doesNotMatch(h.tile("Death"), /100000/); assert.equal(h.death.confirmed[0].amount, null);
      });
      await test("with no letter both sums stay", async () => {
        const h = await household(ids[1], null);
        assert.match(h.tile("Critical Illness"), /100000/); assert.equal(Number(h.ci.confirmed[0].amount), 100000); assert.doesNotMatch(h.list, /is left after/);
        assert.ok(h.printed.length >= 3 && h.printed.every((b) => !b.conditions.some((c) => /letter/.test(c)))); assert.match(JSON.stringify(h.printed.find((b) => b.benefitName === "Heart attack")!.calculatedAgainst), /100,000/);
      });
    } finally {
      for (const a of ids) { await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
    }
  }
  if (failures.length) { console.error(failures.join("\n")); console.error(`paid part: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`paid part: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
