/** Second review round, 12 Dec 2026: made-up schedules printed the premium as one field on a line of fields ("Sum assured:
 * S$200,000 <tab> Annual premium: S$2,480.00 <tab> Cover ends: 31 May 2059"), as "Total annual premium: S$412.00", and on a
 * home schedule beside "Insured home: Blk 123 Example Road". Each premium was dropped, so the policy's payment was missing.
 * A plain premium field counts as the page's plain premium line; a line naming a thing that is insured names no life.
 * Made-up documents in several currencies; no model, database or network.
 *   npm run benefit-table:field-line-premium-test */
import assert from "node:assert/strict";
import { checkReading } from "@/lib/benefit-table/check";
import { otherLife } from "@/lib/benefit-table/lives";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const ANN = "Ann Lee";
/** One cover for Ann read from `sumLine`; the reading's premium and its quote as given. */
function read(lines: string[], sumLine: string, sum: number, premium: number | null, premiumQuote: string | null, people: string[] = [ANN]) {
  const page = ["GUARD PLAN - SCHEDULE", ...lines].join("\n");
  const r = checkReading({ id: "dddddddd-0000-4000-8000-0000000000a1", name: "s.pdf", readable: true, pages: [{ page: 1, text: page }], people },
    { document: { kind: "personal_proof", product: "Guard Plan", insurer: null, namedPeople: [ANN], plan: null, periodFrom: null, periodTo: null },
      covers: [{ person: ANN, product: "Guard Plan", cover: "Guard Plan", plan: null, riderOf: null, policyNumber: null, premium, premiumQuote, premiumFrequency: null, asOf: null, startDate: null, endDate: null,
        page: 1, sumInsured: sum, quote: sumLine }], benefits: [] });
  assert.equal(r.covers.length, 1, JSON.stringify(r.dropped));
  return r.covers[0];
}
const HOLDER = `Policy number: GP-1\tLife assured: ${ANN}`;

