/** Life stages and Premiums with nothing to show although the household's documents were read: they say so, and never
 * "No policies on file… Upload" or "nothing shows here" because of the unread ones (TE2 round 78 #3). Pure lines, source
 * pins, and the person's count through its SQL against a real, disposable PostgreSQL when one is set (skipped otherwise).
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:read-not-confirmed-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mayStillBeRead } from "@/lib/documents/upload-problems";
import * as E from "@/lib/documents/processing-errors";
import { noPremiumConfirmedLine, notReadWords, stillReadableCount, unreadUploadsWords } from "@/components/unread-uploads";
import { laterPremiumOnlyLine, noPremiumInDocumentsLine, readButNoDatesLine } from "@/lib/format/read-no-dates";
import { CORRESPONDENCE_ROLES, NO_PREMIUM_ROLES, PAYMENT_PAPER_ROLES, REFERENCE_PAPER_ROLES, mayPrintPolicyDates, mayPrintPremium } from "@/lib/documents/paper-kinds";
import { NON_COVER_ROLES, PAYMENT_ROLES } from "@/lib/documents/messy";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  await test("Premiums: a person whose only premium on file starts after today is told no current one was found (TE2 round 138 #1)", () => {
    assert.equal(laterPremiumOnlyLine("Wren"), "No current premium could be confirmed in Wren’s documents.");
    const page = readFileSync("app/records/page.tsx", "utf8");
    assert.ok(page.includes("const laterOnly=leftOutOnly&&p.laterOnly===true;"), "only when every premium left out starts later");
    assert.ok(page.includes('{laterOnly&&<p className="note premium-cost-line" data-testid="premium-later-only">{laterPremiumOnlyLine(person.display_name)}</p>}'));
  });
  await test("Premiums: read documents with no confirmed premium, alone and beside unread uploads", () => {
    assert.equal(noPremiumConfirmedLine(4, 0, false), "No premium could be confirmed in the 4 documents read so far.");
    assert.equal(noPremiumConfirmedLine(1, 0, true), "No premium could be confirmed in the document read so far.");
    assert.equal(noPremiumConfirmedLine(4, 2, false), "No premium could be confirmed in the 4 documents read so far, and 2 uploads haven’t been read yet. Documents shows what to do for each one.");
    assert.equal(noPremiumConfirmedLine(1, 1, true), "No premium could be confirmed in the document read so far, and 1 upload hasn’t been read yet. The household owner can see what to do for it.");
    // Unread uploads none of which waits for a password couldn't be read, as Documents says (TE2 round 142 #1).
    assert.equal(noPremiumConfirmedLine(1, 1, false, 0), "No premium could be confirmed in the document read so far, and 1 upload couldn’t be read. Documents shows what to do for it.");
    assert.equal(noPremiumConfirmedLine(4, 2, true, 0), "No premium could be confirmed in the 4 documents read so far, and 2 uploads couldn’t be read. The household owner can see what to do for each one.");
    assert.equal(noPremiumConfirmedLine(4, 2, false, 1), noPremiumConfirmedLine(4, 2, false), "one waiting for its password keeps 'hasn't been read yet'");
    assert.equal(notReadWords(1, 0), "couldn’t be read");
    assert.equal(notReadWords(1, 1), "hasn’t been read yet");
    assert.equal(notReadWords(3, 1), "haven’t been read yet");
    // The empty Coverage, benefits, Premiums and Life stages line says the same of broken files.
    assert.equal(unreadUploadsWords(1, false, 0), "Your upload couldn’t be read");
    assert.equal(unreadUploadsWords(2, false, 0), "2 of your uploads couldn’t be read");
    assert.equal(unreadUploadsWords(1, true, 0), "The household’s upload couldn’t be read");
    assert.equal(unreadUploadsWords(3, true, 0), "3 of the household’s uploads couldn’t be read");
    assert.equal(unreadUploadsWords(1, false, 1), "Your upload hasn’t been read yet");
    assert.equal(unreadUploadsWords(2, true, 1), "2 of the household’s uploads haven’t been read yet", "one waiting for its password keeps 'haven't been read yet'");
    // Which failed uploads can still be read: a PDF password, or a reading that stopped on DearPolicy's side.
    for (const e of [E.PDF_PASSWORD_REQUIRED_MESSAGE, E.PDF_PASSWORD_INCORRECT_MESSAGE, E.DOCUMENT_READING_SERVICE_MESSAGE, E.READING_LIMIT_REACHED_MESSAGE]) assert.equal(mayStillBeRead({ processing_status: "failed", processing_error: e }), true, e);
    for (const e of [E.INCOMPLETE_PDF_MESSAGE, E.UNOPENABLE_DOCUMENT_MESSAGE, E.UNREADABLE_DOCUMENT_MESSAGE, E.UNREADABLE_PHOTO_MESSAGE, E.DOCUMENT_READING_FAILED_MESSAGE, "Analysis stopped", null, undefined]) assert.equal(mayStillBeRead({ processing_status: "failed", processing_error: e }), false, String(e));
    assert.equal(mayStillBeRead({ processing_status: "ready", processing_error: E.READING_LIMIT_REACHED_MESSAGE }), false, "only a failed document");
    assert.equal(stillReadableCount([{ processing_status: "failed", processing_error: null }, { processing_status: "failed", processing_error: E.INCOMPLETE_PDF_MESSAGE }, { processing_status: "ready" }]), 0, "broken files are not counted as still readable (TE2 on PR 1378)");
    assert.equal(stillReadableCount([{ processing_status: "failed", processing_error: E.PDF_PASSWORD_REQUIRED_MESSAGE }, { processing_status: "failed", processing_error: E.READING_LIMIT_REACHED_MESSAGE }, { processing_status: "failed" }, { processing_status: "ready", processing_error: E.PDF_PASSWORD_REQUIRED_MESSAGE }]), 2);
    const lineSource = readFileSync("components/unread-uploads.tsx", "utf8");
    assert.ok(lineSource.includes("const next = stillReadableCount(policies);") && lineSource.includes("locked: stillReadableCount(d.policies), read:"), "the line and the Premiums note count the same uploads");
    assert.ok(lineSource.includes("{unreadUploadsWords(count, member, locked ?? count)}"), "until the list says how many wait for a password, the line keeps 'hasn't been read yet'");
    assert.ok(lineSource.indexOf("setLockedUnread(d.policies);") < lineSource.indexOf("setCount(noneRead"), "set before the count, so the line never swaps its wording");
    for (const line of [noPremiumConfirmedLine(4, 2, false), noPremiumConfirmedLine(4, 0, true)]) assert.doesNotMatch(line, /nothing shows here|Upload/);
  });
  await test("Life stages: a person whose read documents gave no dates", () => {
    assert.equal(readButNoDatesLine("Mehmet", 2), "Mehmet’s 2 documents are on file, but no end, premium or maturity date in them could be confirmed yet.");
    assert.equal(readButNoDatesLine("Elif", 1), "Elif’s document is on file, but no end, premium or maturity date in it could be confirmed yet.");
  });
  await test("which read papers count: never a letter, claim paper or wording; payment papers only for premiums (Critic on #1189)", async () => {
    assert.deepEqual([...PAYMENT_PAPER_ROLES].sort(), [...PAYMENT_ROLES].sort());
    for (const role of NON_COVER_ROLES) assert.ok(CORRESPONDENCE_ROLES.includes(role), role);
    const { NOT_A_POLICY_ROLES } = await import("@/lib/family/opening-person");
    for (const role of NOT_A_POLICY_ROLES) assert.equal(mayPrintPolicyDates(role), false, role);
    const fact = readFileSync("lib/documents/fact-check.ts", "utf8");
    const reference = JSON.parse("[" + (/const REFERENCE_ROLE_SET = new Set\(\[([^\]]*)\]\)/.exec(fact)?.[1] ?? "") + "]") as string[];
    assert.ok(reference.length > 3);
    assert.deepEqual([...REFERENCE_PAPER_ROLES].sort(), reference.sort());
    for (const role of [null, undefined, "personal_schedule", "certificate"]) { assert.equal(mayPrintPolicyDates(role), true); assert.equal(mayPrintPremium(role), true); }
    for (const role of ["policy_wording", "product_summary", "brochure", "claim_decision", "insurer_letter", "claim_form"]) { assert.equal(mayPrintPolicyDates(role), false, role); assert.equal(mayPrintPremium(role), false, role); }
    assert.equal(mayPrintPremium("premium_receipt"), true); assert.equal(mayPrintPolicyDates("premium_receipt"), false);
  });
  await test("Premiums, one person: read documents that confirmed no premium are named, not 'No premium found yet' (TE2 round 79 #5)", () => {
    assert.equal(noPremiumInDocumentsLine("Minh Anh", 2), "No premium could be confirmed in Minh Anh’s 2 documents.");
    assert.equal(noPremiumInDocumentsLine("Hoa", 1), "No premium could be confirmed in Hoa’s document.");
    const route = readFileSync("app/api/premiums/summary/route.ts", "utf8");
    assert.match(route, /const read = asksToUpload\(premiums\) \? await personDocumentsRead\(accountId, m\.id, NO_PREMIUM_ROLES\)\.catch\(\(\) => 0\) : 0;/);
    for (const role of NO_PREMIUM_ROLES) assert.equal(mayPrintPremium(role), false, role);
    assert.ok(!NO_PREMIUM_ROLES.includes("premium_receipt"));
  });
  await test("the pages use them before any unread or upload line, and the upload button waits for no read document", () => {
    const records = readFileSync("app/records/page.tsx", "utf8"), life = readFileSync("app/life-stages/page.tsx", "utf8"), route = readFileSync("app/api/policies/life-stages/route.ts", "utf8");
    assert.ok(records.includes('<p data-testid="no-premiums-next-step">{heldReading?<span data-testid="premiums-still-reading">{stillReadingUploadsLine(readingDocs,!isOwner)}</span>:readDocs?noPremiumConfirmedLine(readDocs,unread??0,!isOwner,counts?.locked??unread??0):unread?<UnreadUploadsLine'));
    assert.ok(records.includes('{isOwner&&unread!==undefined&&!unread&&!readDocs&&!readingDocs&&<Link href="/policies" className="button primary">'));
    assert.ok(life.includes(': data.onFile ? <span data-testid="life-read-no-dates">{readButNoDatesLine(data.member!.name ?? "This person", data.onFile)}</span> : notRead ? <span data-testid="life-not-read">'));
    assert.ok(life.includes('</span> : unread ? <UnreadUploadsLine'), "the household's unread uploads keep their line");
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
      const c = await person("Person C");
      await doc(c, "ready", "policy_wording"); await doc(c, "ready", "product_summary"); await doc(c, "ready", "premium_receipt");
      await test("only the person's own read documents that can hold cover are counted", async () => {
        assert.equal(await personDocumentsRead(id, a), 2);
        assert.equal(await personDocumentsRead(id, b), 0, "a document not linked to them is not theirs");
        assert.equal(await personDocumentsRead(id, c), 0, "only a wording, summary and receipt: they keep the upload ask");
        assert.equal(await personDocumentsRead(id, c, NO_PREMIUM_ROLES), 1, "for Premiums the receipt counts; the wording and summary don't");
        assert.equal(await personDocumentsRead(id, a, NO_PREMIUM_ROLES), 2, "the claim receipt never counts");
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
