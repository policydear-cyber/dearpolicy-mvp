/** Somebody added to Family is linked to the papers already read that print their name (TE2 round 190 #2: Home went on
 * asking who a person was after they had been added). Through the real Family, Dashboard and Documents routes against a
 * real, disposable PostgreSQL. Made-up people. No network.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run family:added-person-papers-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("added person papers: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) { try { await fn(); passed++; console.log("  ok  " + name); } catch (e) { failures.push(name); console.error("  FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }

async function main() {
  const { query } = await import("@/lib/db/client");
  const { POST: add } = await import("@/app/api/family/route"), { PATCH: edit } = await import("@/app/api/family/[id]/route");
  const { GET: documents } = await import("@/app/api/policies/route"), { GET: dashboard } = await import("@/app/api/dashboard/route"), { POST: link } = await import("@/app/api/policies/link-person/route");
  const accounts: string[] = [];
  const household = async () => {
    const id = randomUUID(), user = randomUUID(); accounts.push(id);
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household added person')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const lena = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Lena Osei','self') RETURNING id", [id])).rows[0].id;
    /** A schedule naming Lena and `others`, each with a death sum, stored as intake stores it. */
    const paper = async (...others: string[]) => {
      const pid = randomUUID(), people = ["Lena Osei", ...others];
      const line = (n: string, i: number) => `${n}\tDeath\tS$${(i + 1) * 100},000`;
      const extraction = { personalCoverageConfirmed: true, insurer: "Tern Life", productName: "Tern Term", policyNumber: "TL-9",
        paymentRecords: people.map((n, i) => ({ insuredPersonName: n, amount: 10 + i, currency: "SGD", frequency: "monthly", sourcePage: 1 })),
        insuredPeople: people.map((name, i) => ({ name, relationshipHint: null, coverages: [{ category: "Death", productName: "Tern Term", amount: (i + 1) * 100000, currency: "SGD", sourcePage: 1, evidenceText: line(name, i), evidenceVerified: true, notes: null }] })) };
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role,needs_review,review_reason,extracted_json,file_hash)
        VALUES($1,$2,$3,'Tern Term','Tern Life','TL-9',$4,$4,'ready','ready','scan_clean',true,'personal_schedule',true,$5,$6,$7)`,
        [pid, id, lena, `${pid}.pdf`, `${others.length} named insured ${others.length === 1 ? "person is" : "people are"} not linked to a family profile`, JSON.stringify(extraction), "sha256:" + pid]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, "Policy schedule\n" + people.map(line).join("\n")]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'ai_name_match',0.95)", [pid, lena, id]);
      for (const n of people) await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name,matched_family_member_id,confidence) VALUES($1,$2,$3,$4,0.6)", [id, pid, n, n === "Lena Osei" ? lena : null]);
      return pid;
    };
    const send = (path: string, body: object, method = "POST") => new NextRequest(`http://localhost${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const added = async (displayName: string, preferredName?: string) => { const r = await add(send("/api/family", { displayName, relationship: "spouse", preferredName })); assert.equal(r.status, 201); return ((await r.json()) as { member: { id: string } }).member.id; };
    const renamed = async (member: string, displayName: string) => assert.equal((await edit(send(`/api/family/${member}`, { displayName, relationship: "spouse" }, "PATCH"), { params: Promise.resolve({ id: member }) })).status, 200);
    const who = async (pid: string) => Object.fromEntries((await query<{ n: string; m: string | null }>("SELECT detected_name AS n, matched_family_member_id::text AS m FROM policy_detected_people WHERE policy_id=$1", [pid])).rows.map((r) => [r.n, r.m]));
    const sums = async (pid: string, member: string) => (await query<{ a: string }>("SELECT amount::text AS a FROM policy_coverages WHERE policy_id=$1 AND family_member_id=$2 ORDER BY amount", [pid, member])).rows.map((r) => Number(r.a));
    const shown = async (pid: string) => ((await (await documents(new NextRequest("http://localhost/api/policies"))).json()) as { policies: { id: string; needs_review: boolean; review_reason: string | null; detected_people: { name: string; matchedFamilyMemberId: string | null }[] }[] }).policies.find((p) => p.id === pid)!;
    return { id, lena, paper, added, renamed, who, sums, shown, answer: async (body: object) => assert.equal((await link(send("/api/policies/link-person", body))).status, 200) };
  };
  try {
    await test("the person added is linked, with their own cover and premium, and nobody is asked about", async () => {
      const h = await household(), pid = await h.paper("Tobi Nwosu");
      const tobi = await h.added("Tobi Nwosu");
      assert.deepEqual(await h.who(pid), { "Lena Osei": h.lena, "Tobi Nwosu": tobi });
      assert.deepEqual(await h.sums(pid, tobi), [200000]);
      assert.deepEqual((await query<{ a: string }>("SELECT amount::text AS a FROM premium_records WHERE source_document_id=$1 AND family_member_id=$2", [pid, tobi])).rows.map((r) => Number(r.a)), [11]);
      const doc = await h.shown(pid); assert.equal(doc.needs_review, false); assert.equal(doc.review_reason, null); assert.ok(doc.detected_people.every((d) => d.matchedFamilyMemberId));
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${tobi}`))).json();
      assert.match(JSON.stringify(home), /200000|200,000/, "their Home shows their own sum"); assert.doesNotMatch(JSON.stringify(home), /"amount":"?100000/, "and not Lena's");
    });
    await test("in any order, and one name printed two ways is one person", async () => {
      const h = await household(), pid = await h.paper("NWOSU TOBI", "Tobi Nwosu", "Ada Birk");
      const tobi = await h.added("Tobi Nwosu"), who = await h.who(pid);
      assert.equal(who["NWOSU TOBI"], tobi); assert.equal(who["Tobi Nwosu"], tobi); assert.equal(who["Ada Birk"], null);
      // A reading that lists one person twice is read once, as at upload.
      assert.deepEqual(await h.sums(pid, tobi), [200000]); assert.match((await h.shown(pid)).review_reason ?? "", /^1 named insured person is not linked/);
    });
    await test("a longer name, a name said not to be family, and a name already somebody's are left alone", async () => {
      const h = await household(), longer = await h.paper("Tobi Adewale Nwosu"), notOurs = await h.paper("Tobi Nwosu"), theirs = await h.paper("Tobi Nwosu");
      await h.answer({ policyId: notOurs, detectedName: "Tobi Nwosu", notFamily: true }); await h.answer({ policyId: theirs, detectedName: "Tobi Nwosu", familyMemberId: h.lena });
      const tobi = await h.added("Tobi Nwosu");
      assert.equal((await h.who(longer))["Tobi Adewale Nwosu"], null); assert.equal((await h.who(notOurs))["Tobi Nwosu"], null); assert.equal((await h.who(theirs))["Tobi Nwosu"], h.lena);
      assert.equal((await query("SELECT 1 FROM policy_members WHERE family_member_id=$1", [tobi])).rows.length, 0);
    });
    await test("two people of one name are never guessed between", async () => {
      const h = await household(); await h.added("Tobi Nwosu"); const pid = await h.paper("Tobi Nwosu"); await h.added("Tobi Nwosu");
      assert.equal((await h.who(pid))["Tobi Nwosu"], null);
    });
    await test("a name put right links them too; a paper they were taken off stays off", async () => {
      const h = await household(), tobi = await h.added("Toby Nwoso"), off = await h.paper("Tobi Nwosu"), pid = await h.paper("Tobi Nwosu");
      await query("INSERT INTO policy_member_exclusions(policy_id,family_member_id,account_id) VALUES($1,$2,$3)", [off, tobi, h.id]);
      assert.equal((await h.who(pid))["Tobi Nwosu"], null); await h.renamed(tobi, "Tobi Nwosu");
      assert.equal((await h.who(pid))["Tobi Nwosu"], tobi); assert.equal((await h.who(off))["Tobi Nwosu"], null);
    });
    await test("a rename never puts two people's cover on one person", async () => {
      const h = await household(), john = await h.added("John Tan"), pid = await h.paper("Jane Tan", "John Tan");
      await h.answer({ policyId: pid, detectedName: "John Tan", familyMemberId: john }); assert.deepEqual(await h.sums(pid, john), [300000]);
      await h.renamed(john, "Jane Tan");
      assert.equal((await h.who(pid))["Jane Tan"], null, "still asked"); assert.deepEqual(await h.sums(pid, john), [300000], "Jane's sum is not added to John's");
    });
    await test("another household's paper with the same name is not touched", async () => {
      const other = await household(), pid = await other.paper("Tobi Nwosu"), h = await household(); await h.added("Tobi Nwosu");
      assert.equal((await other.who(pid))["Tobi Nwosu"], null);
    });
  } finally { for (const id of accounts) await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined); }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`added person papers: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
