/** A renewal notice's unnamed rider premium takes the rider name the same policy's earlier schedule printed (TE2 LOW on
 * #1332). Runs the real earlierRiderNames lookup against a real, disposable PostgreSQL for a made-up household:
 *   - the schedule's rider premium row of the same policy number and insurer is found (spacing in the number ignored);
 *   - another policy number, another insurer, another household, a deleted document and the renewal's own rows never count;
 *   - only rows written as rider premiums count, never the plan's own premium.
 * No real household or insurer; no model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s premiums:renewal-rider-name-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("renewal rider name: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

async function main() {
  const { query } = await import("@/lib/db/client");
  const { earlierRiderNames, earlierRiderName, printedPremiumTable } = await import("@/lib/rag/ingest");
  let n = 0;
  async function household() {
    const id = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, "Test household rider"]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Member A','self') RETURNING id", [id])).rows[0].id;
    return { id, member };
  }
  async function doc(h: { id: string; member: string }, number: string, insurer = "Example Health Co", state = "active") {
    const pid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,file_hash,lifecycle_state)
      VALUES($1,$2,$3,'Example Shield Plan A',$4,$5,'Hospitalisation',$6,$6,'ready','scan_clean',true,'personal_schedule',$7,$8)`, [pid, h.id, h.member, insurer, number, `${pid}.pdf`, "sha256:" + pid, state]);
    return pid;
  }
  async function premium(h: { id: string; member: string }, pid: string, number: string, product: string, rider: boolean, insurer = "Example Health Co") {
    await query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,notes)
      VALUES($1,$2,$3,$4,$5,$6,420,'SGD','Yearly',$2,$7)`, [h.id, pid, h.member, insurer, product, number, rider ? "Rider premium printed on the schedule of Example Shield Plan A" : null]);
  }
  const h = await household();
  const schedule = await doc(h, "EX 1234567");
  await premium(h, schedule, "EX 1234567", "Example Co-pay Rider", true);
  await premium(h, schedule, "EX 1234567", "Example Shield Plan A", false);
  const renewal = await doc(h, "EX1234567");
  await premium(h, renewal, "EX1234567", "Rider of Example Shield Plan A", true);
  // Noise that must never count.
  const other = await doc(h, "EX7654321"); await premium(h, other, "EX7654321", "Other Cash Rider", true);
  const otherInsurer = await doc(h, "EX1234567", "Another Insurer Ltd"); await premium(h, otherInsurer, "EX1234567", "Another Cash Rider", true, "Another Insurer Ltd");
  const deleted = await doc(h, "EX1234567", "Example Health Co", "soft_deleted"); await premium(h, deleted, "EX1234567", "Deleted Cash Rider", true);
  const h2 = await household();
  const elsewhere = await doc(h2, "EX1234567"); await premium(h2, elsewhere, "EX1234567", "Elsewhere Cash Rider", true);

  const names = await earlierRiderNames(h.id, renewal, "EX1234567", "example health co");
  assert.deepEqual(names, ["Example Co-pay Rider"]); n++;
  const page = printedPremiumTable("Renewal notice\nRider premium: S$468.00 per year\nTotal premium: S$1,380.00", 1380, "Example Shield Plan A").riders;
  assert.equal(earlierRiderName(page, names), "Example Co-pay Rider"); n++;
  // Another policy number finds only its own rider.
  assert.deepEqual(await earlierRiderNames(h.id, renewal, "EX7654321", "Example Health Co"), ["Other Cash Rider"]); n++;
  // The schedule itself sees the renewal's plan-named row, which never names anything.
  const fromSchedule = await earlierRiderNames(h.id, schedule, "EX1234567", "Example Health Co");
  assert.deepEqual(fromSchedule, ["Rider of Example Shield Plan A"]); n++;
  assert.equal(earlierRiderName(page, fromSchedule), null); n++;
  // A second named rider on file: no guess.
  await premium(h, schedule, "EX 1234567", "Example Hospital Cash Rider", true);
  assert.equal(earlierRiderName(page, await earlierRiderNames(h.id, renewal, "EX1234567", "Example Health Co")), null); n++;
  console.log(`renewal-rider-name-test: ${n} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
