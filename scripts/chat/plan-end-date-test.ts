/** "When does Malee's car insurance end?" is answered as the end-date question it is (TE2 round 70 #4: it got "I'm not sure
 * what to look up… Tell me the benefit or term you mean — for example the deductible"). Runs the real registryAnswer against a
 * real, disposable PostgreSQL for a made-up Thai household:
 *   - a confirmed end date is said and cited to the line that prints it, even printed in the Buddhist era ("12/09/2570");
 *   - with no end date confirmed, chat says it couldn't confirm it and points to the page that prints the period; it never
 *     asks the household to name a benefit, and never shows a year such as 2570.
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s chat:plan-end-date-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("plan end date: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
const outbound: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => { outbound.push(String(input)); throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { query } = await import("@/lib/db/client");
  const { registryAnswer } = await import("@/lib/chat/registry-answers");
  const accounts: string[] = [];
  async function household(start: string | null, end: string | null) {
    const account = randomUUID(); accounts.push(account);
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household plan end date')", [account]);
    const owner = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Somchai Wongsakul','self') RETURNING id", [account])).rows[0].id;
    const malee = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Malee Wongsakul','spouse') RETURNING id", [account])).rows[0].id;
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,policy_type,document_role,personal_coverage_confirmed,document_authority,processing_status,original_filename,storage_key,effective_date,renewal_or_expiry_date,quarantine_status,file_hash)
      VALUES($1,$2,$3,'Lotus Motor (fictitious)','Lotus Motor Type 1','LM-2569-7781','Motor','personal_schedule',true,95,'ready',$4,$4,$5,$6,'scan_clean',$7)`, [id, account, malee, `${id}.pdf`, start, end, "sha256:" + id]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)", [id, malee, account]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id,
      "Lotus Motor Type 1 - Policy schedule\nPolicy number LM-2569-7781\nInsured: Mrs. Malee Wongsakul\nPeriod of insurance: 12/09/2569 - 12/09/2570\nSum insured: 750,000 Baht"]);
    const family = [{ id: owner, display_name: "Somchai Wongsakul", preferred_name: null, relationship: "self" }, { id: malee, display_name: "Malee Wongsakul", preferred_name: null, relationship: "spouse" }];
    return { account, family };
  }
  const flat = (a: { summary: string; details: string[] }) => [a.summary, ...a.details].join("\n");

  try {
    const known = await household("2026-09-12", "2027-09-12");
    const unknown = await household(null, null);
    await test("a confirmed end date is said, cited to the Buddhist-era line that prints it", async () => {
      const r = await registryAnswer({ accountId: known.account, question: "When does Malee's car insurance end?", family: known.family, people: known.family });
      assert.ok(r, "answered");
      assert.match(r!.summary, /Malee Wongsakul’s Lotus Motor Type 1 runs until 12 September 2027, as page 1 prints it\./, r!.summary);
      assert.match(flat(r!), /12\/09\/2570/, "the printed line is quoted as printed");
      assert.equal(r!.citations[0]?.pageStart, 1);
    });
    await test("no end date confirmed: said plainly, with the page that prints the period; never 'tell me the benefit'", async () => {
      const r = await registryAnswer({ accountId: unknown.account, question: "When does Malee's car insurance end?", family: unknown.family, people: unknown.family });
      assert.ok(r, "answered, not left to the generic 'not sure what to look up'");
      assert.match(r!.summary, /^DearPolicy couldn’t confirm when Malee Wongsakul’s Lotus Motor Type 1 ends from their documents\. Page 1 prints its period; check the dates there\.$/, r!.summary);
      assert.doesNotMatch(flat(r!), /benefit or term you mean|deductible|2570/);
      assert.equal(r!.citations[0]?.pageStart, 1);
    });
    await test("the same for when it started", async () => {
      const r = await registryAnswer({ accountId: unknown.account, question: "When did Malee's car insurance start?", family: unknown.family, people: unknown.family });
      assert.ok(r);
      assert.match(r!.summary, /couldn’t confirm when Malee Wongsakul’s Lotus Motor Type 1 started/, r!.summary);
    });
  } finally {
    for (const a of accounts) await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined);
  }
  await test("no request tried to leave this machine (no model was asked)", async () => assert.deepEqual(outbound, []));
  console.log(`plan end date: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  process.exit(failures.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