for (const [sign, premium, printed] of [["S$", 2480, "2,480.00"], ["RM ", 3200.5, "3,200.50"], ["£", 318, "318.00"], ["$", 228, "228.00"]] as [string, number, string][]) {
  test(`a premium printed as a field on a line of fields is kept (${sign.trim()})`, () => {
    const field = `Annual premium: ${sign}${printed}`, sumLine = `Death benefit\t${sign}200,000`;
    const c = read([HOLDER, `Policy date: 1 June 2024\t${field}\tCover ends: 31 May 2059`, sumLine], sumLine, 200000, premium, field);
    assert.equal(c.premium, premium); assert.equal(c.premiumLabel, "Annual premium"); assert.match(c.premiumSource!.excerpt, /Annual premium/);
  });
}
test("the premium field first on its line is still one premium line, as before", () => {
  const sumLine = "Death benefit\tS$200,000";
  assert.equal(read([HOLDER, "Annual premium: S$2,480.00\tCover ends: 31 May 2059", sumLine], sumLine, 200000, 2480, "Annual premium: S$2,480.00").premium, 2480);
});
test("a premium field the reading did not give is filled from its own cell, first on its line or not", () => {
  const sumLine = "Death benefit\tS$200,000";
  assert.equal(read([HOLDER, "Annual premium: S$2,480.00\tCover ends: 31 May 2059", sumLine], sumLine, 200000, null, null).premium, 2480);
  const c = read([HOLDER, "Policy date: 1 June 2024\tAnnual premium: S$2,480.00\tCover ends: 31 May 2059", sumLine], sumLine, 200000, null, null);
  assert.equal(c.premium, 2480); assert.equal(c.premiumLabel, "Annual premium");
  assert.equal(read([HOLDER, "Annual premium: S$2,480.00\tMonthly premium: S$210.00", sumLine], sumLine, 200000, null, null).premium, null, "two premium fields");
});
test("two premium fields, a rider's or first-year premium field, or a field that is no premium give none", () => {
  const sumLine = "Death benefit\tS$200,000";
  assert.equal(read([HOLDER, "Annual premium: S$2,480.00\tMonthly premium: S$210.00", sumLine], sumLine, 200000, 2480, "Annual premium: S$2,480.00").premium, null, "two premium fields");
  assert.equal(read([HOLDER, "Policy date: 1 June 2024\tAnnual premium: S$2,480.00", "Instalment Premium : 470.85", sumLine], sumLine, 200000, 2480, "Annual premium: S$2,480.00").premium, null, "a field and a line");
  assert.equal(read([HOLDER, "Policy date: 1 June 2024\tRider premium: S$2,480.00", sumLine], sumLine, 200000, 2480, "Rider premium: S$2,480.00").premium, null, "a rider's premium");
  assert.equal(read([HOLDER, "Policy date: 1 June 2024\tFirst year premium: S$2,480.00", sumLine], sumLine, 200000, 2480, "First year premium: S$2,480.00").premium, null, "a first-year premium");
  assert.equal(read([HOLDER, "Policy date: 1 June 2024\tSurrender value: S$2,480.00", sumLine], sumLine, 200000, 2480, "Surrender value: S$2,480.00").premium, null, "not a premium");
  // How often it is paid, after the figure, does not stop it ("S$210.00 monthly"; Critic on #679).
  for (const [field, p] of [["Monthly premium: S$210.00 monthly", 210], ["Annual premium: S$2,480.00 yearly", 2480]] as [string, number][])
    assert.equal(read([HOLDER, `Policy date: 1 June 2024\t${field}`, sumLine], sumLine, 200000, null, null).premium, p, field);
  // A number grouped with spaces is never read as its first group, as a field or on a plain line; a bare count before a
  // frequency word is no premium (Test engineer on #679).
  for (const field of ["Annual premium: S$ 2 480", "Annual premium: S$12\u202f480.00", "Annual premium: 2\u00a0480", "Annual premium: 12 monthly", "Premium: 6 weekly"])
    assert.equal(read([HOLDER, `Policy date: 1 June 2024\t${field}`, sumLine], sumLine, 200000, null, null).premium, null, field);
  for (const line of ["Annual premium : S$ 2 480", "Instalment Premium : 12\u202f480.00"]) assert.equal(read([HOLDER, line, sumLine], sumLine, 200000, null, null).premium, null, line);
  assert.equal(read([HOLDER, "Policy date: 1 June 2024\tAnnual premium: 2480 monthly", sumLine], sumLine, 200000, null, null).premium, null);
  assert.equal(read([HOLDER, "Policy date: 1 June 2024\tAnnual premium: 210.50 monthly", sumLine], sumLine, 200000, null, null).premium, 210.5);
  // A premium field whose value is not money gives none, given or filled in (Critic on #679).
  for (const field of ["Annual premium: 12 months", "Annual premium: 5% discount applied", "Annual premium: 20 years"])
    assert.equal(read([HOLDER, `Policy date: 1 June 2024\t${field}`, sumLine], sumLine, 200000, null, null).premium, null, field);
});
test("a premium field on a page that names another life is still withheld", () => {
  const sumLine = "Death benefit\tS$200,000", field = "Annual premium: S$2,480.00";
  assert.equal(read([HOLDER, `Policy date: 1 June 2024\t${field}`, "Spouse: Cy Lee", sumLine], sumLine, 200000, 2480, field).premium, null);
  assert.equal(read([`Policy number: GP-1\tLife assured: ${ANN}\tPolicyholder: Bo Tan`, `Policy date: 1 June 2024\t${field}`, sumLine], sumLine, 200000, 2480, field).premium, null);
});
test('"Total annual premium" on its own line is a plain premium line, also when the reading gave none', () => {
  const sumLine = "Accidental death\tHK$300,000";
  const given = read([HOLDER, "Total annual premium: HK$412.00", sumLine], sumLine, 300000, 412, "Total annual premium: HK$412.00");
  assert.equal(given.premium, 412); assert.equal(given.premiumLabel, "Total annual premium");
  assert.equal(read([HOLDER, "Total annual premium: HK$412.00", sumLine], sumLine, 300000, null, null).premium, 412);
  assert.equal(read([HOLDER, "Total rider premium: HK$412.00", sumLine], sumLine, 300000, 412, "Total rider premium: HK$412.00").premium, null);
});
test("a line naming a thing that is insured names no life; a line naming another person still does", () => {
  for (const line of ["Insured home: Blk 123 Example Road", "Insured property: 4 Sample Lane, Leeds", "Insured vehicle: Toyota Vios SLK 1234 A", "Insured address\t12 Jalan Contoh", "Insured premises: Unit 5 Example Park"])
    assert.equal(otherLife(`Insured: ${ANN}\n${line}\nAnnual premium: $228.00`, ANN, [ANN]), false, line);
  for (const line of ["Insured: Bo Tan", "Insured person: Bo Tan", "Life assured\tBo Tan", "Policyholder: Bo Tan", "Insured vehicle owner: Bo Tan", "Insured home owner: Bo Tan", "Owner: Bo Tan",
    "Insured vehicle driver: Bo Tan", "Insured car driver\tBo Tan", "Insured trip traveller: Bo Tan", "Insured home occupant: Bo Tan"])
    assert.equal(otherLife(`Life assured: ${ANN}\n${line}\nAnnual premium: $228.00`, ANN, [ANN]), true, line);
  const sumLine = "A\tHousehold contents\t$70,000", field = "Annual premium: $228.00";
  const c = read([`Policy number: KH-1\tInsured: ${ANN}\tInsured home: Blk 123 Example Road`, `Period of insurance: 1 March 2027 to 29 February 2028\t${field}`, "Section\tWhat is covered\tSum insured", sumLine], sumLine, 70000, 228, field);
  assert.equal(c.premium, 228);
});

