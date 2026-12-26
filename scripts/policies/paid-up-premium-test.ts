/** TE2 round 89 #1: a 1976 whole-life policy whose endorsement prints "The premium-paying term ended 3rd March 2014. Policy is
 * now fully paid-up; no further premiums are due." still counted its S$186.50 a year in the father's total. A policy whose own
 * document prints it paid up now has no current premium: it is left out of the total and said to be, with no upload ask. A
 * sentence of the terms ("Once premiums are completed…", "If the policy becomes paid-up…"), a rider's premium ending, or a
 * page still printing a premium due keeps the premium. The pure cases always run; the summarisePremiums cases run against a
 * real, disposable PostgreSQL for a made-up household. No model call; no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:paid-up-premium-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { premiumAgeEnd, printedPaidUp } from "@/lib/policies/printed-lapse";
import { leftOutKeepsTotal, tableLeftOutNote } from "@/lib/policies/premium-summary";
import { uploadCanHelp } from "@/lib/policies/left-out-upload";

const paid = (text: string) => !!printedPaidUp([{ page: 1, text }]);
for (const t of ["Endorsement: The premium-paying term ended 3rd March 2014. Policy is now fully paid-up; no further premiums are due.", "Policy status: Paid-up", "Premium Status: Fully Paid", "Premiums ceased on 3 March 2014.", "Paid-up since 2014.", "Premiums: Nil (policy fully paid)",
  "No premium is payable.", "This is a fully paid-up policy.", "Policy is now fully paid-up.\nAmount due: S$0.00",
  "This policy has become paid-up.", "No further premiums are payable."]) assert.equal(paid(t), true, t);
for (const t of ["Premiums: fully paid since 1 June 2009", "Premiums: fully paid since June 2009", "Premiums: fully paid since June 1, 2009", "All premiums are fully paid since 01/06/2009.", "Premiums: fully paid since 2009\nSum assured S$30,000", "Premiums: fully paid", "Wren Lifelong Care\nAll premiums are fully paid.\nBenefit S$600 a month", "Premiums fully paid up", "Your premiums have now been paid in full."]) assert.equal(paid(t), true, t);
for (const t of [`Premiums: fully paid since 1 January ${new Date().getFullYear()}`, `Premiums: fully paid since ${new Date().getFullYear() - 1}`, "Premiums have been paid in full since inception in 2019", "Premiums are fully paid since renewal in 2015", "Premiums: fully paid since 1 June 2009\nAnnual premium: S$420.00", "Premiums: fully paid since the last claim", "Rider premiums: fully paid since 1 June 2009", "Premiums: fully paid\nAnnual premium: S$420.00", "Premiums: fully paid for 2026", "Rider premiums: fully paid", "Premium: fully paid", "Your premiums are paid up.", "Premiums must be fully paid.", "All premiums due to date have been fully paid.", "Premiums: fully paid\nNext premium due: 1 May 2027", "If all premiums are fully paid"]) assert.equal(paid(t), false, t);
// This year's premium paid is no paid-up policy, however the paper lays out its figure or its period (Critic on #1497's follow-up).
for (const t of ["Benefit\tSum insured\tPremium\nDeath\tS$100,000\tS$420", "Premium (S$)\t420", "Annual premium\t420", "Yearly premium: 420", "Premium\nS$420.00", "Amount paid: S$420.00", "S$420 annual premium", "S$420 yearly", "Instalment: S$35 monthly", "Premium: 420 SGD", "Premium RM420", "Premium Rs 4,200",
  "Premium frequency: yearly", "Period of insurance: 01/01/2026 to 31/12/2026", "Receipt no. 123", "Premiums due 01/05/2027", "Renewal date: 1 May 2027"]) assert.equal(paid("Premiums: fully paid\n" + t), false, t);
for (const t of ["Premium statement for 2026\nAll premiums have been paid in full.", "Premiums paid in full.\nThank you for your payment.", "Waiver of premium rider\nPremiums: fully paid"]) assert.equal(paid(t), false, t);
for (const t of ["Premiums: fully paid\nSum assured S$100,000", "Premiums fully paid\nPremium term: 20 years\nSum assured S$100,000", "Issued on 1 May 1998\nPremiums: fully paid"]) assert.equal(paid(t), true, t);
for (const t of ["Once premiums are completed, no further premiums are payable.", "If the policy becomes paid-up, the sum assured is reduced.", "The rider is now fully paid-up.",
  "Policy is now fully paid-up.\nNext premium due: 1 May 2027", "Premium: S$186.50 yearly", "You may request that the policy be made paid-up.", "Premium term: 20 years",
  "Treatment by a non-panel specialist is paid up to the MOH fee benchmark.", "Premiums are paid up to 1 May 2027.", "Each claim is paid up S$500 a day.",
  // Critic, PR 1230: a payment, account or instalment paid up is a payment made; a rider's premium that goes on keeps them all.
  "Thank you. Your premium is paid up.", "Your premium payment is now fully paid up. Receipt No 123", "Your account is fully paid up.", "Instalment 3 of 12 is now fully paid up",
  "Payment status: Fully paid", "Policy is now fully paid-up. Rider premium of S$120 a year continues.", "Policy is fully paid-up.\nRider ADB premium: S$96.00 a year",
  "Policy is fully paid-up. Premiums continue to be payable for the Waiver rider.", "Policy is now fully paid-up.\nAmount due: S$96.00", "No premium is payable during the waiver period."]) assert.equal(paid(t), false, t);
// TE2 round 95 #1: a premium end printed with its date, once past, is no current premium; a coming one still is.
const TODAY = Date.parse("2026-12-23T00:00:00Z");
const ended = (text: string) => !!printedPaidUp([{ page: 1, text }], TODAY);
for (const t of ["Premium term: payable until 15 June 2021 (age 60)", "Paid-up date: 15 June 2021", "Premiums payable until the policy anniversary on 1 May 2025 (age 67).",
  "Premium payments ceased on 1 March 2020.", "Premium end date: 01/05/2025"]) assert.equal(ended(t), true, t);
for (const t of ["Premiums payable until 15 June 2031 (age 70)", "Premium end date: 01/05/2030", "Premiums payable until age 65", "Rider premiums payable until 1 May 2025.",
  "If you stop paying, premiums are payable until 1 May 2025", "Premiums payable until 1 May 2025.\nNext premium due: 1 Jan 2027", "Payment of S$120 paid until 1 May 2025",
  // Critic on PR 1230: a paid-to date is no end of premiums; two premium ends in one sentence say nothing; one year paid is a payment.
  "Premium paid up to 30 September 2025.", "Premium paid until: 30/09/2025", "Policy status: In force. Premium paid until 30 Sep 2025. Outstanding premium S$480.",
  "Your premiums are paid until 31 December 2025 by GIRO.", "Premium due until 30 September 2025 (monthly, S$40)", "Premium paid until 15 June 2021 (last payment received).",
  "Premium payable until 15/06/2021 : Annual premium S$3,590 payable until age 65.", "Your policy premium for 2026 is now fully paid-up."]) assert.equal(ended(t), false, t);
// TE2 round 120 #2: the age the policy's own premiums stop at, printed once for the policy itself.
for (const [t, want] of [["WITH PROFITS. PREMIUMS PAYABLE TO AGE 65.", 65], ["Premium term: to age 65", 65], ["Premiums cease at age 70", 70], ["Premium paying term: up to age 99", 99],
  // TE2 round 147 #1: the premium's figure and frequency between "Premium" and "payable until age".
  ["Premium: S$38.20 per month, payable until age 67", 67], ["Annual premium RM1,200.00 payable to age 70", 70], ["Premium S$38.20 monthly (payable until age 67)", 67], ["Premium: US$420 a year, payable up to age 65", 65],
  ["Rider premium: S$38.20 per month, payable until age 67", null], ["Premium: S$38.20 per month, payable until age 67, then S$50 until age 85", null], ["Premium: S$38.20 per month for the first year, payable until age 67", null],
  ["Premium: S$38.20 per month, payable until age 67 if you choose the limited pay option", null],
  // Critic on #1364: a premium that changes at an age, an age band, or another life's premium is not one that stops.
  ["Premium: S$38.20 per month until age 40, then S$60.00 per month", null], ["Premium: S$38.20 per month to age 45; S$52.00 per month to age 55", null],
  ["Premium S$38.20 monthly up to age 30 (age band 26-30)", null], ["Premium: S$500 a year - to age 85 sum assured S$100,000", null],
  ["Premium: S$38.20 per month, payable to age 45; S$52.00 per month payable to age 55", null], ["Premium: S$38.20 per month, payable until age 67 and thereafter at the rate then in force", null],
  ["Premium: S$38.20 per month, payable until age 67, renewable at the then rate", null], ["Spouse premium: S$38.20 per month, payable until age 67", null], ["Premium: S$38.20 per month, payable until age 21 of the child", null],
  // TE2 round 149: the age said by the policy anniversary after it, by the birthday, or as "ends when ... reaches age N".
  ["Premiums are payable until the policy anniversary after age 67.", 67], ["Premiums are payable until the policy anniversary following your 67th birthday.", 67],
  ["Premiums are payable up to the policy anniversary nearest age 67.", 67], ["Premiums stop at the policy anniversary after age 67.", 67], ["Premium payment ends when the life assured reaches age 67.", 67],
  ["Premiums cease when you attain age 70", 70], ["Premiums payable until the policy anniversary immediately following the Life Assured's 65th birthday", 65],
  ["Premiums are payable for 20 years or until age 67, whichever is earlier.", null], ["Premiums are payable until the policy anniversary after age 67.\nPremiums payable until your 70th birthday.", null],
  ["If you choose limited pay, premium payment ends when the life assured reaches age 67.", null], ["Rider premiums are payable until the policy anniversary after age 67.", null],
  ["Premium payment ends when the life assured reaches age 67 or when a claim is paid.", null], ["Premiums are payable until the policy anniversary after age 67 if you elect limited pay.", null],
  // Critic on #1419: anything after the age that may say a premium goes on, or a staged premium before it, says nothing.
  ["Premiums cease when the life assured reaches age 67, after which a higher premium applies.", null], ["Premiums are payable until the policy anniversary after age 67, then at the renewal rate.", null],
  ["Level premiums are payable until the policy anniversary after age 67 and yearly renewable premiums after that.", null], ["Premiums are payable until the policy anniversary following your 67th birthday or for 20 years, whichever is later.", null],
  ["Level premiums are payable until the policy anniversary after age 67.", null], ["Initial premium payment ends when the life assured reaches age 67.", null],
  ["Premiums cease when the life assured reaches age 67 or dies, whichever is earlier.", 67], ["Premiums are payable until the policy anniversary after age 67 (inclusive).", 67],
  // TE2 on #1419: a premium that carries on at another amount has not stopped, on the plain wording too.
  ["Premiums are payable until age 67, then S$20.00 a month.", null], ["Premiums are payable until age 67 and reduce to S$20.00 a month thereafter.", null],
  ["Premiums are payable until age 67. From then the premium is S$20.00 a month.", null], ["Premiums are payable until the policy anniversary after age 67.\nThereafter the premium is S$20.00 a month.", null],
  ["Premiums are payable until age 67.\nCover continues for life after premiums stop.", 67],
  // Critic round 3 on #1419: more words after a semicolon or dash, and a guaranteed or level premium on the plain wording.
  ["Premiums cease when the life assured reaches age 67; a renewal premium then applies.", null], ["Premiums are payable until age 67; a renewal premium then applies.", null],
  ["Premiums are payable until age 67 - a higher premium applies later.", null], ["Level premiums are payable until age 67.", null], ["Guaranteed premiums are payable until the policy anniversary after age 67.", null],
  ["Premiums are payable until age 67. Thereafter no premium is payable.", 67],
  ["Premiums are payable until age 67. Thereafter no premium is payable unless you renew.", null],
  ["Cover ends when the life assured reaches age 67.", null], ["Premiums are waived when the life assured reaches age 67 for the rider.", null],
  // Plain wordings of the same end, as a whole sentence; anything more in it, or a number that is no age, stays unread.
  ["Premiums stop when you turn 67.", 67], ["You stop paying premiums when you turn 67.", 67], ["You pay premiums until you turn 67.", 67], ["No more premiums after age 67.", 67],
  ["No premiums are payable after age 67.", 67], ["Premiums are payable up to and including age 67.", 67], ["Premium cessation age: 67", 67], ["Premium payable to age: 67", 67],
  ["Your cover stops when you turn 67.", null], ["Premiums increase when you turn 67.", null], ["Premiums do not stop when you turn 67.", null], ["The rider premium stops when you turn 67.", null],
  ["You may stop paying premiums when you turn 67.", null], ["Premiums stop when your child turns 21.", null], ["No premiums are payable after 67.", null], ["No premiums are payable after 30 days.", null],
  // Critic on #1446: under a rider's or child's heading, after a condition, or limited by the next sentence: not the policy's own.
  ["Critical Illness Rider\nYou stop paying premiums when you turn 67.", null], ["RIDER: Waiver of Premium\nPremium cessation age: 67", null],
  ["Accident Benefit Supplement\nInsured: Mira Tan\nPremium cessation age: 67", null], ["If you are totally disabled,\nyou stop paying premiums when you turn 67.", null], ["If you choose Option B,\nNo premiums are payable after age 67.", null],
  ["You stop paying premiums when you turn 67. This applies only to the rider.", null], ["Child cover\nPremiums stop when you turn 25.", null],
  ["Premiums stop when you turn 65.\nThis does not apply to the basic plan.", null],
  // A rider's own section, or a condition opened on the line above, on every wording (TE2 and Critic on #1446).
  ["Critical Illness Rider\nPremiums stop at age 55.", null], ["Critical Illness Rider\nSum assured: S$50,000\nPremiums payable to age 55", null], ["Premium S$300.00 a year\n\nTERM RIDER:\nPremiums payable to age 60", null],
  ["If you become totally disabled,\npremiums stop at age 60.", null], ["Premiums payable to age 65.\n\nCritical Illness Rider\nPremiums payable to age 65.", 65],
  ["Basic plan: Lotus Whole Life\nPremiums payable to age 65\n\nWaiver of Premium Rider\nPremiums payable to age 60", null],
  ["Lotus Whole Life\nCritical Illness Rider\nPremiums payable to age 65", 65], ["Riders\n- Critical Illness Rider\nPremiums payable to age 65", 65], ["Rider: Waiver of Premium Rider\nPremiums payable to age 65", 65],
  // The rider's section closes, and the policy's own age below it is read (Critic on #1456).
  ...["\nBasic plan: Lotus Whole Life\n", "Plan: Lotus Whole Life\nSum assured: S$100,000\n", "\nTotal annual premium: S$900.00\n", "\nPolicy number: EX-1301\n", "\nLotus Life 100\n", "\nMain benefit: Death\n"]
    .map((x): [string, number] => ["Critical Illness Rider\nSum assured: S$50,000\n" + x + "Premiums payable to age 65", 65]),
  ["Benefits\nDeath S$100,000\nCritical Illness Rider\nTotal: S$150,000\nPremiums payable to age 65", 65], ["Basic sum assured S$100,000\nWaiver of Premium Rider\n\nPremium S$900.00 a year\nPremiums payable to age 65", 65],
  ["Lotus Life S$100,000\nAccident Rider\nLife assured: Tan Mei\nPremiums payable to age 65", 65], ["When you signed on 1 May 2020,\nPremiums payable to age 65", 65], ["If the life assured is living,\nPremiums payable to age 65", 65],
  ["Riders:\nCritical Illness Rider:\nS$50,000\nPremiums payable to age 65", 65], ["Critical Illness Rider\nSum assured: S$50,000\nBase premium: S$900.00\nPremiums payable to age 65", 65],
  ["Whole Life Assurance including Accident Rider\nPremiums payable to age 65", 65], ["If your policy is in force,\nPremiums payable to age 65", 65], ["Unless we tell you otherwise,\nPremiums payable to age 65", 65],
  ["Critical Illness Rider\nThe policy's premiums stop at age 65.", 65], ["Critical Illness Rider\nAll premiums stop at age 65.", 65],
  ["No Rider\nPremiums payable to age 65", 65], ["If you have a question, call us.\nPremiums payable to age 65", 65],
  // The older wordings are read as before, whatever ordinary lines stand around them (Critic round 2 on #1446).
  ["Riders: None\nPremiums payable to age 65", 65], ["Premium details:\nPremiums payable to age 65", 65], ["12 Example Road,\nPremiums payable to age 65", 65], ["For the life assured\nPremiums payable to age 65", 65],
  ["Premiums payable to age 65.\nThis is for the basic plan.", 65], ["Policy Schedule\nLife Plan with Critical Illness Rider\nPremiums payable to age 65", 65], ["Premiums payable to age 65.\nCritical Illness Rider\nPremiums payable to age 65.", 65],
  ["Optional benefit (not taken up)\nYou stop paying premiums at age 65.", null], ["For limited pay plans\nPremium cessation age: 65", null], ["Example\nYou stop paying premiums when you turn 65.", null],
  ["Waiver of premium rider\nNo further premiums are payable after age 60.", null], ["For Plan B,\nno premiums are payable after age 67.", null],
  ["Critical Illness Rider\nSum assured: S$50,000\nBasic Plan\nPremium cessation age: 67", 67], ["Policy Schedule\nPlan: Lotus Whole Life\nInsured: Mira Tan\nPremium cessation age: 67", 67],
  ["You pay premiums until 67.", null], ["No more premiums after age 67.\nPremiums are payable to age 85.", null], ["No more premiums after age 67.\nNext premium due: 1 May 2027", null],
  ["Rider premiums payable to age 60", null], ["Premiums payable to age 65\nRider: premiums payable to age 60", null], ["If you elect, premiums payable to age 65", null],
  ["Premiums payable until age 65. Next premium due 1 Mar 2027", null], ["Premium payable to age 65\nPremium due: S$300 on 01/05/2026", null],
  ["Premiums payable to age 65 for the Life Assured. Premium for the Policyholder payable until age 70", null], ["Premiums payable to age 65, then S$900 a year until age 99", null], ["Premiums payable to age 65.\nPremiums payable to age 70.", null], ["Entry age 41. Annual premium S$286.50", null]] as const)
  assert.equal(premiumAgeEnd([{ page: 1, text: t }]), want, t);
assert.equal(leftOutKeepsTotal("paid_up"), true);
assert.equal(uploadCanHelp(0, 0, [{ why: "paid_up" }]), false);
assert.equal(tableLeftOutNote([{ name: "Endowment 1976", why: "paid_up" }], new Map(), false), "The total leaves out Endowment 1976: its document prints that it is paid up, with no further premiums due.");
console.log("paid-up premium: pure cases passed");

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
  console.log("paid-up premium: database cases skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  process.exit(0);
}
delete process.env.DEARPOLICY_BENEFIT_TABLE;
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  const { query } = await import("@/lib/db/client");
  const { summarisePremiums } = await import("@/lib/policies/premium-summary");
  const id = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household paid-up premium')", [id]);
    const tan = { id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Tan Ah Kow','parent') RETURNING id", [id])).rows[0].id, display_name: "Tan Ah Kow", preferred_name: null, relationship: "parent" };
    const policy = async (product: string, number: string, page: string, amount: number, who = tan) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Example Life',$5,'Life',$6,$6,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, who.id, product, number, `${pid}.pdf`]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, who.id, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, page]);
      await query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,notes)
        VALUES($1,$2,$3,'Example Life',$4,$5,$6,'SGD','yearly',$2,'Extracted current premium from personalised policy document')`, [id, pid, who.id, product, number, amount]);
      return pid;
    };
    await policy("Whole Life 1976", "WL-197601", "WHOLE LIFE POLICY\nPolicy No: WL-197601\nLife Assured: Tan Ah Kow\nAnnual premium: S$186.50\nEndorsement: The premium-paying term ended 3rd March 2014. Policy is now fully paid-up; no further premiums are due.", 186.5);
    await policy("Shield Plan", "SH-88120", "SHIELD PLAN SCHEDULE\nPolicy No: SH-88120\nInsured: Tan Ah Kow\nAnnual premium: S$1,284.00\nOnce premiums are completed, no further premiums are payable.", 1284);
    // TE2 on PR 1230: a page whose only premium end is "payable until <past date>" is read too (the page prefilter).
    await policy("ElderGuard Supplement", "EG-25001", "ELDERGUARD SUPPLEMENT SCHEDULE\nPolicy No: EG-25001\nInsured: Tan Ah Kow\nAnnual Premium: S$1,180.00\nPremiums payable until the policy anniversary on 1 May 2025 (age 67).", 1180);
    await test("the paid-up policy is left out of the total and said to be; the other is counted", async () => {
      const s = await summarisePremiums(id, tan);
      assert.equal(Math.round(s.annual * 100) / 100, 1284, JSON.stringify({ annual: s.annual, items: s.items.map((i) => i.product_name) }));
      assert.match(s.note ?? "", /Whole Life 1976/, s.note ?? "");
      assert.match(s.note ?? "", /ElderGuard Supplement/, s.note ?? "");
      assert.equal(s.uploadCanHelp, false);
      assert.deepEqual(s.missing, []);
    });
    await test("the same with a household memo (one paid-up read per household)", async () => {
      const memo = {};
      const s = await summarisePremiums(id, tan, undefined, memo);
      assert.equal(Math.round(s.annual * 100) / 100, 1284);
      assert.match(s.note ?? "", /Whole Life 1976/); assert.match(s.note ?? "", /ElderGuard Supplement/); assert.match(s.note ?? "", /paid up/);
    });
    // TE2 round 120 #2: "PREMIUMS PAYABLE TO AGE 65" on the policy of a person born in 1936 has stopped; for a person not yet
    // past 65, or with no date of birth on record, it is still counted.
    const person = async (name: string, born: string | null) => ({ id: (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship,date_of_birth) VALUES($1,$2,'parent',$3) RETURNING id", [id, name, born])).rows[0].id, display_name: name, preferred_name: null, relationship: "parent" });
    const moi = await person("Tan Ah Moi", "1936-11-11"), lim = await person("Lim Bee Hoon", "1980-04-02"), ong = await person("Ong Kim Swee", null);
    const old = (n: string) => `POLICY SCHEDULE\nPOLICY NO. ${n}\nDATE OF COMMENCEMENT: 1ST MARCH 1977\nSUM ASSURED: S$10,000\nWITH PROFITS. PREMIUMS PAYABLE TO AGE 65.\nANNUAL PREMIUM: S$286.50`;
    await policy("Whole Life With Profits", "SM-7704419", old("SM-7704419"), 286.5, moi);
    await policy("Whole Life With Profits", "SM-9004420", old("SM-9004420"), 286.5, lim);
    await policy("Whole Life With Profits", "SM-7704421", old("SM-7704421"), 286.5, ong);
    await test("A1 premiums payable to age 65, the life assured is 90: left out and said to be", async () => {
      const s = await summarisePremiums(id, moi);
      assert.ok(!s.items.some((i) => i.product_name === "Whole Life With Profits"), JSON.stringify(s.items.map((i) => i.product_name)));
      assert.match(s.note ?? "", /Whole Life With Profits: its premiums stopped at the age its document prints/, s.note ?? "");
      assert.equal(s.recordCurrencies && Object.values(s.recordCurrencies)[0], "SGD", "Payment records keeps the left-out record's currency");
    });
    // TE2 round 147 #1: the figure between "Premium" and "payable until age 67"; the person is past 67.
    await policy("Eldercare Plan", "EC-5501147", "POLICY SCHEDULE\nPolicy No. EC-5501147\nEldercare Plan\nPremium: S$38.20 per month, payable until age 67", 38.2, moi);
    await test("A1b a premium printed with its figure, payable until age 67, of a person past it: left out and said to be", async () => {
      const s = await summarisePremiums(id, moi);
      assert.ok(!s.items.some((i) => i.product_name === "Eldercare Plan"), JSON.stringify(s.items.map((i) => i.product_name)));
      assert.match(s.note ?? "", /Eldercare Plan[^.]*premiums stopped at the age/, s.note ?? "");
    });
    // TE2 round 149: the age said by the policy anniversary after it; past it for one person, not for the other.
    const care = (n: string) => `POLICY SCHEDULE\nPolicy No. ${n}\nCare Income Plan\nPremium: S$62.00 per month\nPremiums are payable until the policy anniversary after age 67.\nCover continues for life after premiums stop.`;
    await policy("Care Income Plan", "CI-6701149", care("CI-6701149"), 744, moi);
    const goh = await person("Goh Mei Ling", "1985-06-06");
    await policy("Care Income Plan Two", "CI-6701150", care("CI-6701150"), 744, goh);
    await test("A1c premiums payable until the policy anniversary after age 67: left out for a person past it, counted for one who is not", async () => {
      const s = await summarisePremiums(id, moi);
      assert.ok(!s.items.some((i) => i.product_name === "Care Income Plan"), JSON.stringify(s.items.map((i) => i.product_name)));
      assert.match(s.note ?? "", /Care Income Plan[^.]*premiums stopped at the age/, s.note ?? "");
      const young = await summarisePremiums(id, goh);
      assert.ok(young.items.some((i) => i.product_name === "Care Income Plan Two"), JSON.stringify(young.items.map((i) => i.product_name)));
    });
    // A policy linked to two people, one past 65 and one not: whose age is meant is not known, so it is still counted.
    const two = await policy("Whole Life With Profits Joint", "SM-7704422", old("SM-7704422"), 286.5, moi);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [two, lim.id, id]);
    await test("A2b CONTROL: two people linked, one under the age: still counted", async () => {
      const s = await summarisePremiums(id, moi);
      assert.ok(s.items.some((i) => i.product_name === "Whole Life With Profits Joint"), JSON.stringify(s.items.map((i) => i.product_name)));
    });
    await test("A2 CONTROLS: not yet 65, or no date of birth on record: still counted", async () => {
      for (const who of [lim, ong]) { const s = await summarisePremiums(id, who); assert.equal(Math.round(s.annual * 100) / 100, 286.5, who.display_name); }
    });
    // Critic on PR 1300: the same when the premium comes from the benefit table, not a premium record.
    const tablePid = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
      VALUES($1,$2,$3,'Endowment 1975','Example Life','EN-7500001','Life',$4,$4,'ready','scan_clean',true,'personal_schedule',95)`, [tablePid, id, moi.id, `${tablePid}.pdf`]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [tablePid, moi.id, id]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, tablePid, "POLICY SCHEDULE\nPOLICY NO. EN-7500001\nPREMIUMS PAYABLE TO AGE 65.\nANNUAL PREMIUM: S$500.00"]);
    const cover = { product: "Endowment 1975", cover: "Endowment 1975", plan: null, policyNumber: "EN-7500001", premium: 500, premiumFrequency: "annual", currency: "SGD", premiumCurrency: "SGD",
      premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null, documentPeriodFrom: null, documentPeriodTo: null, documentKind: "personal_proof",
      source: { documentId: tablePid, page: 1, quote: "ANNUAL PREMIUM: S$500.00" }, premiumSource: { documentId: tablePid, page: 1, quote: "ANNUAL PREMIUM: S$500.00" }, ended: false } as unknown as import("@/lib/policies/premium-summary").TablePremiumCover;
    await test("A3 the same from the benefit table: the age-passed policy's table premium is left out", async () => {
      const s = await summarisePremiums(id, moi, { covers: [cover], today: Math.floor(Date.now() / 86_400_000) });
      assert.ok(!s.items.some((i) => i.product_name === "Endowment 1975"), JSON.stringify(s.items.map((i) => [i.product_name, i.amount])));
      assert.match(s.note ?? "", /Endowment 1975/, s.note ?? "");
    });
  } finally {
    for (const t of ["premium_records", "policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
  }
  console.log(`paid-up premium: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
  process.exit(0);
}
void main();
