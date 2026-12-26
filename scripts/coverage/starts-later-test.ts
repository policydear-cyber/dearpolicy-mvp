/** A life plan that starts next month beside one in force: today's total leaves its sum out and its part says when it
 * starts. A plan that prints only "Hospital bills" has hospital cover. Local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:starts-later-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import type { TableModel } from "@/lib/benefit-table/model";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
/** In place of the model: each certificate's rows belong to its own cover. */
type Link = { section: string; cover: string; why: string };
const standIn = (links: Link[]): TableModel => ({ choice: { provider: "anthropic", model: "test-model" }, async call() { return { json: { links }, stopReason: "end_turn", model: "test-model", input: 1, output: 1, ms: 1 }; } });
type Row = [benefit: string, value: number];
const line = ([benefit, value]: Row) => `${benefit}: S$${value.toLocaleString("en-US")}`;
const reading = (product: string, number: string, rows: Row[], from: string, to: string) => ({ document: { kind: "personal_proof", product, insurer: "Example Health", namedPeople: ["Noor Aziz"], plan: null, periodFrom: from, periodTo: to },
  covers: [{ person: "Noor Aziz", product, cover: product, plan: null, riderOf: null, policyNumber: number, sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote: line(rows[0]) }],
  benefits: rows.map((r) => ({ section: null, column: null, benefit: r[0], pays: "amount", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: line(r), _link: 0 })) });

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("starts later: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
    return;
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const ids = Array.from({ length: 25 }, () => randomUUID());
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const { PROMPT_VERSION, relink } = await import("@/lib/benefit-table/service");
  const { appDb } = await import("@/lib/benefit-table/app");
  const { coverKeyOf, sectionKeyOf } = await import("@/lib/benefit-table/assemble");
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  async function household(id: string, plans: [product: string, number: string, rows: Row[], from: number, to: number, extra?: string][], type = "Life") {
    const user = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household starts later')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
    const links: Link[] = [];
    for (const [product, number, rows, from, to, extra] of plans) {
      const pid = randomUUID();
      links.push({ section: sectionKeyOf(pid, { section: null, column: null }), cover: coverKeyOf({ product, cover: product, plan: null }), why: "the certificate's own cover" });
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
        VALUES($1,$2,$3,$4,'Example Health',$5,$8,$6,$6,'ready','scan_clean',true,'certificate',95,$7)`, [pid, id, member, product, number, `${pid}.pdf`, iso(from), type]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Certificate of Insurance\n${product}\nPolicy no. ${number}\nInsured: Noor Aziz\n${rows.map(line).join("\n")}${extra ? `\n${extra}` : ""}`]);
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document: reading(product, number, rows, iso(from), iso(to)), pages: [] }), PROMPT_VERSION]);
    }
    await relink(appDb, standIn(links), id);
    process.env.DEV_ACCOUNT_ID = user;
    const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: Record<string, unknown>[] };
    return (category: string) => home.coverages.find((c) => c.category === category) ?? {};
  }
  type Tile = { status?: string; amount?: number | null; startsText?: string; parts?: { name: string; amount: number | null; startsText?: string }[] | null };
  let n = 2;
  const DEATH = "Death benefit";
  await test("two life plans, one starting next month: only the one in force is today's total", async () => {
    const t = (await household(ids[0], [["Finch Staff Life", "FL-88011", [[DEATH, 96000], ["Hospital bills", 40000]], -250, 115], ["Wren Home Life", "WR-55901", [[DEATH, 120000]], 10, 3650]]))("Death") as Tile;
    assert.equal(t.status, "covered"); assert.equal(t.amount, 96000, JSON.stringify(t));
    const parts = t.parts ?? []; assert.deepEqual(parts.map((p) => p.amount).sort(), [120000, 96000]);
    assert.ok(parts.find((p) => p.amount === 120000)!.startsText); assert.ok(!parts.find((p) => p.amount === 96000)!.startsText);
  });
  await test("control: both in force are added as before; a row named only Hospital bills is hospital cover", async () => {
    const tile = await household(ids[1], [["Finch Staff Life", "FL-88011", [[DEATH, 96000], ["Hospital bills", 40000]], -250, 115], ["Wren Home Life", "WR-55901", [[DEATH, 120000]], -10, 3650]]);
    const t = tile("Death") as Tile;
    assert.equal(t.amount, 216000, JSON.stringify(t)); assert.ok(!(t.parts ?? []).some((p) => p.startsText));
    assert.equal(tile("Hospitalisation").status, "covered");
  });
  await test("what the person pays, a pet's or a daily benefit in a bracket is no hospital cover", async () => {
    for (const b of ["Hospital bills (deductible)", "Hospital bills (your share)", "Hospital treatment (pets)", "Hospitalisation (daily)", "Hospital expenses (excess)"]) {
      const t = (await household(ids[n++], [["Finch Care", "FC-10021", [[b, 2000]], -50, 300]]))("Hospitalisation") as Tile & { displayAmount?: string | null };
      assert.deepEqual([t.status, t.amount ?? null, t.displayAmount ?? null], ["not_covered", null, null], b);
    }
  });
  await test("a pet plan's or a travel plan's hospital bill is not the person's hospital cover", async () => {
    for (const type of ["Pet", "Travel"]) assert.equal((await household(ids[n++], [["Merle Care", "MC-10021", [["Hospital bills", 5000]], -50, 300]], type))("Hospitalisation").status, "not_covered", type);
  });
  // The plan has started; the certificate's own words start this person's cover later (TE2 round 198 #2).
  const said = (d: number) => new Date(Date.now() + d * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const { GET: coverageOf } = await import("@/app/api/benefit-table/route");
  const coverage = async () => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: await (await coverageOf(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const { GET: datesOf } = await import("@/app/api/policies/dates/route");
  const HOSPITAL: Row[] = [["Hospital bills", 100000]];
  await test("a certificate that says \"Your cover starts after 3 months of work, on ...\": it starts then, on Home and in Policy dates", async () => {
    const t = (await household(ids[9], [["Cobalt Team Cover", "CM-88152", HOSPITAL, -25, 340, `Your cover starts after 3 months of work, on ${said(65)}.`]], "Health"))("Hospitalisation") as Tile;
    assert.ok(t.startsText, JSON.stringify(t));
    const shown = await coverage(); assert.ok(shown.includes(`This cover starts on ${t.startsText}.`), shown); assert.match(shown, /S\$100,000/);
    await query("UPDATE policies SET renewal_or_expiry_date=$2 WHERE account_id=$1", [ids[9], iso(340)]);
    const dates = await (await datesOf(new NextRequest("http://localhost/api/policies/dates"))).json() as { policies: { startsText?: string; noneStarted?: boolean }[] };
    assert.equal(dates.policies[0]?.startsText, t.startsText, JSON.stringify(dates)); assert.equal(dates.policies[0].noneStarted, undefined);
  });
  await test("a letter that says the cover has not started: Coverage says when it starts, as Home does (Critic)", async () => {
    const t = (await household(ids[21], [["Cobalt Team Cover", "CM-88152", HOSPITAL, -25, 340, `Your cover starts after 3 months of work, on ${said(65)}.`]], "Health"))("Hospitalisation") as Tile;
    const letter = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
      SELECT account_id,family_member_id,product_name,insurer,policy_number,policy_type,'l.pdf','l.pdf','ready','scan_clean',true,'insurer_letter',95 FROM policies WHERE account_id=$1 RETURNING id`, [ids[21]])).rows[0].id;
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,'Dear Noor Aziz, Your cover has not started yet.')", [ids[21], letter]);
    const shown = await coverage(); assert.ok(shown.includes(`This cover starts on ${t.startsText}.`), shown);
  });
  await test("controls: that day has come, or only a part starts then: Covered", async () => {
    for (const [k, extra] of [`Your cover starts after 3 months of work, on ${said(-3)}.`, `Your dental cover starts after 3 months of work, on ${said(65)}.`].entries()) {
      const t = (await household(ids[10 + k], [["Cobalt Team Cover", "CM-88152", HOSPITAL, -90, 270, extra]], "Health"))("Hospitalisation") as Tile;
      assert.deepEqual([t.status, t.startsText], ["covered", undefined], extra); assert.doesNotMatch(await coverage(), /This cover starts on/, extra);
    }
  });
  await test("an earlier certificate of the same policy has started: Coverage and Home say nothing of a later start", async () => {
    const t = (await household(ids[12], [["Cobalt Team Cover", "CM-88152", HOSPITAL, -300, 340], ["Cobalt Team Cover", "CM-88152", HOSPITAL, -25, 340, `Your cover starts after 3 months of work, on ${said(65)}.`]], "Health"))("Hospitalisation") as Tile;
    assert.equal(t.startsText, undefined); assert.doesNotMatch(await coverage(), /This cover starts on/);
  });
  await test("a file with two people's certificates, or two policies': one starts later, and Coverage says it of neither (Critic)", async () => {
    for (const [k, second] of [{ person: "Omar Aziz", number: "CM-88153" }, { person: "Omar Aziz", number: "CM-88152" }, { person: "Noor Aziz", number: "CM-99001" }].entries()) {
      const id = ids[13 + k], product = "Cobalt Team Cover", other = second.person === "Noor Aziz" ? "Cobalt Dental Cover" : product, quote = line(HOSPITAL[0]), from = iso(-25), to = iso(340);
      await household(id, [[product, "CM-88152", HOSPITAL, -25, 340, `Your cover starts after 3 months of work, on ${said(65)}.`]], "Health");
      assert.match(await coverage(), /This cover starts on/);
      const pid = (await query<{ id: string }>("SELECT p.id FROM policies p WHERE p.account_id=$1", [id])).rows[0].id;
      if (second.person === "Omar Aziz") {
        const omar = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Omar Aziz','spouse') RETURNING id", [id])).rows[0].id;
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, omar, id]);
      }
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,2,$3)", [id, pid, `Certificate of Insurance\n${other}\nPolicy no. ${second.number}\nInsured: ${second.person}\nPeriod of cover: ${said(-25)} to ${said(340)}\n${quote}`]);
      const r = reading(product, "CM-88152", HOSPITAL, from, to);
      r.document.namedPeople = [...new Set(["Noor Aziz", second.person])];
      r.covers.push({ ...r.covers[0], person: second.person, product: other, cover: other, policyNumber: second.number, page: 2 }); r.benefits.push({ ...r.benefits[0], page: 2, _link: 1 });
      await query("UPDATE benefit_readings SET reading=$2::jsonb, read_at=now() WHERE policy_id=$1", [pid, JSON.stringify({ document: r, pages: [] })]);
      const shown = await coverage(); assert.ok(shown.includes(second.person === "Omar Aziz" ? "Omar Aziz" : "Cobalt Dental Cover"), shown); assert.doesNotMatch(shown, /This cover starts on/, JSON.stringify(second));
    }
  });
  // A home-loan plan from January, whose schedule line and falling sum are read, and a letter that says it has not started (TE2 round 211 #2).
  const loan = async (id: string, falls: boolean, letter: boolean, words = "Your cover has not started yet.") => {
    const user = randomUUID(), pid = randomUUID(), P = "Harrow Home Loan Protector", N = "HL-5528-3", quote = `Death benefit: S$480,000${falls ? ", falling each year as the loan is repaid" : ""}`;
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household loan plan')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
    const add = async (doc: string, role: string, from: string | null, text: string) => {
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
        VALUES($1,$2,$3,$4,'Harrow Mutual',$5,'Life',$6,$6,'ready','scan_clean',true,$7,95,$8)`, [doc, id, member, P, N, `${doc}.pdf`, role, from]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [doc, member, id]); await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, doc, text]);
    };
    await add(pid, "personal_schedule", iso(20), `Policy Schedule\nHarrow Mutual\n${P}\nPolicy no. ${N}\nInsured person: Noor Aziz\n${quote}`);
    await query("INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,evidence_verified,confirmed) VALUES($1,$2,$3,'Death',480000,'SGD',$4,1,$5,true,true)", [id, pid, member, P, quote]);
    const doc = reading(P, N, [["Death benefit", 480000]], iso(20), iso(8000));
    Object.assign(doc.covers[0], { cover: "Death benefit", quote, sumInsured: { amount: 480000, currency: "SGD" } }); Object.assign(doc.benefits[0], { quote });
    await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document: doc, pages: [] }), PROMPT_VERSION]);
    if (letter) await add(randomUUID(), "insurer_letter", null, `Harrow Mutual\nPolicy Number: ${N}\nDate: 17/12/2026\nDear Noor Aziz,\n${words}`);
    await relink(appDb, standIn([{ section: sectionKeyOf(pid, { section: null, column: null }), cover: coverKeyOf({ product: P, cover: "Death benefit", plan: null }), why: "own" }]), id);
    process.env.DEV_ACCOUNT_ID = user;
    return ((await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json()) as { coverages: (Tile & { category: string })[] }).coverages.find((c) => c.category === "Death")!;
  };
  for (const [k, falls, letter] of [[16, false, false], [17, true, false], [18, false, true], [19, true, true]] as const) await test(`a loan plan from next month starts then (falls ${falls}, letter ${letter})`, async () => {
    const t = await loan(ids[k], falls, letter); assert.equal(t.status, "covered"); assert.ok(t.startsText, JSON.stringify(t));
  });
  await test("control: a part of the cover, or one person's, has not started: the policy may be in force (Critic)", async () => {
    for (const [k, words] of ["Your dental cover has not started yet.", "Leo's cover has not started yet.", "Your plan is in force. Your new rider plan has not started yet."].entries()) assert.equal((await loan(ids[22 + k], true, true, words)).startsText, undefined, words);
  });
  await test("control: any other letter of the policy may be about cover in force", async () => { assert.equal((await loan(ids[20], true, true, "We have changed your address as you asked.")).startsText, undefined); });
  const { coverStartsLater } = await import("@/lib/coverage/cover-starts-later");
  await test("the sentence: whole, about all the cover, one day", () => {
    const at = (s: string) => coverStartsLater(s, "2026-12-01"), MARCH = Date.UTC(2027, 2, 1) / 86_400_000;
    for (const s of ["Your cover starts after 3 months of work, on 1 March 2027.", "Your cover under this plan will start on 01/03/2027.", "Your cover starts on 1st March 2027 after 3 months of service.", "You will be covered from 1 March 2027.", "Your cover starts on 1 March 2027, when your probation ends.", "Your cover starts when your probation ends, on 1 March 2027.", "Cover start date for this employee: 1 March 2027", "Your cover start date: 01/03/2027", "Your cover begins after your probation on 1 March 2027.\nThis plan renews each year.",
      "Your cover starts after 3 months\nof work, on 1 March 2027."]) assert.equal(at(s), MARCH, s);
    for (const s of ["Your dental cover starts on 1 March 2027.", "If you join late, your cover starts on 1 March 2027.", "Your cover starts on 1 March 2027 for illness.", "Your cover starts on 1 March 2027.\nYour cover starts on 1 April 2027.", "Your cover starts on 1 November 2026.", "Your cover starts on 1 March 2027.\nThis renewal follows your existing policy.",
      "Your son's cover starts on 1 March 2027.", "Your cover starts after 3 months of work.", "Your cover does not start on 1 March 2027.", "Start date for the rider: 1 March 2027", "Claim start date: 1 March 2027", "Cover start date for your spouse: 1 March 2027"]) assert.equal(at(s), null, s);
    assert.equal(coverStartsLater("Your cover starts on 1 March 2027.", null), null);
    // A row beside it dates someone's or something's cover that has begun: nothing is moved. The plan's start and the job's are not that (Critic 2).
    const ROW = "Cover start date for this employee: 1 March 2027";
    for (const x of ["Start date for spouse: 1 December 2026", "Spouse start date: 1 December 2026", "Dental start date: 1 December 2026", "Dental plan start date: 1 December 2026", "Start date for dependants: 1 December 2026"]) for (const t of [`${ROW}\n${x}`, `${x}\n${ROW}`]) assert.equal(at(t), null, t);
    for (const x of ["Policy start date: 1 December 2026", "Start date: 1 December 2026", "Start date of the policy: 1 December 2026", "Employment start date: 1 December 2026"]) assert.equal(at(`${x}\n${ROW}`), MARCH, x);
    // Some cover has begun, or the line right above names a part or a person: nothing is moved (Critic).
    const W = "Your cover starts after 3 months of work, on 1 March 2027.";
    for (const t of [`You are covered for accidents from 1 December 2026.\n${W}`, `Accident cover starts at once.\n${W}`, `${W}\nYour cover for accidents starts on 1 December 2026.`, `Dental\n${W}`, `Overseas treatment\n${W}`, `Your spouse\n${W}`, `Rider: Critical Illness\n${W}`, `Example\n${W}`]) assert.equal(at(t), null, t);
    for (const t of [`Group Certificate of Insurance\nPeriod of cover: 1 December 2026 to 30 November 2027\nEmployee: Noor Aziz\n${W}\nHospital stay S$500 a day`, `When your cover starts\n${W}`, `Plan start date: 1 December 2026\n${W}`]) assert.equal(at(t), MARCH, t);
  });
  console.log(`starts later: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
