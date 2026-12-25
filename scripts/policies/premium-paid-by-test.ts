/** Premiums: "Paid by X" under a premium whose document prints another family member as its policy owner (TE2 round 98 #3;
 * coordinator 23 Dec). Pure rules always; the loader against a disposable PostgreSQL when one is given. Made-up names only.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:premium-paid-by-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { ownerLine, paidByName, printedCompanyOwner, printedOutsideOwner, printedOwnerOrPayer, printedPolicyOwner } from "@/lib/policies/premium-owner";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; };
const family = [{ id: "p", display_name: "Sam Reed", preferred_name: "Sam" }, { id: "k", display_name: "Ava Reed", preferred_name: null }, { id: "q", display_name: "Lee Reed", preferred_name: "" }];

t("a labelled policy owner line is read", () => {
  assert.equal(printedPolicyOwner(["Policy Owner: Sam Reed\nLife Assured: Ava Reed"]), "sam reed");
  assert.equal(printedPolicyOwner(["POLICYHOLDER : SAM REED"]), "sam reed");
  assert.equal(printedPolicyOwner(["Name of Policy Owner: Sam Reed"]), "sam reed");
  assert.equal(printedPolicyOwner(["Policy Owner: Sam  Reed"]), null, "two spaces end the cell: one word left, refused");
  assert.equal(printedPolicyOwner(["Proposer’s Name: Sam Reed   Policy No: EX-100"]), "sam reed", "a table row runs on after spaces");
  assert.equal(printedPolicyOwner(["Payer: Sam Reed (Father)"]), "sam reed");
});
t("nothing for no label, an unlabelled mention, two different owners, or not a name", () => {
  assert.equal(printedPolicyOwner(["Life Assured: Ava Reed"]), null);
  assert.equal(printedPolicyOwner(["The policy owner may change the nominee."]), null, "no colon: prose, not a label");
  assert.equal(printedPolicyOwner(["Policy Owner: Sam Reed", "Policy Owner: Lee Reed"]), null);
  assert.equal(printedPolicyOwner(["Policy Owner: Sam Reed", "Policy Owner: SAM REED"]), "sam reed", "the same name twice is one");
  assert.equal(printedPolicyOwner(["Policy Owner: S1234567A"]), null);
  assert.equal(printedPolicyOwner(["Policy Owner: Sam"]), null, "one word is not a full name");
});
t("paid by: only another family member, exactly by name", () => {
  assert.equal(paidByName("sam reed", family, "k"), "Sam Reed", "the full name Premiums uses everywhere else, not the preferred name (TE2 round 127 #4)");
  assert.equal(paidByName("lee reed", family, "k"), "Lee Reed", "full name");
  assert.equal(paidByName("ava reed", family, "k"), null, "the insured person themselves");
  assert.equal(paidByName("sam reede", family, "k"), null, "not exactly a family name");
  assert.equal(paidByName("acme pte ltd", family, "k"), null, "a company");
  assert.equal(paidByName(null, family, "k"), null);
  assert.equal(paidByName("sam reed", [...family, { id: "x", display_name: "Sam  Reed" }], "k"), null, "two people with that name: no guess");
});
t("an owner is not said to pay: only a Payer or Payor label says \"Paid by\" (Layman Critic on PR 1240)", () => {
  assert.deepEqual(printedOwnerOrPayer(["Policy Owner: Sam Reed"]), { name: "sam reed", payer: false });
  assert.deepEqual(printedOwnerOrPayer(["Proposer: Sam Reed"]), { name: "sam reed", payer: false });
  assert.deepEqual(printedOwnerOrPayer(["Payer: Sam Reed (Father)"]), { name: "sam reed", payer: true });
  assert.deepEqual(printedOwnerOrPayer(["Name of Payor: Sam Reed"]), { name: "sam reed", payer: true });
  // TE2 round 120 #5: a policyholder labelled as the payer in brackets pays it.
  assert.deepEqual(printedOwnerOrPayer(["Policyholder (payer): Sam Reed"]), { name: "sam reed", payer: true });
  assert.deepEqual(printedOwnerOrPayer(["Policy Owner (Payor): Sam Reed"]), { name: "sam reed", payer: true });
  assert.equal(printedOwnerOrPayer(["Policyholder (spouse): Sam Reed"]), null, "only a payer in brackets is read");
  // TE2 round 122 #2: one label naming the owner and the payer.
  assert.deepEqual(printedOwnerOrPayer(["Policyowner and payer: Sam Reed"]), { name: "sam reed", payer: true });
  assert.deepEqual(printedOwnerOrPayer(["Policy Owner & Payor: Sam Reed"]), { name: "sam reed", payer: true });
  assert.equal(printedOwnerOrPayer(["Policyowner and spouse: Sam Reed"]), null, "only \"and payer\" joins the label");
  assert.deepEqual(printedOwnerOrPayer(["Policy Owner: Sam Reed", "Payer: SAM REED"]), { name: "sam reed", payer: true }, "same person printed as both");
  assert.equal(printedOwnerOrPayer(["Policy Owner: Sam Reed", "Payer: Lee Reed"]), null, "owner and a different payer: no guess");
  assert.equal(ownerLine("Sam", false), "Policy owner: Sam");
  assert.equal(ownerLine("Sam", true), "Paid by Sam");
});
t("a company printed as the owner is said as printed (TE2 round 166 #2)", () => {
  for (const [line, name] of [["Policyholder: Finch Bakery Pte Ltd", "Finch Bakery Pte Ltd"], ["Policy Owner: FINCH & SONS (S) PTE. LTD.   Policy No: EX-1", "FINCH & SONS (S) PTE. LTD."], ["Policy holder: 3 Finches Sdn Bhd", "3 Finches Sdn Bhd"], ["Proposer: Finch, Reed LLP", "Finch, Reed LLP"]])
    assert.deepEqual(printedCompanyOwner([line]), { name, payer: false }, line);
  assert.deepEqual(printedCompanyOwner(["Payer: Finch Bakery Pte Ltd"]), { name: "Finch Bakery Pte Ltd", payer: true });
  assert.deepEqual(printedCompanyOwner(["Policyholder: Finch Bakery Pte Ltd", "Policy owner: FINCH BAKERY PTE. LTD."]), { name: "Finch Bakery Pte Ltd", payer: false });
  for (const pages of [["Policyholder: Sam Reed"], ["Policyholder: Finch Bakery"], ["Policyholder: Finch Bakery Pte Ltd", "Payer: Sam Reed"], ["Policyholder: Finch Bakery Pte Ltd", "Policyholder: Wren Cafe Pte Ltd"], ["Policyholder: Example Life Assurance Ltd"], ["The policyholder is Finch Bakery Pte Ltd"], ["Policyholder: see schedule issued to Finch Bakery Pte Ltd, or any person it names, Limited."]]) assert.equal(printedCompanyOwner(pages), null, pages.join(" / "));
});
t("only one company standing alone, and never the document's own insurer (Critic)", () => {
  for (const name of ["Sam Reed, Finch Bakery Pte Ltd", "Sam Reed / Finch Bakery Pte Ltd", "Sam Reed c/o Finch Bakery Pte Ltd", "Sam Reed (Finch Bakery Pte Ltd)", "Sam Reed of Finch Bakery Pte Ltd", "Finch Pte Ltd and Wren Pte Ltd", "Finch Pte Ltd, Wren Pte Ltd", "Employees of Finch Pte Ltd",
    "Name of Company Pte Ltd", "12 Example Road, Finch Pte Ltd", "S1234567A Finch Pte Ltd", "Not limited", "Our liability is limited", "Your cover is limited", "Wren Life Ltd", "Example Bank Ltd"]) assert.equal(printedCompanyOwner([`Policyholder: ${name}`]), null, name);
  assert.equal(printedCompanyOwner(["Policyholder: Wren Singapore Private Limited"], "WREN"), null);
  for (const name of ["Finch (Singapore) Pte Ltd", "Finch and Sons Ltd", "Finch Trading Co., Ltd", "Finch (Pte) Ltd", "FINCH BAKERY PRIVATE LIMITED", "Finch Bakery, Inc."]) assert.equal(printedCompanyOwner([`Policyholder: ${name}`], "Example Life")?.name, name, name);
});
t("an owner who is nobody in the family is said as printed (TE2 round 167 #3)", () => {
  const line = (text: string) => printedOutsideOwner([text], family);
  assert.deepEqual(line("Policyholder: Daniel Frost"), { name: "Daniel Frost", payer: false });
  assert.deepEqual(line("Payer: Mr Daniel Frost (father)"), { name: "Daniel Frost", payer: true });
  assert.deepEqual(line("POLICY OWNER: DANIEL FROST   Policy No: EX-1"), { name: "DANIEL FROST", payer: false });
  for (const text of ["Policyholder: Same As Insured", "Policy Owner: See Schedule", "Policy owner: Life Assured", "Policyholder: Not Applicable", "Policyholder: to be advised", "Payer: Monthly Giro",
    // Someone in the family written another way is never called someone else.
    "Policyholder: Sam Reed", "Policyholder: Reed Sam", "Policyholder: S. Reed", "Policyholder: Samuel Sam Reed", "Policyholder: Lee Ann Reed"]) assert.equal(line(text), null, text);
  assert.equal(printedOutsideOwner(["Policyholder: Daniel Frost", "Payer: Sam Reed"], family), null, "two names");
  // Joined or shortened names of the family, and words that are no name (Critic).
  const home = [{ display_name: "Tan Wei Ling" }, { display_name: "Lim Boon Keng" }, { display_name: "Catherine Frost" }];
  for (const name of ["Tan Weiling", "TAN WL", "Weiling Tan", "Lim BK", "Cathy Frost"]) assert.equal(printedOutsideOwner([`Policyholder: ${name}`], home), null, name);
  for (const name of ["Tan Ah Kow", "Daniel Frost", "Lee Siew Eng"]) assert.equal(printedOutsideOwner([`Policyholder: ${name}`], home)?.name, name, name);
  for (const text of ["Personal Details", "Contact Details", "Self Employed", "Main Member", "Marital Status", "Joint Lives", "Both Parents", "Direct Debit", "Third Party", "Payment Mode", "Reed Household", "Mr and Mrs Holt", "Mr Daniel Frost Mrs Jane Frost", "Finch Bakery", "Sole Proprietor"])
    assert.equal(line(`Policyholder: ${text}`), null, text);
});
t("Premiums shows it under the row", () => {
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.match(page, /\{item\.paidBy&&<span data-testid="premium-paid-by">\{item\.paidBy\}<\/span>\}/);
  const counted = readFileSync("lib/policies/counted-premiums.ts", "utf8");
  assert.match(counted, /const items = summary\.items\.map\(\(i\) => \(\{ \.\.\.withPayer\(i\), source: premiumSourceKind\(i\) \}\)\);/);
  assert.match(counted, /oneOff: summary\.oneOff\.map\(\(i\) => \(\{ \.\.\.withPayer\(i\), source: premiumSourceKind\(i\) \}\)\)/);
});

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) { console.log("premium paid by: DB part skipped"); return; }
  const { query } = await import("@/lib/db/client");
  const { premiumPaidBy } = await import("@/lib/policies/premium-owner");
  const acct = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household paid by')", [acct]);
    const add = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [acct, name, rel])).rows[0].id;
    const dad = await add("Sam Reed", "self"), kid = await add("Ava Reed", "child");
    const doc = async (text: string) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,'Example Saver','Example Life Co','ES-1','Savings',$4,$4,'ready','scan_clean',true,'personal_schedule',95)`, [id, acct, kid, `${id}.pdf`]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [acct, id, text]);
      return id;
    };
    const owned = await doc("Policy Schedule\nPolicy Owner: Sam Reed\nLife Assured: Ava Reed\nPremium: S$120.00 monthly");
    const self = await doc("Policy Schedule\nPolicy Owner: Ava Reed\nPremium: S$50.00 monthly");
    const none = await doc("Policy Schedule\nLife Assured: Ava Reed");
    const firm = await doc("Policy Schedule\nPolicyholder: Finch Bakery Pte Ltd\nPremium: S$75.00 monthly");
    const outside = await doc("Policy Schedule\nPolicyholder: Daniel Frost\nLife Assured: Ava Reed\nPremium: S$28.00 monthly");
    const m = await premiumPaidBy(acct, [owned, self, none, firm, outside], kid);
    assert.deepEqual([...m].sort(), [[owned, "Policy owner: Sam Reed"], [firm, "Policy owner: Finch Bakery Pte Ltd"], [outside, "Policy owner: Daniel Frost"]].sort());
    assert.equal((await premiumPaidBy(acct, [owned], dad)).size, 0, "on the owner's own section nothing is said");
    passed++;
  } finally {
    for (const tbl of ["policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${tbl} WHERE account_id=$1`, [acct]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [acct]).catch(() => undefined);
  }
}
void db().then(() => { console.log(`premium paid by: ${passed} passed`); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
