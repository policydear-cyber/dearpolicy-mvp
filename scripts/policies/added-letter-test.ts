/** A letter saying one person is now covered, on that person's own Home until their schedule comes (TE2 round 196 #1).
 * Made-up people and policies; the database part runs only against a disposable local PostgreSQL. No model call.
 *   npm run -s policies:added-letter-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { notAPolicyLine } from "@/lib/home/documents-on-file";
import { addedLettersFor, addedSentence, addedTakenBack } from "@/lib/policies/added-letter";
import { letterAskLine } from "@/lib/policies/lapse-notice-line";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const SAID = "Pia Lund is now covered under your policy from 12 December 2026.";
const read = (text: string, names = ["Pia Lund", "Pia"]) => addedSentence([{ text }], names);

async function main() {
  await test("the sentence that says so, whole", () => {
    assert.equal(read(`Dear Tor Lund\n${SAID}\nYour new premium is S$121.00 a month from 1 January 2027.\nA new schedule will follow.`), SAID);
    for (const s of ["Pia Lund has been added to your policy with effect from 12/12/2026.", "We have added Pia Lund to your policy from 12 December 2026.", "We are pleased to confirm that Pia Lund is covered under your Harbour Family policy from 12 Dec 2026.",
      "Pia is now insured on your plan from 12/12/2026.", "Your baby Pia Lund is covered from 12 December 2026.", "We have added your new baby Pia Lund to your policy from 12/12/2026.", "Pia Lund is now covered under policy".replace("under policy", "under your policy HF-330018 from 12/12/2026."), "Pia Lund is now covered\nunder your policy from 12 December 2026."]) assert.equal(read(s), s.replace("\n", " "), s);
  });
  await test("as they asked, and as a named rider or driver (TE2 rounds 213 and 215)", () => {
    for (const s of ["As you asked, we have added Pia Lund to your home plan from 1 January 2027.", "At your request, we have added Pia Lund to your policy from 1 January 2027.", "As you asked, we have added Pia Lund as a named rider from 5 January 2027.", "Pia Lund has been added as a named driver on your car policy from 5 January 2027."]) assert.equal(read(s), s, s);
    for (const s of ["We have added Pia Lund as a beneficiary from 5 January 2027.", "We have added Pia Lund as a contact person to your policy from 5 January 2027.", "We have added Tor Lund as a named rider from 5 January 2027.", "We have added Pia Lund as a named rider.", "We have added Pia Lund to our mailing list from 5 January 2027."]) assert.equal(read(s), null, s);
  });
  await test("a letter answering their request still says it", () => {
    for (const before of ["You asked us to add your baby.", "We refer to your request dated 14 December 2026.", "Thank you for your application.", "We have approved your request."]) assert.equal(read(`${before}\n${SAID}`), SAID, before);
  });
  await test("nor does an ordinary next sentence hide it (Critic)", () => {
    for (const after of ["Please do not reply to this letter.", "You do not need to do anything about this.", "We cannot refund this premium if you cancel.", "This does not change your excess."]) assert.equal(read(`${SAID}\n${after}`), SAID, after);
  });
  await test("never a condition, a refusal, another person, or a sentence the next one limits", () => {
    for (const s of ["Pia Lund will be covered under your policy from 12/12/2026 once we receive the premium.", "If you agree, Pia Lund is covered under your policy from 12/12/2026.", "Pia Lund is not covered under your policy from 12/12/2026.", "Pia Lund is covered only for accidents under your policy from 12/12/2026.",
      "Tor Lund is now covered under your policy from 12 December 2026.", "Your baby is now covered under your policy from 12 December 2026.", "Your baby Tor Lund is covered from 12 December 2026.", "Your daughter Pia Lund has been enrolled from 12 January 2027.", "Pia Lund has been added from 12 January 2027.", "Pia Lund is now covered under your policy.", `${SAID}\nThis is subject to a medical check.`, `${SAID}\nThis does not change your excess but is subject to a medical check.`, `${SAID} However, the cover does not apply unless you return the form.`,
      `${SAID}\nPia Lund is now covered under your policy from 1 January 2027.`,
      `You asked us to confirm:\n${SAID}`, `You asked whether the cover has started.\n${SAID}`, `${SAID}\nWe cannot agree to this.`, `${SAID}\nWe are unable to accept your request.`]) assert.equal(read(s), null, s);
  });
  await test("never when the same letter ends it (Critic)", () => {
    for (const s of ["Pia Lund was covered under your policy from 12/12/2020.", `${SAID}\nHer cover ended on 20 December 2026.`, `${SAID}\nWe cancelled this policy on 20/12/2026.`, `${SAID}\nYour policy HF-330018 has lapsed.`, `${SAID}\nCover for Pia Lund ended on 20 December 2026.`]) assert.equal(read(s), null, s);
    for (const s of [`${SAID}\nYour policy renews on 1 January 2028.`, `${SAID}\nA pre-existing condition is not covered.`, "Pia Lund was added to your policy from 12/12/2026."]) assert.ok(read(s), s);
  });
  await test("what takes it back", () => {
    const back = (s: string) => addedTakenBack([{ text: s }], ["Pia Lund", "Pia"]);
    for (const s of ["We are unable to add Pia Lund to your policy.", "Cover for Pia Lund ended on 20/12/2026.", "Pia Lund has been removed from your policy."]) assert.equal(back(s), true, s);
    for (const s of ["Cover for Tor Lund ended on 20/12/2026.", SAID, "Your annual statement is enclosed."]) assert.equal(back(s), false, s);
  });
  await test("what Home says: the letter's words, and to upload the schedule when it comes", () => {
    assert.equal(letterAskLine("Harbour Family", SAID, "Tor Lund"), `The insurer\u2019s letter to Tor Lund about Harbour Family says: \u201c${SAID}\u201d`);
    assert.deepEqual(notAPolicyLine("Pia Lund", 1, false, true, true), { text: "Pia Lund\u2019s schedule or certificate is not on file yet. ", upload: "Upload it when it comes to see what covers Pia Lund." });
    assert.deepEqual(notAPolicyLine("Pia Lund", 1, false, false, true), { text: "Pia Lund\u2019s schedule or certificate is not on file yet. ", upload: null });
    const route = readFileSync("app/api/dashboard/route.ts", "utf8");
    assert.ok(route.includes("if(!Number(active.cover_count))babyLetters.push(...(await addedLettersFor(accountId,active.id)"), "only while no schedule is on file");
  });

  const url = process.env.DATABASE_URL ?? "", db = process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url);
  if (db) {
    const { query } = await import("@/lib/db/client");
    const account = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household added letter')", [account]);
    const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [account, name, rel])).rows[0].id;
    const letter = async (text: string, who: string[]) => {
      const id: string = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,file_hash)
        VALUES($1,$2,$3,'Harbour Family','Harbour Life','HF-330018',$4,$4,'ready','scan_clean',true,'insurer_letter',$5)`, [id, account, who[0], `${id}.pdf`, "sha256:" + id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
      for (const w of who) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, w, account]);
      return id;
    };
    try {
      await test("the person's own Home only, once, until a later letter takes it back", async () => {
        const tor = await person("Tor Lund", "self"), pia = await person("Pia Lund", "child"), id = await letter(`Date: 14/12/2026\nDear Tor Lund\n${SAID}`, [tor, pia]);
        assert.deepEqual(await addedLettersFor(account, pia), [{ documentId: id, title: "Harbour Family", sentence: SAID, to: "Tor Lund", added: true }]);
        assert.deepEqual(await addedLettersFor(account, tor), []);
        await letter("Date: 01/12/2026\nWe are unable to add Pia Lund to your policy.", [tor, pia]);
        assert.equal((await addedLettersFor(account, pia)).length, 1, "an older letter takes nothing back");
        await letter("Date: 20/12/2026\nPia Lund has been removed from your policy.", [tor, pia]);
        assert.deepEqual(await addedLettersFor(account, pia), []);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [account]); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`added letter: ${passed} passed, ${failures.length} failed${db ? "; database part ran" : "; database part skipped"}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
