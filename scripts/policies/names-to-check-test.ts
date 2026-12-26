/** What a new household is told of a paper that may not be theirs (TE2 round 187): a policy that prints somebody not in Family,
 * kept with the person it was uploaded for, until someone says who that is; and an everyday bill. Invented names. The database
 * part runs only against a disposable local PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:names-to-check-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { stillUnsure, unsureNames, withoutAnsweredName } from "@/lib/policies/unsure-name";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const reason = (...names: string[]) => `The name on this document does not match a family profile, so it was linked to the profile it was uploaded to: ${names.map((n) => `${n} (linked to Ivo Lang, the profile it was uploaded to)`).join("; ")}. Check this is the right person`;

async function main() {
  await test("the names the reading could not place, with the person each is kept with", () => {
    const detected = [{ name: "Dara Quill", matchedFamilyMemberId: "ivo" }, { name: "Ivo Lang", matchedFamilyMemberId: "ivo" }];
    assert.deepEqual(unsureNames(`1 coverage item could not be source-verified; ${reason("Dara Quill")}`, detected), [{ name: "Dara Quill", memberId: "ivo" }]);
    assert.deepEqual(unsureNames(reason("Dara Quill", "Mei Q. Tan"), detected).map((x) => x.name), ["Dara Quill", "Mei Q. Tan"]);
    for (const r of [null, "", "1 named insured person is not linked", "The people this document was read as covering are not named in it, so it was kept with the profile it was uploaded to. Check this is the right person"]) assert.deepEqual(unsureNames(r, detected), []);
  });
  await test("an answer takes only that name out", () => {
    assert.equal(withoutAnsweredName(reason("Dara Quill"), "dara  quill"), null);
    assert.equal(withoutAnsweredName(`2 coverage items could not be source-verified; ${reason("Dara Quill")}; Page 3 could not be checked against the page image`, "Dara Quill"), "2 coverage items could not be source-verified; Page 3 could not be checked against the page image");
    assert.equal(withoutAnsweredName(reason("Dara Quill", "Mei Tan"), "Dara Quill"), reason("Mei Tan")); assert.equal(withoutAnsweredName(reason("Dara Quill"), "Ivo Lang"), reason("Dara Quill")); assert.equal(withoutAnsweredName(null, "x"), null);
  });
  await test("only while it is still open, and true (Critic)", () => {
    const ivo = { id: "ivo", display_name: "Ivo Lang" }, dara = { id: "dara", display_name: "Dara Quill" }, noa = { id: "noa", display_name: "Noa Lang" };
    const p = (matched: string | null, linked: string[]) => ({ review_reason: reason("Dara Quill"), detected_people: [{ name: "Dara Quill", matchedFamilyMemberId: matched }], linked_people: linked.map((id) => ({ id })) });
    assert.deepEqual(stillUnsure(p("ivo", ["ivo"]), [ivo, noa]), [{ name: "Dara Quill", memberId: "ivo", kept: "Ivo Lang", inFamily: false }]);
    assert.equal(stillUnsure(p("ivo", ["ivo"]), [ivo, dara])[0].inFamily, true, "added to Family since");
    assert.deepEqual(stillUnsure(p("dara", ["dara"]), [ivo, dara]), [], "matched to that very person"); assert.deepEqual(stillUnsure(p("ivo", ["noa"]), [ivo, noa]), [], "taken off that person"); assert.deepEqual(stillUnsure(p(null, []), [ivo]), []);
  });
  await test("Home says it under the cards, and Documents takes a yes", () => {
    const home = readFileSync("components/home-attention.tsx", "utf8"), page = readFileSync("app/policies/page.tsx", "utf8");
    assert.match(home, /filter\(\(u\) => here \|\| u\.memberId === memberId\)/); assert.match(home, /Nobody in your family has that name\. "\}It counts as \$\{u\.kept\}’s because it was uploaded for \$\{u\.kept\}\./);
    // An everyday bill has no benefits to read (TE2 on #1558).
    assert.match(page, /return !p\.not_insurance && documentReadLabel\(p\)/); assert.match(page, /if \(policy\.not_insurance\) return null;\s*const state = benefitReading\[policy\.id\];/);
    assert.match(page, /note\.key === "uploaded-for" && canManage && stillUnsure\(policy, family\)/); assert.match(page, /`Yes, \$\{u\.name\} is \$\{u\.kept\}`/);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query } = await import("@/lib/db/client");
    const id = randomUUID(), user = randomUUID(); Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household names to check')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    try {
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const ivo = await person("Ivo Lang", "self"), noa = await person("Noa Lang", "spouse");
      const { POST } = await import("@/app/api/policies/link-person/route"), { GET: list } = await import("@/app/api/policies/route"), { GET: dashboard } = await import("@/app/api/dashboard/route");
      const doc = async (o: { role?: string; insurer?: string | null; number?: string | null; text: string; named?: boolean }) => {
        const pid = randomUUID(), extraction = { personalCoverageConfirmed: true, insurer: "Tern General", productName: "Tern Accident Basic", policyNumber: "TG-1", paymentRecords: [], insuredPeople: [{ name: "Dara Quill", relationshipHint: null, coverages: [] }] };
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,needs_review,review_reason,extracted_json,file_hash)
          VALUES($1,$2,$3,'Tern Accident Basic',$4,$5,$6,$6,'ready','scan_clean',$7,$8,$7,$9,$10,$11)`, [pid, id, ivo, o.insurer ?? null, o.number ?? null, `${pid}.pdf`, !!o.named, o.role ?? "other", o.named ? reason("Dara Quill") : null, JSON.stringify(extraction), "sha256:" + pid]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, o.text]);
        if (o.named) { await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'upload_hint',0.7)", [pid, ivo, id]); await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name,matched_family_member_id,confidence) VALUES($1,$2,'Dara Quill',$3,0.7)", [id, pid, ivo]); }
        return pid;
      };
      const friend = () => doc({ role: "personal_schedule", insurer: "Tern General", number: "TG-1", named: true, text: "Policy Schedule\nInsured person: Dara Quill" });
      const post = async (body: object) => (await POST(new NextRequest("http://localhost/api/policies/link-person", { method: "POST", body: JSON.stringify(body) }))).status;
      const state = async (pid: string) => (await query<{ needs_review: boolean; review_reason: string | null }>("SELECT needs_review,review_reason FROM policies WHERE id=$1", [pid])).rows[0];
      await test("yes, or another person, is an answer: the check does not come back", async () => {
        for (const to of [ivo, noa]) { const pid = await friend(); assert.equal(await post({ policyId: pid, detectedName: "Dara Quill", familyMemberId: to }), 200); assert.deepEqual(await state(pid), { needs_review: false, review_reason: null }); }
        const other = await friend(); await post({ policyId: other, detectedName: "Somebody Else", notFamily: false }); assert.equal((await state(other)).needs_review, true, "another answer leaves it");
      });
      await test("an electricity bill is said not to look like insurance; a paper with any word of it is not", async () => {
        const bill = "Brightwater Energy\nElectricity bill\nAccount number: 55120\nAmount due: S$84.20\nPlease pay by 12/01/2027";
        const plain = await doc({ text: bill }), silent = [await doc({ text: `${bill}\nYour home insurance add-on: S$3.00` }), await doc({ text: "Dear customer,\nThank you for your payment." }), await doc({ text: bill, insurer: "Tern General" }), await doc({ text: bill, number: "TG-22" }), await doc({ text: "Mobile phone protection\nMobile account 9123\nScreen repair: S$200 each year" }), await doc({ text: "Your water supply was cut after the burst pipe. We will pay S$500." }), await doc({ text: "Seguro de vida\nCapital asegurado: 50.000 €" })];
        const onDocuments = (await (await list(new NextRequest("http://localhost/api/policies"))).json() as { policies: { id: string; not_insurance: boolean }[] }).policies.filter((p) => p.not_insurance).map((p) => p.id);
        const onHome = (await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${ivo}`))).json() as { unclaimed: { id: string; notInsurance?: boolean; not_insurance?: boolean }[] }).unclaimed;
        assert.deepEqual(onDocuments, [plain]); assert.deepEqual(onHome.filter((d) => d.notInsurance).map((d) => d.id), [plain]); assert.ok(silent.every((s) => onHome.some((d) => d.id === s))); assert.ok(onHome.every((d) => !("not_insurance" in d)));
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`names to check: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
