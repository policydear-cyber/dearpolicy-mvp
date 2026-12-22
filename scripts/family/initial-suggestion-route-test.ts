/** The Documents list says which family members a document's pages print in full, with the word before them (a title), only
 * while a printed name on it is unmatched (app/api/policies/route.ts named_on_pages; TE2 round 71 #4: "Mr S. Nkosi" beside
 * "Policyholder: Mr Sipho Nkosi"). Through the real list route against a real, disposable PostgreSQL. Made-up household;
 * no model call. Refuses to run unless DEARPOLICY_DISPOSABLE_DB=1 and DATABASE_URL points at localhost; deletes only what it
 * creates.  DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run family:initial-suggestion-route-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("initial suggestion route: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
const ACCOUNT = randomUUID(), USER = randomUUID();
Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  const { query } = await import("@/lib/db/client");
  const { GET: list } = await import("@/app/api/policies/route");
  const { initialSuggestion } = await import("@/lib/family/name-words");
  await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [ACCOUNT, "Test household ZAR"]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const P: Record<string, string> = {};
  for (const [name, rel] of [["Sipho Nkosi", "self"], ["Thandi Nkosi", "spouse"], ["Sibusiso Nkosi", "child"]])
    P[name] = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  async function doc(text: string, named: [string, string | null][]) {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
      VALUES($1,$2,$3,'Funeral Plan','plan.pdf',$4,'ready','ready','scan_clean',true,'certificate')`, [id, ACCOUNT, P["Thandi Nkosi"], `test/${id}`]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [ACCOUNT, id, text]);
    for (const [n, m] of named) await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name,matched_family_member_id) VALUES($1,$2,$3,$4)", [ACCOUNT, id, n, m]);
    return id;
  }
  try {
    const funeral = await doc("FUNERAL PLAN\nPolicyholder:  Mr   Sipho Nkosi\nMain member: Mr S. Nkosi\nSpouse: Mrs Thandi Nkosi", [["Mr S. Nkosi", null], ["Mrs Thandi Nkosi", P["Thandi Nkosi"]]]);
    const father = await doc("FUNERAL PLAN\nMain member: Mr S. Nkosi\nSpouse: Mrs Thandi Nkosi\nChild: Sibusisos Nkosi", [["Mr S. Nkosi", null], ["Mrs Thandi Nkosi", P["Thandi Nkosi"]]]);
    const allMatched = await doc("Policyholder: Mr Sipho Nkosi", [["Mr Sipho Nkosi", P["Sipho Nkosi"]]]);
    const res = await list(new NextRequest("http://localhost/api/policies"));
    assert.equal(res.status, 200);
    type Row = { id: string; detected_people: { name: string; matchedFamilyMemberId: string | null }[]; named_on_pages: { id: string; before: string }[] };
    const rows = new Map(((await res.json()) as { policies: Row[] }).policies.map((p) => [p.id, p]));
    const family = Object.entries(P).map(([display_name, id]) => ({ id, display_name }));
    const named = (r: Row) => [...r.detected_people.map((p) => ({ name: p.name, memberId: p.matchedFamilyMemberId })),
      ...r.named_on_pages.map((n) => ({ name: `${n.before.trim().split(" ").pop()} ${family.find((f) => f.id === n.id)!.display_name}`, memberId: n.id }))];
    await test("RT1 the pages' full name, with its title, is sent while a name is unmatched, and the initial is offered as that person", async () => {
      const r = rows.get(funeral)!;
      assert.deepEqual(r.named_on_pages.map((n) => n.id).sort(), [P["Sipho Nkosi"], P["Thandi Nkosi"]].sort());
      assert.match(r.named_on_pages.find((n) => n.id === P["Sipho Nkosi"])!.before, /mr $/);
      assert.equal(initialSuggestion("Mr S. Nkosi", family, named(r))?.id, P["Sipho Nkosi"]);
      assert.equal(initialSuggestion("Mrs S. Nkosi", family, named(r)), null, "never Mrs for the pages' Mr Sipho");
    });
    await test("RT2 a full name only inside a longer word is not printed; nobody fits, nothing is offered", async () => {
      const r = rows.get(father)!;
      assert.deepEqual(r.named_on_pages.map((n) => n.id), [P["Thandi Nkosi"]]);
      assert.equal(initialSuggestion("Mr S. Nkosi", family, named(r)), null);
    });
    await test("RT3 nothing is looked up when every printed name is matched", async () => {
      assert.deepEqual(rows.get(allMatched)!.named_on_pages, []);
    });
  } finally {
    await query("DELETE FROM policy_detected_people WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM policy_pages WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM policies WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM family_members WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`initial suggestion route: ${passed} passed, fetches 0`);
  process.exit(0);
}
void main();
