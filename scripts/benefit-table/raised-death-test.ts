/** An endorsement that raises only the death benefit ("Death benefit is increased from S$100,000 to S$150,000") leaves one
 * death cover with the new sum, and the policy's other benefits as their schedule prints them (TE2 round 189 #1). Through
 * Home and the benefit table on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run benefit-table:raised-death-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { printedDay } from "@/lib/benefit-table/dates";
import { setsDeathBenefit } from "@/lib/benefit-table/sum-amendment";
import type { TableModel } from "@/lib/benefit-table/model";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
/** In place of the model: each certificate's rows belong to its own cover. */
type Link = { section: string; cover: string; why: string };
const standIn = (links: Link[]): TableModel => ({ choice: { provider: "anthropic", model: "test-model" }, async call() { return { json: { links }, stopReason: "end_turn", model: "test-model", input: 1, output: 1, ms: 1 }; } });
type Tile = { status?: string; amount?: number | null; count?: number; sources?: string[]; parts?: { name: string; amount: number | null }[] | null };
type Row = [benefit: string, value: number, quote?: string];
const line = ([benefit, value, quote]: Row) => quote ?? `${benefit}: S$${value.toLocaleString("en-US")}`;
const reading = (product: string, number: string, rows: Row[], from: string, to: string) => ({ document: { kind: "personal_proof", product, insurer: "Example Health", namedPeople: ["Noor Aziz"], plan: null, periodFrom: from, periodTo: to },
  covers: [{ person: "Noor Aziz", product, cover: "Death", plan: null, riderOf: null, policyNumber: number, sumInsured: rows[0][1], asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote: line(rows[0]) }],
  benefits: rows.map((r) => ({ section: null, column: null, benefit: r[0], pays: "amount", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: line(r), _link: 0 })) });

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("raised death: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
    return;
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const ids = Array.from({ length: 32 }, () => randomUUID());
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const { PROMPT_VERSION, relink, tableFor } = await import("@/lib/benefit-table/service");
  const { appDb } = await import("@/lib/benefit-table/app");
  const { coverKeyOf, sectionKeyOf } = await import("@/lib/benefit-table/assemble");
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  async function household(id: string, plans: [product: string, number: string, rows: Row[], from: number, to: number][]) {
    const user = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household raised death')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
    const links: Link[] = [];
    const { GET: schedule } = await import("@/app/api/benefits/route");
    for (const [product, number, rows, from, to] of plans) {
      const pid = randomUUID();
      links.push({ section: sectionKeyOf(pid, { section: null, column: null }), cover: coverKeyOf({ product, cover: "Death", plan: null }), why: "the certificate's own cover" });
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
        VALUES($1,$2,$3,$4,'Example Health',$5,'Term Life',$6,$6,'ready','scan_clean',true,'certificate',95,$7)`, [pid, id, member, product, number, `${pid}.pdf`, iso(from)]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `${/increased|to S/.test(rows[0][2] ?? "") ? "Policy Endorsement" : "Certificate of Insurance"}\n${product}\nPolicy no. ${number}\nInsured: Noor Aziz\nStart date: ${iso(from)}\n${rows.map(line).join("\n")}`]);
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document: reading(product, number, rows, iso(from), iso(to)), pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,'fixed',$4,'SGD',1,$5)", [id, pid, r[0], r[1], line(r)]);
    }
    await relink(appDb, standIn(links), id);
    process.env.DEV_ACCOUNT_ID = user;
    const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: Record<string, unknown>[] };
    const listed = await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${member}`))).json() as { benefits: { benefitName: string; formulaValue: number; replacedNote?: string | null }[] };
    const t = await tableFor(appDb, id), me = t.table.people.find((p) => p.id === member)!;
    return { tile: (category: string) => (home.coverages.find((c) => c.category === category) ?? {}) as Tile, covers: me.covers.map((c) => c.sumInsured),
      listed: listed.benefits.map((b) => [b.benefitName, b.formulaValue, b.replacedNote ?? null] as const),
      rows: me.rows.map((r) => [r.benefit, "amount" in r.figure ? r.figure.amount : null] as [string, number | null]) };
  }
  const TPD = "Total and permanent disability benefit", P = "Heron Term Secure", N = "HL-TS-8901";
  const base: Row[] = [["Death benefit", 100000], [TPD, 100000], ["Accidental death benefit", 100000]];
  const raised = (words: string): Row[] => [["Death benefit", 150000, words]];
  await test("one death cover with the new sum; the other benefits stay as printed", async () => {
    const h = await household(ids[0], [[P, N, base, -900, 2000], [P, N, raised("Death benefit is increased from S$100,000 to S$150,000"), -50, 2000]]);
    if (process.env.SHOW) console.log(JSON.stringify([h.covers, h.rows, h.tile("Death"), h.tile("Total Permanent Disability"), h.tile("Personal Accident")], null, 1));
    assert.deepEqual(h.covers, [150000]); assert.equal(h.tile("Death").amount, 150000); assert.equal(h.tile("Death").count, 1);
    assert.deepEqual(h.rows.filter((r) => /^Death/.test(r[0])).map((r) => r[1]), [150000]);
    assert.deepEqual(h.rows.filter((r) => !/^Death/.test(r[0])).map((r) => r[1]), [100000, 100000]);
    assert.equal(h.tile("Total Permanent Disability").status, "covered");
  });
  await test("a sum changed twice leaves one cover, with the last sum, in whatever order the papers are read", async () => {
    const twice: Row[] = [["Death benefit", 200000, "Death benefit is increased from S$150,000 to S$200,000"]], once = raised("Death benefit is increased from S$100,000 to S$150,000");
    const papers = [[P, N + "E", base, -900, 2000], [P, N + "E", once, -400, 2000], [P, N + "E", twice, -50, 2000]] as [string, string, Row[], number, number][];
    for (const [i, order] of [[0, 1, 2], [2, 1, 0]].entries()) {
      const h = await household(ids[6 + i], order.map((k) => papers[k]));
      assert.deepEqual(h.covers, [200000]); assert.equal(h.tile("Death").amount, 200000); assert.equal(h.tile("Death").count, 1);
      // Schedule calls both earlier sums old, and names the sum that counts now.
      assert.deepEqual(h.listed.filter((b) => b[2]).map((b) => [b[1], /changed it to S\$200,000/.test(String(b[2]))]).sort((x, y) => Number(x[0]) - Number(y[0])), [[100000, true], [150000, true]]);
      assert.deepEqual(h.rows.filter((r) => /^Death/.test(r[0])).map((r) => r[1]), [200000]);
      assert.deepEqual(h.rows.filter((r) => !/^Death/.test(r[0])).map((r) => r[1]), [100000, 100000]);
    }
  });
  await test("whole-sum changes: the latest sum stands only when it starts from the one before it and its day has come", async () => {
    const says = (n: number, words: string): Row[] => [["Death benefit", n, words]], first = says(150000, "The sum insured is increased from S$100,000 to S$150,000");
    const run = (i: number, second: Row[], more: Row[] = base) => household(ids[9 + i], [[P, N + "G", more, -900, 2000], [P, N + "G", first, -400, 2000], [P, N + "G", second, -50, 2000]]);
    const h = await run(0, says(200000, "The sum insured is increased from S$150,000 to S$200,000"));
    assert.deepEqual(h.covers, [200000]); assert.equal(h.tile("Death").amount, 200000);
    // Every one of these stays beside the first change (Critic on #1586).
    for (const [i, w] of ["The sum insured is increased from S$150,000 to S$200,000 from 1 March 2099", "The sum insured is increased from S$80,000 to S$200,000", "With effect from 1 March 2099, the sum insured is increased from S$150,000 to S$200,000", "The sum insured is increased from S$150,000 to S$200,000 from 31 February 2099", "The sum insured is increased from S$150,000 to S$200,000.\nThis change starts on 1 March 2099.", "The sum insured will be increased from S$150,000 to S$200,000", "The sum insured is increased from S$150,000 to S$200,000 for accidental death only", "The sum insured for your accidental death rider is increased to S$200,000", "The sum insured is increased to S$200,000"].entries()) {
      const x = await run(1 + i, says(200000, w)); assert.ok(x.covers.includes(150000), w); assert.notEqual(x.tile("Death").amount, 200000, w);
    }
    // Lines about something else leave the change in force (Critic on #1586).
    for (const [i, more] of [".\nThis endorsement is valid only if signed by us.", " to 28 February 2099.", ".\nThis policy ends on 31 December 2060."].entries()) {
      const x = await household(ids[23 + i], [[P, N + "K", base, -900, 2000], [P, N + "K", says(150000, `The sum insured is increased from S$100,000 to S$150,000 from 1 March 2026${more}`), -50, 2000]]);
      assert.deepEqual(x.covers, [150000], more);
      // With the policy's end printed below, Home gives no figure on main either.
      if (i < 2) assert.equal(x.tile("Death").amount, 150000, more);
    }
    // The whole sum was raised first: the first schedule's other sums stay withheld after a death-only change.
    const mixed = await run(10, says(200000, "Death benefit is increased from S$150,000 to S$200,000"));
    assert.deepEqual(mixed.covers, [200000]); assert.deepEqual(mixed.rows.filter((r) => r[1] === 100000), []);
  });
  await test("a sum raised and then put back is the sum it was put back to", async () => {
    for (const [i, words] of [["Death benefit is increased from", "Death benefit is reduced from"], ["The sum insured is increased from", "The sum insured is reduced from"]].entries()) {
      const h = await household(ids[20 + i], [[P, N + "H", base, -900, 2000], [P, N + "H", [["Death benefit", 150000, `${words[0]} S$100,000 to S$150,000`]], -400, 2000], [P, N + "H", [["Death benefit", 100000, `${words[1]} S$150,000 to S$100,000`]], -50, 2000]]);
      assert.deepEqual(h.covers, [100000]); assert.equal(h.tile("Death").amount, 100000);
      assert.deepEqual(h.listed.filter((b) => b[2]).map((b) => [b[1], /changed it to S\$100,000/.test(String(b[2]))]), [[150000, true]]);
      assert.deepEqual(h.rows.filter((r) => /^Death/.test(r[0])).map((r) => r[1]), [100000]);
    }
    // The schedule printed again with the new sum, beside the endorsement: still one cover.
    const again = await household(ids[22], [[P, N + "J", base, -900, 2000], [P, N + "J", [["Death benefit", 150000]], -60, 2000], [P, N + "J", raised("Death benefit is increased from S$100,000 to S$150,000"), -50, 2000]]);
    assert.deepEqual(again.covers, [150000]);
  });
  await test("control: a second change that starts from another sum is not a change to the first", async () => {
    const other: Row[] = [["Death benefit", 200000, "Death benefit is increased from S$120,000 to S$200,000"]];
    const h = await household(ids[8], [[P, N + "F", base, -900, 2000], [P, N + "F", raised("Death benefit is increased from S$100,000 to S$150,000"), -400, 2000], [P, N + "F", other, -50, 2000]]);
    assert.deepEqual([...h.covers].sort(), [150000, 200000]); assert.notEqual(h.tile("Death").amount, 200000);
  });
  await test("Schedule: the old sum says what it was changed to; the new sum and the other benefits say nothing", async () => {
    const h = await household(ids[26], [[P, N + "C", [...base, ["Additional death benefit on public transport", 100000], ["Child death benefit", 100000], ["Death benefit for spouse", 100000]], -900, 2000], [P, N + "C", raised("Death benefit is increased from S$100,000 to S$150,000 from 1 March 2026"), -50, 2000]]);
    assert.deepEqual(h.listed.filter((b) => b[2]), [["Death benefit", 100000, "This is the old sum. A later endorsement changed it to S$150,000 from 1 March 2026."]]);
    assert.equal(h.listed.length, 7);
    // A joint schedule of which one person's sum was changed: with nobody chosen, the sum the other still has is not called old.
    const { replacedSums, replacedSumWords } = await import("@/lib/policies/replaced-sum");
    const cover = (sumInsured: number, documentId: string, more = {}) => ({ cover: "Death", sumInsured, currency: "SGD", source: { documentId }, ...more }), was = { earlierSchedules: [{ documentId: "old", sumInsured: 100000, amended: true }] };
    const people = (other: number) => [{ id: "a", covers: [cover(150000, "new", was)] }, { id: "b", covers: [cover(other, "old")] }] as unknown as Parameters<typeof replacedSums>[0];
    const noted = (other: number, member?: string) => !!replacedSumWords(replacedSums(people(other), member), { policyId: "old", benefit: "Death benefit", value: 100000 });
    assert.deepEqual([noted(100000), noted(100000, "a"), noted(100000, "b"), noted(80000)], [false, true, false, true]);
    // It is still not the sum a share of that person's is worked out on, whoever is chosen (Critic on #1583).
    assert.deepEqual([replacedSums(people(100000)), replacedSums(people(100000), "a"), replacedSums(people(100000), "b")].map((x) => x.map((s) => [s.personId, s.sum])), [[["a", 100000]], [["a", 100000]], []]);
  });
  await test("control: an endorsement that raises the accidental death benefit leaves the death cover", async () => {
    const h = await household(ids[1], [[P, N, base, -900, 2000], [P, N, raised("Accidental death benefit is increased from S$100,000 to S$150,000"), -50, 2000]]);
    assert.ok(h.covers.includes(100000)); assert.ok(h.rows.some((r) => r[0] === "Death benefit" && r[1] === 100000));
  });
  await test("a raise that starts later, or from another sum, leaves today's sum", async () => {
    for (const [i, words, from] of [[2, "Death benefit is increased from S$100,000 to S$150,000", 20], [3, "Death benefit is increased from S$80,000 to S$150,000", -50]] as const) {
      const h = await household(ids[i], [[P, N, base, -900, 2000], [P, N, raised(words), from, 2000]]);
      assert.deepEqual([...h.covers].sort(), [100000, 150000], words); assert.ok(h.listed.every((b) => !b[2]), words); assert.ok(h.rows.some((r) => r[0] === "Death benefit" && r[1] === 100000), words);
      assert.notEqual(h.tile("Death").amount, 150000, words);
    }
  });
  await test("the start day is read however it is printed, and an unread one leaves both sums", async () => {
    const on = (day: string) => setsDeathBenefit([{ text: `Policy Endorsement\nDeath benefit is increased from S$100,000 to S$150,000 with effect from ${day}.` }]);
    for (const day of ["15 January 2027", "January 15, 2027", "15-Jan-2027", "15 January 27", "the 15th January 2027", "15/01/2027", "15.01.2027", "2027-01-15", "15-01-27"]) assert.equal(printedDay(on(day)?.on), Date.UTC(2027, 0, 15) / 86_400_000, day);
    for (const day of ["31 February 2027", "15 Foo 2027"]) assert.equal(on(day)?.on ?? null, null, day);
    assert.equal(on("31 February 2027"), null);
    const h = await household(ids[4], [[P, N + "B", base, -900, 2000], [P, N + "B", raised("Death benefit is increased from S$100,000 to S$150,000 with effect from January 15, 2099"), -50, 2000]]);
    assert.ok(h.rows.some((r) => r[0] === "Death benefit" && r[1] === 100000)); assert.notEqual(h.tile("Death").amount, 150000);
  });
  await test("a new premium after the sentence, or a plain title above it, leaves the raise; a condition still does not", () => {
    const of = (body: string) => setsDeathBenefit([{ text: `Policy Endorsement\n${body}` }])?.to ?? null, raise = "Death benefit is increased from S$100,000 to S$150,000.";
    for (const body of [`${raise}\nThe new annual premium is S$900.`, `${raise} The new premium will be S$75.00 per month.`, `Change of benefit\n${raise}`]) assert.equal(of(body), 150000, body);
    for (const body of [`${raise}\nThe new annual premium is S$900 and must be paid before the increase starts.`, `${raise}\nThe new sum applies only to accidents.`, `${raise}\nThe new premium is payable first.`, `Change of accidental benefit\n${raise}`,
      `${raise}\nThe new annual premium is S$900.\nThis change applies only once it is paid.`, `${raise}\nThe new annual premium is S$900. This applies only once it is paid.`, `${raise} The new premium will be S$75.00 per month.\nIf it is not paid, the old sum stays.`]) assert.equal(of(body), null, body);
  });
  await test("a greeting above, or the day in front, still reads as a raise (TE2 on #1571); a page number hides no condition", () => {
    const read = (body: string) => setsDeathBenefit([{ text: `Policy Endorsement\n${body}` }]);
    assert.equal(read("Dear Ms Aziz,\nYour death benefit is increased from S$100,000 to S$150,000.")?.to, 150000);
    const dated = read("With effect from 1 December 2026, the death benefit is increased from S$100,000 to S$150,000.");
    assert.equal(dated?.to, 150000); assert.match(String(dated?.on), /1 December 2026/);
    for (const body of ["With effect from 1 December 2026, the accidental death benefit is increased from S$100,000 to S$150,000.",
      "With effect from the day you pay, the death benefit is increased from S$100,000 to S$150,000.",
      "Death benefit is increased from S$100,000 to S$150,000.\nThe new annual premium is S$900.\nPage 1 of 2\nThis change applies only once it is paid.",
      "Death benefit is increased from S$100,000 to S$150,000.\nNo increase applies until the premium is received."]) assert.equal(read(body), null, body);
    assert.equal(read("Death benefit is increased from S$100,000 to S$150,000.\nThank you.")?.to, 150000);
  });
  console.log(`raised death: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
