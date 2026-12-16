/** Who a document still being read is for, run against a real, disposable PostgreSQL (Critic, PR 909): a document linked
 * to people is theirs only; one linked to no one is its upload owner's; a "Not sure" upload is no one's. Made-up households,
 * no model call, no network.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s benefit-table:person-reading-db-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("person reading db: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}

async function main() {
  const { query } = await import("@/lib/db/client");
  const { readingLinksSql } = await import("@/lib/benefit-table/person-reading-sql");
  const { UNSURE_KEY } = await import("@/lib/policies/upload-owner");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [id, "Test household still reading"]);
    const person = async (n: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'other') RETURNING id", [id, n])).rows[0].id;
    const first = await person("Ann Example"), second = await person("Ben Example");
    const doc = async (owner: string, members: string[], unsure = false) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,quarantine_status,reading_cache)
        VALUES($1,$2,$3,'Test Plan',$4,$4,'processing','scan_clean',$5::jsonb)`, [pid, id, owner, `${pid}.pdf`, JSON.stringify(unsure ? { [UNSURE_KEY]: true } : {})]);
      for (const m of members) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
      return pid;
    };
    const ownUpload = await doc(second, []), notSure = await doc(first, [], true), linkedElsewhere = await doc(first, [second]);
    const links = async (cache: boolean) => (await query<{ doc: string; member: string }>(readingLinksSql(cache), [id, [ownUpload, notSure, linkedElsewhere]])).rows
      .map((r) => `${r.doc === ownUpload ? "own" : r.doc === notSure ? "notSure" : "linked"}:${r.member === first ? "first" : "second"}`).sort();
    assert.deepEqual(await links(true), ["linked:second", "own:second"], "a Not sure upload is no one's; a linked document is not also its upload owner's");
    assert.deepEqual(await links(false), ["linked:second"], "without the cache column, upload owners are not used");
    console.log("ok - person reading db: 2 checks");
  } finally {
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
