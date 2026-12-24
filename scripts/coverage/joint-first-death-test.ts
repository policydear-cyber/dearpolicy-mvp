/** TE2 round 118 #1: a joint-life term policy that pays once, on the first death of two spouses, showed "Death · Covered" on
 * both spouses' Home with no sign that it pays once, so a household adding up what each has counts it twice. The Death tile
 * now says it pays once, only when the document itself prints a first-death basis and is linked to two or more people.
 * Real GET /api/dashboard on a disposable PostgreSQL, made-up households; no model call, no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s coverage:joint-first-death-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { firstDeathDocuments, jointTileNote } from "@/lib/coverage/joint-cover";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function pure() {
  await test("J1 one document on the tile: the plain line; several: only a named one; none joint: nothing", () => {
    const joint = firstDeathDocuments([{ id: "a", joint_first_death: true, people: 2 }, { id: "b", joint_first_death: true, people: 1 }, { id: "c", joint_first_death: false, people: 2 }]);
    assert.deepEqual([...joint], ["a"], "linked to two people and printing a first-death basis");
    assert.equal(jointTileNote(new Set(["a"]), joint, () => null), "Joint: pays once, on the first death");
    assert.equal(jointTileNote(new Set(["a", "c"]), joint, (id) => (id === "a" ? "SecureJoint 25" : "Heritage Life")), "SecureJoint 25 is joint: pays once, on the first death");
    assert.equal(jointTileNote(new Set(["a", "c"]), joint, () => null), null, "no name: no line that can't say which");
    assert.equal(jointTileNote(new Set(["b", "c"]), joint, () => "X"), null);
    assert.equal(jointTileNote(undefined, joint, () => "X"), null);
  });
}

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("joint first death: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)"); return;
  }
  const ACCOUNT = randomUUID(), USER = randomUUID();
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
  delete process.env.DEARPOLICY_BENEFIT_TABLE;
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
  const localFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) throw new Error("no network");
    return localFetch(input, init);
  }) as typeof fetch;
  const { query } = await import("@/lib/db/client");
  const { GET: home } = await import("@/app/api/dashboard/route");
  await query("INSERT INTO accounts(id,name) VALUES($1,'Joint test household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  const doc = async (product: string, members: string[], text: string) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
      VALUES($1,$2,$3,'Harbourline Assurance',$4,$5,$6,'ready','ready','scan_clean',true,'personal_schedule')`, [id, ACCOUNT, members[0], product, `${product}.pdf`, `test/${id}`]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [ACCOUNT, id, text]);
    for (const m of members) {
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [id, m, ACCOUNT]);
      await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
        VALUES($1,$2,$3,'Death',300000,'SGD',$4,1,$5,true,true)`, [ACCOUNT, id, m, product, `Sum assured S$300,000`]);
    }
    return id;
  };
  const deathTile = async (member: string) => {
    const res = await home(new NextRequest(`http://localhost/api/dashboard?poll=1&familyMemberId=${member}`));
    const body = await res.json() as { coverages: { category: string; status: string; jointNote?: string | null }[] }; assert.equal(res.status, 200, JSON.stringify(body));
    return body.coverages.find((c) => c.category === "Death")!;
  };
  const sched = (lives: string, basis: string) => `POLICY SCHEDULE\nLives assured\t${lives}\nBasis\t${basis}\nSum assured S$300,000`;
  try {
    const ben = await person("Benjamin Goh Wei Lun", "self"), grace = await person("Grace Goh Hui Min", "spouse");
    await doc("SecureJoint 25", [ben, grace], sched("Benjamin Goh Wei Lun and Grace Goh Hui Min", "Joint life, first death. Payable once."));
    await test("D1 a joint first-death policy linked to both spouses: each Death tile says it pays once", async () => {
      for (const m of [ben, grace]) { const t = await deathTile(m); assert.equal(t.status, "covered", JSON.stringify(t)); assert.equal(t.jointNote, "Joint: pays once, on the first death", JSON.stringify(t)); }
    });
    const ali = await person("Ali Rahman", "self"), siti = await person("Siti Rahman", "spouse");
    await doc("TwinLife Term", [ali, siti], sched("Ali Rahman and Siti Rahman", "Joint life. Each life assured is covered for the full sum assured."));
    await test("D2 CONTROL: a policy linked to two people that prints no first-death basis says nothing", async () => {
      for (const m of [ali, siti]) assert.equal((await deathTile(m)).jointNote ?? null, null);
    });
    const tom = await person("Tom Lee", "self");
    await doc("SoloGuard", [tom], sched("Tom Lee", "Payable on the first death of the life assured or on diagnosis of terminal illness."));
    await test("D3 CONTROL: first-death words on a policy linked to one person say nothing", async () => assert.equal((await deathTile(tom)).jointNote ?? null, null));
    const ken = await person("Ken Ong", "self"), may = await person("May Ong", "spouse");
    await doc("LegacyTwo", [ken, may], sched("Ken Ong and May Ong", "Joint life, second death (last survivor). Payable once, not on the first death."));
    await test("D4 CONTROL: a second-death (last survivor) policy is never called first death", async () => assert.equal((await deathTile(ken)).jointNote ?? null, null));
    const joe = await person("Joe Tan", "self"), eva = await person("Eva Tan", "spouse");
    await doc("FamilyCare Plus", [joe, eva], `POLICY SCHEDULE\nLives assured\tJoe Tan and Eva Tan\nDeath benefit\tS$300,000 each\nChild Support Benefit\nOn the first death of either parent, the Child Support Benefit of S$2,000 a month is payable.\nPremium waiver: premiums are waived on the first death of the parents.\nClaims: notify us on the first death of an insured person.\nA funeral benefit of S$5,000 is payable on the first death of either spouse.\nA bonus is payable on the first death.\nJoint funeral benefit: S$5,000 on the first death.\nJoint cash benefit: S$10,000 on the first death.\nWaiver of premium rider sum assured: paid on the first death.`);
    await test("D6 CONTROL (Critic): first-death words about a child support benefit, a waiver or a claim say nothing", async () => {
      for (const m of [joe, eva]) assert.equal((await deathTile(m)).jointNote ?? null, null);
    });
    const raj = await person("Raj Nair", "self"), uma = await person("Uma Nair", "spouse");
    await doc("DuoTerm 20", [raj, uma], `POLICY SCHEDULE\nLives insured\tRaj Nair and Uma Nair\nThe sum assured of S$300,000 is payable on the first death of either life insured, after which the policy ends.`);
    await test("D7 a death-benefit sentence with the first-death basis: the note", async () => assert.equal((await deathTile(raj)).jointNote, "Joint: pays once, on the first death"));
    await doc("Heritage Whole Life", [ben], sched("Benjamin Goh Wei Lun", "Single life"));
    await test("D5 a second Death policy on the tile: the line names the joint one", async () => {
      assert.equal((await deathTile(ben)).jointNote, "SecureJoint 25 is joint: pays once, on the first death");
      assert.equal((await deathTile(grace)).jointNote, "Joint: pays once, on the first death");
    });
  } finally {
    for (const t of ["policy_coverages", "policy_members", "policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
}

async function main() {
  await pure(); await db();
  if (failures.length) { console.error(failures.join("\n")); console.error(`joint first death: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`joint first death: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
