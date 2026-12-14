/** Coverage draws each cover as a policy sheet in its kind's colour (components/cover-kinds.ts coverSheet, the
 * --cover-* tokens Home uses). Colour is the kind only, never a status: a cover its schedule marks as not in force is
 * the plain sheet, and a name that places nowhere is the plain sheet. The cover's own name decides before its product.
 * Made-up names. Renders the real component; no database, no network.
 *   node --import tsx scripts/format/coverage-sheet-colour-test.ts */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { coverSheet } from "@/components/cover-kinds";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("kind colours by name, the cover's own name first", () => {
  assert.equal(coverSheet("Harbour Shield Plan A", "Hospital and surgical").card, "hospital");
  assert.equal(coverSheet("Hospital Plan", "Death Benefit").card, "death");
  assert.equal(coverSheet("Term Life Plan", "Accidental Death").card, "accident");
  assert.equal(coverSheet("Family Protector", "Hospital Cash Rider").card, "cash");
  assert.equal(coverSheet("Daily Cash Plan", "Daily Cash Plan").card, "cash");
  assert.equal(coverSheet("Lifetime Protector", "Critical Illness Rider").card, "ci");
  assert.equal(coverSheet("Single Trip", "Travel").card, "travel");
  assert.equal(coverSheet("Pro Lifetime Protector - Max", "DOUBLE CRITICAL COVER").card, "ci");
  // Another kind in the cover's own name wins over the "critical cover" words; "non-critical" is not critical illness.
  assert.equal(coverSheet("Family Plan", "Accident Critical Cover").card, "accident");
  assert.equal(coverSheet("Family Plan", "Total and Permanent Disability Critical Cover").card, "disability");
  assert.equal(coverSheet("Family Plan", "Hospital Critical Cover").card, "hospital");
  assert.equal(coverSheet("Family Plan", "Non-Critical Cover").card, "other");
  assert.equal(coverSheet("Home Contents Insurance", "Home Contents Insurance").card, "property");
  assert.deepEqual(coverSheet("Group Term Life", "Group Term Life"), { card: "death", icon: "heart" });
  assert.deepEqual(coverSheet("Family Protector", "Hospital Cash Rider"), { card: "cash", icon: "cash" });
  // The product's "hospital cash" names the sheet only when the cover's own name places nowhere.
  assert.equal(coverSheet("Hospital Cash Plan", "Accidental Death").card, "accident");
});
test("a name that places nowhere is the plain sheet", () => {
  assert.deepEqual(coverSheet("Pro Lifetime Protector - Max", "Pro Lifetime Protector - Max"), { card: "other", icon: "shield" });
  assert.equal(coverSheet("Group Plan", "Flexi Benefit").card, "other");
  // Outpatient is hospital cover, as Home's Outpatient sheet is navy.
  assert.equal(coverSheet("Group Plan", "Outpatient").card, "hospital");
});

const source = { documentId: "d1", document: "Schedule", page: 1, excerpt: "" };
const cover = (key: string, product: string, name: string, notInForce: string | null) => ({ personId: "p1", coverKey: key, product, cover: name, plan: null, riderOf: null,
  policyNumber: null, sumInsured: 100000, premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "SGD", source, notInForce });
const data = (covers: ReturnType<typeof cover>[]) => ({ enabled: true, people: [{ id: "p1", name: "Ana", covers, rows: [] }], documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] }) as unknown as BenefitTableData;
const html = (covers: ReturnType<typeof cover>[]) => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: data(covers) }));

test("a live cover takes its kind's colour on Coverage", () => {
  const out = html([cover("h", "Shield Plan", "Hospital and surgical", null)]);
  assert.match(out, /data-testid="table-cover" data-card="hospital"/);
  assert.match(out, /<span class="cov-cover-icon"><svg/);
});
test("a cover its schedule marks as not in force is a plain dashed page, not the unknown-kind sheet, with its status in words", () => {
  const out = html([cover("c", "Lifetime Protector", "Critical Illness Rider", "Manual Lapse")]);
  assert.match(out, /data-testid="table-cover" data-card="lapsed"/);
  assert.doesNotMatch(out, /data-card="ci"/);
  assert.doesNotMatch(out, /data-card="other"/);
  assert.match(out, /data-testid="table-not-in-force"/);
});

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
if (failures.length) process.exit(1);
