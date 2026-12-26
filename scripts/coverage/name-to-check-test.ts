/** Coverage and Schedule beside a policy in the name of somebody not in Family (TE2 round 187 #1): the amount stays, and the page
 * says whose name the document prints until someone answers on Documents. Invented names; the route part uses a disposable
 * PostgreSQL, in a household of its own with fresh ids. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npx tsx scripts/coverage/name-to-check-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const REASON = "The name on this document does not match a family profile, so it was linked to the profile it was uploaded to: Dara Quill (linked to Ivo Lang, the profile it was uploaded to). Check this is the right person";
const SAID = "This document is in the name of Dara Quill. Nobody in your family has that name. It counts as Ivo Lang\u2019s because it was uploaded for Ivo Lang. If that isn\u2019t right, the household owner can change it on the Documents page.";

async function main() {
  await test("each page shows the line it is sent", () => {
    assert.match(readFileSync("components/benefit-table-coverage.tsx", "utf8"), /data-testid="table-name-to-check">\{cover\.nameToCheck\}/);
    assert.equal(readFileSync("app/coverage/page.tsx", "utf8").match(/data-testid="name-to-check">\{x\.nameToCheck\}/g)?.length, 2);
    assert.match(readFileSync("app/schedule/page.tsx", "utf8"), /namesToCheck\[r\.policyId\][^\n]*data-testid="schedule-name-to-check"/);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) console.log("name to check: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  else {
    const id = randomUUID(), user = randomUUID(), friend = randomUUID(), own = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user, DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id });
    const { query } = await import("@/lib/db/client");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: tableGET } = await import("@/app/api/benefit-table/route"), { GET: coverageGET } = await import("@/app/api/coverage/route"), { GET: benefitsGET } = await import("@/app/api/benefits/route");
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household name to check')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
    const ivo = await person("Ivo Lang", "self"), noa = await person("Noa Lang", "spouse");
    const doc = async (pid: string, product: string, number: string, named: string, sum: number, reason: string | null) => {
      const line = `Accidental death: S$${sum.toLocaleString("en-US")}`;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,needs_review,review_reason,extracted_json)
        VALUES($1,$2,$3,$4,'Example Life Co',$5,'Personal Accident',$6,$6,'ready','scan_clean',true,'personal_schedule',95,$7,$8,$9)`, [pid, id, ivo, product, number, `${pid}.pdf`, !!reason, reason, JSON.stringify({ personalCoverageConfirmed: true, insurer: "Example Life Co", productName: product, policyNumber: number, paymentRecords: [], insuredPeople: [{ name: named, relationshipHint: null, coverages: [] }] })]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload_hint')", [pid, ivo, id]);
      await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name,matched_family_member_id,confidence) VALUES($1,$2,$3,$4,0.7)", [id, pid, named, ivo]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, ["Policy Schedule", product, `Policy no. ${number}`, `Insured person: ${named}`, line].join("\n")]);
      await query("INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified) VALUES($1,$2,$3,'Personal Accident',$4,'SGD',$5,1,$6,true,true)", [id, pid, ivo, sum, product, line]);
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ pages: [], document: { document: { kind: "personal_proof", product, insurer: "Example Life Co", namedPeople: [named], plan: null, periodFrom: null, periodTo: null },
        covers: [{ person: named, product, cover: "Personal Accident", plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: line }], benefits: [] } }), PROMPT_VERSION]);
    };
    await doc(friend, "Tern Accident Basic", "TG-50121", "Dara Quill", 50000, REASON);
    await doc(own, "Heron Accident Plan", "HA-77310", "Ivo Lang", 80000, null);
    const read = async (who: string) => {
      const get = async (fn: (r: NextRequest) => Promise<Response>, path: string) => await (await fn(new NextRequest(`http://localhost${path}`))).json();
      const table = await get(tableGET, "/api/benefit-table") as { people: { id: string; covers: { nameToCheck?: string; source: { documentId: string } }[] }[] };
      const page = await get(coverageGET, `/api/coverage?familyMemberId=${who}&category=Personal%20Accident`) as { confirmed: { policy_id: string; amount: string | null; nameToCheck?: string }[]; table: { documentId?: string }[] };
      const list = await get(benefitsGET, `/api/benefits?familyMemberId=${who}`) as { namesToCheck: Record<string, string> };
      return { covers: Object.fromEntries((table.people.find((p) => p.id === who)?.covers ?? []).map((c) => [c.source.documentId, c.nameToCheck ?? null])),
        lines: Object.fromEntries(page.confirmed.map((c) => [c.policy_id, [Number(c.amount), c.nameToCheck ?? null]])), names: list.namesToCheck, ids: page.table.some((t) => "documentId" in t) };
    };
    await test("the friend's policy says so on all three; the person's own policy says nothing", async () => {
      const r = await read(ivo);
      assert.deepEqual(r.covers, { [friend]: SAID, [own]: null });
      assert.deepEqual(r.lines, { [friend]: [50000, SAID], [own]: [80000, null] });
      assert.deepEqual(r.names, { [friend]: SAID });
      assert.equal(r.ids, false);
    });
    await test("another person's page does not say it", async () => assert.deepEqual((await read(noa)).names, {}));
    await test("somebody of that name added to Family since: no longer said that nobody has it", async () => {
      const dara = await person("Dara Quill", "friend");
      assert.equal((await read(ivo)).names[friend], SAID.replace(" Nobody in your family has that name.", ""));
      await query("UPDATE family_members SET display_name='Someone Else' WHERE id=$1", [dara]);
    });
    await test("an answer on Documents takes it away", async () => {
      const { POST } = await import("@/app/api/policies/link-person/route");
      const said = await POST(new NextRequest("http://localhost/api/policies/link-person", { method: "POST", body: JSON.stringify({ policyId: friend, detectedName: "Dara Quill", familyMemberId: ivo }) }));
      assert.equal(said.status, 200);
      const r = await read(ivo);
      assert.deepEqual(r.names, {}); assert.equal(r.covers[friend] ?? null, null); assert.equal(r.lines[friend]?.[1] ?? null, null);
    });
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`name to check on Coverage: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
