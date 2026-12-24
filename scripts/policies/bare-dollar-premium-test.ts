/** A premium printed with a bare "$" is read in the household's own currency, as Coverage reads it (DC 22 Nov; TE2 round
 * 37 #2: Premiums said "85 (currency unknown)" and added nothing up while Coverage showed "Premium USD 85 monthly").
 * Runs the real summarisePremiums against a real, disposable PostgreSQL for made-up households:
 *   - a bare "$" premium in a household set to US$ is counted in USD, and its own row says the currency is from the
 *     settings (never under "Not counted in the total": TE2 #966 1);
 *   - a page whose sum insured letters one currency (S$) gives the bare premium that currency, as Coverage does (TE2 #966 2);
 *   - a limit lettered in another currency ("covered up to USD 50,000") never does: the premium is held (TE2 #966);
 *   - a page that letters two currencies keeps the premium unstated (never relabelled);
 *   - a household that has not chosen a currency keeps it unstated.
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:bare-dollar-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("bare dollar premium: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const accounts: string[] = [];
  async function household(name: string, currency: string | null, page: string | string[], premiumPage = 1, recordCurrency = "$") {
    const id = randomUUID(); accounts.push(id);
    await query("INSERT INTO accounts(id,name,currency) VALUES($1,$2,$3)", [id, name, currency]);
    const member = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, "Sam Reed"])).rows[0].id, display_name: "Sam Reed", preferred_name: null, relationship: "self" };
    const pid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,file_hash)
      VALUES($1,$2,$3,'Example Term Life','Example Life Co','EL-5005','Life',$4,$4,'ready','scan_clean',true,'personal_schedule',95,$5)`, [pid, id, member.id, `${pid}.pdf`, `hash-${pid}`]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member.id, id]);
    for (const [i, text] of (Array.isArray(page) ? page : [page]).entries()) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)", [id, pid, i + 1, text]);
    await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,85,$5,'monthly',$2,$4,'EL-5005','Example Term Life')", [id, pid, member.id, premiumPage, recordCurrency]);
    return { id, member };
  }
  try {
    const plain = "Example Term Life\nPolicy no. EL-5005\nDeath benefit: $500,000\nMonthly premium: $85.00";
    const us = await household("Test household bare dollar US$", "USD", plain);
    const other = await household("Test household bare dollar, other currency printed", "USD", "Example Term Life\nPolicy no. EL-5005\nSum insured S$200,000\nMonthly premium: $85.00");
    const sgHome = await household("Test household bare dollar, foreign limit", "SGD", "Example Term Life\nPolicy no. EL-5005\nMonthly premium: $85.00\nOverseas emergency treatment: covered up to USD 50,000.");
    const twoDocs = await household("Test household bare dollar, endorsement in another currency", "SGD", "Example Term Life\nPolicy no. EL-5005\nSum insured S$200,000\nMonthly premium: $85.00");
    {
      const b = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Example Term Life','Example Life Co','EL-5005','Life',$4,$4,'ready','scan_clean',true,'endorsement',80)`, [b, twoDocs.id, twoDocs.member.id, `${b}.pdf`]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [twoDocs.id, b, "Endorsement\nPolicy no. EL-5005\nOverseas treatment limit US$100,000"]);
    }
    const mixed = await household("Test household bare dollar, two currencies printed", "USD", "Example Term Life\nPolicy no. EL-5005\nSum insured S$200,000\nDeath benefit US$100,000\nMonthly premium: $85.00");
    const unset = await household("Test household bare dollar, no setting", null, plain);
    const sgPlain = await household("Test household bare dollar S$", "SGD", plain);
    // The sum insured is lettered on another page than the bare premium (only the document-wide rule settles it).
    // A premium recorded in SGD while its page prints it bare and the document letters only US$: nothing settles the "$".
    const statedSgd = await household("Test household bare dollar, recorded SGD beside US$", "SGD", "Example Term Life\nPolicy no. EL-5005\nMonthly premium: $85.00\nOverseas emergency treatment: covered up to US$50,000.", 1, "SGD");
    const splitPages = await household("Test household bare dollar, currency on another page", "USD", ["Example Term Life\nPolicy no. EL-5005\nSum insured S$200,000", "Payment schedule\nMonthly premium: $85.00"], 2);

    // TE2 round 120 #3: a sum assured written out in words ("TEN THOUSAND DOLLARS") names no kind of dollar, and the reader
    // left the premium's currency empty: it is the household's.
    const words = await household("Test household bare dollar, amount in words", "SGD", "POLICY SCHEDULE\nPOLICY NO. EL-5005\nSUM ASSURED: $10,000 (TEN THOUSAND DOLLARS)\nANNUAL PREMIUM: $85.00", 1, null as unknown as string);
    await test("W1 an amount in words beside a bare '$', no currency on the record, S$ household: counted in SGD from the settings", async () => {
      const s = await summarisePremiums(words.id, words.member);
      assert.equal(s.items[0]?.currency, "SGD", JSON.stringify(s.items[0]));
      assert.equal(s.items[0]?.detail, "Currency from your account settings");
      assert.equal(s.note, null, "nothing is listed as not counted: " + s.note);
    });
    await test("a bare '$' premium in a US$ household is counted in USD, and says the currency is from the settings", async () => {
      const s = await summarisePremiums(us.id, us.member);
      assert.equal(Math.round(s.annual), 85 * 12);
      assert.equal(s.items[0]?.currency, "USD");
      assert.equal(s.items[0]?.currencyStated, true);
      assert.equal(s.items[0]?.detail, "Currency from your account settings");
      assert.equal(s.note, null, "nothing is listed as not counted: " + s.note);
      assert.equal(s.complete, true);
    });
    await test("a page that letters S$ gives the bare premium S$, as Coverage does, with no settings line", async () => {
      const s = await summarisePremiums(other.id, other.member);
      assert.equal(s.items[0]?.currency, "SGD", JSON.stringify(s.items[0]));
      assert.equal(s.items[0]?.currencyStated, true);
      assert.ok(!s.items[0]?.detail, "no settings line: " + s.items[0]?.detail);
      assert.equal(Math.round(s.annual), 85 * 12);
    });
    await test("a limit lettered in another currency never gives the premium that currency (S$ household, US$ limit)", async () => {
      const s = await summarisePremiums(sgHome.id, sgHome.member);
      assert.equal(s.items[0]?.currencyStated, false, JSON.stringify(s.items[0]));
      assert.notEqual(s.items[0]?.currency, "USD");
    });
    await test("another document of the same policy lettering another currency holds the premium", async () => {
      const s = await summarisePremiums(twoDocs.id, twoDocs.member);
      assert.equal(s.items[0]?.currencyStated, false, JSON.stringify(s.items[0]));
    });
    await test("a page that letters two currencies keeps the premium unstated", async () => {
      const s = await summarisePremiums(mixed.id, mixed.member);
      assert.equal(s.items[0]?.currencyStated, false, JSON.stringify(s.items[0]));
      assert.ok(!s.items[0]?.detail);
    });
    await test("a household that has not chosen a currency keeps it unstated", async () => {
      const s = await summarisePremiums(unset.id, unset.member);
      assert.equal(s.items[0]?.currencyStated, false);
      assert.doesNotMatch(s.note ?? "", /account settings/);
    });
    // The chat counts the same premium the page shows, never drops it (TE2 #966 re-check: Premiums showed it in the
    // household's currency while chat said only that it left out an amount).
    for (const [h, figure] of [[us, /US\$85(?:\.00)?/], [other, /S\$85(?:\.00)?/]] as const) await test(`the premium chat counts the bare premium in the currency its page shows (${figure.source})`, async () => {
      const a = await premiumAnswer({ accountId: h.id, people: [h.member], question: "How much is my premium?" });
      const text = [a.summary, ...a.details].join(" ");
      assert.match(text, figure, text);
      assert.doesNotMatch(text, /prints no currency|never assumes one/, text);
    });
    // ... and the answer gate keeps it, with the household total (TE2 #978: the gate cut the whole total sentence because it
    // did not know the household-currency rule).
    const { verifyAnswerFigures, withProvenanceScope, attachProvenance } = await import("@/lib/chat/answer-verification");
    for (const [h, figure] of [[us, /US\$85(?:\.00)?/], [sgPlain, /S\$85(?:\.00)?/], [splitPages, /S\$85(?:\.00)?/]] as const) await test(`the answer gate keeps the bare premium the chat counts (${figure.source}, ${h === splitPages ? "currency on another page" : "household setting"})`, async () => {
      const answer = await withProvenanceScope(async () => {
        const a = await premiumAnswer({ accountId: h.id, people: [h.member], question: "How much is my premium?" });
        const out = { mode: "answer", summary: a.summary, details: [...a.details], citations: a.citations, nextSteps: [], claimItems: [] } as unknown as Parameters<typeof verifyAnswerFigures>[0];
        await attachProvenance(out, h.id);
        return out;
      });
      const problems = await verifyAnswerFigures(answer, { accountId: h.id, userText: "How much is my premium?", report: true });
      assert.deepEqual(problems.map((p) => p.reason), [], JSON.stringify(problems));
      assert.match([answer.summary, ...answer.details].join(" "), figure);
    });
    // A household set to S$ whose document (or another document of the same policy) letters only US$ never has its bare
    // premium counted in S$ by the chat.
    for (const [h, label] of [[sgHome, "US$ limit on the page"], [twoDocs, "US$ on the endorsement"], [statedSgd, "premium recorded in SGD, page letters only US$"]] as const) await test(`the premium chat never counts the bare premium in the household's S$ when the document letters another currency (${label})`, async () => {
      const a = await premiumAnswer({ accountId: h.id, people: [h.member], question: "How much is my premium?" });
      const text = [a.summary, ...a.details].join(" ");
      assert.doesNotMatch(text, /S\$1,020|premium: S\$85|pay S\$85/, text);
    });
    await test("the gate's settled currency: another lettered currency, an unchosen household or a different one settles nothing", async () => {
      const { settledCurrency } = await import("@/lib/chat/answer-verification");
      const doc = (texts: string[], related: string[] = []) => ({ pages: new Map(texts.map((t, i) => [i + 1, t] as [number, string])), related });
      assert.equal(settledCurrency(doc(["Premium: $85"]), 1, 1, "SGD", "SGD"), true);
      assert.equal(settledCurrency(doc(["Premium: $85"]), 1, 1, "SGD", null), false);
      assert.equal(settledCurrency(doc(["Premium: $85"]), 1, 1, "SGD", "USD"), false);
      assert.equal(settledCurrency(doc(["Premium: $85", "Limit US$50,000"]), 1, 1, "SGD", "SGD"), false);
      assert.equal(settledCurrency(doc(["Premium: $85"], ["Endorsement limit US$100,000"]), 1, 1, "SGD", "SGD"), false);
      assert.equal(settledCurrency(doc(["Sum insured S$200,000", "Premium: $85"]), 2, 2, "SGD", null), true);
      assert.equal(settledCurrency(doc(["Sum insured S$200,000", "Limit US$1,000", "Premium: $85"]), 3, 3, "SGD", "SGD"), false);
      assert.equal(settledCurrency(doc(["Premium: $85", ""]), 1, 2, "SGD", "SGD"), false, "a page with no words is not known");
    });
    await test("the premium chat still leaves out a bare premium whose currency is not settled", async () => {
      const a = await premiumAnswer({ accountId: unset.id, people: [unset.member], question: "How much is my premium?" });
      const text = [a.summary, ...a.details].join(" ");
      assert.match(text, /no currency/, text);
    });
  } finally {
    for (const id of accounts) {
      for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
      await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  }
  console.log(`bare dollar premium: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
