/** TE2 round 19, item 7: "Is Wei Ming covered for hospital stays?" got "There are no policies on file for you yet. Upload…"
 * while that person's schedule was on file and still being read. People are linked to a document only when its reading
 * finishes, so the chat's per-person document list (documentsByPerson) saw nothing. A document uploaded for a person and
 * not yet read now counts as theirs, so the sentence says it is still being read (or locked, or couldn't be read). An
 * upload whose person was "Not sure" stays nobody's, and a read document with no link stays out, as before.
 * Made-up household, disposable PostgreSQL, no model call.
 *
 * Refuses to run unless DEARPOLICY_DISPOSABLE_DB=1 and DATABASE_URL points at localhost; deletes only what it creates.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run chat:unread-not-none-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("unread not none: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
const ACCOUNT = randomUUID();
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  const { query } = await import("@/lib/db/client");
  const { documentsByPerson, noPoliciesSentence } = await import("@/lib/chat/household-status");
  const { noteOwnerUnsure } = await import("@/lib/policies/upload-owner");
  const { PDF_PASSWORD_REQUIRED_MESSAGE } = await import("@/lib/documents/processing-errors");
  await query("INSERT INTO accounts(id,name) VALUES($1,$2)", [ACCOUNT, "Test household unread"]);
  const person = async (name: string, relationship: string) => ({ id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id::text AS id", [ACCOUNT, name, relationship])).rows[0].id, display_name: name, preferred_name: null, relationship });
  async function doc(member: string, file: string, status: string, error: string | null = null, link = false) {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,processing_status,processing_stage,processing_error,quarantine_status)
      VALUES($1,$2,$3,$4,$5,$6,$6,$7,'scan_clean')`, [id, ACCOUNT, member, file, `test/${id}`, status, error]);
    if (link) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [id, member, ACCOUNT]);
    return id;
  }
  try {
    const me = await person("Rangi Whakatāne", "self");
    const sis = await person("Ilse Brandvold", "sister");
    const kid = await person("Tomás Okafor", "son");
    const gran = await person("Hiroko Vance", "mother");
    await doc(me.id, "Hearthstone Health schedule.pdf", "extracting");
    await doc(sis.id, "Fjord Mutual certificate.pdf", "failed", PDF_PASSWORD_REQUIRED_MESSAGE);
    const unsure = await doc(kid.id, "Unclaimed upload.pdf", "extracting");
    await noteOwnerUnsure(ACCOUNT, unsure);
    await doc(gran.id, "Placeholder letter.pdf", "ready");
    const docs = await documentsByPerson(ACCOUNT, [me, sis, kid, gran] as never);

    await test("a schedule uploaded for you and still being read is yours, and the sentence says so", () => {
      assert.deepEqual((docs.get(me.id) ?? []).map((d) => d.status), ["processing"]);
      const said = noPoliciesSentence(me as never, docs.get(me.id) ?? []);
      assert.match(said, /The only document on file for you, “Hearthstone Health schedule\.pdf”, couldn’t be read yet because it is still being read\. Ask again in a few minutes\./);
      assert.doesNotMatch(said, /no policies on file/i);
    });
    await test("a locked upload not linked to anyone yet is the chosen person's, and says it is locked", () => {
      assert.deepEqual((docs.get(sis.id) ?? []).map((d) => d.status), ["password"]);
      assert.match(noPoliciesSentence(sis as never, docs.get(sis.id) ?? []), /password-protected/);
    });
    await test("a \"Not sure\" upload stays nobody's, and a read document nobody is linked to stays out", () => {
      assert.equal((docs.get(kid.id) ?? []).length, 0);
      assert.equal((docs.get(gran.id) ?? []).length, 0);
      assert.match(noPoliciesSentence(kid as never, []), /There are no policies on file for Tomás Okafor yet/);
    });
    await test("the household inventory lists an unread upload once, under its person, not again as unlinked", async () => {
      const { householdDocuments } = await import("@/lib/rag2/inventory");
      const inv = await householdDocuments(ACCOUNT);
      const mine = inv.people.find((p) => p.id === me.id)?.documents.map((d) => d.filename) ?? [];
      assert.deepEqual(mine, ["Hearthstone Health schedule.pdf"]);
      assert.deepEqual(inv.unlinked.map((d) => d.filename).sort(), ["Placeholder letter.pdf", "Unclaimed upload.pdf"]);
    });
    await test("a linked document is listed once, not again as an unlinked upload", async () => {
      await doc(me.id, "Second schedule.pdf", "extracting", null, true);
      const again = await documentsByPerson(ACCOUNT, [me] as never);
      assert.deepEqual((again.get(me.id) ?? []).map((d) => d.filename), ["Hearthstone Health schedule.pdf", "Second schedule.pdf"]);
    });
  } finally {
    await query("DELETE FROM policy_members WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM policies WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM family_members WHERE account_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
  console.log(`unread not none: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.log("  FAIL " + f); process.exitCode = 1; }
  process.exit();
}
void main();
