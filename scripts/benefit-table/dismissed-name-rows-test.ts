/** New-household score round 25 (16 Dec): a certificate names two insured people, each with their own Critical Illness
 * row naming them. After the household said one printed name is not its family ("Not in my family"), that person's row was
 * shown under the other person left on the certificate (one person's S$70,000 read as the other's, benefit count up by one).
 * A row whose own label names another insured person of its document is never shown under someone else. Made-up names and
 * documents in several currencies; no model, database or network.
 *   npm run benefit-table:dismissed-name-rows-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, otherLifeLabel, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type CheckedReading, type SourceDoc } from "@/lib/benefit-table/check";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const DOC = "dddddddd-0000-4000-8000-0000000000a5", PRODUCT = "Critical Illness";
const KEY = coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null });

/** A certificate printing one Critical Illness line per insured person, each row labelled with that person's name. */
function certificate(sign: string, lives: { name: string; sum: number }[]): CheckedReading {
  const lines = lives.map((l) => `${PRODUCT} (${l.name})\t${sign}${l.sum.toLocaleString("en-US")}`);
  const page = `GROUP CRITICAL ILLNESS CERTIFICATE\nInsured persons: ${lives.map((l) => l.name).join(", ")}\nBenefit\tSum insured\n${lines.join("\n")}`;
  const doc: SourceDoc = { id: DOC, name: "c.pdf", readable: true, pages: [{ page: 1, text: page }] };
  const cover = (person: string, sum: number, quote: string) => ({ person, product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null, policyNumber: null, premium: null, premiumFrequency: null,
    asOf: null, startDate: null, endDate: null, page: 1, sumInsured: sum, quote });
  const row = (benefit: string, value: number, quote: string) => ({ section: null, column: "Sum insured", benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null,
    baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  return checkReading(doc, { document: { kind: "personal_proof", product: PRODUCT, insurer: null, namedPeople: lives.map((l) => l.name), plan: null, periodFrom: null, periodTo: null },
    covers: lives.map((l, i) => cover(l.name, l.sum, lines[i])),
    benefits: lives.map((l, i) => row(`${PRODUCT} (${l.name})`, l.sum, lines[i])) });
}
function table(r: CheckedReading, family: FamilyMember[]) {
  const links = [...new Set(r.benefits.map((b) => sectionKeyOf(r.documentId, b)))].map((section) => ({ section, cover: KEY, why: "the plan's benefits" }));
  return assembleTable([r], family, links);
}
const rows = (t: ReturnType<typeof assembleTable>, id: string) => (t.people.find((p) => p.id === id)?.rows ?? []).map((x) => `${x.benefit} ${"amount" in x.figure ? x.figure.amount : x.figure.kind}`).sort();
const notThem = (name: string) => ({ notThem: [{ documentId: DOC, name }], namedOn: [{ documentId: DOC, name }] });

for (const [sign, lives] of [
  ["S$", [{ name: "Dev Kumar", sum: 70000 }, { name: "Rina Wong", sum: 70000 }]],
  ["RM", [{ name: "Dev Kumar", sum: 50000 }, { name: "Rina Wong", sum: 80000 }]],
  ["£", [{ name: "Dev Kumar", sum: 40000 }, { name: "Rina Wong", sum: 40000 }, { name: "Sam Ortiz", sum: 40000 }]],
] as [string, { name: string; sum: number }[]][]) {
  const people: FamilyMember[] = lives.map((l, i) => ({ id: `p${i + 1}`, display_name: l.name }));
  test(`${sign}, ${lives.length} names: before any answer, each person has only their own row`, () => {
    const r = certificate(sign, lives);
    assert.equal(r.covers.length, lives.length);
    const t = table(r, people);
    lives.forEach((l, i) => assert.deepEqual(rows(t, `p${i + 1}`), [`${PRODUCT} (${l.name}) ${l.sum}`], l.name));
  });
  test(`${sign}, ${lives.length} names: after "Not in my family" for ${lives[1].name}, her row is under no one else`, () => {
    const r = certificate(sign, lives);
    const fam = people.map((p) => ({ ...p, ...notThem(lives[1].name) }));
    const t = table(r, fam);
    assert.deepEqual(rows(t, "p1"), [`${PRODUCT} (${lives[0].name}) ${lives[0].sum}`], rows(t, "p1").join(" | "));
    assert.deepEqual(rows(t, "p2"), [], "the dismissed person shows no cover from this document");
    if (lives[2]) assert.deepEqual(rows(t, "p3"), [`${PRODUCT} (${lives[2].name}) ${lives[2].sum}`]);
    assert.ok(t.unmatchedCovers.some((c) => c.person === lives[1].name), "her line stays under the document's other names");
    assert.ok((t.notForPerson ?? []).some((x) => x.personId === "p1" && /names Rina Wong, another person/.test(x.why)), "the reason is kept");
  });
  test(`${sign}, ${lives.length} names: only ${lives[0].name} in the family, the others never added`, () => {
    const t = table(certificate(sign, lives), [people[0]]);
    assert.deepEqual(rows(t, "p1"), [`${PRODUCT} (${lives[0].name}) ${lives[0].sum}`], rows(t, "p1").join(" | "));
  });
}

test("the rule: a full name the document prints a cover for, every word in the label, and not this person", () => {
  const lives = ["Dev Kumar", "Rina Wong"];
  assert.match(otherLifeLabel({ benefit: "Critical Illness (Rina Wong)", section: null }, "Dev Kumar", "Dev Kumar", lives)!, /names Rina Wong, another person/);
  assert.match(otherLifeLabel({ benefit: "Critical Illness", section: "Insured: WONG, RINA" }, "Dev Kumar", "Dev Kumar", lives)!, /another person/);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Dev Kumar)", section: null }, "Dev Kumar", "Dev Kumar", lives), null, "their own row");
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Dev Kumar)", section: null }, "DEV KUMAR", "Dev", lives), null, "their own row, as printed");
  assert.equal(otherLifeLabel({ benefit: "Joint benefit for Dev Kumar and Rina Wong", section: null }, "Dev Kumar", "Dev Kumar", lives), null, "names both: theirs too");
  for (const benefit of ["Critical Illness", "Critical Illness (Rina)", "Wong Family Plan", "Critical Illness (insured person 2)"])
    assert.equal(otherLifeLabel({ benefit, section: null }, "Dev Kumar", "Dev Kumar", lives), null, benefit);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Rina Wong)", section: null }, "Dev Kumar", "Dev Kumar", ["Dev Kumar"]), null, "a name the document prints no cover for withholds nothing");
  // Another spelling of this person's own name is never another person.
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Rina Mei Wong)", section: null }, "Rina Wong", "Rina Wong", ["Rina Mei Wong", "Dev Kumar"]), null);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (R. Wong)", section: null }, "Rina Wong", "Rina Wong", ["R. Wong", "Dev Kumar"]), null);
});

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`dismissed-name rows: ${passed} passed`);
