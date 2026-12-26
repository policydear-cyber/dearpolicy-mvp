/** "Maternity benefits start after 10 months of cover." was on no page beside "Normal delivery: up to S$8,000" (TE2 round 204). Pure cases,
 * then Coverage, Schedule and Home on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run benefit-table:benefit-starts-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { takenOffFor, takenOffSentences } from "@/lib/benefit-table/taken-off";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const NAMES = ["Normal delivery", "Caesarean delivery", "Newborn care", "Dental", "Dental accident", "Critical illness", "Hospital cash"];
const on = (text: string) => { const said = takenOffSentences([{ text }], { benefits: NAMES }); return Object.fromEntries(NAMES.flatMap((n) => { const q = takenOffFor(n, NAMES, said); return q.length ? [[n, q.join(" | ")]] : []; })); };
const each = (names: string[], said: string) => Object.fromEntries(names.map((n) => [n, said]));
const BIRTH = ["Normal delivery", "Caesarean delivery"], SAID = "Maternity benefits start after 10 months of cover.";

async function main() {
  await test("a benefit's own start stands with that benefit, however it is worded", () => {
    for (const s of [SAID, "Maternity is not covered in the first 10 months.", "There is a 10-month waiting period for pregnancy and childbirth.", "Waiting period for maternity: 10 months", "We pay for maternity only after 10 months of cover.", "You must have been covered for 10 months before we pay maternity benefits.", "Maternity cover begins after 10 months.", "Maternity: 10-month waiting period", "Maternity waiting period: 10 months", "No maternity benefit is payable in the first 10 months.", "You can claim for maternity after 10 months of cover."]) assert.deepEqual(on(s), each(BIRTH, s), s);
    for (const s of ["A waiting period of 90 days applies to critical illness.", "Critical illness cover starts after 90 days of cover."]) assert.deepEqual(on(s), each(["Critical illness"], s), s);
    const both = "Dental and maternity benefits start after 3 months of cover."; assert.deepEqual(on(both), each([...BIRTH, "Dental"], both));
    assert.deepEqual(on(`${SAID}\nDental benefits start after 3 months of cover.`), { ...each(BIRTH, SAID), Dental: "Dental benefits start after 3 months of cover." });
  });
  await test("what changes it goes with it, and another benefit's line doesn't", () => {
    for (const more of ["Time with your previous insurer counts.", "Emergency caesareans are covered from day one.", "This does not apply to complications.", "Twins: 12 months", "Up to S$4,000 in the second year.", "Twin babies: 12 months", "If you are having more than one baby, the wait is 12 months.", "We pay half if your baby is born in the first 12 months.", "The baby must be born at least 12 months after the start date.", "There is no cover if the baby was conceived before the start date."]) assert.deepEqual(on(`${SAID}\n${more}`), each(BIRTH, `${SAID} ${more}`), more);
    for (const more of ["Hospital cash: 30 days a year", "Free look period: 14 days", "Thank you.", "Claims must be sent within 30 days.", "Please keep receipts for 12 months.", "A newborn is covered free for the first 30 days.", "You can add your baby within 60 days."]) assert.deepEqual(on(`${SAID}\n${more}`), each(BIRTH, SAID), more);
  });
  await test("one plan's or one group's start, two different starts, and a sentence naming no listed benefit are left alone", () => {
    for (const s of ["For Anya Vance, maternity benefits start after 10 months of cover.", "If you upgrade, maternity benefits start after 10 months of cover.", "Under Plan B, maternity benefits start after 10 months of cover.", "Hospital cash is payable after 3 days.", "Payments start after 3 months."]) assert.deepEqual(on(s), {}, s);
    for (const s of [`Plan B only:\n${SAID}`, `Plan B\n${SAID}`, `If you joined after 2024\n${SAID}`, `${SAID}\nPlan B\nMaternity benefits start after 6 months of cover.`, "Cover starts after 30 days from the start date.", "All benefits start after 30 days of cover.", "New members' maternity benefits start after 10 months of cover.", "No maternity benefits start after 10 months of cover.", "Pre-existing conditions are not covered for the first 12 months.", "Optical benefits start after 3 months of cover."]) assert.deepEqual(on(s), {}, s);
  });
  await test("a line above for one group, place or cause makes it theirs; the benefit's own line, a listed one or a general heading doesn't (Critic)", () => {
    for (const above of ["Foreign workers", "Non-residents", "Late entrants", "Employees joining later", "For employees joining later.", "Overseas treatment", "Out of network", "Accident", "This section is for foreign workers.", "Applies to: foreign workers", "Class: foreign workers", "Plan B: S$500 a day"]) assert.deepEqual(on(`${above}\n${SAID}`), {}, above);
    for (const above of ["Maternity", "Normal delivery", "Normal delivery: up to S$8,000", "Hospital cash", "Waiting periods", "Waiting periods:", "Policy Schedule", "Notes:", "Plan: Tern Family Care", "Plan: Gold", "Group policy no: 123", "Class: 2", "These benefits apply to all insured persons.", "This plan is for you and your family.", "Dental benefits start after 3 months of cover."]) for (const n of BIRTH) assert.equal(on(`${above}\n${SAID}`)[n], SAID, above);
    assert.deepEqual(on("Dental is not covered for 6 months."), each(["Dental"], "Dental is not covered for 6 months.")); assert.deepEqual(on("Illness is not covered in the first 30 days."), {});
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("benefit starts: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route"), { GET: home } = await import("@/app/api/dashboard/route");
    const pages = async (more: string, rows: [string, number, string, string, string | null][]) => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), product = "Tern Family Care", person = "Noor Aziz", number = "TC-4418-2";
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household benefit starts')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, person])).rows[0].id;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Tern Life',$5,'Health',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: ${person}\n${rows.map((r) => r[2]).join("\n")}\n${more}`]);
      const document = { document: { kind: "personal_proof", product, insurer: "Tern Life", namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
        covers: rows.map((r) => ({ person, product, cover: r[0], plan: null, riderOf: null, policyNumber: number, sumInsured: r[3] === "amount" ? r[1] : null, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: r[2] })),
        benefits: rows.map((r, i) => ({ section: null, column: null, benefit: r[0], pays: r[3], value: r[1], period: r[4], basis: null, percentOf: r[3] === "percent" ? "printed_amount" : null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: r[2], _link: i })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,$6,$4,'SGD',1,$5)", [id, pid, r[0], r[1], r[2], r[3] === "percent" ? "percent" : "fixed"]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; pays: string; conditions: string[] }[] };
      const tiles = (await (await home(new NextRequest("http://localhost/api/dashboard"))).json()).coverages.find((c: { category: string }) => c.category === "Disability Income"); if (process.env.SHOW) console.log("HOME", JSON.stringify(tiles));
      if (process.env.SHOW) console.log(renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed.benefits);
      return { shown: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), listed: listed.benefits, tiles };
    };
    const BIRTHS: [string, number, string, string, string | null][] = [["Normal delivery", 8000, "Normal delivery: up to S$8,000", "amount", null], ["Caesarean delivery", 14000, "Caesarean delivery: up to S$14,000", "amount", null]];
    await test("Coverage and Schedule say when maternity starts, on both deliveries", async () => {
      const { shown, listed } = await pages(SAID, BIRTHS), none = await pages("Thank you.", BIRTHS);
      assert.equal(shown.split(SAID).length, 3, shown); assert.doesNotMatch(none.shown, /10 months/);
      assert.deepEqual(listed.map((b) => b.conditions.filter((c) => c === SAID).length), [1, 1]);
    });
    await test("control: Home's amount is the same with and without the sentence", async () => {
      const rows: typeof BIRTHS = [["Disability income benefit", 3000, "Disability income benefit: S$3,000 per month", "per_period", "month"]], said = "Disability income benefits start after 90 days of cover.", plain = await pages("Thank you.", rows), starts = await pages(said, rows);
      assert.ok(starts.shown.includes(said), starts.shown); assert.equal(plain.tiles.displayAmount, "S$3,000 a month"); assert.deepEqual([starts.tiles.status, starts.tiles.amount, starts.tiles.displayAmount], [plain.tiles.status, plain.tiles.amount, plain.tiles.displayAmount]);
    });
  }
  console.log(`benefit starts: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
