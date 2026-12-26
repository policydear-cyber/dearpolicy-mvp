/** A person an insurer's letter says has died: Home lists no gaps, Life stages no ages or stages to come (TE2 round 158 #4).
 * Made-up letters and names; the database part runs only against a disposable local PostgreSQL. No model call.
 *   npm run -s family:said-died-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dayOf } from "@/lib/policies/policy-dates";
import { personSaidDied, saysDied } from "@/lib/family/said-died";
import { askExamples, kindsStillAsked } from "@/lib/home/ask-examples";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const says = (text: string, who = "Omar Haddad") => saysDied([{ text }], who, dayOf("2026-12-25")!);

async function main() {
  await test("a letter that says so, as a fact", () => {
    for (const s of ["We are sorry for the loss of Omar Haddad, who died on 12/11/2026.", "We have accepted your claim for the death of Omar Haddad on 12/11/2026.", "We are saddened to learn of the death of your husband, Mr Omar Haddad.",
      "Please accept our condolences on the passing of Omar\nHaddad.", "This policy covered the late Mr. Omar Haddad.", "OMAR HADDAD PASSED AWAY ON 12 NOVEMBER 2026.", "Omar Haddad has sadly passed away.", "We are sorry for the loss of Omar Haddad, who died on 3 May 2026.", "Our condolences on the loss of your late husband Omar Haddad."]) assert.equal(says(s), true, s);
    assert.equal(says("We are sorry for the loss of Mary-Ann O’Neil.", "Mary-Ann O'Neil"), true);
  });
  await test("a rule, a condition, somebody else, a loss that is no death, or half a name says nothing", () => {
    for (const s of ["We will pay on the death of Omar Haddad.", "If Omar Haddad has died, please tell us.", "In the event of the death of Omar Haddad, we pay the sum assured.", "Upon the death of Omar Haddad the policy ends.",
      "We are sorry for the loss of Adam Omar Haddad.", "We are sorry for the loss of Omar Haddad Rahman.", "We are sorry for the loss of Omar.", "We are sorry for the loss of Omar Haddad's luggage.", "Claim for the late arrival of Omar Haddad.",
      "Omar Haddad has not died.", "Life assured: Omar Haddad. Death benefit: S$100,000.", "Dear Omar Haddad, we are sorry for the loss of your mother.", "Your late payment for Omar Haddad was received.",
      "Nadia Haddad, wife of Omar Haddad, died on 12/11/2026."]) assert.equal(says(s), false, s);
    assert.equal(says("We are sorry for the loss of Omar.", "Omar"), false, "one word is not enough to be sure who");
    assert.equal(saysDied([{ text: "Anything." }], null, 0), false);
  });
  await test("a living person named beside a death, an error, a question or a rule is never said to have died (Critic)", () => {
    for (const s of ["Policy owner: Omar Haddad\nDied on: 12/11/2026", "Nadia Haddad, joint owner with Omar Haddad, died on 12/11/2026.", "Your mother, survived by Omar Haddad, died on 12/11/2026.", "The insured, whose policy is owned by Omar Haddad, died on 12/11/2026.",
      "The son of Mr and Mrs Omar Haddad died on 12/11/2026.", "The wife of insured Omar Haddad died on 12/11/2026.", "We were told in error that Omar Haddad has died.", "We apologise for our letter saying Omar Haddad had died.", "Please confirm that Omar Haddad has died.",
      "No claim for the death of Omar Haddad has been made.", "A claim on the death of Omar Haddad pays S$100,000.", "Benefits stop after Omar Haddad has died.", "We are sorry for the loss of Omar Haddad, Jr.", "We are sorry for the loss of Omar Haddad baggage.",
      "Beneficiary on the death of Omar Haddad on 31/12/2050 or before.", "Beneficiary on the death of Omar Haddad on December 31, 2050."]) assert.equal(says(s), false, s);
    for (const s of ["Omar Haddad (NRIC S1234567A) died on 12/11/2026.", "Name of deceased: Omar Haddad", "Omar Haddad (deceased)", "Following the death of Omar Haddad on 12/11/2026, we have reviewed the policy.", "Omar Haddad, the life assured, died on 12/11/2026."]) assert.equal(says(s), true, s);
  });
  await test("the pages: no gaps, no ages or stages, and only questions a family still asks", () => {
    const home = readFileSync("app/page.tsx", "utf8"), life = readFileSync("app/life-stages/page.tsx", "utf8"), route = readFileSync("app/api/policies/life-stages/route.ts", "utf8");
    assert.equal((home.match(/saidDied=\{data\?\.saidDied===true\}/g) ?? []).length, 4, "the gaps, the paper named with no card, the policy dates, and the ask box");
    assert.match(readFileSync("components/home-not-found.tsx", "utf8"), /if\(saidDied\|\|/);
    assert.match(route, /dateOfBirth: saidDied \? null : loaded\.dateOfBirth/);
    assert.match(life, /\{data\.saidDied \? null : <>/);
    assert.match(life, /data\.age == null && !data\.saidDied/);
    const kinds = ["Hospitalisation", "Critical Illness", "Death", "Travel"];
    assert.deepEqual(askExamples("Omar", false, kindsStillAsked(kinds, true)), ["What does Omar’s hospital cover pay for?", "What does Omar’s cover pay on death?"]);
    assert.deepEqual(kindsStillAsked(kinds, false), kinds);
  });

  const url = process.env.DATABASE_URL ?? "";
  const db = process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url);
  if (db) {
    const { query } = await import("@/lib/db/client");
    const account = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household loss')", [account]);
    const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [account, name, rel])).rows[0].id;
    const nadia = await person("Nadia Haddad", "self"), omar = await person("Omar Haddad", "spouse");
    const doc = async (role: string, text: string, people: string[]) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,file_hash)
        VALUES($1,$2,$3,'Harbour Joint Life','Harbour Life','HL-1',$4,$4,'ready','scan_clean',true,$5,$6)`, [id, account, people[0], `${id}.pdf`, role, "sha256:" + id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
      for (const p of people) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, p, account]);
    };
    try {
      await test("only the insurer's own letter linked to that person says it, never a schedule or the other person's Home", async () => {
        await doc("personal_schedule", "The late Omar Haddad", [omar]);
        assert.equal(await personSaidDied(account, omar, "Omar Haddad"), false);
        await doc("insurer_letter", "We are sorry for the loss of Omar Haddad, who died on 12/11/2026.", [omar, nadia]);
        assert.equal(await personSaidDied(account, omar, "Omar Haddad"), true);
        assert.equal(await personSaidDied(account, nadia, "Nadia Haddad"), false);
        const other = await person("Omar  HADDAD", "child");
        assert.equal(await personSaidDied(account, omar, "Omar Haddad"), false, "two people of one name: which one is not known");
        await query("DELETE FROM family_members WHERE id=$1", [other]);
        assert.equal(await personSaidDied(account, omar, "Omar Haddad"), true);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [account]); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`said died: ${passed} passed, ${failures.length} failed${db ? "; database part ran" : "; database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)"}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
