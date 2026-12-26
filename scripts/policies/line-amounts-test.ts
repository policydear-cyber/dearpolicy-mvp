/** "Hospital cash: Harold Marlowe S$150 a day, Edith Marlowe S$100 a day" was left off Coverage, and Schedule said it "does not say whose"
 * (TE2 round 201). Each person now has their own amount. Pure cases, then Coverage and Schedule on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:line-amounts-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { shortFigure } from "@/lib/benefit-table/headline";
import { lineAmounts } from "@/lib/policies/line-person";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const NAMES = ["Noor Aziz", "Hana Aziz", "Lena Aziz"];
const read = (rest: string, benefit = "Hospital cash") => lineAmounts(`Hospital cash${rest}`, benefit, NAMES)?.map((x) => [x.name, x.value]) ?? null;
const LINE = "Hospital cash: Noor Aziz S$150 a day, Hana Aziz S$100 a day";

async function main() {
  await test("each named person has the amount beside their own name", () => {
    const two = [["Noor Aziz", 150], ["Hana Aziz", 100]];
    for (const l of [": Noor Aziz S$150 a day, Hana Aziz S$100 a day", ": Noor Aziz S$150 a day; Hana Aziz S$100 a day.", ": Noor Aziz: S$150 a day and Hana Aziz: S$100 a day", " - NOOR AZIZ S$150, HANA AZIZ S$100"]) assert.deepEqual(read(l), two, l);
    assert.deepEqual(read(": Noor Aziz US$1,500.50, Hana Aziz US$2,000, and Lena Aziz US$900"), [["Noor Aziz", 1500.5], ["Hana Aziz", 2000], ["Lena Aziz", 900]]);
  });
  await test("anything more on the line, or a name that isn't known, and nothing is read", () => {
    for (const l of [": Noor Aziz S$150 a day", ": Noor S$150 a day, Hana S$100 a day", ": Noor Aziz S$150 a day, Omar Aziz S$100 a day", ": Noor Aziz S$150 a day, Noor Aziz S$100 a day", ": Noor Aziz S$150 a day, Hana Aziz S$100 a week", ": Noor Aziz S$150, Hana Aziz US$100",
      ": Noor Aziz S$150 a day, Hana Aziz S$100 a day, double in ICU", ": Noor Aziz (payer) S$150 a day, Hana Aziz S$100 a day", ": Noor Aziz up to S$150 a day, Hana Aziz up to S$100 a day", ": Noor Aziz S$150 a day, Hana Aziz S$100 a day, S$80 a day", ": Noor Aziz S$150 a day, Hana Aziz not covered", ": S$150 a day, S$100 a day"]) assert.equal(read(l), null, l);
    assert.equal(read(": Noor Aziz S$150 a day, Hana Aziz S$100 a day", "Surgery"), null);
    assert.equal(lineAmounts("Premium: Noor Aziz S$150 a month, Hana Aziz S$100 a month", "Premium", NAMES), null);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("people on one line: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route");
    const pages = async (rows: [string, number, string, string[]?][], more = "", each: { forWhom?: string; pays: string; period: string } | null = null, stored: "fixed" | "none" = "fixed", quoted?: string, sum?: number) => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), product = "Tern Family Care", people = ["Noor Aziz", "Hana Aziz"], number = "TC-4418-2";
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household people line')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const members: string[] = [];
      for (const [i, name] of people.entries()) members.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, i ? "spouse" : "self"])).rows[0].id);
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Tern Life',$5,'Health',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, members[0], product, number, `${pid}.pdf`]);
      for (const m of members) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
      if (sum) for (const m of members) await query("INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified) VALUES($1,$2,$3,'Hospitalisation',$4,'SGD',$5,1,$6,true,true)", [id, pid, m, sum, product, rows[0][2]]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: ${people.join(" and ")}\n${rows.map((r) => r[2]).join("\n")}${more}`]);
      const document = { document: { kind: "personal_proof", product, insurer: "Tern Life", namedPeople: people, plan: null, periodFrom: null, periodTo: null },
        covers: people.map((person) => ({ person, product, cover: "Hospital cash", plan: null, riderOf: null, policyNumber: number, sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: each ? rows[0][2] : `Insured: ${people.join(" and ")}` })),
        benefits: rows.map((r, i) => ({ section: null, column: null, benefit: r[0], pays: "per_day", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: r[3] ?? [], page: 1, quote: r[2], _link: i, ...(each ?? {}) })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,$6,$4,'SGD',1,$5)", [id, pid, r[0], stored === "none" ? null : r[1], quoted ?? r[2], stored]);
      await query("INSERT INTO benefit_links(account_id,section_key,cover_key,why,chosen_by) VALUES($1,$2,$3,'test','model')", [id, sectionKeyOf(pid, { section: null, column: null }), coverKeyOf({ product, cover: "Hospital cash", plan: null, riderOf: null })]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await Promise.all([...members, null].map(async (m) => ((await (await schedule(new NextRequest(`http://localhost/api/benefits${m ? `?familyMemberId=${m}` : ""}`))).json()) as { benefits: { benefitName: string; pays: string; owners: string[]; printedBeside: string | null; tableFigure?: string }[] }).benefits.map((b) => [b.benefitName, b.tableFigure ?? b.pays, b.owners.join(" and "), b.printedBeside])));
      const beside: string[] = [];
      for (const m of members) beside.push(((await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${m}`))).json()) as { benefits: { printedBeside: string | null }[] }).benefits.map((b) => b.printedBeside).join(" "));
      const shown = people.map((name) => data.people.find((p) => p.name === name)?.rows.map((x) => [x.benefit, shortFigure(x).text, ...x.conditions]) ?? []);
      if (process.env.SHOW) console.log(renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), JSON.stringify(shown), JSON.stringify(listed));
      return { shown, listed, beside, page: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
    };
    for (const [name, rows] of [["the first amount", [150]], ["the second amount", [100]], ["both", [150, 100]]] as [string, number[]][]) await test(`a reading with ${name}: each person's own on both pages`, async () => {
      const { shown, listed, page } = await pages(rows.map((v) => ["Hospital cash", v, LINE]));
      assert.deepEqual(shown, [[["Hospital cash", "S$150 a day"]], [["Hospital cash", "S$100 a day"]]]);
      assert.doesNotMatch(page, /may be for/);
      assert.deepEqual(listed.map((l) => l.map((b) => b.slice(0, 3))).slice(0, 2), [[["Hospital cash", "S$150.00", "Noor Aziz"]], [["Hospital cash", "S$100.00", "Hana Aziz"]]]);
    });
    await test("one person's condition never reaches the other, and a general one stays on both (Critic)", async () => {
      const hers = ["Noor Aziz only: paid from day 4"], theirs = ["Hana Aziz only: paid from day 8"], all = ["Paid after 3 days in hospital"];
      const both = await pages([["Hospital cash", 150, LINE, [...hers, ...all]], ["Hospital cash", 100, LINE, theirs]], `\n${[...hers, ...theirs, ...all].join("\n")}`);
      assert.deepEqual(both.shown, [[["Hospital cash", "S$150 a day", ...hers, ...all]], [["Hospital cash", "S$100 a day", ...theirs]]]);
      const one = await pages([["Hospital cash", 150, LINE, [...hers, ...all]]], `\n${[...hers, ...all].join("\n")}`);
      assert.deepEqual(one.shown, [[["Hospital cash", "S$150 a day", ...hers, ...all]], [["Hospital cash", "S$100 a day", ...all]]]);
    });
    await test("a line that goes on below, or holds more than was quoted, is left as it was on both pages (Critic)", async () => {
      for (const more of ["\nfrom 1 March 2027 for Hana Aziz", "\nfor accidents only", ", double in ICU", " (not selected)"]) {
        const { shown, listed } = await pages([["Hospital cash", 150, LINE]], more);
        assert.deepEqual([shown, listed[0], listed[1]], [[[], []], [], []], more);
      }
    });
    const EACH = "Hospital bills: up to S$150,000 a year for each insured person", up = { forWhom: "each_named_insured", pays: "up_to", period: "year" };
    for (const more of ["", "\nEach insured person pays the first S$3,000 of hospital bills a year.\nA child is covered until age 21.", "\nA child is covered until age 21."]) await test(`each insured person's limit is everyone's, with no doubt beside it (TE2 round 203)${more}`, async () => {
      const { shown, listed, page } = await pages([["Hospital bills", 150000, EACH]], more, up);
      assert.deepEqual(shown, [[["Hospital bills", "Up to S$150,000 a year"]], [["Hospital bills", "Up to S$150,000 a year"]]]);
      assert.doesNotMatch(page, /may be for/); assert.deepEqual(listed.map((l) => l.map((b) => b[2])), [["Hana Aziz and Noor Aziz"], ["Hana Aziz and Noor Aziz"], ["Hana Aziz and Noor Aziz"]]);
    });
    await test("a stored row with no amount shows each person the one Coverage has for that line", async () => {
      for (const rows of [[150], [100], [150, 100]]) {
        const { listed } = await pages(rows.map((v) => ["Hospital cash", v, LINE]), "", null, "none");
        for (const [i, want] of [["S$150 a day", "Noor Aziz"], ["S$100 a day", "Hana Aziz"]].entries()) assert.deepEqual([...new Set(listed[i].map((b) => b.slice(1, 3).join(" for ")))], [want.join(" for ")], `${rows}`);
      }
      const { listed } = await pages([["Hospital bills", 150000, EACH]], "", up, "none");
      assert.deepEqual(listed.map((l) => l.map((b) => b.slice(1, 3))), Array(3).fill([["Up to S$150,000 a year", "Hana Aziz and Noor Aziz"]]));
    });
    await test("the amount comes with what Coverage says beside it: conditions and days, each person's own (Critic on #1626)", async () => {
      const hers = "Noor Aziz only: paid from day 4", only = "Only for accidents";
      const { beside } = await pages([["Hospital cash", 150, LINE, [hers, only]]], `\n${hers}\n${only}`, null, "none");
      assert.match(beside[0], /paid from day 4.*Only for accidents/); assert.doesNotMatch(beside[1], /Noor/); assert.match(beside[1], /Only for accidents/);
      const one = await pages([["Hospital bills", 150000, EACH, [only]]], `\n${only}`, up, "none");
      assert.deepEqual(one.listed[2].map((b) => [b[1], b[3]]), [["Up to S$150,000 a year", "The document says “Only for accidents”"]]);
    });
    await test("a stored row that quotes only the benefit's name takes no other line's amount (Critic on #1626)", async () => {
      const { listed } = await pages([["Hospital bills", 150000, EACH]], "\nNot covered overseas\nHospital bills", up, "none", "Hospital bills");
      for (const l of listed.flat()) assert.doesNotMatch(String(l[1]), /150,000/);
    });
    await test("control: a stored row whose amount Coverage doubts gets none", async () => {
      const doubt = await pages([["Hospital bills", 150000, EACH]], "\nThe limit for a child is S$50,000.", up, "none");
      const noOne = await pages([["Hospital cash", 150, "Hospital cash: S$150 a day, S$100 a day"]], "", null, "none");
      const stored = await pages([["Hospital bills", 150000, EACH]], "\nThe limit for a child is S$50,000.", up);
      assert.deepEqual(doubt.listed.map((l) => l.map((b) => b[2])), stored.listed.map((l) => l.map((b) => b[2]))); assert.deepEqual(doubt.listed.slice(0, 2), [[], []]);
      for (const l of noOne.listed.flat()) assert.doesNotMatch(String(l), /S\$1[05]0/);
    });
    await test("an amount Coverage says may be for either stays no one's, though both hold that sum (TE2 on #1626)", async () => {
      const line = "Hospital and surgical bills: up to S$200,000 a year";
      const { listed, page } = await pages([["Hospital and surgical bills", 200000, line]], "", { pays: "up_to", period: "year" }, "none", undefined, 200000);
      assert.match(page, /may be for/); assert.deepEqual(listed.slice(0, 2), [[], []]); assert.deepEqual(listed[2].map((b) => [b[1], b[2]]), [["Up to S$200,000 a year", ""]]);
    });
    await test("control: a child's own limit on the page keeps the doubt", async () => {
      const { page, listed } = await pages([["Hospital bills", 150000, EACH]], "\nThe limit for a child is S$50,000.", up);
      assert.match(page, /may be for/); assert.deepEqual(listed[0], []);
    });
    await test("control: a line that names no one is still no one's", async () => {
      const { shown } = await pages([["Hospital cash", 150, "Hospital cash: S$150 a day, S$100 a day"]]);
      assert.deepEqual(shown, [[], []]);
    });
  }
  console.log(`people on one line: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
