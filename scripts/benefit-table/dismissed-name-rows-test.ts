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
  assert.match(otherLifeLabel({ benefit: "Critical Illness (Rina Wong)" }, "Dev Kumar", "Dev Kumar", lives)!, /names Rina Wong, another person/);
  assert.match(otherLifeLabel({ benefit: "Critical Illness - WONG, RINA" }, "Dev Kumar", "Dev Kumar", lives)!, /another person/);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Dev Kumar)" }, "Dev Kumar", "Dev Kumar", lives), null, "their own row");
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Dev Kumar)" }, "DEV KUMAR", "Dev", lives), null, "their own row, as printed");
  assert.equal(otherLifeLabel({ benefit: "Joint benefit for Dev Kumar and Rina Wong" }, "Dev Kumar", "Dev Kumar", lives), null, "names both: theirs too");
  for (const benefit of ["Critical Illness", "Critical Illness (Rina)", "Wong Family Plan", "Critical Illness (insured person 2)"])
    assert.equal(otherLifeLabel({ benefit }, "Dev Kumar", "Dev Kumar", lives), null, benefit);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Rina Wong)" }, "Dev Kumar", "Dev Kumar", ["Dev Kumar"]), null, "a name the document prints no cover for withholds nothing");
  // Another spelling of this person's own name is never another person.
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Rina Mei Wong)" }, "Rina Wong", "Rina Wong", ["Rina Mei Wong", "Dev Kumar"]), null);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (R. Wong)" }, "Rina Wong", "Rina Wong", ["R. Wong", "Dev Kumar"]), null);
});

test("Critic LOWs on #916: payor and waiver rows, section headings, and a shorter name inside a longer one", () => {
  const lives = ["Dev Kumar", "Rina Wong"];
  for (const benefit of ["Payor Benefit (Rina Wong)", "Payer Premium Waiver - Rina Wong", "Waiver of Premium (Policyholder: Rina Wong)", "Policy Owner Rina Wong"])
    assert.equal(otherLifeLabel({ benefit }, "Dev Kumar", "Dev Kumar", lives), null, benefit);
  // A section heading naming the principal holds the dependants' rows too: only the row's own label counts.
  assert.equal(otherLifeLabel({ benefit: "Hospital Cash", section: "Member: Rina Wong" } as { benefit: string }, "Dev Kumar", "Dev Kumar", lives), null);
  // "Tan Wei" and "Tan Wei Ming" both printed: the longer name's row is never the shorter name's.
  assert.match(otherLifeLabel({ benefit: "Critical Illness (Tan Wei Ming)" }, "Tan Wei", "Tan Wei", ["Tan Wei", "Tan Wei Ming"])!, /names Tan Wei Ming/);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Tan Wei)" }, "Tan Wei", "Tan Wei", ["Tan Wei", "Tan Wei Ming"]), null);
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Tan Wei)" }, "Tan Wei Ming", "Tan Wei Ming", ["Tan Wei", "Tan Wei Ming"]) != null, true, "and the reverse");
  // Without the exact shorter name printed, the longer one may be this person's own fuller name: shown.
  assert.equal(otherLifeLabel({ benefit: "Critical Illness (Tan Wei Ming)" }, "Tan Wei", "Tan Wei", ["Tan Wei Ming", "Dev Kumar"]), null);
});

test("Test engineer D1 on #916: a row naming a payee, nominee, owner or policyholder stays the insured person's", () => {
  const lives = ["Lee Wei Ming", "Lee Jun Hao"];
  for (const benefit of ["Death benefit payable to Lee Wei Ming", "Death Benefit (Nominee: Lee Wei Ming)", "Hospital Cash - Policyholder Lee Wei Ming", "Policy owner Lee Wei Ming",
    "Death benefit paid to Lee Wei Ming", "Beneficiary: Lee Wei Ming", "Trustee Lee Wei Ming"])
    assert.equal(otherLifeLabel({ benefit }, "Lee Jun Hao", "Lee Jun Hao", lives), null, benefit);
  // A father and son, the son's name the father's with a word added: the son's row is never the father's.
  assert.match(otherLifeLabel({ benefit: "Critical Illness (Tan Ah Kow Junior)" }, "Tan Ah Kow", "Tan Ah Kow", ["Tan Ah Kow", "Tan Ah Kow Junior"])!, /names Tan Ah Kow Junior/);
});

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`dismissed-name rows: ${passed} passed`);
