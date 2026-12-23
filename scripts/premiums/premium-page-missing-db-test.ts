/** The left-out note on Premiums for a policy whose premium is not on file, through the real summarisePremiums and its SQL:
 * a page pointed to that is not on file is named (TE2 round 73 #2), and a copy that stops short of its own page count says
 * which pages are on file (TE2 round 74 #5). Runs against a real, disposable PostgreSQL. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s premiums:premium-page-missing-db-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("premium page missing (db): skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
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
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household premium page missing')", [id]);
    const person = async (name: string, rel: string) => ({ id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id, display_name: name, preferred_name: null, relationship: rel });
    const doc = async (who: { id: string }, product: string, number: string, pages: string[]) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Example General',$5,'Home',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, who.id, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, who.id, id]);
      for (const [i, text] of pages.entries()) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)", [id, pid, i + 1, text]);
    };
    const ana = await person("Ana Ferreira", "self");
    await doc(ana, "Home Plus", "HP-20019", ["HOME PLUS SCHEDULE\nPolicy no. HP-20019\nInsured: Ana Ferreira\nPremium and payment details: see page 3\nPage 1 of 3"]);
    await test("a page pointed to for the premium that is not on file is named", async () => {
      const s = await summarisePremiums(id, ana);
      assert.match(s.note ?? "", /The total leaves out Home Plus: its premium is printed on page 3, which is not on file\./, s.note ?? "");
      assert.doesNotMatch(s.note ?? "", /only page/);
    });
    const ben = await person("Ben Ferreira", "spouse");
    await doc(ben, "Home Guard", "HG-5512", ["HOME GUARD SCHEDULE\nPolicy no. HG-5512\nInsured: Ben Ferreira\nContents: 80,000\nPage 1 of 2"]);
    await test("a copy that stops at page 1 of 2, with no pointer, says which page is on file", async () => {
      const s = await summarisePremiums(id, ben);
      assert.match(s.note ?? "", /The total leaves out Home Guard: no premium could be confirmed, and only page 1 of 2 is on file\./, s.note ?? "");
    });
    const cai = await person("Cai Ferreira", "child");
    await doc(cai, "Travel Lite", "TL-7781", ["TRAVEL LITE CERTIFICATE\nPolicy no. TL-7781\nInsured: Cai Ferreira\nPage 1 of 2", "Exclusions\nPage 2 of 2"]);
    await doc(cai, "Pet Cover", "PC-1102", ["PET COVER SCHEDULE\nPolicy no. PC-1102\nInsured: Cai Ferreira"]);
    await test("every page on file, or no printed count: the plain line, never a page claim", async () => {
      const s = await summarisePremiums(id, cai);
      assert.match(s.note ?? "", /no premium could be confirmed from the documents on file for them\./, s.note ?? "");
      assert.doesNotMatch(s.note ?? "", /only page|is not on file/, s.note ?? "");
    });
    const dev = await person("Dev Ferreira", "parent");
    await doc(dev, "Motor Cover", "MC-3301", ["MOTOR COVER SCHEDULE\nPolicy no. MC-3301\nInsured: Dev Ferreira\nPage 1 of 2", "Vehicle details\nPage 2 of 2"]);
    await doc(dev, "Motor Cover", "MC-3301", ["MOTOR COVER RENEWAL NOTICE\nPolicy no. MC-3301\nInsured: Dev Ferreira\nPage 1 of 2"]);
    await test("a complete schedule beside a partial notice of the same policy: the plain line (Critic on #1171)", async () => {
      const s = await summarisePremiums(id, dev);
      assert.match(s.note ?? "", /no premium could be confirmed from the documents on file for it\./, s.note ?? "");
      assert.doesNotMatch(s.note ?? "", /only page/, s.note ?? "");
    });
    const eli = await person("Eli Ferreira", "child");
    await doc(eli, "Escolar Seguro", "ES-4410", ["ESCOLAR SEGURO\nPóliza no. ES-4410\nAsegurado: Eli Ferreira\nPágina 1 de 3"]);
    await test("a Spanish copy that stops at page 1 of 3 says which page is on file (TE2 round 77 #3)", async () => {
      const s = await summarisePremiums(id, eli);
      assert.match(s.note ?? "", /The total leaves out Escolar Seguro: no premium could be confirmed, and only page 1 of 3 is on file\./, s.note ?? "");
    });
    const elf = await person("Elf Ferreira", "child");
    await doc(elf, "Okul Güvence", "OG-2210", ["OKUL GÜVENCE\nPoliçe no: OG-2210\nSigortalı: Elf Ferreira\nSayfa 1 / 3"]);
    await test("a Turkish copy that stops at page 1 of 3 (slash form) says which page is on file (TE2 round 78 #4)", async () => {
      const s = await summarisePremiums(id, elf);
      assert.match(s.note ?? "", /The total leaves out Okul Güvence: no premium could be confirmed, and only page 1 of 3 is on file\./, s.note ?? "");
    });
    const fen = await person("Fen Ferreira", "child");
    await doc(fen, "Home Shield", "HS-7710", ["HOME SHIELD SCHEDULE\nPolicy no. HS-7710\nInsured: Fen Ferreira\nPage 1/3/2026 issue"]);
    await test("a date printed after a page word is not a page count (Critic on #1190)", async () => {
      const s = await summarisePremiums(id, fen);
      assert.doesNotMatch(s.note ?? "", /only page/, s.note ?? "");
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`premium page missing (db): ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
