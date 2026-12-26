/** Home quotes what an insurer's letter tells a household expecting a baby: until when after the birth the baby can be added,
 * and that maternity benefits will not have started by the due day (TE2 round 185 #2). Invented names; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:expecting-letter-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expectingLetterOf, expectingLettersFor, saysBabyAdded } from "@/lib/policies/expecting-letter";
import { dayOf } from "@/lib/policies/policy-dates";

const TODAY = dayOf("2026-12-25")!;
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const of = (...lines: string[]) => expectingLetterOf([{ text: ["Harbour Life", "Dear Nadia Haddad,", ...lines].join("\n") }]);
const MAY = "You can add your baby to this policy from birth.", TELL = "Please tell us within 30 days of the birth.", DUE = "Your baby is due on 20/02/2027, so your maternity benefits will not have started by then.";

async function main() {
  await test("the deadline after the birth, in the letter's own words", () => {
    assert.equal(of(MAY, TELL).add?.sentence, `${MAY} ${TELL}`); assert.equal(of(MAY, TELL).add?.days, 30);
    for (const s of ["To add your baby, please tell us within 30 days of the birth.", "If you wish to add your baby to your policy, please contact us within 60 days of your baby's birth.", "You must add your newborn within 30 days after the date of birth.", "Please notify us within 4 weeks of the birth to add your baby to this policy.", "You can apply to add your baby within 3 months of birth.".replace("of birth", "of the birth"), "Please tell us about your baby within 30 days of the birth.",
      "To add your newborn to the policy, please contact us within 30 days of birth.", "Your baby must be added within 30 days of birth.", "To cover your baby, send us the birth certificate within 30 days of the birth."]) assert.equal(of(s).add?.sentence, s, s);
  });
  await test("nothing for a rule about something else, or a sentence that is bounded", () => {
    for (const l of [[TELL], ["Please submit your maternity claim within 30 days of the birth."], ["Your baby is covered within 30 days of the birth."], [MAY], ["You need not tell us about your baby within 30 days of the birth."], ["If you have not told us, please tell us about your baby within 30 days of the birth."], [MAY, "Our office is closed.", TELL],
      [MAY, TELL, "This applies only if your policy has been in force for 10 months."], ["Please add your baby within 30 days of the birth.", "You must add your baby within 60 days of the birth."], ["Please tell us within 30 days of the birth of any change."], ["Your baby must be added within 30 days of birth unless you have family cover."], ["Newborns are covered within 30 days of birth."], ["Please send us the birth certificate within 30 days of birth."], ["To claim, send us the birth certificate within 30 days of birth."], ["You can no longer add your baby to this policy.", TELL]]) assert.equal(of(...l).add, null, l.join(" / "));
  });
  await test("a rule for any newborn is said only in a letter to one expecting a baby (Critic)", () => {
    const N = "Newborns can be added within 30 days of birth.";
    for (const l of ["Thank you for renewing your policy.", "Your premium is due on 20/02/2027."]) assert.equal(of(l, N).add, null, l);
    for (const l of ["Your baby is due on 20/02/2027.", "Congratulations on your pregnancy."]) assert.equal(of(l, N).add?.sentence, N, l);
  });
  await test("a maternity benefit that will not have started by the due day", () => {
    assert.deepEqual(of(DUE).notStarted, { sentence: DUE, byText: "20/02/2027", day: dayOf("2027-02-20") });
    for (const s of ["Your baby is due around 20 February 2027 and your maternity cover will not start before then.", "Your baby is due on 20/02/2027, which means your maternity benefits won't be payable by then.", "Your maternity cover will not have started when your baby is due on 20/02/2027.", "Your maternity benefits start on 1 September 2027, after your baby is due."]) assert.equal(of(s).notStarted?.sentence, s, s);
    for (const l of [["Your baby is due on 20/02/2027, so your maternity benefits will have started by then."], ["Your maternity benefits start on 1 September 2027."], ["Your maternity benefits start on 1 January 2027, before your baby is due."], ["Your baby is due on 20/02/2027, so your maternity benefits will not have started by then unless you upgrade."], ["Your baby is due on 20/02/2027."], [DUE, "Your baby is due on 01/03/2027."], [DUE, "However, this does not apply if you had cover before."]]) assert.equal(of(...l).notStarted, null, l.join(" / "));
  });
  await test("a later letter that says the baby is on the policy", () => {
    for (const s of ["Your baby has been added to your policy.", "We have now added your baby to the policy.", "Your newborn is now covered."]) assert.equal(saysBabyAdded([{ text: s }]), true, s);
    for (const s of ["Your baby has not been added.", "Once your baby has been added, we will write again.", MAY]) assert.equal(saysBabyAdded([{ text: s }]), false, s);
  });
  await test("Home puts it with the letter's other requests", () => assert.match(readFileSync("app/api/dashboard/route.ts", "utf8"), /const \[expecting,asked,[^\]]*\]=await Promise\.all\(\[expectingLettersFor\(accountId,active\.id,today\)[\s\S]{0,1200}const letterAsks=\[\.\.\.expecting,\.\.\.asked\]/));

  const url = process.env.DATABASE_URL ?? "", db = process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url);
  if (db) {
    const { query } = await import("@/lib/db/client");
    const accounts: string[] = [];
    const household = async () => { const id = randomUUID(); accounts.push(id); await query("INSERT INTO accounts(id,name) VALUES($1,'Test household expecting')", [id]); return id; };
    const person = async (account: string, name: string, rel: string, dob: string | null = null) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,date_of_birth) VALUES($1,$2,$3,$4) RETURNING id", [account, name, rel, dob])).rows[0].id;
    const doc = async (account: string, role: string, text: string, who: string, number = "HF-330018") => {
      const id: string = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,file_hash)
        VALUES($1,$2,$3,'Harbour Family','Harbour Life',$4,$5,$5,'ready','scan_clean',true,$6,$7)`, [id, account, who, number, `${id}.pdf`, role, "sha256:" + id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, who, account]);
      return id;
    };
    const letter = (day = "15/12/2026", ...more: string[]) => `Harbour Life\nPolicy Number: HF-330018\nDate: ${day}\nDear Nadia Haddad,\n${[MAY, TELL, ...more].join("\n")}`;
    const said = async (a: string, who: string, today = TODAY) => (await expectingLettersFor(a, who, today)).map((x) => x.sentence), ADD = `${MAY} ${TELL}`;
    try {
      await test("the mother's Home says both, once, and nobody else's", async () => {
        const a = await household(), nadia = await person(a, "Nadia Haddad", "self"), omar = await person(a, "Omar Haddad", "spouse");
        const first = await doc(a, "insurer_letter", letter("15/12/2026", DUE), nadia); await doc(a, "insurer_letter", letter("15/12/2026", DUE), nadia);
        assert.deepEqual(await said(a, nadia), [ADD, DUE]); assert.deepEqual(await said(a, omar), []);
        assert.equal((await expectingLettersFor(a, nadia, TODAY))[0].title, "Harbour Family"); assert.ok(first);
        const due = dayOf("2027-02-20")!;
        assert.deepEqual(await said(a, nadia, due + 1), [ADD], "the due day has passed"); assert.deepEqual(await said(a, nadia, due + 61), []);
        await query("UPDATE policies SET superseded_at=now() WHERE account_id=$1", [a]); assert.deepEqual(await said(a, nadia), []);
      });
      await test("once the baby is in the family the days run from the birth", async () => {
        const a = await household(), nadia = await person(a, "Nadia Haddad", "self"); await doc(a, "insurer_letter", letter(), nadia);
        await person(a, "Sami Haddad", "child", "2020-01-05"); assert.deepEqual(await said(a, nadia), [ADD], "an older child is not this baby");
        const lina = await person(a, "Lina Haddad", "child", "2026-12-20"); assert.deepEqual(await said(a, nadia), [ADD]);
        assert.deepEqual(await said(a, nadia, dayOf("2027-01-19")!), [ADD]); assert.deepEqual(await said(a, nadia, dayOf("2027-01-20")!), []);
        await doc(a, "certificate", "Certificate of Insurance", lina); assert.deepEqual(await said(a, nadia), [], "the baby is on the policy");
      });
      await test("a later letter, or a letter with no day, or an old one", async () => {
        const a = await household(), nadia = await person(a, "Nadia Haddad", "self"); await doc(a, "insurer_letter", letter("15/12/2026", DUE), nadia);
        const later = await doc(a, "insurer_letter", "Date: 20/12/2026\nYour baby has been added to your policy.", nadia); assert.deepEqual(await said(a, nadia), [], "the baby is born and on the policy");
        await query("UPDATE policy_pages SET text=$2 WHERE policy_id=$1", [later, "Date: 01/12/2026\nYour baby has been added to your policy."]); assert.deepEqual(await said(a, nadia), [ADD, DUE], "an older letter");
        const b = await household(), tara = await person(b, "Tara Haddad", "self"); await doc(b, "insurer_letter", letter().replace("Date: 15/12/2026\n", ""), tara); assert.deepEqual(await said(b, tara), []);
        const c = await household(), mei = await person(c, "Mei Haddad", "self"); await doc(c, "insurer_letter", letter("15/12/2024"), mei); assert.deepEqual(await said(c, mei), []);
      });
      const T30 = "To add your baby, please tell us within 30 days of the birth.", T60 = T30.replace("30", "60");
      const after = async (first: string, ...more: [string, string, string?][]) => { const a = await household(), nadia = await person(a, "Nadia Haddad", "self"); await doc(a, "insurer_letter", first, nadia); for (const [day, body, number] of more) await doc(a, "insurer_letter", `Date: ${day}\nDear Nadia Haddad,\n${body}`, nadia, number); return said(a, nadia); };
      const old = (body: string, day = "01/12/2026") => `Date: ${day}\nDear Nadia Haddad,\n${body}`;
      await test("nothing about a baby to come once a letter says the pregnancy ended (Critic)", async () => {
        for (const s of ["We are sorry to learn of your miscarriage.", "We are sorry to hear of the loss of your baby.", "Please accept our condolences."]) { assert.deepEqual(await after(old(`${T30}\n${DUE}`), ["15/12/2026", s]), [], s); assert.deepEqual(await after(old(`${T30}\n${DUE}`), ["15/12/2026", s, "ZZ-998877"]), [], `${s} from another policy`); }
      });
      await test("a later letter ends the policy, refuses the baby or says the baby is on it (Critic)", async () => {
        for (const s of ["Your policy has been cancelled from 10/12/2026.", "We cannot add your baby to the policy.", "Your baby Lina is covered from 10/12/2026.", "Lina Haddad, your newborn, was added to the policy on 10/12/2026."]) assert.deepEqual(await after(old(T30), ["15/12/2026", s]), [], s);
        assert.deepEqual(await after(old(T30), ["15/12/2026", "Please send us your bank details for the baby bonus."]), [T30], "a letter about something else");
      });
      await test("the newest days and the newest due day (Critic)", async () => {
        assert.deepEqual(await after(old(T30), ["15/12/2026", T60]), [T60]); assert.deepEqual(await after(old(DUE), ["15/12/2026", "Your baby is due on 01/03/2027."]), []);
        const S = (day: string) => `Your maternity benefits start on ${day}, after your baby is due.`; assert.deepEqual(await after(old(S("01/06/2027")), ["15/12/2026", S("01/09/2027")]), [S("01/09/2027")]);
      });
      await test("a letter written after the birth: its days run from then, not for a pregnancy's length (Critic)", async () => {
        for (const s of ["Congratulations on the birth of your baby.", "Your baby was born on 01/10/2026."]) { assert.deepEqual(await after(old(`${s}\n${T30}`, "15/10/2026")), [], s); assert.deepEqual(await after(old(`${s}\n${T30}`, "10/12/2026")), [T30], s); }
      });
    } finally { for (const a of accounts) await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`expecting letter: ${passed} passed, ${failures.length} failed${db ? "" : "; database part skipped"}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
