/** "Page 2 of 4" uploaded on its own is filed with the person whose schedule it completes, when its policy number and page
 * count say so. Home asked whose it was. Made-up papers and names. The database part needs a disposable PostgreSQL and
 * skips without one.
 *   npm run -s policies:loose-page-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loosePageOwner, type FiledPaper } from "@/lib/documents/loose-page";

let failed = 0;
const T = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : String(e)); } };
const paper = (o: Partial<FiledPaper>): FiledPaper => ({ id: randomUUID(), policyNumber: "HL-LT-2203", productName: null, insurer: null, pages: [], memberIds: [], ...o });
const first = (o: Partial<FiledPaper> = {}) => paper({ productName: "Heron Level Term", insurer: "Heron Life", pages: ["Policy Schedule\nLife assured: Oriel Tamsin\nPage 1 of 4"], memberIds: ["oriel"], ...o });
const LOOSE = "Policy Number: HL-LT-2203\nOther benefits\nCritical illness: S$100,000\nPage 2 of 4";
const loose = (o: Partial<FiledPaper> = {}) => paper({ pages: [LOOSE], ...o });

async function main() {
  await T("L1 the page goes to the one person whose schedule prints its number and page count", () => {
    assert.equal(loosePageOwner(loose(), [first()]), "oriel");
    assert.equal(loosePageOwner(loose({ policyNumber: "HL LT 2203" }), [first()]), "oriel");
    assert.equal(loosePageOwner(loose({ pages: ["Page 3 of 4", "Page 4 of 4"] }), [first()]), "oriel");
    assert.equal(loosePageOwner(loose(), [first(), first()]), "oriel", "the same schedule on file twice");
  });
  await T("L2 a number shared by two people says nothing about whose page it is", () => {
    assert.equal(loosePageOwner(loose(), [first(), first({ memberIds: ["corvin"] })]), null);
    assert.equal(loosePageOwner(loose(), [first({ memberIds: ["oriel", "corvin"] })]), null);
    assert.equal(loosePageOwner(loose(), [first(), first({ memberIds: [] })]), null, "one schedule of that number is nobody's yet");
  });
  await T("L3 another number, another count, a page already there, or another product is not that policy's page", () => {
    assert.equal(loosePageOwner(loose({ policyNumber: "HL-LT-2204" }), [first()]), null);
    assert.equal(loosePageOwner(loose({ policyNumber: null }), [first()]), null);
    assert.equal(loosePageOwner(loose({ policyNumber: "2203" }), [first({ policyNumber: "2203" })]), null, "a short number proves little");
    assert.equal(loosePageOwner(loose({ pages: ["Page 2 of 6"] }), [first()]), null);
    assert.equal(loosePageOwner(loose(), [first({ pages: ["Page 1 of 4", "Page 2 of 4"] })]), null);
    assert.equal(loosePageOwner(loose({ productName: "Heron Health" }), [first()]), null);
    assert.equal(loosePageOwner(loose({ insurer: "Kestrel" }), [first()]), null);
  });
  await T("L4 a paper that starts on its own page 1, or prints no page number, is not a loose page", () => {
    assert.equal(loosePageOwner(loose({ pages: ["Page 1 of 4"] }), [first({ pages: ["Page 1 of 4"] })]), null);
    assert.equal(loosePageOwner(loose({ pages: ["Critical illness: S$100,000"] }), [first()]), null);
    assert.equal(loosePageOwner(loose({ pages: [LOOSE, "A page with no number"] }), [first()]), null);
    assert.equal(loosePageOwner(loose(), [first({ pages: ["Policy Schedule"] })]), null);
  });
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) console.log("SKIP the links on a database (none disposable)");
  else {
    const { query, pool } = await import("@/lib/db/client");
    const { dropLoosePageMatches, linkLoosePages } = await import("@/lib/policies/linking");
    const { saveDocumentCoverage } = await import("@/lib/policies/coverage-assignments");
    const account = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Loose page test household')", [account]);
    const member = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'other') RETURNING id", [account, name])).rows[0].id;
    const oriel = await member("Oriel Tamsin"), corvin = await member("Corvin Tamsin");
    const doc = async (o: { number: string; text: string; confirmed?: boolean; role?: string | null; member?: string; detected?: string }) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
        VALUES($1,$2,$3,$4,'p.pdf',$5,'ready','ready','scan_clean',$6,$7)`, [id, account, oriel, o.number, `test/${id}`, !!o.confirmed, o.role ?? null]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, o.text]);
      if (o.member) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'ai_name_match',0.95)", [id, o.member, account]);
      if (o.detected) await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name,confidence) VALUES($1,$2,$3,0.6)", [account, id, o.detected]);
      return id;
    };
    const schedule = (number: string, who: string, of = 4) => ({ number, text: `Policy Schedule\nPolicy Number: ${number}\nLife assured: ${who}\nPage 1 of ${of}`, confirmed: true, role: "personal_schedule" });
    const page = (number: string, extra = "") => ({ number, text: `Policy Number: ${number}\nCritical illness: S$100,000\n${extra}Page 2 of 4` });
    const links = async (id: string) => (await query<{ m: string; source: string }>("SELECT family_member_id::text AS m,source FROM policy_members WHERE policy_id=$1", [id])).rows.map((r) => `${r.m === oriel ? "oriel" : "corvin"}:${r.source}`);
    try {
      await T("D1 the page is linked, as a plan match, whichever paper is read first", async () => {
        await doc({ ...schedule("HL-LT-2203", "Oriel Tamsin"), member: oriel });
        const after = await doc(page("HL-LT-2203")); await linkLoosePages(account, after); assert.deepEqual(await links(after), ["oriel:scheme_reference_match"]);
        const before = await doc(page("HL-LT-7710")); await linkLoosePages(account, before); assert.deepEqual(await links(before), []);
        const later = await doc({ ...schedule("HL-LT-7710", "Corvin Tamsin"), member: corvin }); await linkLoosePages(account, later); assert.deepEqual(await links(before), ["corvin:scheme_reference_match"]);
      });
      await T("D2 a page that prints another member's name, a receipt, or a page somebody has, is left as it is", async () => {
        await doc({ ...schedule("HL-LT-3301", "Oriel Tamsin"), member: oriel });
        for (const o of [page("HL-LT-3301", "Insured child: Corvin Tamsin\n"), { ...page("HL-LT-3301"), role: "premium_receipt" }, { ...page("HL-LT-3301"), detected: "Nobody Known" }]) { const id = await doc(o); await linkLoosePages(account, id); assert.deepEqual(await links(id), []); }
        const held = await doc({ ...page("HL-LT-3301"), member: corvin }); await linkLoosePages(account, held); assert.deepEqual(await links(held), ["corvin:ai_name_match"]);
      });
      await T("D3 another member's schedule of that number read later takes the match back; one of the same person's keeps it", async () => {
        await doc({ ...schedule("HL-LT-5501", "Oriel Tamsin"), member: oriel });
        const id = await doc(page("HL-LT-5501")); await linkLoosePages(account, id); assert.deepEqual(await links(id), ["oriel:scheme_reference_match"]);
        const again = await doc({ ...schedule("HL-LT-5501", "Oriel Tamsin"), member: oriel }); await linkLoosePages(account, again); assert.deepEqual(await links(id), ["oriel:scheme_reference_match"]);
        const other = await doc({ ...schedule("HL-LT-5501", "Corvin Tamsin"), member: corvin }); await linkLoosePages(account, other); assert.deepEqual(await links(id), [], "it could be either's");
      });
      await T("D4 a match made another way, or by the household, is never taken back", async () => {
        await doc({ ...schedule("HL-LT-6601", "Oriel Tamsin"), member: oriel });
        const plan = await doc(page("HL-LT-6601")), own = await doc(page("HL-LT-6601"));
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'scheme_reference_match',0.82),($4,$2,$3,'user_declared',1)", [plan, corvin, account, own]);
        const older = await doc(page("HL-LT-6601")); await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'scheme_reference_match',0.9)", [older, corvin, account]);
        const other = await doc({ ...schedule("HL-LT-6601", "Corvin Tamsin"), member: corvin }); await linkLoosePages(account, other);
        assert.deepEqual(await links(plan), ["corvin:scheme_reference_match"]); assert.deepEqual(await links(older), ["corvin:scheme_reference_match"]); assert.deepEqual(await links(own), ["corvin:user_declared"]);
      });
      await T("D5 the household says whose page it is: the match to anyone else goes and stays away, a plan's wording match stays", async () => {
        await doc({ ...schedule("HL-LT-8801", "Oriel Tamsin"), member: oriel });
        const id = await doc(page("HL-LT-8801")); await linkLoosePages(account, id); assert.deepEqual(await links(id), ["oriel:scheme_reference_match"]);
        const give = (policyId: string, to: string) => saveDocumentCoverage({ accountId: account, policyId, ownerId: oriel, assignments: [{ familyMemberId: to, tier: null }] });
        await give(id, corvin); assert.deepEqual(await links(id), ["corvin:user_declared"]);
        await linkLoosePages(account, id); assert.deepEqual(await links(id), ["corvin:user_declared"]);
        const same = await doc(page("HL-LT-8801")); await linkLoosePages(account, same); await give(same, oriel); assert.deepEqual(await links(same), ["oriel:user_declared"]);
        const home = await doc(page("HL-LT-8801")); await linkLoosePages(account, home); await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'user_declared',1)", [home, corvin, account]);
        await dropLoosePageMatches(account, home, [corvin]); assert.deepEqual(await links(home), ["corvin:user_declared"], "said on Home");
        const plan = await doc(page("HL-LT-8802")); await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'scheme_reference_match',0.82)", [plan, oriel, account]);
        await give(plan, corvin); assert.deepEqual((await links(plan)).sort(), ["corvin:user_declared", "oriel:scheme_reference_match"]);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [account]).catch(() => undefined); await pool.end(); }
  }
  console.log(`loose page: ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
