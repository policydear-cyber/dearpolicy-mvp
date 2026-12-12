/** Fresh review, 12 Dec 2026: a clean digital critical illness schedule with three percentage rows ("20% of the sum
 * assured") was badged "Some amounts not used: 3 cover amounts could not be checked word for word against the document's
 * pages", while Coverage showed every amount worked out. An amount the reading worked out from a printed share is not on
 * the page, so it is not counted in what the household is told. Made-up lines in several currencies; pure.
 *   npm run documents:worked-out-share-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isWorkedOutShare } from "@/lib/documents/worked-out-share";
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
  for (const [evidenceText, amount] of [["Co-insurance 10% up to S$25,500", 25000], ["Co-insurance 10% up to S$25,500", 2550.5], ["Accidental death 100% of S$200,000", 20000],
    ["Hospital cash S$100 per day (80% reimbursement)", 1000], ["Outpatient 80% reimbursed, max S$1,200 per year", 12000], ["Dental 70% of bill up to RM500", 5000],
    ["Early stage 20% of the sum assured S$120,000", 12400]] as [string, number][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), false, `${evidenceText} / ${amount}`);
  // The amount is a printed percentage of a printed figure: worked out.
  for (const [evidenceText, amount] of [["Early stage 20% of the sum assured S$120,000", 24000], ["Loss of one eye 50% of HK$300,000", 150000],
    ["Minor burns 12.5% of £80,000", 10000]] as [string, number][])
    assert.equal(isWorkedOutShare({ evidenceText, amount }), true, `${evidenceText} / ${amount}`);
});
test("the reader leaves worked-out shares out of the household's message, the review flag and its reason", () => {
  const src = readFileSync("lib/rag/ingest.ts", "utf8");
  assert.match(src, /const unverifiedPrinted = [^\n]*!c\.evidenceVerified && !isWorkedOutShare\(c\)/);
  assert.match(src, /personalCoverageConfirmed && unverifiedPrinted\s*\n?\s*\? `Read in part\. \$\{unverifiedPrinted\} cover amount/);
  assert.match(src, /unmatched > 0 \|\| unverifiedPrinted > 0 \|\| uploadProfileLinks\.length > 0/);
  assert.match(src, /unverifiedPrinted \? `\$\{unverifiedPrinted\} extracted coverage item/);
  assert.doesNotMatch(src, /unverified > 0|\$\{unverified\} (?:cover amount|extracted coverage)/, "no household-facing or review use of the raw count");
});
test("the message for amounts that really could not be checked is unchanged and still gets its advice", () => {
  assert.ok(readInPartAdvice("Read in part. 2 cover amounts could not be checked word for word against the document's pages, so they are not shown as confirmed."));
  assert.equal(readInPartAdvice("Ready."), null);
});

console.log(`documents worked-out share: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
