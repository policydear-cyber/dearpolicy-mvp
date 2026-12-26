/** New-household score round 27 (16 Dec): one person holds two policies of one product, each on its own certificate with
 * the same title (RM 80,000 and RM 30,000). Both covers share a cover type, and Coverage listed every row of the cover type
 * on every card: the RM 30,000 policy's card showed "Sum Insured RM 80,000" from the other certificate. Each card now lists
 * only the rows placed under its very cover. Made-up documents in several currencies; no model, database or network.
 *   npm run benefit-table:same-product-rows-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sameRenewalKey, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type CheckedReading, type SourceDoc } from "@/lib/benefit-table/check";
import { rowsForCover } from "@/lib/benefit-table/cover-rows";
import { earlierScheduleLine } from "@/lib/benefit-table/earlier-schedule";
import { setsDeathBenefit, setsSumInsured } from "@/lib/benefit-table/sum-amendment";
import { money } from "@/lib/benefit-table/headline";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const BASE_PRODUCT = "Critical Illness Plan", BASE_PERSON = "Nora Aziz";
const family: FamilyMember[] = [{ id: "p1", display_name: BASE_PERSON }, { id: "p2", display_name: "Lim Ah Kow" }];

/** One certificate for the person: its own policy number and sum, and two rows (the sum line and an early-stage benefit). */
function certificate(n: number, sign: string, number: string, sum: number, period: [string, string] | null = null,
  opts: { fields?: "both" | "start" | "period"; kind?: string; extra?: [string, number]; product?: string; person?: string; cover?: string; alsoCover?: [string, number] } = {}): CheckedReading {
  const PRODUCT = opts.product ?? BASE_PRODUCT, PERSON = opts.person ?? BASE_PERSON;
  const f = opts.fields ?? "both", asStart = f !== "period" && period, asPeriod = f !== "start" && period;
  const fmt = sum.toLocaleString("en-US"), early = (sum / 4).toLocaleString("en-US");
  const sumLine = `Sum Insured\t${sign} ${fmt}`, earlyLine = `Early Stage Critical Illness\t${sign} ${early}`;
  const extraLine = opts.extra ? `Policy number: ${opts.extra[0]}\nSum Insured\t${sign} ${opts.extra[1].toLocaleString("en-US")}` : "";
  const page = `${PRODUCT.toUpperCase()} CERTIFICATE\nPolicy number: ${number}\n${period ? `Period of cover: ${period[0]} to ${period[1]}\n` : ""}Life insured: ${PERSON}\n${sumLine}\n${earlyLine}${extraLine ? `\n${extraLine}` : ""}`;
  const doc: SourceDoc = { id: `dddddddd-0000-4000-8000-00000000002${n}`, name: `c${n}.pdf`, readable: true, pages: [{ page: 1, text: page }] };
  const row = (benefit: string, value: number, quote: string) => ({ section: null, column: null, benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null,
    baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  const also = opts.alsoCover ? [{ person: PERSON, product: PRODUCT, cover: opts.alsoCover[0], plan: null, riderOf: null, policyNumber: number, premium: null, premiumFrequency: null, asOf: null,
    startDate: asStart ? period[0] : null, endDate: asStart ? period[1] : null, page: 1, sumInsured: opts.alsoCover[1], quote: earlyLine }] : [];
  const extraCover = opts.extra ? [{ person: PERSON, product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null, policyNumber: opts.extra[0], premium: null, premiumFrequency: null, asOf: null,
    startDate: null, endDate: null, page: 1, sumInsured: opts.extra[1], quote: `Sum Insured\t${sign} ${opts.extra[1].toLocaleString("en-US")}` }] : [];
  const extraRows = opts.extra ? [row("Sum Insured", opts.extra[1], `Sum Insured\t${sign} ${opts.extra[1].toLocaleString("en-US")}`)] : [];
  return checkReading(doc, { document: { kind: (opts.kind ?? "personal_proof") as "personal_proof", product: PRODUCT, insurer: null, namedPeople: [PERSON], plan: null, periodFrom: asPeriod ? period[0] : null, periodTo: asPeriod ? period[1] : null },
    covers: [{ person: PERSON, product: PRODUCT, cover: opts.cover ?? PRODUCT, plan: null, riderOf: null, policyNumber: number, premium: null, premiumFrequency: null, asOf: null, startDate: asStart ? period[0] : null, endDate: asStart ? period[1] : null, page: 1, sumInsured: sum, quote: sumLine }, ...also, ...extraCover],
    benefits: [row("Sum Insured", sum, sumLine), row("Early Stage Critical Illness", sum / 4, earlyLine), ...extraRows] });
}
function cards(readings: CheckedReading[], person = "p1", linkTo?: CheckedReading) {
  const keyOf = (r: CheckedReading) => coverKeyOf({ product: r.covers[0]!.product!, cover: r.covers[0]!.cover!, plan: null, riderOf: null });
  const links = readings.flatMap((r) => [...new Set(r.benefits.map((b) => sectionKeyOf(r.documentId, b)))].map((section) => ({ section,
    cover: keyOf(linkTo ?? r), why: "the plan's benefits" })));
  const t = assembleTable(readings, family, links);
  const p = t.people.find((x) => x.id === person)!;
  return p.covers.map((c) => ({ sum: c.sumInsured, doc: c.source.documentId, number: c.policyNumber, earlier: c.earlierSchedules ?? [],
    rows: rowsForCover(c, p.covers, p.rows).rows.map((r) => ({ amount: "amount" in r.figure ? r.figure.amount : null, doc: r.source.documentId })) }));
}

for (const [sign, policies] of [
  ["RM", [["MY-1001", 80000], ["MY-1002", 30000]]],
  ["S$", [["SG-2001", 100000], ["SG-2002", 40000]]],
  ["US$", [["US-3001", 60000], ["US-3002", 20000], ["US-3003", 120000]]],
] as [string, [string, number][]][]) {
  test(`${sign}: ${policies.length} policies of one product, each card lists only its own certificate's rows`, () => {
    const readings = policies.map(([number, sum], i) => certificate(i + 1, sign, number, sum));
    const shown = cards(readings);
    assert.equal(shown.length, policies.length, "one card per policy");
    for (const card of shown) {
      assert.ok(card.rows.length > 0, `the ${card.sum} card lists its own rows`);
      assert.ok(card.rows.every((r) => r.doc === card.doc), `the ${card.sum} card lists another certificate's row: ${JSON.stringify(card.rows)}`);
      assert.ok(card.rows.every((r) => r.amount === card.sum || r.amount === card.sum! / 4), `the ${card.sum} card shows ${JSON.stringify(card.rows.map((r) => r.amount))}`);
    }
  });
}

test("a row placed before covers were recorded on rows still shows by cover type", () => {
  const cover = { coverKey: "k", product: "P", cover: "P", sumInsured: 1, source: { documentId: "a", page: 1 } };
  const rows = [{ coverKey: "k", benefit: "x", source: { documentId: "b" } }];
  assert.equal(rowsForCover(cover, [cover], rows).rows.length, 1);
  const placed = [{ ...rows[0], coverSource: { documentId: "b", page: 1 } }, { ...rows[0], benefit: "y", coverSource: { documentId: "a", page: 1 } }];
  assert.deepEqual(rowsForCover(cover, [cover], placed).rows.map((r) => r.benefit), ["y"]);
});

for (const sign of ["RM", "S$"]) {
  test(`${sign}: a renewal (same policy number, later period) is one cover, the latest, with the earlier schedule named`, () => {
    const old = certificate(1, sign, "MY-1001", 80000, ["01/01/2025", "31/12/2025"]), renewed = certificate(2, sign, "MY 1001", 90000, ["01/01/2026", "31/12/2026"]);
    for (const order of [[old, renewed], [renewed, old]]) {
      const shown = cards(order);
      assert.equal(shown.length, 1, `one cover, not two: ${JSON.stringify(shown.map((c) => c.sum))}`);
      assert.equal(shown[0].sum, 90000);
      assert.equal(shown[0].earlier.length, 1);
      assert.equal(shown[0].earlier[0].to, "31/12/2025");
      assert.ok(shown[0].rows.length > 0 && shown[0].rows.every((r) => r.doc === renewed.documentId), JSON.stringify(shown[0].rows));
    }
  });
}
test("not a renewal: no printed start on one of them, or another policy number, keeps both as read", () => {
  assert.equal(cards([certificate(1, "RM", "MY-1001", 80000, null), certificate(2, "RM", "MY-1001", 90000, ["01/01/2026", "31/12/2026"])]).length, 2);
  assert.equal(cards([certificate(1, "RM", "MY-1001", 80000, ["01/01/2025", "31/12/2025"]), certificate(2, "RM", "MY-1002", 30000, ["01/01/2026", "31/12/2026"])]).length, 2);
  assert.equal(cards([certificate(1, "RM", "MY-1001", 80000, ["01/01/2026", "31/12/2026"]), certificate(2, "RM", "MY-1001", 90000, ["01/01/2026", "31/12/2026"])]).length, 2, "the same start: neither replaces the other");
});
test("three schedules of one policy: the latest is kept, both earlier ones named", () => {
  const shown = cards([certificate(1, "RM", "MY-1001", 70000, ["01/01/2024", "31/12/2024"]), certificate(2, "RM", "MY-1001", 80000, ["01/01/2025", "31/12/2025"]), certificate(3, "RM", "MY-1001", 90000, ["01/01/2026", "31/12/2026"])]);
  assert.equal(shown.length, 1); assert.equal(shown[0].sum, 90000); assert.equal(shown[0].earlier.length, 2);
});

const Y = (a: string, b: string): [string, string] => [a, b];
test("Critic #921 MED1: a document starting inside a period that runs on (a top-up or endorsement) is another cover, kept", () => {
  const shown = cards([certificate(1, "S$", "SG-2001", 100000, Y("01/01/2020", "31/12/2040")), certificate(2, "S$", "SG-2001", 50000, Y("01/01/2023", "31/12/2040"))]);
  assert.deepEqual(shown.map((c) => c.sum).sort(), [100000, 50000], "both sums stay on screen");
  assert.ok(shown.every((c) => !c.earlier.length));
});
test("Critic #921 MED1: no printed end on the earlier one, a start compared with a period, or a document that is not a schedule: kept as read", () => {
  const two = (a: CheckedReading, b: CheckedReading) => assert.equal(cards([a, b]).length, 2, `${JSON.stringify(cards([a, b]).map((c) => c.sum))}`);
  two(certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025"), { fields: "start" }), certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { fields: "period" }));
  two(certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025")), certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { kind: "product_summary" }));
  // The same field on both still folds: the policy's printed start and end, or the period's.
  for (const fields of ["start", "period"] as const)
    assert.equal(cards([certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025"), { fields }), certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { fields })]).length, 1, fields);
});
test("Critic #921 MED2: a pack printing a second policy of the same type keeps that policy's rows when the first is renewed", () => {
  const pack = certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025"), { extra: ["MY-1002", 30000] });
  const shown = cards([pack, certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"))]);
  const second = shown.find((c) => c.number === "MY-1002");
  assert.ok(second, `the second policy is still a card: ${JSON.stringify(shown.map((c) => c.number))}`);
  assert.ok(second!.rows.some((r) => r.amount === 30000), `its own row is kept: ${JSON.stringify(second!.rows)}`);
});
test("Critic #921 LOW: the card line names the earlier schedule's printed sum", () => {
  const line = earlierScheduleLine([{ from: "01/01/2025", to: "31/12/2025", sumInsured: 80000, currency: "MYR" }], (d) => d, money);
  assert.equal(line, 'Replaces an earlier schedule (01/01/2025 to 31/12/2025, sum insured MYR 80,000), which isn’t counted.');
  assert.doesNotMatch(earlierScheduleLine([{ from: null, to: null, sumInsured: null }], (d) => d, money), /sum insured|\(/);
});

test("TE2 #921 D1: one policy's schedules named with and without the paper's name ('Certificate of Insurance') are a renewal", () => {
  for (const paper of ["Certificate of Insurance", "Policy Schedule", "Certificate"]) {
    const shown = cards([certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025")),
      certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { product: `${BASE_PRODUCT} ${paper}` })]);
    assert.equal(shown.length, 1, `${paper}: ${JSON.stringify(shown.map((c) => c.sum))}`);
    assert.equal(shown[0].sum, 90000);
    assert.ok(shown[0].rows.length > 0 && shown[0].rows.every((r) => r.amount !== 80000 && r.amount !== 20000), JSON.stringify(shown[0].rows));
  }
  // The replaced schedule's rows linked to the later schedule's cover type (TE2 #921 D2: its RM 40 premium and RM 80,000 sum
  // showed on the RM 90,000 card with links to the 2025 paper): still withheld, the card shows only the later schedule's rows.
  const old = certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025"));
  const renewed = certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { product: `${BASE_PRODUCT} Certificate of Insurance` });
  for (const linkTo of [renewed, old]) {
    const shown = cards([old, renewed], "p1", linkTo);
    assert.equal(shown.length, 1);
    assert.ok(shown[0].rows.length > 0 && shown[0].rows.every((r) => r.doc === renewed.documentId), `linked to ${linkTo === old ? "old" : "new"}: ${JSON.stringify(shown[0].rows)}`);
  }
  // Another product name (not only the paper's words) under the same number stays its own cover.
  assert.equal(cards([certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025")),
    certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { product: `${BASE_PRODUCT} Plus` })]).length, 2);
});
test("TE2 #928: one schedule names the product with an insurer or code in front, the next without: still a renewal", () => {
  for (const [a, b] of [[`Example Insurer ${BASE_PRODUCT}`, `${BASE_PRODUCT} Certificate of Insurance`], [`CODE-2025-${BASE_PRODUCT}`, BASE_PRODUCT], [BASE_PRODUCT, `Example Insurer ${BASE_PRODUCT}`]]) {
    const old = certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025"), { product: a });
    const renewed = certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { product: b });
    for (const linkTo of [renewed, old]) {
      const shown = cards([old, renewed], "p1", linkTo);
      assert.equal(shown.length, 1, `${a} / ${b}: ${JSON.stringify(shown.map((c) => c.sum))}`);
      assert.equal(shown[0].sum, 90000);
      assert.ok(shown[0].rows.length > 0 && shown[0].rows.every((r) => r.doc === renewed.documentId), `${a} / ${b}, linked to ${linkTo === old ? "old" : "new"}: ${JSON.stringify(shown[0].rows)}`);
    }
  }
  // Words after the name ("Plus") or another number are another product: kept as read.
  assert.equal(cards([certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025"), { product: `Example Insurer ${BASE_PRODUCT}` }),
    certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { product: `${BASE_PRODUCT} Plus` })]).length, 2);
  assert.equal(cards([certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025"), { product: `Example Insurer ${BASE_PRODUCT}` }),
    certificate(2, "RM", "MY-1002", 90000, Y("01/01/2026", "31/12/2026"))]).length, 2);
});
test("sameRenewalKey: a name part may carry words in front; plan and rider must match", () => {
  assert.ok(sameRenewalKey("aia shield|aia shield||", "shield|shield||"));
  assert.ok(!sameRenewalKey("shield plus|shield plus||", "shield|shield||"));
  assert.ok(!sameRenewalKey("aia shield|aia shield|a|", "shield|shield|b|"));
  assert.ok(!sameRenewalKey("aia shield|cover|", "shield|cover|x"));
  assert.ok(!sameRenewalKey("myshield|myshield||", "shield|shield||"), "only whole words in front");
  // Two covers of one policy (Critic #932): the cover name must match unless it is only the product's own name on both sides.
  for (const [a, b] of [["critical illness", "early critical illness"], ["hospital", "private hospital"], ["death", "accidental death"]]) {
    assert.ok(!sameRenewalKey(`thistle shield|${a}||`, `thistle shield|${b}||`), `${a} / ${b}`);
    assert.ok(!sameRenewalKey(`aia thistle shield|${a}||`, `thistle shield|${b}||`), `prefixed product, ${a} / ${b}`);
  }
  assert.ok(sameRenewalKey("aia thistle shield|critical illness||", "thistle shield|critical illness||"), "prefixed product, same cover");
});
test("Critic #932: a 2025 schedule's cover folds only into the same cover of the 2026 schedule, never into another cover of it", () => {
  const ci = (n: number, period: [string, string], cover: string, sum: number, also?: [string, number], product?: string) =>
    certificate(n, "S$", "SG-3001", sum, period, { cover, alsoCover: also, product });
  // 2026 prints both covers: the 2025 Critical Illness folds into the 2026 Critical Illness only.
  for (const product of [undefined, `Example Insurer ${BASE_PRODUCT}`]) {
    const shown = cards([ci(1, Y("01/01/2025", "31/12/2025"), "Critical Illness", 100000, undefined, product), ci(2, Y("01/01/2026", "31/12/2026"), "Critical Illness", 120000, ["Early Critical Illness", 30000])]);
    const withEarlier = shown.filter((c) => c.earlier.length);
    assert.equal(withEarlier.length, 1, JSON.stringify(shown.map((c) => [c.sum, c.earlier.length])));
    assert.equal(withEarlier[0].sum, 120000, "the earlier schedule is named on the Critical Illness card, not the Early one");
    assert.ok(!shown.some((c) => c.sum === 100000), "the replaced 2025 sum is not a card");
  }
  // 2025 only Critical Illness, 2026 only Early Critical Illness: a change of cover, not a renewal. Both stay.
  assert.equal(cards([ci(1, Y("01/01/2025", "31/12/2025"), "Critical Illness", 100000), ci(2, Y("01/01/2026", "31/12/2026"), "Early Critical Illness", 30000)]).length, 2);
});
test("TE2 #921 LOW: two people on one policy number with different starts are never folded into each other", () => {
  const readings = [certificate(1, "RM", "MY-1001", 80000, Y("01/01/2025", "31/12/2025")), certificate(2, "RM", "MY-1001", 90000, Y("01/01/2026", "31/12/2026"), { person: "Lim Ah Kow" })];
  assert.deepEqual(cards(readings, "p1").map((c) => [c.sum, c.earlier.length]), [[80000, 0]]);
  assert.deepEqual(cards(readings, "p2").map((c) => [c.sum, c.earlier.length]), [[90000, 0]]);
});

// Round 43 #1: an endorsement that sets the policy's sum insured to a new figure from a later date replaces the sum its
// schedule prints. One card, the endorsed sum; the schedule's other benefits stay under it, the row printing the old sum does not.
function endorsement(n: number, sign: string, number: string, sum: number, start: string,
  opts: { words?: string; product?: string; person?: string; cover?: string; kind?: string } = {}): CheckedReading {
  const PERSON = opts.person ?? BASE_PERSON, PRODUCT = opts.product ?? "Maple Endorsement", fmt = sum.toLocaleString("en-US");
  const sumLine = opts.words ?? `Critical illness sum insured is increased to ${sign} ${fmt} for ${PERSON} from ${start}.`;
  const page = `${PRODUCT.toUpperCase()}\nPolicy no. ${number}\nLife Assured: ${PERSON}\nEndorsement effective ${start}\n${sumLine}\nAll other terms are unchanged.`;
  const doc: SourceDoc = { id: `eeeeeeee-0000-4000-8000-00000000003${n}`, name: `e${n}.pdf`, readable: true, pages: [{ page: 1, text: page }] };
  return checkReading(doc, { document: { kind: (opts.kind ?? "personal_proof") as "personal_proof", product: PRODUCT, insurer: null, namedPeople: [PERSON], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: PERSON, product: PRODUCT, cover: opts.cover ?? "Critical Illness", plan: null, riderOf: null, policyNumber: number, premium: null, premiumFrequency: null, asOf: start,
      startDate: start, endDate: null, page: 1, sumInsured: sum, quote: sumLine }],
    benefits: [{ section: null, column: null, benefit: "Critical illness sum insured", pays: "amount", value: sum, period: null, basis: null, asOf: start, percentOf: null,
      baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: sumLine }] });
}
/** The schedule: no printed end, cover "Critical Illness" under the product, so the endorsement matches it by cover name. It
 * prints the sum, an early-stage amount (a quarter of the sum) and a benefit as a percentage of the sum. */
function schedule(sign: string, number = "CI-40021", sum = 150000, start = "01/03/2025", person = BASE_PERSON): CheckedReading {
  const fmt = sum.toLocaleString("en-US"), early = (sum / 4).toLocaleString("en-US");
  const sumLine = `Sum Insured\t${sign} ${fmt}`, earlyLine = `Early Stage Critical Illness\t${sign} ${early}`, angioLine = "Angioplasty\t10% of the Sum Insured";
  const page = `${BASE_PRODUCT.toUpperCase()} SCHEDULE\nPolicy number: ${number}\nPolicy start date: ${start}\nLife insured: ${person}\n${sumLine}\n${earlyLine}\n${angioLine}`;
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-000000000041", name: "s1.pdf", readable: true, pages: [{ page: 1, text: page }] };
  const row = (benefit: string, pays: string, value: number, quote: string, percentOf: string | null = null) => ({ section: null, column: null, benefit, pays, value, period: null, basis: null, asOf: null, percentOf,
    baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  return checkReading(doc, { document: { kind: "personal_proof", product: BASE_PRODUCT, insurer: null, namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person, product: BASE_PRODUCT, cover: "Critical Illness", plan: null, riderOf: null, policyNumber: number, premium: null, premiumFrequency: null, asOf: null, startDate: start, endDate: null, page: 1, sumInsured: sum, quote: sumLine }],
    benefits: [row("Sum Insured", "amount", sum, sumLine), row("Early Stage Critical Illness", "amount", sum / 4, earlyLine), row("Angioplasty", "percent", 10, angioLine, "sum_insured")] } as Parameters<typeof checkReading>[1]);
}
function endorsedCards(readings: CheckedReading[], person = "p1", linked: (r: CheckedReading) => boolean = () => true) {
  const t = assembleTable(readings, family, readings.filter(linked).flatMap((r) => [...new Set(r.benefits.map((b) => sectionKeyOf(r.documentId, b)))].map((section) => ({ section,
    cover: coverKeyOf({ product: r.covers[0]!.product!, cover: r.covers[0]!.cover!, plan: null, riderOf: null }), why: "the plan's benefits" }))));
  const p = t.people.find((x) => x.id === person)!;
  return { t, p, shown: p.covers.map((c) => ({ sum: c.sumInsured, doc: c.source.documentId, earlier: c.earlierSchedules ?? [],
    rows: rowsForCover(c, p.covers, p.rows).rows.map((r) => ({ benefit: r.benefit, amount: "amount" in r.figure ? r.figure.amount : null, doc: r.source.documentId })) })) };
}
test("setsSumInsured: an amendment setting the sum to a figure, never one adding to it", () => {
  const yes = ["Endorsement effective 1 January 2026\nCritical illness sum insured is increased to S$200,000 from 1 January 2026.",
    "ALTERATION OF POLICY. The Sum Assured has been revised from RM 50,000 to RM 80,000 with effect from 01/02/2026.",
    "Endorsement No. 2: the sum insured is reduced to US$40,000.",
    // TE2 #1000 MED 2: an extra charge beside a raised sum is not an added cover.
    "ENDORSEMENT\nThe sum assured is increased to S$120,000 from 1 April 2026 and an additional premium of S$300 a year is payable."];
  for (const t of yes) assert.ok(setsSumInsured([{ text: t }]), t);
  const no = ["Endorsement: additional sum insured of S$50,000 is increased to S$100,000.", "Endorsement: the sum insured is increased by S$50,000.",
    "Critical illness sum insured is increased to S$200,000 from 1 January 2026.", "Endorsement: an extra sum insured is changed to S$10,000.",
    "Endorsement: the premium is increased to S$1,500.", "Endorsement. The sum insured is increased to S$200,000, in addition to the sum insured of S$150,000.",
    // Critic #1000 LOW: "endorsement" only in passing, below the heading, or "Endorsements: none".
    "POLICY SCHEDULE\nEndorsements: none\nThe sum insured will be increased to 105% each year.",
    "POLICY SCHEDULE\nA\nB\nC\nD\nE\nF\nThis endorsement: the sum insured is increased to S$200,000.",
    // Critic #1000: any other added cover, however worded, keeps both.
    ...[", with an additional sum of S$50,000 for accidents.", " and an additional S$50,000 sum assured applies to accidental death.", " An additional rider of S$20,000 is attached.",
      " Extra amount of S$20,000 for accidents.", " In addition to this, a supplementary S$10,000 benefit is given."].map((t) => `Endorsement No. 2\nThe sum assured is increased to S$200,000${t}`)];
  for (const t of no) assert.ok(!setsSumInsured([{ text: t }]), t);
});
test("a new sum in an endorsement's other words, and a raised death benefit alone (TE2 round 189 #1)", () => {
  const on = (t: string) => [{ text: `Policy Endorsement\nPolicy Number: HL-TS-8901\n${t}` }];
  for (const t of ["New sum assured: S$150,000", "Sum assured: S$150,000 (previously S$100,000)", "Cover amount changed to S$150,000", "The sum insured is increased from US$100,000.00 to US$150,000.00."])
    assert.deepEqual([setsSumInsured(on(t)), setsDeathBenefit(on(t))], [true, null], t);
  for (const t of ["Death benefit is increased from S$100,000 to S$150,000", "Your death benefit has been increased to RM 150,000.", "The amount of life cover is raised to £150,000.",
    "Death benefit revised to S$150,000 with effect from 1 November 2026", "We have increased your death benefit from S$100,000.00 to S$150,000.00."]) assert.deepEqual([setsSumInsured(on(t)), setsDeathBenefit(on(t))?.to], [false, 150000], t);
  for (const t of ["Accidental death benefit is increased to S$150,000", "Your spouse's death benefit is increased to S$150,000", "Death benefit is increased to 150% of the sum", "Death benefit is increased to S$150,000 from age 60.",
    "Death benefit is increased to S$150,000 if death is by accident.", "Death benefit is increased by S$50,000", "New sum assured: S$150,000 for accidental death", "Death benefit is increased to S$150,000.\nDeath benefit is increased to S$90,000.",
    "Death benefit is increased to S$150,000.\nAn extra S$20,000 is paid on accidental death."]) assert.deepEqual([setsSumInsured(on(t)), setsDeathBenefit(on(t))], [false, null], t);
  // A line break never hides whose benefit it is or what it depends on (Critic on #1560).
  const raise = "Death benefit is increased from S$100,000 to S$150,000";
  for (const t of [`Accidental\n${raise}`, `Your spouse's\n${raise}`, `The following\n${raise}`, `${raise}\nif death is caused by an accident`, `${raise}\nfor your spouse`, `${raise}\nuntil age 65 only`, `${raise}.\nThis takes effect only when we receive your premium.`,
    `${raise}. It applies only to accidents.`, "Death benefit will be increased to S$150,000."]) assert.equal(setsDeathBenefit(on(t)), null, t);
  for (const t of [raise, `Heron Term Secure\n${raise}\nTotal and permanent disability benefit stays at S$100,000`, `Endorsement effective date: 01/11/2026\n${raise}\nNew premium: S$51.00 per month`, `We have changed your policy.\n${raise}.\nAll other terms stay the same.`])
    assert.deepEqual(setsDeathBenefit(on(t)), { to: 150000, from: 100000, on: null }, t);
  assert.equal(setsDeathBenefit(on("Death benefit will be increased to S$150,000 with effect from 15 January 2027."))?.on, "15 January 2027");
  assert.ok(!setsSumInsured(on("Cover amount changed to S$150,000\nfor accidental death")));
  assert.equal(setsDeathBenefit([{ text: "Policy Schedule\nDeath benefit is increased to S$150,000" }]), null);
});
for (const sign of ["S$", "RM", "US$"]) {
  test(`${sign}: an endorsement raising the sum from a later date is one cover with the new sum; the schedule's other rows stay`, () => {
    const s = schedule(sign), e = endorsement(2, sign, "CI 40021", 200000, "01/01/2026");
    for (const order of [[s, e], [e, s]]) {
      const { shown, t } = endorsedCards(order);
      assert.equal(shown.length, 1, `one cover: ${JSON.stringify(shown.map((c) => c.sum))}`);
      assert.equal(shown[0].sum, 200000);
      assert.equal(shown[0].earlier.length, 1);
      assert.equal(shown[0].earlier[0].amended, true);
      assert.equal(shown[0].earlier[0].sumInsured, 150000);
      const amounts = shown[0].rows.map((r) => r.amount);
      assert.ok(!amounts.includes(150000), `the old sum is not listed: ${JSON.stringify(shown[0].rows)}`);
      // Critic #1000: an amount printed before the sum changed (a quarter of the old sum) is listed with no figure; a
      // percentage is worked out on the new sum.
      const early = shown[0].rows.find((r) => r.benefit === "Early Stage Critical Illness");
      assert.ok(early && early.amount == null, `the early-stage benefit stays listed, with no old-sum amount: ${JSON.stringify(shown[0].rows)}`);
      assert.ok(!amounts.includes(37500));
      assert.ok(amounts.includes(20000), `10% of the new sum: ${JSON.stringify(shown[0].rows)}`);
      assert.ok((t.notForPerson ?? []).some((x) => /changed by a later endorsement/.test(x.why) && x.source.documentId === s.documentId), "the old sum row is withheld with its reason");
    }
  });
}
test("an endorsement adding to the sum, one with no amendment words, or starting no later: both covers stay", () => {
  const two = (e: CheckedReading, s = schedule("S$")) => assert.equal(endorsedCards([s, e]).shown.length, 2, JSON.stringify(endorsedCards([s, e]).shown.map((c) => c.sum)));
  two(endorsement(2, "S$", "CI-40021", 50000, "01/01/2026", { words: "An additional critical illness sum insured is increased to S$50,000 from 01/01/2026." }));
  two(endorsement(2, "S$", "CI-40021", 200000, "01/01/2026", { words: "Critical illness sum insured S$200,000 from 01/01/2026.", product: "Maple Top Up" }));
  two(endorsement(2, "S$", "CI-40021", 200000, "01/02/2025"));
  two(endorsement(2, "S$", "CI-40021", 200000, "01/01/2099"));
  two(endorsement(2, "S$", "CI-40021", 200000, "01/01/2026", { kind: "product_summary" }));
});
test("TE2 #1000 MED 1: the schedule's rows with no link of their own are placed under the endorsed cover, never listed as a part not placed", () => {
  const s = schedule("S$"), e = endorsement(2, "S$", "CI-40021", 200000, "01/01/2026");
  const { t, shown } = endorsedCards([s, e], "p1", (r) => r === e);
  assert.equal(shown.length, 1);
  assert.ok(!(t.unlinkedSections ?? []).some((u) => u.source?.documentId === s.documentId), JSON.stringify(t.unlinkedSections));
  assert.ok(shown[0].rows.some((r) => r.benefit === "Early Stage Critical Illness" && r.amount == null), JSON.stringify(shown[0].rows));
  assert.ok(!shown[0].rows.some((r) => r.amount === 150000 || r.amount === 37500));
  // TE2 #1000: a stored link with no cover (the schedule's own section, unlinked) is placed the same way.
  const t2 = assembleTable([s, e], family, [...e.benefits.map((b) => ({ section: sectionKeyOf(e.documentId, b), cover: coverKeyOf({ product: e.covers[0]!.product!, cover: e.covers[0]!.cover!, plan: null, riderOf: null }), why: "the plan's benefits" })),
    ...[...new Set(s.benefits.map((b) => sectionKeyOf(s.documentId, b)))].map((section) => ({ section, cover: null, why: "not linked" }))] as Parameters<typeof assembleTable>[2]);
  assert.ok(!(t2.unlinkedSections ?? []).some((u) => u.source?.documentId === s.documentId), `a cover-less link: ${JSON.stringify(t2.unlinkedSections)}`);
  // Without the fold (another number) that schedule's rows are its own cover's, as before.
  assert.equal(endorsedCards([s, endorsement(2, "S$", "CI-40029", 200000, "01/01/2026")], "p1", () => true).shown.length, 2);
});
test("TE2 #1000: a joint schedule's other person's rows are never placed under the endorsed cover", () => {
  const sumLine = "Sum Insured\tS$ 150,000", cashLine = "Rider: Daily Hospital Cash for Lim Ah Kow", perDay = "Hospital Cash Benefit\tS$ 100 per day";
  const page = `${BASE_PRODUCT.toUpperCase()} SCHEDULE\nPolicy number: CI-40021\nPolicy start date: 01/03/2025\nLife insured: ${BASE_PERSON}\nRider life: Lim Ah Kow\n${sumLine}\n${cashLine}\n${perDay}`;
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-000000000051", name: "j.pdf", readable: true, pages: [{ page: 1, text: page }] };
  const row = (benefit: string, value: number, quote: string) => ({ section: null, column: null, benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null,
    baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  const joint = checkReading(doc, { document: { kind: "personal_proof", product: BASE_PRODUCT, insurer: null, namedPeople: [BASE_PERSON, "Lim Ah Kow"], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: BASE_PERSON, product: BASE_PRODUCT, cover: "Critical Illness", plan: null, riderOf: null, policyNumber: "CI-40021", premium: null, premiumFrequency: null, asOf: null, startDate: "01/03/2025", endDate: null, page: 1, sumInsured: 150000, quote: sumLine },
      { person: "Lim Ah Kow", product: BASE_PRODUCT, cover: "Daily Hospital Cash", plan: null, riderOf: null, policyNumber: "CI-40021", premium: null, premiumFrequency: null, asOf: null, startDate: "01/03/2025", endDate: null, page: 1, sumInsured: null, quote: cashLine }],
    benefits: [row("Sum Insured", 150000, sumLine), row("Hospital Cash Benefit", 100, perDay)] } as Parameters<typeof checkReading>[1]);
  const e = endorsement(2, "S$", "CI-40021", 200000, "01/01/2026");
  const nora = endorsedCards([joint, e], "p1", (r) => r === e);
  assert.ok(!nora.shown.some((c) => c.rows.some((r) => /Hospital Cash/.test(r.benefit))), `Lim's row is not on Nora's card: ${JSON.stringify(nora.shown)}`);
});
test("another policy number, another person or another cover: never folded", () => {
  assert.equal(endorsedCards([schedule("S$"), endorsement(2, "S$", "CI-40022", 200000, "01/01/2026")]).shown.length, 2);
  assert.equal(endorsedCards([schedule("S$"), endorsement(2, "S$", "CI-40021", 200000, "01/01/2026", { cover: "Early Critical Illness" })]).shown.length, 2);
  const r = [schedule("S$"), endorsement(2, "S$", "CI-40021", 200000, "01/01/2026", { person: "Lim Ah Kow" })];
  assert.deepEqual(endorsedCards(r, "p1").shown.map((c) => [c.sum, c.earlier.length]), [[150000, 0]]);
  assert.deepEqual(endorsedCards(r, "p2").shown.map((c) => [c.sum, c.earlier.length]), [[200000, 0]]);
});
test("the card line says the endorsement changed the sum, not that the schedule was replaced", () => {
  assert.equal(earlierScheduleLine([{ from: "01/03/2025", to: null, sumInsured: 150000, currency: "SGD", amended: true }], (d) => d, money),
    "Changes the sum insured from S$150,000 on the schedule from 01/03/2025.");
});

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`same-product rows: ${passed} passed`);
