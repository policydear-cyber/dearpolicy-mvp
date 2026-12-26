/** Fresh review, 12 Dec 2026: a clean digital critical illness schedule with three percentage rows ("20% of the sum
 * assured") was badged "Some amounts not used: 3 cover amounts could not be checked word for word against the document's
 * pages", while Coverage showed every amount worked out. An amount the reading worked out from a printed share is not on
 * the page, so it is not counted in what the household is told. Made-up lines in several currencies; pure.
 *   npm run documents:worked-out-share-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isWorkedOutShare, unverifiedPrinted } from "@/lib/documents/worked-out-share";
import { readInPartAdvice } from "@/lib/documents/failure-advice";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

test("an amount worked out from a share the line prints is a worked-out share", () => {
  for (const [evidenceText, amount] of [["Early stage major illness\t20% of the sum assured", 24000], ["Intermediate stage critical illness\t50% of the sum assured", 100000],
    ["Loss of one limb 50 % of the accidental death sum", 150000], ["Kematian akibat kemalangan\t200% daripada jumlah perlindungan", 160000], ["Terminal illness: 100 per cent of the Sum Insured", 250000],
    ["Severe stage\t100% of the sum assured, less any earlier stage payments", 120000]] as [string, number][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), true, evidenceText);
});
test("a line that prints its amount, prints no percentage, or has no amount is counted as before", () => {
  for (const [evidenceText, amount] of [["Death\tS$8,000", 8000], ["Death\tS$8,000", 80000], ["Listed minor conditions\tS$5,000 per condition, up to 3 claims", 5000],
    ["Critical illness 50% of the sum assured, RM 60,000", 60000], ["Co-insurance 10% up to S$25,500.00", 25500], ["Accidental death\t$20,000", 200000], ["", 5], [null, 5],
    ["Early stage major illness\t20% of the sum assured", null]] as [string | null, number | null][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), false, String(evidenceText));
});
test("a line that prints another number the amount does not follow from may be a mis-read figure: counted as before (Critic on #686)", () => {
  for (const [evidenceText, amount] of [["Co-insurance 10% up to S$25,500", 25000], ["Co-insurance 10% up to S$25,500", 2550.5], ["Co-insurance 10% up to S$25,500", 2550], ["Hospital cash S$100 per day (80% reimbursement)", 80], ["Annual premium S$1,200 incl. 8% GST", 96], ["Accidental death 100% of S$200,000", 20000],
    ["Hospital cash S$100 per day (80% reimbursement)", 1000], ["Outpatient 80% reimbursed, max S$1,200 per year", 12000], ["Dental 70% of bill up to RM500", 5000],
    ["Early stage 20% of the sum assured S$120,000", 12400]] as [string, number][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), false, `${evidenceText} / ${amount}`);
  // The amount is a printed percentage of a printed figure: worked out.
  for (const [evidenceText, amount] of [["Early stage 20% of the sum assured S$120,000", 24000], ["Loss of one eye 50% of HK$300,000", 150000],
    ["Minor burns 12.5% of £80,000", 10000]] as [string, number][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), true, `${evidenceText} / ${amount}`);
});
test("a percentage that is not a share of a sum is never a worked-out share (Test engineer on #686)", () => {
  for (const [evidenceText, amount] of [["5% GST", 50], ["100% refund", 5000], ["premium loading 25%", 3000], ["co-insurance 10%", 5000], ["Waiting period 90 days, 30% loading", 27],
    ["No-claim discount 10% of the premium", 120], ["Interest 3% of the amount owed", 90], ["Dental 70% of bill", 350], ["Critical illness 50%", 60000], ["Refund of 80% of the premiums paid", 4000]] as [string, number][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), false, `${evidenceText} / ${amount}`);
});
test("a share of what was claimed, charged, payable or lost, or of a limit, is not a share of a sum (Test engineer on #686)", () => {
  for (const [evidenceText, amount] of [["Co-payment 10% of the amount claimed", 500], ["Death benefit 20% of the amount payable", 4000], ["Property damage 50% of the amount of loss", 2500],
    ["Outpatient 75% of the amount incurred", 750], ["Maternity 80% of the benefit limit", 8000], ["Specialist 25% of any amount charged", 250], ["Dental 25% of the claim amount", 125],
    ["Outpatient 10% of the amount claimed under this benefit", 100], ["Surgery 60% of the amount billed", 600], ["Lost baggage 50% of the amount of the loss", 500], ["Top-up 30% of the cover limit", 3000],
    ["Hospital 90% of the amount paid", 900], ["Late fee 2% of the amount owed", 20], ["Late fee 2% of the amount due", 20], ["Fire 80% of the amount of losses", 800], ["Outpatient 50% of the amount of claims", 50], ["Repairs 50% of the amount of costs", 500], ["Legal 80% of the amount of fees", 800], ["Liability 75% of the amount of damages", 750]] as [string, number][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), false, `${evidenceText} / ${amount}`);
});
test("each word a percentage is charged or returned on keeps a line counted, even beside a real share; so does printing the stored amount", () => {
  for (const word of ["GST", "VAT", "SST", "tax", "taxes", "refund", "refunded", "loading", "co-insurance", "coinsurance", "co-pay", "copayment", "excess", "deductible", "discount", "interest", "rebate", "premium", "premiums",
    "reimbursed", "reimbursement", "bill"]) {
    assert.equal(isWorkedOutShare({ evidenceText: `Early stage 25% of the sum assured incl. 8% ${word}`, amount: 25000 }), false, word);
    assert.equal(isWorkedOutShare({ evidenceText: `Early stage 25% of the sum assured, ${word} applies`, amount: 25000 }), false, word);
  }
  assert.equal(isWorkedOutShare({ evidenceText: "Early stage 25% of the sum assured incl. all stages", amount: 25000 }), true);
  assert.equal(isWorkedOutShare({ evidenceText: "Early stage 20% of the sum assured S$24,000", amount: 24000 }), false, "the stored amount is printed: checked the usual way");
  assert.equal(isWorkedOutShare({ evidenceText: "Early stage 20% of the sum assured S$120,000 = S$24,000.00", amount: 24000 }), false);
});
test("one count for the reader and for the recount after a name is linked or dismissed", () => {
  const rows = [{ amount: 24000, evidenceText: "Early stage major illness\t20% of the sum assured", evidenceVerified: false }, { amount: 8000, evidenceText: "Death\tS$8,000", evidenceVerified: true },
    { amount: 80000, evidenceText: "Death\tS$8,000", evidenceVerified: false }, { amount: "60000", evidence_text: "Intermediate stage\t50% of the sum assured", evidence_verified: false },
    { amount: "50", evidence_text: "5% GST", evidence_verified: false }];
  assert.equal(unverifiedPrinted(rows), 2, "the mis-read death figure and the GST line count; the two shares do not");
  assert.equal(unverifiedPrinted([]), 0);
  const reader = readFileSync("lib/rag/ingest.ts", "utf8"), link = readFileSync("lib/policies/review-state.ts", "utf8");
  assert.match(readFileSync("app/api/policies/link-person/route.ts", "utf8"), /await refreshReviewState\(/, "the route recounts through it");
  assert.match(reader, /const unverifiedPrinted = unverifiedPrintedOf\(extraction\.insuredPeople\.flatMap\(\(p\) => p\.coverages\)\);/);
  assert.match(reader, /personalCoverageConfirmed && unverifiedPrinted\s*\n?\s*\? \["Read in part\.", uncheckable \? `\$\{uncheckable\} cover amount\$\{uncheckable === 1 \? "" : "s"\}/);
  assert.match(reader, /const uncheckable = Math\.max\(0, unverifiedPrinted - indexUnits\.length\);/);
  assert.match(reader, /unmatched > 0 \|\| unverifiedPrinted > 0 \|\| uploadProfileLinks\.length > 0/);
  assert.match(reader, /unverifiedPrinted \? `\$\{unverifiedPrinted\} extracted coverage item/);
  assert.doesNotMatch(reader, /unverified > 0|\$\{unverified\} (?:cover amount|extracted coverage)/);
  assert.match(link, /count: unverifiedPrinted\(unverifiedRows\.rows\)/);
  assert.doesNotMatch(link, /SELECT count\(\*\)::int AS count FROM policy_coverages[^`]*evidence_verified=false/);
});
test("the message for amounts that really could not be checked is unchanged and still gets its advice", () => {
  assert.ok(readInPartAdvice("Read in part. 2 cover amounts could not be checked word for word against the document's pages, so they are not shown as confirmed."));
  assert.equal(readInPartAdvice("Ready."), null);
});

console.log(`documents worked-out share: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
