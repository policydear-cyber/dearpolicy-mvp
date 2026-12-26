/** A family travel plan prints "Children studying overseas are covered only while travelling to and from home." and Home said
 * Covered on the child's card with nothing of it (TE2 round 189 #2). Pure cases, then the real route on a local PostgreSQL.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:covered-only-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { coveredOnly, coveredOnlyNotes } from "@/lib/coverage/covered-only";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const KID = "Children studying overseas are covered only while travelling to and from home";
const PAGE = (more: string) => `Policy Schedule\nOsprey Family Annual\nInsured persons: Grace Lang, Ryan Lang\nOverseas medical bills: up to S$500,000 for each person\nPremium: S$410.00 per year\n${more}`;

async function main() {
  await test("a sentence about children is said to a child, and to nobody else", () => {
    assert.deepEqual(coveredOnly(PAGE(`${KID}.`), "child"), [KID]); assert.deepEqual(coveredOnly(PAGE(`${KID}.`), "daughter"), [KID]);
    for (const r of ["self", "spouse", "parent", null]) assert.deepEqual(coveredOnly(PAGE(`${KID}.`), r), [], String(r));
    assert.deepEqual(coveredOnly(PAGE("Children studying overseas are covered only while\ntravelling to and from home."), "child"), [KID], "over two lines");
  });
  await test("a sentence about everyone, or something of the person's own that ends the cover", () => {
    for (const s of ["You are covered only while you live in Singapore", "Insured persons are only covered when travelling with the policyholder", "Cover applies only while you are outside Singapore", "Cover ends when your student visa ends", "Your cover stops if you leave Australia for more than 90 days", "Cover ends when your employment ends"]) assert.deepEqual(coveredOnly(PAGE(`${s}.`), "self"), [s], s);
  });
  await test("under a general heading it is said", () => { for (const h of ["Important notes", "Who is covered"]) assert.deepEqual(coveredOnly(PAGE(`${h}\nYou are covered only while you live in Singapore.`), "self"), ["You are covered only while you live in Singapore"]); });
  await test("anything else says nothing", () => {
    for (const s of ["Cover ends when your policy ends.", "Cover ends when your cover is cancelled.", "Children are covered.", "Children are covered only while travelling, unless we agree otherwise.", `${KID}.\nThis does not apply to students in Malaysia.`, `${KID}. However, medical bills are covered at all times.`, `Section 4\n${KID}.`, `Study Rider\n${KID}.`,
      "Dental care is covered only when an accident caused it.", "You are covered only while benefits are payable.", "Cover ends when your last premium ends.", "If you study overseas, you are covered only while travelling.",
      "You are covered only if you tell us within 30 days.", "Insured persons are covered only if the claim is reported to us.", "You are covered only while this policy is in force.", "Insured persons are covered only if the premium has been paid.", "Cover ends when you stop paying premiums.", "Hospital Cash\nYou are covered only if you stay overnight.", "Personal accident cover\nWe pay for injuries.\nYou are covered only while you are at work."]) assert.deepEqual(coveredOnly(PAGE(s), "child"), [], s);
  });
  await test("said once, on the policy's first tile, and never where another policy stands beside it", () => {
    const a = { id: "a", only_text: PAGE("Cover ends when your student visa ends.") }, b = { id: "b", only_text: null }, said = "Printed on this policy: Cover ends when your student visa ends";
    assert.deepEqual([...coveredOnlyNotes([{ category: "Hospitalisation", documents: [a] }, { category: "Outpatient", documents: [a] }], "child")], [["Hospitalisation", said]]);
    assert.deepEqual([...coveredOnlyNotes([{ category: "Hospitalisation", documents: [a, b] }, { category: "Outpatient", documents: [a] }], "child")], [["Outpatient", said]]);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("covered only: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    process.env.DEV_AUTH_ENABLED = "1";
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    await test("Home: beside Covered on the child's Travel card, and not on the parent's", async () => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), people: string[] = [];
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household covered only')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      for (const [n, r] of [["Grace Lang", "self"], ["Ryan Lang", "child"]]) people.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, n, r])).rows[0].id);
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
        VALUES($1,$2,$3,'Osprey Family Annual','Osprey Global','OG-FA-1201','Travel',$4,$4,'ready','scan_clean',true,'personal_schedule',95,current_date-60)`, [pid, id, people[0], `${pid}.pdf`]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, PAGE(`${KID}.`)]);
      for (const m of people) {
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
        await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
          VALUES($1,$2,$3,'Travel',500000,'SGD','Osprey Family Annual',1,'Overseas medical bills: up to S$500,000 for each person',true,true)`, [id, pid, m]);
      }
      process.env.DEV_ACCOUNT_ID = user;
      const tiles = await Promise.all(people.map(async (m) => ((await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${m}`))).json()) as { coverages: { category: string; status: string; gapNote?: string | null }[] }).coverages.find((c) => c.category === "Travel")!));
      assert.deepEqual(tiles.map((t) => [t.status, t.gapNote ?? null]), [["covered", null], ["covered", `Printed on this policy: ${KID}`]]);
    });
  }
  console.log(`covered only: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
