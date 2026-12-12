/** Second review round, 12 Dec 2026: a made-up critical illness schedule printed its headline as one field among several
 * on a line ("Sum assured: S$200,000 <tab> Annual premium: S$2,480.00 <tab> Cover ends: 31 May 2059"). The reading quoted
 * the line above it (policy number and life assured), so the sum was dropped, Coverage said "Sum insured not printed", and
 * none of the "25% / 50% / 100% of the sum assured" rows showed an amount. The page's one sum insured line (ownSumLine) now
 * also reads the sum's own field on a line of labelled fields. Made-up documents; no model, database or network.
 *   npm run benefit-table:field-line-sum-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const PERSON = "Priya Fernando", PRODUCT = "CritiCare Multi";
const ID = "eeeeeeee-0000-4000-8000-0000000000e1";
const HEAD = `Policy number: ACM-7700215\tLife assured: ${PERSON}\tPolicy date: 1 June 2024`;
/** A schedule whose second line is `sumLine`; the cover is quoted from the line above it (HEAD), as the model did. */
function read(sumLine: string, sum: number, o: { extra?: string; named?: string[] } = {}) {
  const page = ["Aurelia Life Assurance", `${PRODUCT.toUpperCase()} - POLICY SCHEDULE`, HEAD, sumLine, "Benefit\tWhat is paid", "Early stage critical illness\t25% of the sum assured",
    "Advanced stage critical illness\t100% of the sum assured", o.extra ?? ""].join("\n");
  const doc: SourceDoc = { id: ID, name: "schedule.pdf", readable: true, pages: [{ page: 1, text: page }] };
  const cover = { person: PERSON, product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null, policyNumber: "ACM-7700215", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null,
    page: 1, sumInsured: sum, quote: HEAD };
  const row = (benefit: string, value: number, quote: string) => ({ section: null, column: null, benefit, pays: "percent", value, period: null, basis: null, asOf: null, percentOf: "sum_insured", baseAmount: null,
    baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  const r = checkReading(doc, { document: { kind: "personal_proof", product: PRODUCT, insurer: "Aurelia Life Assurance", namedPeople: o.named ?? [PERSON], plan: null, periodFrom: null, periodTo: null },
    covers: [cover], benefits: [row("Early stage critical illness", 25, "Early stage critical illness\t25% of the sum assured"), row("Advanced stage critical illness", 100, "Advanced stage critical illness\t100% of the sum assured")] });
  assert.equal(r.covers.length, 1, "the cover is always kept");
  const family: FamilyMember[] = [{ id: "m0", display_name: PERSON }];
  const t = assembleTable([r], family, [{ section: sectionKeyOf(ID, r.benefits[0]), cover: coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null }), why: "the plan's benefits" }]);
  const figures = t.people[0].rows.filter((x) => /critical illness/i.test(x.benefit)).map((x) => ("amount" in x.figure ? (x.figure as { amount: number }).amount : x.figure.kind));
  return { cover: r.covers[0], figures };
}

test("the sum's own field on a line of fields is the cover's sum, and its shares are worked out (S$)", () => {
  const { cover, figures } = read("Sum assured: S$200,000\tAnnual premium: S$2,480.00\tCover ends: 31 May 2059", 200000);
  assert.equal(cover.sumInsured, 200000);
  assert.equal(cover.currency, "SGD");
  assert.equal(cover.source.excerpt, "Sum assured: S$200,000");
  assert.deepEqual(figures, [50000, 200000]);
});
test("other wordings and currencies: 'Sum covered' in RM, 'Basic Sum Assured (US$)', the sum as the last field", () => {
  assert.equal(read("Sum covered: RM 80,000\tYearly contribution: RM 3,200.00", 80000).cover.sumInsured, 80000);
  assert.equal(read("Sum covered: RM 80,000\tYearly contribution: RM 3,200.00", 80000).cover.currency, "MYR");
  assert.equal(read("Basic Sum Assured (US$): 150,000\tPremium (US$): 900.00", 150000).cover.sumInsured, 150000);
  assert.equal(read("Plan type: Level\tSum insured: £120,000", 120000).cover.sumInsured, 120000);
});
test("without the rule's conditions the cover is kept with no sum, as before", () => {
  const none = (line: string, sum: number, o: { extra?: string; named?: string[] } = {}) => { const r = read(line, sum, o); assert.equal(r.cover.sumInsured, null, line); assert.deepEqual(r.figures, ["none", "none"], line); };
  // The figure is not the one the field prints.
  none("Sum assured: S$200,000\tAnnual premium: S$2,480.00", 250000);
  // The field prints two figures.
  none("Sum assured: S$200,000 (was S$150,000)\tAnnual premium: S$2,480.00", 200000);
  // Two sum fields on the page.
  none("Sum assured: S$200,000\tAnnual premium: S$2,480.00", 200000, { extra: "Sum assured: S$90,000\tCover ends: 31 May 2030" });
  // Another field labelled as a sum, with a word before it: which sum a share is of is not known (Test engineer on #674).
  none("Sum assured: S$200,000\tAdditional sum assured: S$50,000", 200000);
  none("Sum assured: HK$200,000\tAccident sum assured: HK$100,000", 200000);
  none("Sum assured: RM200,000\tAnnual premium: RM2,480.00", 200000, { extra: "Policy term: 20 years\tTotal sum assured: RM260,000" });
  none("Sum assured: £200,000\tDeath benefit insured amount: £260,000", 200000);
  none("Sum assured: S$200,000\tCover amount: S$50,000", 200000);
  none("Sum assured: S$200,000\tAnnual premium: S$2,480.00", 200000, { extra: "Policy term: 20 years\tCoverage amount: S$50,000" });
  // A table row, not a line of fields: a cell with no label of its own.
  none("Sum assured: S$200,000\tS$300,000\tS$400,000", 200000);
  none("Sum assured\tS$200,000\tAnnual premium: S$2,480.00", 400000);
  // A total, a rider's or a benefit's sum is not the policy's.
  none("Total sum assured: S$200,000\tAnnual premium: S$2,480.00", 200000);
  none("Rider sum assured: S$200,000\tAnnual premium: S$2,480.00", 200000);
  // The premium field's figure is never the sum.
  none("Annual premium: S$2,480.00\tCover ends: 31 May 2059", 2480);
  // Another life on the page.
  none("Sum assured: S$200,000\tAnnual premium: S$2,480.00", 200000, { extra: "Life assured: Marcus Fernando\tPolicy date: 1 June 2024", named: [PERSON, "Marcus Fernando"] });
});
test("the older shape, a sum insured line of its own, still reads", () => {
  assert.equal(read("Sum assured\tS$200,000", 200000).cover.sumInsured, 200000);
  assert.equal(read("Sum assured: S$200,000", 200000).cover.sumInsured, 200000);
});

console.log(`benefit-table field line sum: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
