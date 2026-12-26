/** TE2 round 177: an insurer's letter says a policy's name was changed from an old name to a family member's, and DearPolicy
 * still asked who the old name was, twice on one Home. The letter is quoted beside the question on Home and Documents; nobody
 * is linked by it. Pure part always; the routes on a disposable local PostgreSQL. Made-up household; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s family:name-change-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { nameChangeIn } from "@/lib/family/name-change";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const FAMILY = [{ id: "m", display_name: "Mira Stone" }, { id: "j", display_name: "Joel Stone" }];
const letter = (s: string) => [{ text: `Example Life\nPolicy Number: EX-10203\nDate: 18/12/2026\nDear Mira Stone,\n${s}\nNothing else in your policy has changed.` }];
const read = (s: string, asked = "Mira Vale") => nameChangeIn(letter(s), asked, FAMILY);

async function pure() {
  await test("NC1 a changed name is read as printed, whatever the order of a title or name", () => {
    for (const s of ["We have changed the name on your policy from Mira Vale to Mira Stone.", "The name on this policy has been changed from Ms Mira Vale to Mrs Mira Stone.",
      "Your name was updated in our records from Mira Vale to Mira Stone.", "We have amended the insured’s name from VALE MIRA to STONE MIRA."]) assert.equal(read(s)?.memberId, "m", s);
    assert.equal(read("We have changed the name on your policy from Mira Vale to Mira Stone.")?.sentence, "We have changed the name on your policy from Mira Vale to Mira Stone.");
  });
  await test("NC2 a change that is another person, not made, or of something else says nothing", () => {
    for (const s of ["We have changed the beneficiary name from Mira Vale to Mira Stone.", "We have changed the name of the policy owner from Mira Vale to Mira Stone.", "We have changed the policyholder name from Mira Vale to Mira Stone.",
      "We have not changed the name on your policy from Mira Vale to Mira Stone.", "You asked us to have the name changed from Mira Vale to Mira Stone.", "We have changed the name on your policy from Mira Vale to Ana Stone.",
      "We have changed the name on your policy from Ana Vale to Mira Stone.", "We have changed the name of your plan from Mira Vale to Mira Stone.", "We have changed your address from Vale Road to Stone Road."]) assert.equal(read(s), null, s);
    assert.equal(read("We have changed the name on your policy from Mira Vale to Mira Stone.", "Omar Vale"), null);
  });
  await test("NC2b a name that is somebody else's on the policy, or shares nothing, says nothing (Critic)", () => {
    for (const w of ["We have changed the name of the main driver", "We have updated the name of the insured helper", "We have changed the payee name", "We have updated the emergency contact name", "We have updated the name of your financial adviser", "We have changed the name on the bank account",
      "We have changed the name of the joint insured", "We have changed the name of the second life insured", "We have changed the name of your dependant", "The name of the insured employee was changed", "We have changed the name of the patient", "We have changed the name of the person who pays"]) assert.equal(read(`${w} from Mira Vale to Mira Stone.`), null, w);
    for (const w of ["As you asked, we have changed the name on your policy", "Following your marriage, we have changed your name", "We have corrected the spelling of your name", "The insured person\u2019s name has been changed", "We have changed your name on policy EX-10203", "We have changed the name of the insured person", "We have corrected the name of the life assured"]) assert.equal(read(`${w} from Mira Vale to Mira Stone.`)?.memberId, "m", w);
    assert.equal(read("We have changed the name on your policy from Ana Vale to Mira Stone.", "Ana Vale"), null);
    for (const w of ["Mira Vale is now known as Mira Stone.", "Please note that Mira Vale has changed her name to Mira Stone."]) assert.equal(read(w)?.memberId, "m", w);
    for (const w of ["The payee Mira Vale is now known as Mira Stone.", "Mira Vale is not now known as Mira Stone.", "Vale Assurance is now known as Stone Assurance.", "Omar Vale is now known as Mira Stone."]) assert.equal(read(w), null, w);
    for (const day of [" with effect from 01/12/2026", ", effective 1 December 2026", " from 01/12/2026", " on 1 Dec 2026"]) assert.equal(read(`We have changed the name on your policy from Mira Vale to Mira Stone${day}.`)?.memberId, "m", day);
  });
  await test("NC3 pages: Home asks about the document once, with every answer; Documents offers the person, never links", () => {
    const home = readFileSync("app/page.tsx", "utf8"), attention = readFileSync("components/home-attention.tsx", "utf8"), docs = readFileSync("app/policies/page.tsx", "utf8");
    assert.match(home, /askedAbove=\{data&&role!=="member"\?unclaimedHere\.filter\(d=>d\.names\?\.length===1\)/);
    assert.match(home, /href=\{`\/policies#doc-\$\{doc\.id\}`\}>Not in my family<\/Link>/);
    assert.match(attention, /\.filter\(\(p\) => !askedAbove\.includes\(p\.id\) && /);
    assert.match(docs, /onClick=\{\(\) => void linkPerson\(policy\.id, person\.name, c\.memberId\)\}/);
  });
}

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) { console.log("name change: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)"); return; }
  const ACCOUNT = randomUUID(), USER = randomUUID();
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
  const { query } = await import("@/lib/db/client");
  const { GET: list } = await import("@/app/api/policies/route");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Name change household')", [ACCOUNT]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
    const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
    const mira = await person("Mira Stone", "self"); await person("Joel Stone", "spouse");
    const doc = async (role: string, number: string, insurer: string, text: string, names: string[], linked: string | null) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
        VALUES($1,$2,$3,$4,'Example Term',$5,'x.pdf',$6,'ready','ready','scan_clean',$7,$8)`, [id, ACCOUNT, mira, insurer, number, `test/${id}`, role !== "insurer_letter", role]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [ACCOUNT, id, text]);
      for (const n of names) await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name) VALUES($1,$2,$3)", [ACCOUNT, id, n]);
      if (linked) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [id, linked, ACCOUNT]);
      return id;
    };
    const old = await doc("personal_schedule", "EX-10203", "Example Life", "Policy Schedule\nInsured person: Mira Vale", ["Mira Vale"], null);
    const other = await doc("personal_schedule", "EX-99999", "Example Life", "Policy Schedule\nInsured person: Mira Vale", ["Mira Vale"], null);
    await doc("insurer_letter", "EX 10203", "Example Life", letter("We have changed the name on your policy from Mira Vale to Mira Stone.")[0].text, [], mira);
    const LINE = "The insurer’s letter of 18 Dec 2026 says: “We have changed the name on your policy from Mira Vale to Mira Stone.”";
    await test("NC4 Documents sends the letter's words for that policy number only, and links no one", async () => {
      const body = await (await list(new NextRequest("http://localhost/api/policies"))).json() as { policies: { id: string; name_changes?: { memberId: string; line: string }[]; linked_people: unknown[] }[] };
      const row = body.policies.find((p) => p.id === old)!;
      assert.deepEqual(row.name_changes, [{ name: "Mira Vale", memberId: mira, memberName: "Mira Stone", line: LINE }]);
      assert.equal(row.linked_people.length, 0);
      assert.equal(body.policies.find((p) => p.id === other)!.name_changes, undefined);
    });
    await test("NC5 Home's question carries the printed name and the letter's words", async () => {
      const res = await dashboard(new NextRequest(`http://localhost/api/dashboard?poll=1&familyMemberId=${mira}`)); assert.equal(res.status, 200);
      const { unclaimed } = await res.json() as { unclaimed: { id: string; names: string[]; nameNotes?: string[] }[] };
      const row = unclaimed.find((d) => d.id === old)!;
      assert.deepEqual(row.names, ["Mira Vale"]); assert.deepEqual(row.nameNotes, [LINE]);
      assert.equal(unclaimed.find((d) => d.id === other)!.nameNotes, undefined);
    });
  } finally {
    for (const t of ["policy_detected_people", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [ACCOUNT]).catch(() => undefined);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]).catch(() => undefined);
  }
}
void (async () => { await pure(); await db(); for (const f of failures) console.error("FAIL " + f); console.log(`name change: ${passed} passed, ${failures.length} failed`); process.exit(failures.length ? 1 : 0); })();
