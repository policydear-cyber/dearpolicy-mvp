/** Life stages: a policy whose every printed premium is paid once says "Paid once", as Premiums does, never "End not
 * printed" (TE2 round 155 #3: an annuity bought with one payment). lib/policies/paid-once.ts. Invented data. With a
 * disposable local database it also reads the stored premium records:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:paid-once-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { paidUpDocumentIds } from "@/lib/policies/premium-summary";
import { loadPaidOnce, paidOnceByDocument } from "@/lib/policies/paid-once";
import { lifeStages, type LifeCover } from "@/lib/policies/life-stages";
import type { PolicyDate } from "@/lib/policies/policy-dates";

const once = (...f: (string | null)[]) => paidOnceByDocument(f.map((frequency) => ({ documentId: "d", frequency }))).get("d");
for (const f of ["single", "Single premium", "one-time", "Lump sum"]) assert.equal(once(f), true, f);
for (const f of ["monthly", "Yearly", "once a year", null, ""]) assert.equal(once(f), false, String(f));
assert.equal(once("single", "single"), true);
assert.equal(once("single", "monthly"), false, "a yearly rider beside a single premium: not said");
assert.equal(once("single", null), false, "a premium with no frequency printed: not said");
assert.equal(once(), undefined, "no premium read");

const date = (key: string, documentIds: string[], extra: Partial<PolicyDate> = {}): PolicyDate => ({ key, name: key, insurer: "Osprey Life", documentIds, state: "no_date", endsOn: null, daysLeft: null, startedOn: null, lifeTerm: "Pays for life", ...extra } as PolicyDate);
const show = (paidOnce: Map<string, boolean> | undefined, covers: LifeCover[] = [], extra: Partial<PolicyDate> = {}, docs = ["a"]) =>
  lifeStages({ dates: [date("Lifetime Income", docs, extra)], covers, values: [], dateOfBirth: "1956-03-01", today: 20_812, paidOnce }).policies[0]!.paidOnce;
assert.equal(show(new Map([["a", true]])), true);
assert.equal(show(new Map([["a", false]])), undefined);
assert.equal(show(new Map()), undefined); assert.equal(show(undefined), undefined);
assert.equal(show(new Map([["a", true], ["b", false]]), [], {}, ["a", "b"]), undefined, "a top-up paid monthly on its second document");
assert.equal(show(new Map([["a", true], ["b", true]]), [], {}, ["a", "b", "letter"]), true, "a paper with no premium says nothing");
assert.equal(show(new Map([["a", true]]), [{ documentId: "a", coverKey: "a1", name: "Income", premiumTerm: "10 years", page: 1 }]), undefined, "a printed premium term is said instead");
assert.equal(show(new Map([["a", true]]), [], { severalPolicies: true }), undefined, "a file of several policies: whose premium it is isn't known");
assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /p\.premiumTerm \? termWords\(p\.premiumTerm\) : p\.paidOnce \? "Paid once" : "End not printed"/);

// A policy its document prints as paid up is not one with "no date found": its card says so (TE2 round 163 #3).
const old = (paidUp: Set<string> | undefined, extra: Partial<PolicyDate> = {}, covers: LifeCover[] = []) => lifeStages({ dates: [date("Limited Pay Life", ["a"], { lifeTerm: undefined, ...extra })], covers, values: [], dateOfBirth: "1950-03-01", today: 20_812, paidUp });
assert.deepEqual(old(undefined).noDates, ["Limited Pay Life"]);
assert.deepEqual(old(new Set(["b"])).noDates, ["Limited Pay Life"], "another policy's paper");
assert.deepEqual(old(new Set(["a"])).noDates, []); assert.equal(old(new Set(["a"])).policies[0]!.paidUp, true);
assert.deepEqual(old(new Set(["a"]), { severalPolicies: true }).noDates, ["Limited Pay Life"], "a file of several policies: which is paid up isn't known");
assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /p\.paidUp \? "Paid up, as printed"/);
// "Yearly premium ... payable for life" is no "End not printed" (TE2 on #1497).
assert.equal(old(undefined, { lifeTerm: "Whole life", premiumsForLife: true }).policies[0]!.premiumsForLife, true);
assert.equal(old(new Set(["a"]), { lifeTerm: "Whole life", premiumsForLife: true }).policies[0]!.premiumsForLife, undefined, "paid up wins");
assert.equal(old(undefined, { lifeTerm: "Whole life", premiumsForLife: true }, [{ documentId: "a", coverKey: "a1", name: "Life", premiumTerm: "20 years", page: 1 }]).policies[0]!.premiumsForLife, undefined, "a printed premium term is said instead");
assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /p\.premiumsForLife \? "Payable for life, as printed"/);

async function database() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) return "database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)";
  const { query } = await import("@/lib/db/client");
  const account = randomUUID(), other = randomUUID();
  try {
    for (const id of [account, other]) await query("INSERT INTO accounts(id,name) VALUES($1,'Test household paid once')", [id]);
    const person = async (id: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Sam Reed','self') RETURNING id", [id])).rows[0].id;
    const sam = await person(account), stranger = await person(other);
    const policy = async (id: string, member: string, role = "personal_schedule") => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_type,original_filename,storage_key,processing_status,quarantine_status,document_role)
        VALUES($1,$2,$3,'Example Income','Example Life Co','Annuity',$4,$4,'ready','scan_clean',$5)`, [pid, id, member, `${pid}.pdf`, role]);
      return pid;
    };
    const record = (id: string, pid: string | null, source: string | null, member: string, frequency: string | null) => query(
      `INSERT INTO premium_records(account_id,policy_id,source_document_id,family_member_id,insurer,product_name,amount,currency,frequency) VALUES($1,$2,$3,$4,'Example Life Co','Example Income',1000,'SGD',$5)`, [id, pid, source, member, frequency]);
    const [single, mixed, none, table] = [await policy(account, sam), await policy(account, sam), await policy(account, sam), await policy(account, sam)], theirs = await policy(other, stranger), receipt = await policy(account, sam, "premium_receipt"), topUp = await policy(account, sam, "premium_receipt");
    await record(account, single, null, sam, "single");
    await record(account, single, mixed, sam, "single"); await record(account, mixed, null, sam, "monthly");
    await record(account, single, receipt, sam, "one-time");
    await record(account, single, topUp, sam, "monthly");
    await record(other, theirs, null, stranger, "single");
    const got = await loadPaidOnce(account, [single, mixed, none, table, theirs, receipt, topUp], [{ documentId: table, premium: 5000, frequency: "Single premium" }, { documentId: none, premium: null, frequency: "single" }]);
    assert.deepEqual([...got].sort(), [[single, true], [mixed, false], [table, true], [topUp, false]].sort(), "each document by its own premiums; another household's and a one-time receipt's are never read; a monthly top-up's receipt says no");
    const page = (id: string, pid: string, text: string) => query("INSERT INTO policy_pages(policy_id,account_id,page_number,text) VALUES($1,$2,1,$3)", [pid, id, text]);
    await page(account, single, "Example Limited Pay Life\nPremiums payable until 31/03/2018. All premiums have been paid.");
    await page(account, mixed, "Example Life\nPremiums payable until 31/03/2098."); await page(other, theirs, "This policy is fully paid up.");
    assert.deepEqual([...await paidUpDocumentIds(account, [single, mixed, none, theirs])], [single], "only what its own page prints, and never another household's");
    assert.equal((await paidUpDocumentIds(account, [])).size, 0);
    return "database part passed";
  } finally { await query("DELETE FROM accounts WHERE id=ANY($1::uuid[])", [[account, other]]); }
}
void database().then((said) => { console.log(`paid once: passed; ${said}`); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
