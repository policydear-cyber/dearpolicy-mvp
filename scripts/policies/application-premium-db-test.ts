/** Premiums' "cover has not started" line counts only a person whose read papers that could print a premium are all
 * applications (TE2 round 121 #3), never one with a read schedule beside a pending application (Critic on #1301).
 * Disposable database only:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgresql://...@127.0.0.1/... node --import tsx scripts/policies/application-premium-db-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) { console.log("application premium: skipped (no disposable DB)"); return; }
  const { query } = await import("@/lib/db/client");
  const { personApplications } = await import("@/lib/policies/person-documents-read");
  const { NO_PREMIUM_ROLES } = await import("@/lib/documents/paper-kinds");
  const acct = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household application premium')", [acct]);
    const add = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'child') RETURNING id", [acct, name])).rows[0].id;
    const baby = await add("Ava Reed"), sister = await add("Mia Reed");
    const doc = async (member: string, role: string | null, text: string) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Example Shield','Example Life Co',$4,$4,'ready','scan_clean',false,$5,50)`, [id, acct, member, `${id}.pdf`, role]);
      await query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [acct, id, member]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [acct, id, text]);
    };
    const ack = "Acknowledgement of Application\nWe have received your application. Your cover has not started.";
    await doc(baby, "insurer_letter", ack);
    assert.equal(await personApplications(acct, baby, NO_PREMIUM_ROLES), 1, "an application alone: cover has not started");
    await doc(sister, "insurer_letter", ack);
    await doc(sister, "personal_schedule", "Policy Schedule\nLife Assured: Mia Reed\nSum Assured: S$50,000");
    assert.equal(await personApplications(acct, sister, NO_PREMIUM_ROLES), 0, "a read schedule beside the application keeps its own line");
    // Policies linked to no one whose premium was read (TE2 round 176 #5).
    const { unlinkedPremiums } = await import("@/lib/policies/unlinked-premiums");
    const { unlinkedPremiumLine } = await import("@/lib/policies/unlinked-premium-line");
    const loose = async (product: string, name: string, amount: number | null) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$5,$3,'Example General',$4,$4,'ready','scan_clean',true,'personal_schedule',50)`, [id, acct, product, `${id}.pdf`, baby]);
      await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name) VALUES($1,$2,$3)", [acct, id, name]);
      if (amount != null) await query("INSERT INTO premium_records(account_id,policy_id,source_document_id,product_name,amount,currency,frequency) VALUES($1,$2,$2,$3,$4,'SGD','single')", [acct, id, product, amount]);
      return id;
    };
    assert.deepEqual(await unlinkedPremiums(acct), []);
    const helper = await loose("Example Helper Care", "Rosa Cruz", 392.4);
    await loose("Example Home Cover", "Lee Reed", null);
    assert.deepEqual(await unlinkedPremiums(acct), ["Example Helper Care"], "only one whose premium was read");
    await query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [acct, helper, sister]);
    assert.deepEqual(await unlinkedPremiums(acct), [], "linked: counted under its person");
    await query("DELETE FROM policy_members WHERE policy_id=$1", [helper]);
    // Its receipt is linked to no one, but the schedule of the same number is linked: the policy is someone's (Critic).
    const schedule = await loose("Example Helper Care Schedule", "Mia Reed", null);
    await query("UPDATE policies SET policy_number=CASE id WHEN $1 THEN 'HC-100 200' ELSE 'hc100200' END WHERE id IN ($1,$2)", [helper, schedule]);
    assert.deepEqual(await unlinkedPremiums(acct), ["Example Helper Care"], "no paper of the policy is linked");
    await query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [acct, schedule, sister]);
    assert.deepEqual(await unlinkedPremiums(acct), [], "another paper of the same policy is linked");
    await query("DELETE FROM policy_members WHERE policy_id=$1", [schedule]);
    const { dismissalsReady } = await import("@/lib/policies/name-dismissals");
    if (await dismissalsReady()) {
      await query("INSERT INTO policy_name_dismissals(account_id,policy_id,name_key,detected_name) VALUES($1,$2,'rosa cruz','Rosa Cruz')", [acct, helper]);
      assert.deepEqual(await unlinkedPremiums(acct), [], "answered Not in my family: not said again");
    }
    assert.equal(unlinkedPremiumLine(["A Plan"]), "The premium for A Plan is not counted here, because the policy is not linked to anyone in the family yet.");
    assert.match(unlinkedPremiumLine(["A", "B", "C", "D", "E"]), /^The premium for A, B, C, D and 1 more is not counted here, because the policies are /);
    // A helper's policy a family member holds: its own premium line and end day (TE2 round 203 #3).
    const { heldForOthers, printedHolder, printedPremiumLine } = await import("@/lib/policies/held-for-others");
    const { heldPremiumLine, heldEndLine } = await import("@/lib/policies/held-for-others-line");
    const LINE = "Premium: S$480.00 for 26 months", page = `Pell General\nPolicy schedule\nPell Helper Cover\nPolicy Number: PH-2208-5\nInsured person: Lita Ramos\nEmployer: Ines Penrose\n${LINE}\nYou pay 25% of hospital bills above S$15,000.`;
    for (const l of [LINE, "Annual premium: S$236.00", "Total premium payable: S$1,020.50 a year", "Premium (incl. GST): SGD 236.00"]) assert.equal(printedPremiumLine([l]), l, l);
    for (const l of ["Premium: 480.00", "Premium: see your invoice", `${LINE}\nPremium: S$20.00 a month`, `${LINE}\nRider premium: S$20.00`, "Premium due date: 10/01/2027", "Premium waiver: S$500"]) assert.equal(printedPremiumLine([l]), null, l);
    assert.deepEqual([printedHolder([page]), printedHolder(["Policyholder: Ines Penrose\nEmployer: Reed Bakery"]), printedHolder(["Employer: A Reed\nEmployer: B Reed"]), printedHolder(["Name: Ines Penrose"])], ["ines penrose", "ines penrose", null, null]);
    const today = Math.floor(Date.parse("2026-12-26") / 86_400_000), held = () => heldForOthers(acct, today);
    const ines = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ines Penrose','spouse') RETURNING id", [acct])).rows[0].id;
    const cover = await loose("Pell Helper Cover", "Lita Ramos", null);
    await query("UPDATE policies SET policy_number='PH-2208-5',document_authority=95,effective_date='2026-02-01',renewal_or_expiry_date='2028-03-31' WHERE id=$1", [cover]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [acct, cover, page]);
    for (const t of ["Example\nAnnual premium: S$1,000.00\nYour premium is S$480.00 a year", "Optional rider\nPremium: S$20.00 a month", `${LINE}\nAnnual premium S$960.00`, `${LINE}\nOutpatient rider premium S$20.00`, "Premium payable: S$480.00 for the previous year", "Premium: S$480.00 per S$1,000 sum assured", "Premium: S$480 a month if paid by GIRO"]) assert.equal(printedPremiumLine([t]), null, t);
    assert.equal(printedPremiumLine([`${LINE}\nThe premium includes GST of S$39.63.`]), LINE);
    assert.equal(printedHolder(["Policy owner: Ada Reed\nPolicyholder: Ben Reed\nEmployer: Ines Penrose"]), null, "two owners: the employer line settles nothing");
    const want = { policy: "ph22085", name: "Pell Helper Cover", holderId: ines, holder: "Ines Penrose", premium: LINE, endsText: "31 Mar 2028", ended: false, open: true };
    assert.deepEqual(await held(), [want]);
    if (await dismissalsReady()) {
      await query("INSERT INTO policy_name_dismissals(account_id,policy_id,name_key,detected_name) VALUES($1,$2,'lita ramos','Lita Ramos')", [acct, cover]);
      assert.deepEqual(await held(), [{ ...want, open: false }], "still said after Not in my family");
    }
    assert.equal(heldPremiumLine({ ...want, premium: LINE }), `The premium for Pell Helper Cover is not counted here, because the policy is not linked to anyone in the family. It names Ines Penrose as the one who holds it, and prints “${LINE}”.`);
    assert.equal(heldEndLine({ ...want, endsText: "31 Mar 2028" }, "Ines"), "Pell Helper Cover names Ines as the one who holds it, and is not linked to anyone in the family yet. It ends on 31 Mar 2028.");
    assert.equal(heldEndLine({ ...want, endsText: "31 Mar 2028", open: false }, "Ines"), "Ines also holds Pell Helper Cover, for someone who is not linked to the family. It ends on 31 Mar 2028.");
    const newer = await loose("Pell Helper Cover", "Lita Ramos", 20);
    await query("UPDATE policies SET policy_number='PH-2208-5',document_authority=95,effective_date='2026-06-01' WHERE id=$1", [newer]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [acct, newer, page.replace("Ines Penrose", "Mona Hart")]);
    assert.deepEqual(await held(), [], "the latest paper of the number names another holder");
    await query("UPDATE policies SET policy_number='PH-9' WHERE id=$1", [newer]);
    const said = async (...policies: string[]) => (await unlinkedPremiums(acct, new Set(policies))).includes("Pell Helper Cover");
    assert.deepEqual([await said("ph22085"), await said("ph9")], [true, false], "another policy of the same name keeps its own line");
    await query("DELETE FROM policies WHERE id=$1", [newer]);
    await query("UPDATE policy_pages SET text=replace(text,'Ines Penrose','Reed Bakery') WHERE policy_id=$1", [cover]);
    assert.deepEqual(await held(), [], "held by nobody in the family");
    await query("UPDATE policy_pages SET text=$2 WHERE policy_id=$1", [cover, page]);
    await query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [acct, cover, sister]);
    assert.deepEqual(await held(), [], "linked to someone: said under them");
    const { premiumPayer } = await import("@/lib/policies/premium-summary");
    const school = (l: string) => premiumPayer(`Quill School Accident Plan\nInsured student: Toby Penrose\nMedical costs after an accident: up to S$4,000\n${l}`);
    assert.match(school("This plan is paid for by the school.") ?? "", /school/);
    for (const l of ["This plan is paid for by the school for the first year.", "This plan is not paid for by the school.", "This plan is paid for by parents.", "This plan is paid for by the school, which bills parents.", "This plan is paid for by the school. The cost is added to your term fees.", "The premium is paid by the school.\nIt is part of your school fees."]) assert.equal(school(l), null, l);
    for (const l of ["This plan is paid for by the school.\nIt pays within 30 days of your hospital bill.", "This plan is paid for by the school.\nHospital costs covered by the benefit include ward bills."]) assert.match(school(l) ?? "", /school/, l);
    console.log("application premium: 5 passed");
  } finally {
    for (const tbl of ["premium_records", "policy_detected_people", "policy_name_dismissals", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${tbl} WHERE account_id=$1`, [acct]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [acct]).catch(() => undefined);
  }
}
void main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
