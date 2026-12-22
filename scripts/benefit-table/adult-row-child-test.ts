/** TE2 round 65 #3: a product summary prints "Accidental death: up to $250,000 an adult, $50,000 a child" and "Broken bones:
 * up to $3,000 for each adult and $1,500 for each child". Read with the kind of life in each row's conditions, the adult rows
 * were shown to a child of 7 beside her own schedule's $50,000, so she saw two death amounts. A row whose column or one
 * condition only says "adult" is not a child's, by the date of birth on the Family page (under 18): it stays listed with no
 * amount and the reason. A benefit's own name with "adult" in it (an accompanying adult's stay) is untouched, and a person
 * with no date of birth sees the row as before. Made-up documents; no model, database or network.
 *   npm run benefit-table:adult-row-child-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf, tierProblem, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const MAI = "Mai Walker", PRODUCT = "Accident Plus";
const KEY = coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null });

function tableFor(dob: string | null, sign = "A$") {
  const family: FamilyMember[] = [{ id: "p1", display_name: MAI, date_of_birth: dob }];
  const own = `Accidental death\t${sign}50,000`;
  const schedule: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000c1", name: "s.pdf", readable: true, pages: [{ page: 1, text: `${PRODUCT.toUpperCase()} - SCHEDULE\nInsured: ${MAI}\n${own}` }] };
  const r1 = checkReading(schedule, { document: { kind: "personal_proof", product: PRODUCT, insurer: null, namedPeople: [MAI], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: MAI, product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null, policyNumber: null, premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: 50000, quote: own }],
    benefits: [] });
  const death = `Accidental death: up to ${sign}250,000 an adult, ${sign}50,000 a child`, bones = `Broken bones: up to ${sign}3,000 for each adult and ${sign}1,500 for each child`,
    stay = `Accompanying adult's accommodation: up to ${sign}100 a night`;
  const summary: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000c2", name: "p.pdf", readable: true, pages: [{ page: 1, text: `${PRODUCT.toUpperCase()} - PRODUCT SUMMARY\nThis summary is not your policy schedule.\n${death}\n${bones}\n${stay}` }] };
  const row = (benefit: string, value: number, conditions: string[], quote: string) => ({ section: "Benefits", column: null, benefit, pays: "up_to", value, period: null, basis: null, asOf: null, percentOf: null,
    baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions, page: 1, quote });
  const r2 = checkReading(summary, { document: { kind: "product_summary", product: PRODUCT, insurer: null, namedPeople: [], plan: null, periodFrom: null, periodTo: null }, covers: [],
    benefits: [row("Accidental death", 250000, ["an adult"], death), row("Broken bones", 3000, ["for each adult"], bones), row("Accompanying adult's accommodation", 100, [], stay)] });
  const links = [...new Set(r2.benefits.map((b) => sectionKeyOf(r2.documentId, b)))].map((section) => ({ section, cover: KEY, why: "the plan's benefits" }));
  return assembleTable([r1, r2], family, links, [], new Date("2026-12-22T00:00:00Z"));
}
const shown = (t: ReturnType<typeof assembleTable>) => t.people[0].rows.map((x) => `${x.benefit} ${"amount" in x.figure ? x.figure.amount : x.figure.kind}`).sort();

test("a child of 7: the summary's adult rows show no amount, with the reason; the accompanying adult's stay is kept", () => {
  for (const sign of ["A$", "$", "S$"]) {
    const t = tableFor("2019-05-01", sign);
    const rows = shown(t);
    assert.ok(!rows.includes("Accidental death 250000") && !rows.includes("Broken bones 3000"), rows.join(" | "));
    assert.ok(rows.includes("Accompanying adult's accommodation 100"), rows.join(" | "));
    assert.ok((t.notForPerson ?? []).some((x) => x.benefit === "Accidental death" && /printed for an adult/.test(x.why)), JSON.stringify(t.notForPerson));
  }
});
test("controls: an adult, and a person with no date of birth, see the adult rows as before", () => {
  assert.ok(shown(tableFor("1984-03-01")).includes("Accidental death 250000"));
  assert.ok(shown(tableFor(null)).includes("Accidental death 250000"));
});
test("the rule: only a column or condition whose whole words say adult; under 18 only", () => {
  const b = (column: string | null, conditions: string[] = [], benefit = "Accidental death") => ({ benefit, column, conditions });
  for (const t of [b("Adult"), b("Adults"), b(null, ["an adult"]), b(null, ["(an adult)"]), b(null, ["for each adult"]), b(null, ["(per adult)"]), b(null, ["Adult only"]), b(null, ["adult insured"])])
    assert.match(tierProblem(t, "", 7) ?? "", /printed for an adult/, JSON.stringify(t));
  for (const t of [b(null, ["accompanying adult"]), b(null, ["an adult must accompany the child"]), b(null, [], "Adult vaccination"), b("Adult & Child"),
    // Counts of adults and benefits paid for someone staying with the child (Critic on PR 1130): the child's own benefits.
    b(null, ["per adult"], "Accompanying parent accommodation"), b(null, ["for one adult"], "Accompanying parent accommodation"), b(null, ["per adult"], "Parent accommodation per night"),
    b("Adult", [], "Accompanying adult accommodation"), b(null, ["an adult"], "Guardian's stay"), b(null, ["for one adult"])])
    assert.equal(tierProblem(t, "", 7), null, JSON.stringify(t));
  assert.equal(tierProblem(b("Adult"), "", 18), null);
  assert.equal(tierProblem(b("Adult"), "", null), null);
  // A condition only saying "child" is a child tier, like the row's own words ("for each child"): an adult whose own
  // documents never say they are insured as a child does not get it.
  assert.match(tierProblem(b(null, ["for each child"]), "", 42) ?? "", /printed for a child/);
  assert.match(tierProblem(b(null, ["for each child"], "Funeral expenses"), "", 40) ?? "", /printed for a child/, "a per-child row on another document, for an adult (Critic LOW: intended)");
  // A person under 18 by the Family page is a child: a child-only condition is theirs (TE2 on PR 1130).
  assert.equal(tierProblem(b(null, ["for each child"]), "", 7), null);
  assert.equal(tierProblem(b(null, ["a child"]), "", 7), null);
  assert.equal(tierProblem(b(null, ["for each child"]), "", null), null, "no date of birth: as on main (TE2 on PR 1130)");
});

console.log(`benefit-table adult row for a child: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
