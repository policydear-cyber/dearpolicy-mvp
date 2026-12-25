/** Documents: the cards of a policy its insurer's page says was surrendered, cancelled, matured or ended say so (TE2 round
 * 144 #2: a surrendered schedule's card said only "Ready"). Pure cases, then the household read against a disposable
 * database:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:ended-on-documents-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { endedCardLine, endedDocumentKinds } from "@/lib/policies/ended-card-line";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const printed = (o: Partial<{ matured: boolean; cancelled: boolean; surrendered: boolean; lapsed: boolean }>, documentId = "letter") => ({ sentences: [], matured: false, ...o, documentId });

async function main() {
  await test("each kind is named as printed; a surrender is never 'cancelled'", () => {
    const kinds = endedDocumentKinds([
      { state: "ended", documentIds: ["s1", "letter"], endedPrinted: printed({ cancelled: true, surrendered: true }) },
      { state: "ended", documentIds: ["s2"], endedPrinted: printed({ cancelled: true }, "l2") },
      { state: "ended", documentIds: ["s3"], endedPrinted: printed({ matured: true }, "l3") },
      { state: "ended", documentIds: ["s4"], endedPrinted: printed({}, "l4") },
      // A lapse is stored as a cancellation too: it said "was cancelled" of a policy that may be reinstated (TE2 round 155 #1).
      { state: "ended", documentIds: ["s5"], endedPrinted: printed({ cancelled: true, lapsed: true }, "l5") },
    ]);
    assert.deepEqual([...kinds], [["s1", "surrendered"], ["s2", "cancelled"], ["s3", "matured"], ["s4", "ended"], ["s5", "lapsed"]]);
  });
  await test("the page that says it is not marked; a policy the household said was not renewed, or one in force, is not marked", () => {
    assert.equal(endedDocumentKinds([{ state: "ended", documentIds: ["letter"], endedPrinted: printed({ cancelled: true }) }]).size, 0);
    assert.equal(endedDocumentKinds([{ state: "not_renewed", documentIds: ["s1"] }, { state: "until", documentIds: ["s2"] }, { state: "ended", documentIds: ["s3"] }]).size, 0);
  });
  await test("the card's words", () => {
    assert.equal(endedCardLine("surrendered"), "The insurer’s letter says this policy was surrendered.");
    assert.equal(endedCardLine("cancelled"), "The insurer’s letter says this policy was cancelled.");
    assert.equal(endedCardLine("lapsed"), "The insurer’s letter says this policy has lapsed.");
    assert.equal(endedCardLine("matured"), "The insurer’s letter says this policy has matured.");
    assert.equal(endedCardLine("ended"), "The insurer’s letter says this policy has ended.");
  });
  await test("the list sends it and the card shows it, only for a read document", () => {
    const route = readFileSync("app/api/policies/route.ts", "utf8"), page = readFileSync("app/policies/page.tsx", "utf8");
    assert.match(route, /if \(policies\.length > 1 && !inFlightIds\.length\) \{\n      try \{ ended = await endedOnDocuments\(ctx\.householdId\); \}/);
    assert.match(route, /\.\.\.\(ended\.has\(p\.id\) \? \{ ended: ended\.get\(p\.id\) \} : \{\}\),/);
    assert.match(page, /\{!!policy\.ended && policy\.processing_status === "ready" && !processing && <p className="document-found" data-testid="policy-ended">\{endedCardLine\(policy\.ended\)\}<\/p>\}/);
    // The page is a client component: the pure file it imports reads no database.
    assert.doesNotMatch(readFileSync("lib/policies/ended-card-line.ts", "utf8"), /^import /m);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("ended on documents: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    delete process.env.DEARPOLICY_BENEFIT_TABLE;
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client");
    const { endedOnDocuments } = await import("@/lib/policies/ended-on-documents");
    const accounts: string[] = [];
    async function household(letter: string | null) {
      const id = randomUUID(); accounts.push(id);
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household ended on documents')", [id]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      const add = async (role: string, product: string, number: string, personal: boolean, authority: number, text: string) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,$4,'Example Life Co',$5,'Life',$6,$6,'ready','scan_clean',$7,$8,$9)`, [pid, id, member, product, number, `${pid}.pdf`, personal, role, authority]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        return pid;
      };
      const schedule = await add("personal_schedule", "Kestrel Life", "KL-204471", true, 95, "Policy Schedule\nPolicy no. KL-204471\nLife Assured: Noor Aziz\nSum Assured S$100,000");
      const other = await add("personal_schedule", "Heron Term", "HT-889902", true, 95, "Policy Schedule\nPolicy no. HT-889902\nLife Assured: Noor Aziz\nSum Assured S$50,000");
      const note = letter ? await add("insurer_letter", "Kestrel Life", "KL-204471", false, 40, `Example Life Co\nPolicy no. KL-204471\nDear Noor Aziz,\n${letter}`) : null;
      return { id, schedule, other, note };
    }
    try {
      const surrendered = await household("Your policy was surrendered on 02/11/2026.");
      const none = await household(null);
      const quote = await household("The surrender value of your policy is S$4,200.00 as at 02/11/2026.");
      await test("a surrender letter marks the schedule of that policy only, never the letter or another policy", async () => {
        const marks = await endedOnDocuments(surrendered.id);
        assert.deepEqual([...marks], [[surrendered.schedule, "surrendered"]], JSON.stringify([...marks]));
      });
      await test("no letter, or a letter that only quotes a surrender value, marks nothing", async () => {
        assert.equal((await endedOnDocuments(none.id)).size, 0);
        assert.equal((await endedOnDocuments(quote.id)).size, 0);
      });
    } finally {
      for (const id of accounts) {
        for (const t of ["policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
        await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
      }
    }
  }
  console.log(`ended on documents: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
