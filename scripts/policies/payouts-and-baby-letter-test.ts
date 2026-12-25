/** Life stages quotes cash a schedule prints as paid on a day to come (TE2 rounds 167 #4, 169 #2), and a baby's Home quotes
 * what a letter to a parent says of "your baby" (round 169 #1). Invented names; no model call.
 *   npm run -s policies:payouts-and-baby-letter-test   (with DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL for the rest) */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { printedPayouts, loadPrintedPayouts } from "@/lib/policies/printed-payouts";
import { babyCoverOf, babyCoverLettersFor, babyCoverTakenBack } from "@/lib/policies/baby-cover-letter";
import { letterAskLine } from "@/lib/policies/lapse-notice-line";
import { lifeStages } from "@/lib/policies/life-stages";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";

const TODAY = dayOf("2026-12-25")!;
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const pays = (...lines: string[]) => printedPayouts([["Policy Schedule", ...lines].join("\n")], TODAY);

async function main() {
  await test("a payout line with a day to come is quoted whole", () => {
    for (const l of ["Cash payout: S$5,000 on 01/09/2030", "Study payout: S$5,000 each year from 01/06/2030 to 01/06/2033", "Survival benefit of RM2,500.00 payable on 1 September 2030", "Yearly cash benefit: US$300 every year from 01/01/2020 until 01/01/2040",
      "Guaranteed monthly income: S$500 each month from 01/09/2035", "• Cashback: $1,000 on 2030-09-01"]) assert.deepEqual(pays(l), [l.replace(/^• /, "")], l);
    assert.deepEqual(pays("Second cash payout: S$2 on 01/09/2032", "First cash payout: S$1 on 01/09/2030"), ["First cash payout: S$1 on 01/09/2030", "Second cash payout: S$2 on 01/09/2032"]);
  });
  await test("anything else says nothing", () => {
    for (const l of ["Cash payout: S$5,000 on 01/09/2020", "Cash payout: S$5,000", "Death benefit: S$60,000 from 01/09/2030", "Maturity benefit: S$45,000 on 01/09/2034", "Premium: S$210.00 per month until 01/09/2029", "Cash payout: S$5,000 on 31/02/2030", "Disability income: S$2,000 each month from 01/09/2030",
      "Monthly income: S$6,000 from 01/09/2030", "Cash benefit: S$200 from 01/01/2027", "Cash payout: S$5,000 on 01/09/2030 if no claim is made", "Study payout: S$5,000 each year from 01/06/2033 to 01/06/2030"]) assert.deepEqual(pays(l), [], l);
    assert.deepEqual(pays("Cash payout: S$5,000 on 01/09/2030", "Cash payouts are not guaranteed."), [], "a qualifier elsewhere");
    for (const q of ["The amounts shown assume an investment return of 4.25% a year.", "Payouts may vary.", "Indicative figures only.", "Payouts are subject to change.", "Cash payouts are paid only if no withdrawal is made.", "Your cash payout depends on\nthe performance of the fund."]) assert.deepEqual(pays("Cash payout: S$5,000 on 01/09/2030", q), [], q);
    assert.deepEqual(pays("Guaranteed cash payout: S$5,000 on 01/09/2030", "Payouts are paid only if no withdrawal is made."), [], "a condition on a guaranteed one");
    assert.equal(pays("Cash payout: S$5,000 on 01/09/2030", "Premiums may change.", "All amounts are subject to the terms of the policy.", "The amounts provided in this schedule are in Singapore dollars.").length, 1, "not about the payouts");
    assert.deepEqual(pays("Guaranteed cash payout: S$5,000 on 01/09/2030", "Bonuses are not guaranteed."), ["Guaranteed cash payout: S$5,000 on 01/09/2030"]);
    assert.deepEqual(pays(...Array.from({ length: 13 }, (_, i) => `Cash payout: S$5,000 on 01/09/${2030 + i}`)), [], "never a list cut short");
  });
  await test("Life stages places them on their own policy, and a policy printing only that is shown", () => {
    const date = (key: string, id: string) => ({ key, name: key, insurer: null, state: "no_date", endsOn: null, documentIds: [id] }) as unknown as PolicyDate;
    const out = lifeStages({ dates: [date("Heron Saver", "a"), date("Heron Term", "b")], covers: [], values: [], dateOfBirth: null, today: TODAY, payouts: new Map([["a", ["Cash payout: S$5,000 on 01/09/2030"]]]) });
    assert.deepEqual(out.policies.map((p) => [p.name, p.payouts]), [["Heron Saver", ["Cash payout: S$5,000 on 01/09/2030"]]]); assert.deepEqual(out.noDates, ["Heron Term"]);
    assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /data-testid="life-payouts">Also printed: &ldquo;\{p\.payouts\[0\]\}&rdquo;/);
  });
  await test("no payout for a lapsed policy, or where two of its papers differ", () => {
    const of = (docs: string[][], more: object = {}) => lifeStages({ dates: [{ key: "H", name: "Heron Saver", insurer: null, state: "no_date", endsOn: null, documentIds: docs.map((_, i) => `d${i}`), ...more } as unknown as PolicyDate], covers: [], values: [], dateOfBirth: null, today: TODAY, payouts: new Map(docs.map((l, i) => [`d${i}`, l])) }).policies.map((p) => p.payouts);
    const A = "Cash payout: S$5,000 on 01/09/2030", B = "Cash payout: S$4,000 on 01/09/2030", C = "Study payout: S$1,000 on 01/09/2031";
    assert.deepEqual(of([[A]], { lapsed: "Lapsed on 1 Mar 2026" }), [undefined]); assert.deepEqual(of([[A], [B]]), []);
    assert.deepEqual(of([[A], [A]]), [[A]]); assert.deepEqual(of([[A], [C]]), [[A, C]]); assert.deepEqual(of([[A, B]]), [[A, B]]);
  });
  const SAID = "Your baby is covered under your policy for the first 30 days, until 08/01/2027.";
  await test("what a letter says of \"your baby\"", () => {
    const of = (...l: string[]) => babyCoverOf([{ text: l.join("\n") }], TODAY)?.sentence ?? null;
    assert.equal(of("Congratulations on your new baby.", SAID), SAID);
    assert.equal(of("Your newborn is automatically covered under this plan until 8 January 2027."), "Your newborn is automatically covered under this plan until 8 January 2027.");
    for (const s of ["Your baby is covered under your policy until 01/12/2026.", "Your baby is not covered under your policy until 08/01/2027.", "Your baby is covered under your policy until 08/01/2027 if you add your baby.", "Your baby will be covered under your policy once added, until 08/01/2027.",
      "You are covered under your policy until 08/01/2027.", "Your son is covered under your policy until 08/01/2027.", "Your child is covered under this plan until 08/01/2027.", `${SAID}\nThis applies only if you add your baby by 01/01/2027.`, `${SAID} Cover does not include conditions present at birth.`, "Your baby is covered under your policy."]) assert.equal(of(s), null, s);
    assert.equal(of("Your newborn son is covered under your policy until 08/01/2027."), "Your newborn son is covered under your policy until 08/01/2027.");
    assert.equal(of(SAID, "The cover does not continue after that day."), SAID);
    assert.equal(of(SAID, SAID.replace("08/01", "18/01")), null, "two days");
    assert.equal(letterAskLine("Harbour Family", SAID, "Nadia"), `The insurer’s letter to Nadia about Harbour Family says: “${SAID}”`);
    assert.match(readFileSync("app/api/dashboard/route.ts", "utf8"), /letterAsks:\[\.\.\.babyLetters,\.\.\.letterAsks\]/);
  });

  await test("what takes a baby's cover back", () => {
    const SAID_DAY = Date.UTC(2027, 0, 8) / 86_400_000; // the day the earlier letter gave
    for (const s of ["We are unable to cover your baby.", "Your newborn is no longer covered under your policy.", "We have declined your application to add your baby.", "Your baby's cover has ended.", "We have removed your baby from your policy.", "Your baby's cover has stopped.", "Your baby is excluded from your policy.", "Your baby's cover ends on 01/12/2026.", "Your baby's cover ends on 28/12/2026.", "Your baby does not meet our conditions for cover.", "Your baby is not covered for any benefit under your policy."]) assert.equal(babyCoverTakenBack([{ text: s }], SAID_DAY), true, s);
    for (const s of ["If you do not add your baby by 08/01/2027, their cover ends.", "Your baby will not be covered unless you add them.", "Your son's claim was declined.", "Your daughter is not covered for dental care.", "We cannot pay the claim for your baby's cot.", "You do not need to do anything for your baby.", "Congratulations on your new baby.", "We cannot send a card for your baby yet.", "Your baby does not need a medical check to be covered.", "You do not need to pay more for your baby's cover.", "Your baby's cover is not affected by this change.", "Your baby's cover has not ended.", "Your older child is no longer covered from 01/01/2027.", "Your baby's cover ends on 08/01/2027.", "We have not yet received your form to add your baby.", "Do not forget to add your baby to your policy.", "Your baby is not covered for vaccinations.", "Cover for conditions your baby was born with is excluded.", "Your baby does not have a waiting period under this policy."]) assert.equal(babyCoverTakenBack([{ text: s }], SAID_DAY), false, s);
  });

  const url = process.env.DATABASE_URL ?? "", db = process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url);
  if (db) {
    const { query } = await import("@/lib/db/client");
    const accounts: string[] = [];
    const household = async () => { const id = randomUUID(); accounts.push(id); await query("INSERT INTO accounts(id,name) VALUES($1,'Test household baby')", [id]); return id; };
    const person = async (account: string, name: string, rel: string, dob: string | null) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,date_of_birth) VALUES($1,$2,$3,$4) RETURNING id", [account, name, rel, dob])).rows[0].id;
    const doc = async (account: string, role: string, product: string, text: string, who: string) => {
      const id: string = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,file_hash)
        VALUES($1,$2,$3,$4,'Harbour Life','HF-330018',$5,$5,'ready','scan_clean',true,$6,$7)`, [id, account, who, product, `${id}.pdf`, role, "sha256:" + id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, who, account]);
      return id;
    };
    try {
      await test("the baby's own Home quotes the parent's letter; nobody else's does", async () => {
        const a = await household(), nadia = await person(a, "Nadia Haddad", "self", "1994-03-02"), lina = await person(a, "Lina Haddad", "child", "2026-12-09"), sami = await person(a, "Sami Haddad", "child", "2020-01-05");
        await doc(a, "personal_schedule", "Harbour Family", "Policy Schedule", nadia);
        const text = `Date: 14/12/2026\nCongratulations on your new baby.\n${SAID}`;
        const letters = [await doc(a, "insurer_letter", "Harbour Family", text, nadia), await doc(a, "insurer_letter", "Harbour Family", text, nadia)];
        const got = await babyCoverLettersFor(a, lina, TODAY);
        assert.deepEqual(got.map(({ documentId: _d, ...x }) => x), [{ title: "Harbour Family", sentence: SAID, byText: "08/01/2027", to: "Nadia Haddad" }], "uploaded twice, said once");
        assert.ok(letters.includes(got[0].documentId));
        for (const who of [nadia, sami]) assert.deepEqual(await babyCoverLettersFor(a, who, TODAY), []);
        const later = await doc(a, "insurer_letter", "Harbour Family", "Date: 13/12/2026\nWe are unable to cover your baby.", nadia);
        assert.equal((await babyCoverLettersFor(a, lina, TODAY)).length, 1, "an older letter takes nothing back");
        await query("UPDATE policy_pages SET text=$2 WHERE policy_id=$1", [later, "Date: 20/12/2026\nWe are unable to cover your baby."]);
        assert.deepEqual(await babyCoverLettersFor(a, lina, TODAY), [], "a later letter turned it down");
        await query("UPDATE policy_pages SET text=$2 WHERE policy_id=$1", [later, "Date: 20/12/2026\nYour annual statement is enclosed."]);
        assert.equal((await babyCoverLettersFor(a, lina, TODAY)).length, 1);
        await query("UPDATE policy_pages SET text=$2 WHERE policy_id=$1", [later, "Date: 20/12/2026\nIf you do not add your baby by 08/01/2027, their cover ends."]);
        assert.equal((await babyCoverLettersFor(a, lina, TODAY)).length, 1, "a reminder takes nothing back");
        for (let i = 0; i < 13; i++) await doc(a, "insurer_letter", "Harbour Family", `Date: 21/12/2026\nYour annual statement ${i} is enclosed.`, nadia);
        assert.equal((await babyCoverLettersFor(a, lina, TODAY)).length, 1, "a dozen newer letters don't hide it");
        await person(a, "Omar Haddad", "child", "2026-12-09");
        assert.deepEqual(await babyCoverLettersFor(a, lina, TODAY), [], "twins: which baby is not known");
      });
      await test("a letter older than the birth, or a baby with no date of birth, says nothing", async () => {
        const a = await household(), nadia = await person(a, "Nadia Haddad", "self", null), lina = await person(a, "Lina Haddad", "child", "2026-12-20"), tara = await person(a, "Tara Haddad", "child", null);
        await doc(a, "insurer_letter", "Harbour Family", `Date: 14/12/2026\n${SAID}`, nadia);
        for (const who of [lina, tara]) assert.deepEqual(await babyCoverLettersFor(a, who, TODAY), []);
      });
      await test("payout lines come from the person's schedule, never a brochure or another household's", async () => {
        const a = await household(), nadia = await person(a, "Nadia Haddad", "self", null), line = "Cash payout: S$5,000 on 01/09/2030";
        const schedule = await doc(a, "personal_schedule", "Harbour Saver", `Policy Schedule\n${line}`, nadia), brochure = await doc(a, "brochure", "Harbour Saver", line, nadia);
        assert.deepEqual([...await loadPrintedPayouts(a, [schedule, brochure], TODAY)], [[schedule, [line]]]);
        assert.equal((await loadPrintedPayouts(String(randomUUID()), [schedule], TODAY)).size, 0);
      });
    } finally { for (const a of accounts) await query("DELETE FROM accounts WHERE id=$1", [a]); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`payouts and baby letter: ${passed} passed, ${failures.length} failed${db ? "; database part ran" : "; database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)"}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
