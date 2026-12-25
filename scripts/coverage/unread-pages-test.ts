/** Coverage says which pages of a read document could not be read (TE2 round 173). Made-up documents; the route part uses a
 * disposable PostgreSQL, where each household it makes has its own random id and is left in place. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:unread-pages-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { DOCUMENT_READ_IN_PART_MESSAGE, notedUnreadPages, notReadPagesNote, unreadablePagesNote, withPageNotes } from "@/lib/documents/processing-errors";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
  for (const pages of [[2], [2, 3], [2, 5, 11]]) {
    await test(`unreadable ${pages}`, () => assert.deepEqual(notedUnreadPages(unreadablePagesNote(pages)), pages));
    await test(`not read yet ${pages}`, () => assert.deepEqual(notedUnreadPages(notReadPagesNote(pages)), pages));
  }
  await test("both notes behind a lead", () => assert.deepEqual(notedUnreadPages(withPageNotes(DOCUMENT_READ_IN_PART_MESSAGE, [unreadablePagesNote([4]), notReadPagesNote([2, 6])])), [2, 4, 6]));
  for (const message of [null, "", DOCUMENT_READ_IN_PART_MESSAGE, "Page 2 was read."]) await test(`no page named: ${message}`, () => assert.deepEqual(notedUnreadPages(message), []));

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("unread pages: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    const { query } = await import("@/lib/db/client");
    const { GET } = await import("@/app/api/benefit-table/route");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const coverage = async (message: string | null, letterMessage: string | null = null) => {
      const id = randomUUID(), user = randomUUID();
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household unread pages')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
      const doc = async (role: string, name: string, text: string, note: string | null) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,processing_message,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
          VALUES($1,$2,$3,$4,'Example Life Co','KC-40-19944',$5,$5,'ready',$6,'scan_clean',true,$7,95)`, [pid, id, member, name, `${pid}.pdf`, note, role]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        return pid;
      };
      const line = "Critical illness benefit: S$150,000";
      const pid = await doc("personal_schedule", "Kite Critical Care", `Policy Schedule\nKite Critical Care\nPolicy Number: KC-40-19944\nInsured person: Noor Aziz\n${line}`, message);
      const reading = { document: { kind: "personal_proof", product: "Kite Critical Care", insurer: "Example Life Co", namedPeople: ["Noor Aziz"], plan: null, periodFrom: null, periodTo: null },
        covers: [{ person: "Noor Aziz", product: "Kite Critical Care", cover: "Critical illness", plan: null, riderOf: null, policyNumber: "KC-40-19944", sumInsured: 150000, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: line }], benefits: [] };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document: reading, pages: [] }), PROMPT_VERSION]);
      if (letterMessage) await doc("insurer_letter", "Kite letter", "Dear Noor Aziz,\nThank you.", letterMessage);
      const data = await (await GET(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      return renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    };
    await test("the pages are named and the cover stays", async () => {
      const shown = await coverage(unreadablePagesNote([2, 3]));
      assert.match(shown, /One document was read only in part\. ?Kite Critical Care \(pages 2 and 3 not read\)\. Benefits on those pages aren’t shown here\./, shown); assert.match(shown, /S\$150,000/);
    });
    await test("one page not read yet", async () => assert.match(await coverage(withPageNotes(DOCUMENT_READ_IN_PART_MESSAGE, [notReadPagesNote([2])])), /Kite Critical Care \(page 2 not read\)\. Benefits on that page aren’t shown here\./));
    await test("a document read in full says nothing", async () => assert.doesNotMatch(await coverage(null), /not read\)|read only in part/));
    await test("a letter's unread page is no missing benefit", async () => assert.doesNotMatch(await coverage(null, unreadablePagesNote([2])), /read only in part/));
  }
  if (failures.length) console.error(failures.join("\n\n"));
  console.log(`unread pages: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
