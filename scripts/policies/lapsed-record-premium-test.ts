/** A premium read from a document that prints the policy lapsed is not a current cost (TE2 round 37 #1: a lapsed
 * hospital plan's US$120 a month was counted beside its replacement's, so the household was told it pays US$1,440 a year
 * more than it does). Runs the real summarisePremiums against a real, disposable PostgreSQL for a made-up household:
 *   - the lapsed plan is left out of the total and named in the note, never "missing";
 *   - its replacement is still counted;
 *   - a lapsed policy the document prints as reinstated afterwards is counted.
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:lapsed-record-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("lapsed record premium: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
delete process.env.DEARPOLICY_BENEFIT_TABLE;
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { query } = await import("@/lib/db/client");
  const { summarisePremiums } = await import("@/lib/policies/premium-summary");
  const { premiumAnswer } = await import("@/lib/chat/premium-answer");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, "Test household lapsed premium US$"]);
    const member = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, "Robin Vale"])).rows[0].id, display_name: "Robin Vale", preferred_name: null, relationship: "self" };
    async function policy(product: string, number: string, page: string, amount: number) {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Example Health Co',$5,'Health',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, member.id, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
      await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,$4,'USD','monthly',$2,1,$5,$6)", [id, pid, member.id, amount, number, product]);
      return pid;
    }
    await policy("Example CarePlan", "EX-1001", "Example CarePlan\nPolicy no. EX-1001\nInpatient Hospital Benefit: USD 250,000\nMonthly premium: USD 120.00\nThis policy\nlapsed on 1 March 2026 due to non-payment of premium.", 120);
    await policy("Example CarePlus", "EX-2002", "Example CarePlus\nPolicy no. EX-2002\nThis policy replaces policy no. EX-1001 from 1 April 2026.\nMonthly premium: USD 140.00", 140);
    await policy("Example Shield Plan", "EX-4004", "Example Shield Plan\nPolicy no. EX-4004\nMonthly premium: USD 50.00\nRider lapsed on 1 May 2026. The basic plan remains in force.", 50);
    // One pin per guard (TE2 965): each of these must be counted.
    await policy("Example Holiday Plan", "EX-5005", "Example Holiday Plan\nPolicy no. EX-5005\nMonthly premium: USD 11.00\nThe premium holiday lapsed on 1 May 2026.", 11);
    await policy("Example Cash Plan", "EX-6006", "Example Cash Plan\nPolicy no. EX-6006\nMonthly premium: USD 13.00\nThe policy lapsed on 1 May 2026 in respect of the supplementary benefit.", 13);
    await policy("Example Late Plan", "EX-7007", "Example Late Plan\nPolicy no. EX-7007\nMonthly premium: USD 17.00\nThe policy lapsed on 1 March 2026 owing to late payment. The policy remains in force.", 17);
    // A rider's lapse beside a terms sentence, and a lapse said only as a condition, are not the policy lapsing (Critic #965).
    await policy("Example Terms Plan", "EX-8008", "Example Terms Plan\nPolicy no. EX-8008\nMonthly premium: USD 19.00\nRider lapsed on 1 May 2026.\nIf the policy lapsed for more than 6 months you must reapply.", 19);
    await policy("Example If Plan", "EX-9009", "Example If Plan\nPolicy no. EX-9009\nMonthly premium: USD 23.00\nIf the policy lapsed on 1 March 2026 you must reapply.", 23);
    // Real lapse letters (TE2 #965): a polite lead and a clause after the date never keep a lapsed policy counted.
    await policy("Example Letter Plan", "EX-1101", "Example Letter Plan\nPolicy no. EX-1101\nMonthly premium: USD 29.00\nWe can confirm that your policy lapsed on 1 March 2026.", 29);
    await policy("Example Ceased Plan", "EX-1202", "Example Ceased Plan\nPolicy no. EX-1202\nMonthly premium: USD 31.00\nThis policy lapsed on 1 March 2026 for non-payment and all benefits ceased.", 31);
    // One file of two policies (an annual statement, TE2 #965): only the policy whose number the lapse's page prints lapsed.
    {
      const pid = await policy("Example Duo Care", "EX-1301", "Example Duo Care\nRef EX-1301\nMonthly premium: USD 41.00\nThis policy lapsed on 1 March 2026 due to non-payment of premium.", 41);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,2,$3)", [id, pid, "Example Duo Term\nRef EX-1302\nMonthly premium: USD 43.00\nIn force."]);
      await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,43,'USD','monthly',$2,2,'EX-1302','Example Duo Term')", [id, pid, member.id]);
    }
    // The same with no numbers on the records (TE2 #965): the page each premium was read from decides.
    {
      const pid = await policy("Example Trio Care", "", "Example Trio Care\nMonthly premium: USD 47.00\nThis policy lapsed on 1 March 2026 due to non-payment of premium.", 47);
      await query("UPDATE premium_records SET policy_number=NULL WHERE policy_id=$1", [pid]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,2,$3)", [id, pid, "Example Trio Term\nMonthly premium: USD 53.00"]);
      await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,53,'USD','monthly',$2,2,NULL,'Example Trio Term')", [id, pid, member.id]);
    }
    // A schedule's status field (TE2 round 46): "Policy status: Lapsed on <date>" is the policy lapsing.
    await policy("Example Junior Plan", "EX-1404", "Example Junior Plan\nPolicy no. EX-1404\nPolicy status: Lapsed on 1 March 2026 for non-payment of premium.\nMonthly premium: USD 25.00", 25);
    await policy("Example Term Cover", "EX-3003", "Example Term Cover\nPolicy no. EX-3003\nMonthly premium: USD 30.00\nThis policy lapsed on 1 January 2026.\nYour policy has been reinstated with effect from 15 February 2026.", 30);

    // Each person on its own, and as a household question reads them (one shared memo; r10 scale budget).
    for (const memo of [undefined, {}]) await test(`the lapsed plan is left out and said to be; its replacement, a reinstated policy and a plan whose rider lapsed are counted (${memo ? "household memo" : "one person"})`, async () => {
      const s = await summarisePremiums(id, member, undefined, memo);
      assert.equal(Math.round(s.annual), (140 + 30 + 50 + 11 + 13 + 17 + 19 + 23 + 43 + 53) * 12, JSON.stringify(s.items.map((i) => [i.product_name, i.annual])));
      assert.ok(!s.items.some((i) => i.product_name === "Example CarePlan"), "the lapsed plan is not in the items");
      assert.ok(!s.items.some((i) => i.product_name === "Example Junior Plan"), "a 'Policy status: Lapsed on' field is a lapse too");
      assert.ok(!s.missing.includes("Example CarePlan"), "it is never called missing: " + JSON.stringify(s.missing));
      assert.ok(s.items.some((i) => i.product_name === "Example Duo Term") && !s.items.some((i) => i.product_name === "Example Duo Care"), "two-policy file: only the lapsed policy is left out");
      assert.ok(s.items.some((i) => i.product_name === "Example Trio Term") && !s.items.some((i) => i.product_name === "Example Trio Care"), "no numbers: the page decides");
      assert.ok(!s.items.some((i) => /Letter Plan|Ceased Plan/.test(i.product_name ?? "")), "lapse letters are left out: " + JSON.stringify(s.items.map((i) => i.product_name)));
      assert.match(s.note ?? "", /The total leaves out Example (?:Junior Plan|Trio Care|CarePlan)[^:]*: their documents print that the policies lapsed\./, "the note says why: " + s.note);
      assert.equal(s.complete, true, "a lapsed policy left out does not make the total 'so far'");
      assert.equal(s.uploadCanHelp, false, "no upload ask for a policy its document says lapsed");
    });
    // A family statement (TE2 #965 re-check): Robin's plan lapsed on page 1; Kim's plan on page 2 of the same file is in force.
    // Kim's summary holds only Kim's row, so the lapse must be matched against every person's records from the file.
    const kim = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'spouse') RETURNING id", [id, "Kim Vale"])).rows[0].id, display_name: "Kim Vale", preferred_name: null, relationship: "spouse" };
    for (const numbered of [true, false]) {
      const fid = randomUUID(), n = (x: string) => numbered ? x : null;
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Family statement','Example Health Co',NULL,'Health',$4,$4,'ready','scan_clean',true,'personal_schedule',95)`, [fid, id, member.id, `${fid}.pdf`]);
      for (const m of [member.id, kim.id]) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [fid, m, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3),($1,$2,2,$4)", [id, fid,
        `Example FamCare${numbered ? ", policy EX-1401" : ""}, insured Robin Vale\nMonthly premium: USD 59.00\nThis policy lapsed on 1 March 2026.`,
        `Example FamTerm${numbered ? ", policy EX-1402" : ""}, insured Kim Vale\nMonthly premium: USD 40.00`]);
      await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,59,'USD','monthly',$2,1,$4,'Example FamCare'),($1,$2,$5,40,'USD','monthly',$2,2,$6,'Example FamTerm')", [id, fid, member.id, n("EX-1401"), kim.id, n("EX-1402")]);
      for (const memo of [undefined, {}]) await test(`family statement${numbered ? "" : " with no numbers"}: Kim's in-force plan is counted, Robin's lapsed one is not (${memo ? "household memo" : "one person"})`, async () => {
        const k = await summarisePremiums(id, kim, undefined, memo);
        assert.equal(Math.round(k.annual), 40 * 12, "Kim: " + JSON.stringify(k.items.map((i) => [i.product_name, i.annual])) + " " + k.note);
        assert.ok(!/lapsed/.test(k.note ?? ""), "no lapse note for Kim: " + k.note);
        const r = await summarisePremiums(id, member, undefined, memo);
        assert.ok(!r.items.some((i) => i.product_name === "Example FamCare"), "Robin's lapsed plan is left out");
      });
      await query("DELETE FROM premium_records WHERE policy_id=$1", [fid]); await query("DELETE FROM policy_pages WHERE policy_id=$1", [fid]);
      await query("DELETE FROM policy_members WHERE policy_id=$1", [fid]); await query("DELETE FROM policies WHERE id=$1", [fid]);
    }
    await test("the premium answer names each lapsed plan it leaves out, with its date (TE2 on #1017)", async () => {
      const a = await premiumAnswer({ accountId: id, people: [member], question: "How much do I pay in premiums a year?" });
      const text = [a.summary, ...(a.details ?? [])].join("\n");
      assert.match(text, /Not included:[^\n]*Example Junior Plan — it lapsed on 1 March 2026/, text);
      assert.match(text, /Example CarePlan — it lapsed on 1 March 2026/, text);
      assert.ok(!/Example Junior Plan USD/.test(text), "never counted: " + text);
      // Only the plans Premiums leaves out: a reinstated policy, a rider's lapse and "if the policy lapsed…" stay counted.
      for (const kept of ["Example Term Cover", "Example If Plan", "Example Terms Plan", "Example Late Plan", "Example Shield Plan", "Example Duo Term", "Example Trio Term"]) assert.ok(!new RegExp(kept + " — it lapsed").test(text), kept + ": " + text);
      const s = await summarisePremiums(id, member);
      assert.match(text, new RegExp("US\\$" + Math.round(s.annual).toLocaleString("en-US")), "the answer's total is Premiums' total: " + text);
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`lapsed record premium: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
