/** "The only document on file for it is a premium notice" is said only when it is true (TE2 on PR 1150, round 69). A
 * household with a floater's policy schedule AND its premium receipt (same policy number) asked "What is the premium for
 * the Arogya Floater?" was told "There are no benefit details for Arogya Floater in your documents: the only document on
 * file for it is a premium notice". Runs the real answerPolicyQuestion against a real, disposable PostgreSQL for made-up
 * households in ₹ and NZ$:
 *   - with the plan's schedule on file (same number, or same plan name), the receipt is never called the only document;
 *   - with only the receipt on file, it still is (the line is true there).
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s chat:notice-not-only-document-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("notice not only document: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
const outbound: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => { outbound.push(String(input)); throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const ONLY = /only document on file for it is a premium notice/i;

async function main() {
  const { query } = await import("@/lib/db/client");
  const { answerPolicyQuestion } = await import("@/lib/chat/policy-answer");
  const accounts: string[] = [];
  type Doc = { role: string; product: string; number: string; pages: Record<number, string> };
  async function household(name: string, person: string, docs: Doc[]) {
    const account = randomUUID(); accounts.push(account);
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [account, name]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [account, person])).rows[0].id;
    for (const doc of docs) {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,policy_type,document_role,personal_coverage_confirmed,document_authority,processing_status,original_filename,storage_key,effective_date,quarantine_status,document_date,file_hash,benefits_indexed_at,conditions_indexed_at,ledger_read_at)
        VALUES($1,$2,$3,'Example Health Ltd',$4,$5,'Health',$6,$7,95,'ready',$8,$8,'2026-04-01','scan_clean','2026-04-01',$9,now(),now(),now())`,
        [id, account, member, doc.product, doc.number, doc.role, doc.role !== "premium_receipt", `${id}.pdf`, "sha256:" + id]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)", [id, member, account]);
      for (const [page, text] of Object.entries(doc.pages)) {
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)", [account, id, Number(page), text]);
        await query("INSERT INTO policy_chunks(account_id,family_member_id,policy_id,page_start,page_end,text) VALUES($1,$2,$3,$4,$4,$5)", [account, member, id, Number(page), text]);
      }
    }
    return { account, person: { id: member, display_name: person, preferred_name: null, relationship: "self" } };
  }
  const flat = (a: { summary: string; details: string[]; nextSteps?: string[] }) => [a.summary, ...a.details, ...(a.nextSteps ?? [])].join("\n");
  const receipt = (product: string, number: string, premium: string): Doc => ({ role: "premium_receipt", product, number,
    pages: { 1: `PREMIUM RECEIPT\nPolicy number: ${number}\nPlan: ${product}\nPremium received: ${premium}\nNext premium due date: 1 April 2027` } });
  const schedule = (product: string, number: string, sum: string): Doc => ({ role: "personal_schedule", product, number,
    pages: { 1: `POLICY SCHEDULE\nPolicy number: ${number}\nPlan: ${product}\nInsured persons: Rohan Mehta, Kavya Mehta\nSum insured (floater): ${sum}` } });

  try {
    const both = await household("Test household floater schedule and receipt", "Rohan Mehta", [schedule("Arogya Floater", "AF-2026-55101", "₹10,00,000"), receipt("Arogya Floater", "AF-2026-55101", "₹24,500")]);
    const byName = await household("Test household same plan name", "Rohan Mehta", [schedule("Kowhai Family Health", "KH-88123", "NZ$500,000"), receipt("Kowhai Family Health", "", "NZ$1,840")]);
    const byNumber = await household("Test household same number only", "Rohan Mehta", [schedule("Arogya Family Floater Plan", "AF-2026-77002", "₹5,00,000"), receipt("Arogya Health", "AF 2026 77002", "₹12,000")]);
    const alone = await household("Test household receipt only", "Rohan Mehta", [receipt("Arogya Floater", "AF-2026-55101", "₹24,500")]);

    for (const q of ["What is the premium for the Arogya Floater?", "What does the Arogya Floater pay?", "What benefits does the Arogya Floater have?"])
      await test(`schedule and receipt of one plan (same number): never "the only document" — ${q}`, async () => {
        const r = await answerPolicyQuestion({ accountId: both.account, question: q, people: [both.person] });
        assert.doesNotMatch(flat(r.answer), ONLY, flat(r.answer));
      });
    await test("schedule and receipt with the same plan name and no number on the receipt: never \"the only document\"", async () => {
      const r = await answerPolicyQuestion({ accountId: byName.account, question: "What does the Kowhai Family Health pay?", people: [byName.person] });
      assert.doesNotMatch(flat(r.answer), ONLY, flat(r.answer));
    });
    await test("schedule and receipt with different plan names but the same policy number (spaces differ): never \"the only document\"", async () => {
      const r = await answerPolicyQuestion({ accountId: byNumber.account, question: "What does the Arogya Health pay?", people: [byNumber.person] });
      assert.doesNotMatch(flat(r.answer), ONLY, flat(r.answer));
    });
    await test("only the receipt on file: still said, as it is true", async () => {
      const r = await answerPolicyQuestion({ accountId: alone.account, question: "What does the Arogya Floater pay?", people: [alone.person] });
      assert.match(flat(r.answer), ONLY, flat(r.answer));
    });
  } finally {
    for (const a of accounts) await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined);
  }
  await test("no request tried to leave this machine (no model was asked)", async () => assert.deepEqual(outbound, []));
  console.log(`notice not only document: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  process.exit(failures.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
