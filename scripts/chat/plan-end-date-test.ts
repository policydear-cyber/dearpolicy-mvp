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
    // Three plans that share a word ("Lotus"); the question names one by more of its words.
    const three = await household("2026-09-12", "2027-09-12");
    const add = async (product: string, number: string, kind: string, start: string, end: string | null, period: string) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,policy_type,document_role,personal_coverage_confirmed,document_authority,processing_status,original_filename,storage_key,effective_date,renewal_or_expiry_date,quarantine_status,file_hash)
        VALUES($1,$2,$3,'Lotus Insurance (fictitious)',$4,$5,$6,'personal_schedule',true,95,'ready',$7,$7,$8,$9,'scan_clean',$10)`, [id, three.account, three.family[0].id, product, number, kind, `${id}.pdf`, start, end, "sha256:" + id]);
      for (const p of three.family) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES($1,$2,$3)", [id, p.id, three.account]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [three.account, id, product + " - Certificate\nPolicy number " + number + "\n" + period]);
    };
    await add("Lotus Family Health", "LF-2569-0042", "Health", "2026-04-01", "2027-03-31", "Period of insurance: 01/04/2569 - 31/03/2570 (B.E.)");
    await add("Golden Lotus Whole Life 99/20", "GL-2563-1150", "Life", "2020-06-15", null, "Date of issue: 15 June 2563");
    await add("Lotus CI Care", "LC-2569-0310", "Critical Illness", "2026-01-01", "2026-12-31", "Period: 01/01/2569 - 31/12/2569");
    await test("a plan named by more of its words than the others sharing one: its own end date", async () => {
      for (const q of ["When does the Lotus Family plan end?", "When does Lotus Family Health end?", "lotus family health expiry date when?"]) {
        const r = await registryAnswer({ accountId: three.account, question: q, family: three.family, people: three.family });
        assert.ok(r, q + ": answered");
        assert.match(r!.summary, /^Lotus Family Health runs until 31 March 2027, as page 1 prints it\.$/, q + ": " + r!.summary);
        assert.doesNotMatch(flat(r!), /Lotus Motor|Golden Lotus/, q);
      }
    });
    await test("a word every plan shares picks none of them", async () => {
      const r = await registryAnswer({ accountId: three.account, question: "When does the Lotus plan end?", family: three.family, people: three.family });
      assert.ok(!r || !/runs until|couldn’t confirm/.test(r.summary), r?.summary);
    });
    await test("two plans each named by a word of its own are both answered, never narrowed to one (Critic and TE2 on #1162)", async () => {
      for (const q of ["When do Lotus Family Health and Lotus Motor Type 1 end?", "When do the Lotus Family plan and the Lotus Motor Type 1 policy end?", "When do Lotus Family and Lotus Motor end?"]) {
        const r = await registryAnswer({ accountId: three.account, question: q, family: three.family, people: three.family });
        assert.ok(r, q + ": answered");
        assert.match(r!.summary, /Lotus Family Health runs until 31 March 2027, as page 1 prints it\./, q + ": " + r!.summary);
        assert.match(r!.summary, /Lotus Motor Type 1 runs until 12 September 2027, as page 1 prints it\./, q + ": " + r!.summary);
        assert.doesNotMatch(r!.summary, /Golden Lotus/, q);
        assert.equal(r!.citations.length, 2, q);
      }
      // A named plan with no end date on file is said so, never left out.
      const r = await registryAnswer({ accountId: three.account, question: "When do Lotus Family Health and Golden Lotus Whole Life end?", family: three.family, people: three.family });
      assert.ok(r);
      assert.match(r!.summary, /Lotus Family Health runs until 31 March 2027/, r!.summary);
      assert.match(r!.summary, /DearPolicy couldn’t find an end date printed for Golden Lotus Whole Life 99\/20 in your documents\./, r!.summary);
    });
    await test("a plan with no period printed is said so, never its title quoted back (TE2 on #1162)", async () => {
      for (const q of ["When does Golden Lotus end?", "When does the Golden Lotus whole life plan end?"]) {
        const r = await registryAnswer({ accountId: three.account, question: q, family: three.family, people: three.family });
        assert.ok(r, q);
        assert.equal(r!.summary, "DearPolicy couldn’t find an end date printed for Golden Lotus Whole Life 99/20 in your documents.", q);
        assert.deepEqual(r!.details, [], q);
      }
    });
    await test("a plan named by a short or kind word of its own is never left out (TE2 on #1162)", async () => {
      const one = await registryAnswer({ accountId: three.account, question: "When does Lotus CI Care end?", family: three.family, people: three.family });
      assert.ok(one);
      assert.match(one!.summary, /^Lotus CI Care runs until 31 December 2026, as page 1 prints it\.$/, one!.summary);
      for (const q of ["When do Lotus Family, Lotus Motor and Lotus CI Care end?", "When do Lotus CI Care and Lotus Motor end?"]) {
        const r = await registryAnswer({ accountId: three.account, question: q, family: three.family, people: three.family });
        assert.ok(r, q);
        assert.match(r!.summary, /Lotus CI Care runs until 31 December 2026/, q + ": " + r!.summary);
        assert.match(r!.summary, /Lotus Motor Type 1 runs until 12 September 2027/, q + ": " + r!.summary);
        assert.equal(/Lotus Family Health/.test(r!.summary), /Family/.test(q), q + ": " + r!.summary);
      }
    });
    await test("two plans named equally are both answered, not narrowed to one", async () => {
      const r = await registryAnswer({ accountId: three.account, question: "When do Lotus Motor and Golden Lotus end?", family: three.family, people: three.family });
      assert.ok(r);
      assert.match(r!.summary, /Lotus Motor Type 1 runs until 12 September 2027/, r!.summary);
      assert.match(r!.summary, /couldn’t find an end date printed for Golden Lotus Whole Life 99\/20/, r!.summary);
      assert.doesNotMatch(r!.summary, /Lotus Family/, r!.summary);
    });
    // The page prints a date that is not the plan's period, or the cover ends at an age (Critic #1156 LOWs).
    const page = async (text: string) => {
      const h = await household(null, null);
      await query("UPDATE policy_pages SET text=$2 WHERE account_id=$1", [h.account, text]);
      return h;
    };
    await test("a rate-change or premium date is never pointed to as the plan's period", async () => {
      const h = await page("Lotus Motor Type 1 - Policy schedule\nPolicy number LM-2569-7781\nInsured: Mrs. Malee Wongsakul\nEffective date of rate change: 01/01/2027\nPremium due date: 12/09/2026");
      for (const q of ["When did Malee's car insurance start?", "When does Malee's car insurance end?"]) {
        const r = await registryAnswer({ accountId: h.account, question: q, family: h.family, people: h.family });
        assert.ok(!r || !/couldn’t confirm|Page 1 prints its period/.test(r.summary), q + ": " + r?.summary);
      }
    });
    await test("a plan whose cover ends at an age is left to the answers that say that age", async () => {
      const h = await page("Lotus Motor Type 1 - Policy schedule\nPolicy number LM-2569-7781\nInsured: Mrs. Malee Wongsakul\nPeriod of insurance: 12/09/2569 onwards\nCover ends at age 65");
      const r = await registryAnswer({ accountId: h.account, question: "When does Malee's car insurance end?", family: h.family, people: h.family });
      assert.ok(!r || !/couldn’t confirm/.test(r.summary), r?.summary);
    });
    await test("a period label whose date is on the next line is pointed to, never said to print none (Critic on #1162)", async () => {
      const h = await page("Lotus Motor Type 1 - Policy schedule\nPolicy number LM-2569-7781\nInsured: Mrs. Malee Wongsakul\nPeriod of insurance\n12/09/69 to 12/09/70");
      const r = await registryAnswer({ accountId: h.account, question: "When does Malee's car insurance end?", family: h.family, people: h.family });
      assert.ok(r);
      assert.match(r!.summary, /couldn’t confirm when Malee Wongsakul’s Lotus Motor Type 1 ends from their documents\. Page 1 prints its period; check the dates there\./, r!.summary);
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