/** The line that makes a document takaful (TAKAFUL_CUE). */
const TKF = "FAMILY TAKAFUL CERTIFICATE";
test("a takaful certificate's contribution is its premium: on a plain line, as a field, given or filled in", () => {
  const sumLine = "Death benefit\tRM200,000";
  for (const [line, label, p] of [["Contribution : RM 1,200.00", "Contribution", 1200], ["Annual Contribution : RM 1,200.00", "Annual Contribution", 1200], ["Monthly contribution: RM105.50", "Monthly contribution", 105.5],
    ["Contribution payable: RM 640.00", "Contribution payable", 640], ["Contribution amount: 88.20", "Contribution amount", 88.2]] as [string, string, number][]) {
    const given = read([TKF, HOLDER, line, sumLine], sumLine, 200000, p, line);
    assert.equal(given.premium, p, line); assert.equal(given.premiumLabel, label);
    assert.equal(read([TKF, HOLDER, line, sumLine], sumLine, 200000, null, null).premium, p, `${line} (filled in)`);
  }
  const field = "Annual contribution: RM 1,200.00";
  const c = read([TKF, HOLDER, `Certificate date: 1 June 2024\t${field}\tCover ends: 31 May 2059`, sumLine], sumLine, 200000, 1200, field);
  assert.equal(c.premium, 1200); assert.equal(c.premiumLabel, "Annual contribution");
  const m = read([TKF, HOLDER, "Contribution : RM 100.00", "Contribution mode : Monthly", sumLine], sumLine, 200000, null, null);
  assert.equal(m.premium, 100); assert.equal(m.premiumFrequency, "Monthly");
  // The tabarru' fund is named only by takaful, so it marks the document too.
  assert.equal(read(["Part of each contribution goes to the Tabarru' fund.", HOLDER, "Contribution : RM 100.00", sumLine], sumLine, 200000, null, null).premium, 100, "tabarru' cue");
});
test("a contribution that is someone's share, a fund's, a rate, money paid to date or one of two is never the premium", () => {
  const sumLine = "Death benefit\tRM200,000";
  for (const line of ["Employer contribution : RM 1,200.00", "CPF contribution : S$1,200.00", "Member contribution : RM 1,200.00", "Tabarru contribution : RM 1,200.00", "Rider contribution : RM 1,200.00",
    "First year contribution : RM 1,200.00", "Contribution rate : 1,200.00", "Contribution to the fund : RM 1,200.00", "Contributions to date : RM 1,200.00",
    "Total contribution : RM 1,200.00", "Total contribution payable : RM 1,200.00", "Contribution paid : RM 1,200.00", "Total contribution paid : RM 1,200.00"]) {
    assert.equal(read([TKF, HOLDER, line, sumLine], sumLine, 200000, 1200, line).premium, null, line);
    assert.equal(read([TKF, HOLDER, line, sumLine], sumLine, 200000, null, null).premium, null, `${line} (filled in)`);
  }
  assert.equal(read([TKF, HOLDER, "Annual contribution : RM 1,200.00", "Monthly contribution : RM 105.00", sumLine], sumLine, 200000, 1200, "Annual contribution : RM 1,200.00").premium, null, "two contribution lines");
  assert.equal(read([TKF, HOLDER, "Annual contribution : RM 1,200.00", "Annual premium : RM 1,200.00", sumLine], sumLine, 200000, null, null).premium, null, "a contribution and a premium line");
  assert.equal(read([TKF, HOLDER, "Certificate date: 1 June 2024\tAnnual contribution: 5% of salary", sumLine], sumLine, 200000, null, null).premium, null, "a rate as a field");
  assert.equal(read([TKF, HOLDER, "Annual contribution : RM 1,200.00", "Spouse: Cy Lee", sumLine], sumLine, 200000, 1200, "Annual contribution : RM 1,200.00").premium, null, "another life on the page");
});
test("a contribution on a document that does not say it is takaful is money put in, never the premium (TE F2, #738)", () => {
  const sumLine = "Death benefit\tS$200,000";
  for (const line of ["Contribution amount: S$5,000", "Contribution: S$24,000", "Annual Contribution : S$1,200.00", "Contribution payable: S$640.00", "Monthly contribution: S$105.50"]) {
    assert.equal(read([HOLDER, line, "Contribution mode: Monthly", sumLine], sumLine, 200000, null, null).premium, null, `${line} (filled in)`);
    assert.equal(read([HOLDER, line, sumLine], sumLine, 200000, Number(line.replace(/^[^\d]*/, "").replace(/,/g, "")), line).premium, null, line);
  }
});
test("a premium keeps its own frequency and is not lost to a contribution line (TE F1, F3, #738)", () => {
  const sumLine = "Death benefit\tS$200,000";
  for (const freq of ["CPF contribution frequency: Monthly", "Employer contribution mode: Monthly", "Tabarru contribution mode: Monthly"]) {
    for (const cue of [[], [TKF]]) {
      const c = read([...cue, HOLDER, "Annual premium: S$1,200.00", freq, sumLine], sumLine, 200000, null, null);
      assert.equal(c.premium, 1200, freq); assert.equal(c.premiumFrequency, null, `${freq}${cue.length ? " (takaful)" : ""}`);
    }
  }
  for (const line of ["Contribution: S$300.00", "Total contribution: S$300.00", "Contribution amount: S$300.00"])
    assert.equal(read([HOLDER, "Annual premium: S$1,200.00", line, sumLine], sumLine, 200000, null, null).premium, 1200, line);
});
console.log(`benefit-table field line premium: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
