/** Life stages and Premiums with nothing to show although the household's documents were read: they say so, and never
 * "No policies on file… Upload" or "nothing shows here" because of the unread ones (TE2 round 78 #3). Pure lines, source
 * pins, and the person's count through its SQL against a real, disposable PostgreSQL when one is set (skipped otherwise).
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:read-not-confirmed-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { noPremiumConfirmedLine } from "@/components/unread-uploads";
import { readButNoDatesLine } from "@/lib/format/read-no-dates";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  await test("Premiums: read documents with no confirmed premium, alone and beside unread uploads", () => {
    assert.equal(noPremiumConfirmedLine(4, 0, false), "No premium could be confirmed in the 4 documents read so far.");
    assert.equal(noPremiumConfirmedLine(1, 0, true), "No premium could be confirmed in the document read so far.");
    assert.equal(noPremiumConfirmedLine(4, 2, false), "No premium could be confirmed in the 4 documents read so far, and 2 uploads haven’t been read yet. Documents shows what to do for each one.");
    assert.equal(noPremiumConfirmedLine(1, 1, true), "No premium could be confirmed in the document read so far, and 1 upload hasn’t been read yet. The household owner can see what to do for it.");
    for (const line of [noPremiumConfirmedLine(4, 2, false), noPremiumConfirmedLine(4, 0, true)]) assert.doesNotMatch(line, /nothing shows here|Upload/);
  });
  await test("Life stages: a person whose read documents gave no dates", () => {
    assert.equal(readButNoDatesLine("Mehmet", 2), "Mehmet’s 2 documents are on file, but no end, premium or maturity date in them could be confirmed yet.");
    assert.equal(readButNoDatesLine("Elif", 1), "Elif’s document is on file, but no end, premium or maturity date in it could be confirmed yet.");
  });
  await test("the pages use them before any unread or upload line, and the upload button waits for no read document", () => {
    const records = readFileSync("app/records/page.tsx", "utf8"), life = readFileSync("app/life-stages/page.tsx", "utf8"), route = readFileSync("app/api/policies/life-stages/route.ts", "utf8");
    assert.ok(records.includes('<p data-testid="no-premiums-next-step">{readDocs?noPremiumConfirmedLine(readDocs,unread??0,!isOwner):unread?<UnreadUploadsLine'));
    assert.ok(records.includes('{isOwner&&unread!==undefined&&!unread&&!readDocs&&<Link href="/policies" className="button primary">'));
    assert.ok(life.includes(': data.onFile ? <span data-testid="life-read-no-dates">{readButNoDatesLine(data.member!.name ?? "This person", data.onFile)}</span> : unread ?'));
    assert.ok(life.indexOf("data.onFile ?") < life.indexOf("No policies on file for"), "before the upload ask");
    assert.match(route, /const onFile = loaded\.memberId && !stages\.policies\.length \? await personDocumentsRead\(ctx\.householdId, loaded\.memberId\) : 0;/);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query } = await import("@/lib/db/client");
    const { personDocumentsRead } = await import("@/lib/policies/person-documents-read");
    const id = randomUUID();
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household read not confirmed')", [id]);
      const person = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'self') RETURNING id", [id, name])).rows[0].id;
      const doc = async (who: string, status: string, role: string | null, linked = true) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_type,original_filename,storage_key,processing_status,quarantine_status,document_role)
          VALUES($1,$2,$3,'Example Cover','Example Insurer','Life',$4,$4,$5,'scan_clean',$6)`, [pid, id, who, `${pid}.pdf`, status, role]);
        if (linked) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, who, id]);
      };
      const a = await person("Person A"), b = await person("Person B");
      await doc(a, "ready", null); await doc(a, "ready", "personal_schedule"); await doc(a, "failed", null); await doc(a, "ready", "claim_receipt"); await doc(a, "processing", null);
      await doc(b, "ready", null, false);
      await test("only the person's own read documents that can hold cover are counted", async () => {
        assert.equal(await personDocumentsRead(id, a), 2);
        assert.equal(await personDocumentsRead(id, b), 0, "a document not linked to them is not theirs");
      });
    } finally {
      await query("DELETE FROM policy_members WHERE account_id=$1", [id]).catch(() => undefined);
      await query("DELETE FROM policies WHERE account_id=$1", [id]).catch(() => undefined);
      await query("DELETE FROM family_members WHERE account_id=$1", [id]).catch(() => undefined);
      await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  } else console.log("read not confirmed (db part): skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`read not confirmed: ${passed} passed`);
  process.exit(0);
}
void main();
