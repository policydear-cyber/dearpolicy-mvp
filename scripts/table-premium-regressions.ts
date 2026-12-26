/**
 * Home's cost counts a policy with no premium record from the premium its own document prints, as the benefit table has
 * checked it (lib/policies/premium-summary.ts tablePremiumItems), and only when what is paid now is certain. Made-up
 * households in three markets. No database, no network, no model.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { employerPaidLine, employerPaysPremium, paidByOthersLine, premiumPayer, leftOutKeepsTotal, firstFourAndMore, premiumsPerYear, tableLeftOutNote, tablePremiumItems, unreadPremiumCovers, type TablePremiumCover, type TablePremiumDocument } from "@/lib/policies/premium-summary";
import { checkReading, stackedPremiumLines } from "@/lib/benefit-table/check";
import { printedDay } from "@/lib/benefit-table/dates";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

const day = (s: string) => printedDay(s)!;
const TODAY = day("28/10/2026");
const src = (documentId: string, excerpt = "Instalment Premium : 100.00") => ({ documentId, document: documentId + ".pdf", page: 1, excerpt });
const cover = (over: Partial<TablePremiumCover> & { doc?: string }): TablePremiumCover => {
  const { doc = "doc-a", ...rest } = over;
  return { product: "Harbour Critical Illness", cover: "Critical Illness Benefit", plan: null, policyNumber: null, premium: 100, premiumFrequency: "Monthly", currency: "SGD",
    premiumCurrency: "SGD", premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null, documentPeriodFrom: "01/03/2026", documentPeriodTo: "01/03/2046", documentKind: "personal_proof",
    source: src(doc) as never, premiumSource: null, ended: null, ...rest };
};
type Rec = { policy_id: string | null; policy_number: string | null; product_name: string | null; amount: string; insurer: string | null };
const rec = (over: Partial<Rec>): Rec => ({ policy_id: "receipt-1", policy_number: null, product_name: "Travel Insurance", amount: "73.17", insurer: "Gull Travel Insurance", ...over });
const member = { id: "m1" };
const run = (covers: TablePremiumCover[], today = TODAY, records: Rec[] = [], documents = new Map<string, TablePremiumDocument>()) => tablePremiumItems(covers, records, member, today, documents);
const amounts = (covers: TablePremiumCover[], today = TODAY, records: Rec[] = [], documents?: Map<string, TablePremiumDocument>) =>
  run(covers, today, records, documents).items.map((i) => [i.product_name, i.amount, i.currency, Math.round(i.annual * 100) / 100]);

test("a monthly premium in each market's currency is counted yearly, in its own currency", () => {
  assert.deepEqual(amounts([cover({})]), [["Harbour Critical Illness", 100, "SGD", 1200]]);
  assert.deepEqual(amounts([cover({ product: "Pelan Kritikal", currency: "MYR", premiumCurrency: "MYR", premiumFrequency: "Bulanan", premium: 85.5 })]), [["Pelan Kritikal", 85.5, "MYR", 1026]]);
  assert.deepEqual(amounts([cover({ product: "Thames Income Protection", currency: "GBP", premiumCurrency: "GBP", premiumFrequency: "Annually", premium: 640 })]), [["Thames Income Protection", 640, "GBP", 640]]);
  // The premium line's own currency, never the cover's (check.ts premiumCurrency).
  assert.deepEqual(amounts([cover({ currency: "SGD", premiumCurrency: "USD" })]), [["Harbour Critical Illness", 100, "USD", 1200]]);
});

test("only an exact frequency is multiplied; any other wording leaves the premium out (TE pr158 F1)", () => {
  for (const [f, n] of [["Monthly", 12], ["MONTHLY", 12], ["Bulanan", 12], ["Quarterly", 4], ["Half-Yearly", 2], ["Semi-annual", 2], ["Annual", 1], ["Yearly", 1], ["Per annum", 1], ["p.a.", 1], ["Tahunan", 1], ["Fortnightly", 26], ["Weekly", 52]] as const)
    assert.equal(premiumsPerYear(f), n, f);
  for (const f of ["6-monthly", "6 Monthly", "3-monthly", "Every 3 months", "Bi-monthly", "Every 2 months", "Semi-monthly", "Twice monthly", "Biannual", "Bi-annually", "Every two years",
    "Annual (paid by employer)", "Yearly, payable for 5 years", "10 years", "Limited pay 5 years", "Single", "One-off", "", "N.A."]) {
    assert.equal(premiumsPerYear(f), null, f);
    assert.deepEqual(amounts([cover({ premiumFrequency: f })]), [], f);
  }
});

test("one trip's premium with no frequency printed is paid once, with the trip's dates (TE2 round 200 #1)", () => {
  const trip = (o: Partial<TablePremiumCover> = {}) => run([cover({ product: "Quill Single Trip", cover: "Medical expenses overseas", premium: 46, premiumFrequency: null, documentPeriodFrom: "08/01/2027", documentPeriodTo: "19/01/2027", ...o })]);
  const { items, leftOut } = trip();
  assert.deepEqual([items.map((i) => [i.oneOff, i.amount, i.currency, i.period_start, i.period_end]), leftOut], [[[true, 46, "SGD", "2027-01-08", "2027-01-19"]], []]);
  // Not one trip, or not known to be: still left out and named, never taken as paid once.
  for (const o of [{ product: "Quill Travel" }, { product: "Quill Annual Multi-Trip" }, { product: "Quill Nomad Monthly Travel" }, { product: "Quill Home Contents" }, { product: "Quill Single Trip", documentPeriodTo: "07/01/2028" },
    { currency: null, premiumCurrency: null }, { premiumFrequency: "As agreed" }, { documentPeriodTo: null }] as Partial<TablePremiumCover>[]) { const r = trip(o); assert.deepEqual([r.items.filter((i) => i.oneOff).length, r.leftOut.length], [0, 1], JSON.stringify(o)); }
});

test("a page that prints a first-year premium: that figure in the first policy year, the other from the anniversary", () => {
  const c = cover({ premium: 470.85, firstYearPremium: 376.68, premiumNote: "the page prints a different premium for the first policy year", firstYearFrom: "19/10/2026", documentPeriodFrom: "19/10/2026" });
  const [first] = run([c]).items;
  assert.equal(first.amount, 376.68); assert.equal(Math.round(first.annual * 100) / 100, 4520.16);
  assert.equal(first.detail, "first policy year; S$470.85 monthly from 19 October 2027");
  assert.equal(run([c], day("18/10/2027")).items[0].amount, 376.68, "the day before the anniversary");
  assert.equal(run([c], day("19/10/2027")).items[0].amount, 470.85, "from the anniversary");
  assert.equal(run([c], day("19/10/2027")).items[0].detail, null);
  // Before cover starts, the first premium due is the first-year one.
  assert.equal(run([c], day("01/10/2026")).items[0].amount, 376.68);
  // The cover's own start date wins over the labelled policy start.
  assert.equal(run([{ ...c, startDate: "19/10/2025" }]).items[0].amount, 470.85);
  // A policy that starts on 29 February has its anniversary on 1 March.
  const leap = { ...c, firstYearFrom: "29/02/2028", documentPeriodFrom: "29/02/2028" };
  assert.equal(run([leap], day("28/02/2029")).items[0].amount, 376.68);
  assert.equal(run([leap], day("01/03/2029")).items[0].amount, 470.85);
  // A document's period may start at a renewal or a letter: it never starts the first policy year (Critic R284 M3, TE Y4).
  const renewal = { ...c, firstYearFrom: null, documentPeriodFrom: "01/10/2026" };
  assert.deepEqual(run([renewal]).items, []);
  assert.deepEqual(run([renewal]).leftOut, [{ name: "Harbour Critical Illness", why: "not_current" }]);
});

test("anything unsure is left out, never guessed", () => {
  const none = (c: TablePremiumCover, why: string) => assert.deepEqual(amounts([c]), [], why);
  none(cover({ premiumCurrency: null, currency: null }), "no currency");
  none(cover({ premiumCurrency: undefined, currency: null }), "no currency on the cover either");
  none(cover({ premiumFrequency: null }), "no payment frequency: a trip's premium is not yearly");
  none(cover({ premium: null }), "no premium");
  none(cover({ premium: 0 }), "a zero premium");
  none(cover({ ended: "04/10/2026" }), "a trip that has ended");
  none(cover({ firstYearPremium: 80, firstYearFrom: null }), "a first-year premium with no policy start");
  none(cover({ premiumNote: "the page prints a different premium for the first policy year", firstYearPremium: null }), "a first-year premium the page prints but that could not be read");
  none(cover({ firstYearPremium: 80, firstYearFrom: "sometime in 2026" }), "a start date that is not a date");
});

// Changed 31 Oct (DC: "ignore all expiry dates ... assume all policies are still in force"): a printed period that has
// ended, an old start, or no period printed used to leave the premium out as not current. Only the document's own words
// (lapsed or ended) do now.
test("a printed period that ended, an old start or no period never drops a premium; a document that says the policy lapsed or ended gives no figure and is named (Critic R284 H2, M1)", () => {
  const old = cover({ documentPeriodFrom: "01/01/2019", documentPeriodTo: "31/12/2019" });
  assert.equal(run([old]).items.length, 1, "a period that ended in 2019");
  assert.deepEqual(run([old]).leftOut, []);
  assert.equal(amounts([cover({ endDate: "01/10/2026" })]).length, 1, "the cover's own printed end is past");
  assert.equal(amounts([cover({ documentPeriodTo: null, documentPeriodFrom: "01/01/2024" })]).length, 1, "no end printed, and it started long ago");
  assert.equal(amounts([cover({ documentPeriodTo: null, documentPeriodFrom: "01/03/2026" })]).length, 1, "no end printed, started this year");
  assert.equal(amounts([cover({ documentPeriodTo: null, documentPeriodFrom: null })]).length, 1, "no period printed at all");
  const lapsed = new Map([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: true }]]);
  assert.deepEqual(amounts([cover({})], TODAY, [], lapsed), []);
  assert.deepEqual(run([cover({})], TODAY, [], lapsed).leftOut, [{ name: "Harbour Critical Illness", why: "not_current" }]);
});

test("a policy a premium record may be is never counted twice (TE pr158 F2, Critic R284 H1)", () => {
  const c = cover({ policyNumber: "LT-00918273", product: "Term Shield" });
  const none = (r: Rec, why: string) => assert.deepEqual(amounts([c], TODAY, [r]), [], why);
  none(rec({ policy_id: "doc-a" }), "a record from the same document");
  none(rec({ policy_number: "lt 00918273", product_name: null }), "the same number in another format");
  none(rec({ policy_number: "LT918273", product_name: null }), "the number without its leading zeros");
  none(rec({ policy_number: "LT-00918273-01", product_name: null }), "the number with a suffix");
  none(rec({ product_name: "Lionrock Life Term Shield" }), "the insurer before the product");
  none(rec({ product_name: "Term Shield Plan" }), "Plan after the product");
  none(rec({ product_name: "TERM-SHIELD (with rider)" }), "with rider after the product");
  none(rec({ product_name: "Lionrock Protect", amount: "100.00" }), "the same amount, other words");
  const harbour = new Map([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]]);
  assert.deepEqual(amounts([cover({ product: "Harbour Protect" })], TODAY, [rec({ product_name: "Lionrock Protect", insurer: "Harbour Life", policy_number: "X-1" })], harbour), [], "the same insurer, the cover and its document print no number");
  assert.deepEqual(amounts([c], TODAY, [rec({ product_name: "Lionrock Protect", insurer: "Harbour Life", policy_number: null })], harbour), [], "the same insurer, the record prints no number");
  // The document's own number tells two policies of one insurer apart when the reading gave the cover none.
  assert.equal(amounts([cover({ product: "Harbour Protect" })], TODAY, [rec({ product_name: "Lionrock Protect", insurer: "Harbour Life", policy_number: "X-1" })],
    new Map([["doc-a", { insurer: "Harbour Life", policyNumber: "HP-778", lapsedOrEnded: false }]])).length, 1);
  // Another policy's record changes nothing.
  assert.equal(amounts([c], TODAY, [rec({ policy_number: "OTHER-1" })], new Map([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]])).length, 1);
  // The same insurer with two different printed numbers are two policies.
  assert.equal(amounts([c], TODAY, [rec({ insurer: "Harbour Life", policy_number: "HL-55" })], new Map([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]])).length, 1);
});

test("a record for the first-year amount covers the cover too", () => {
  const c = cover({ premium: 100, firstYearPremium: 80, firstYearFrom: "01/03/2026" });
  assert.deepEqual(amounts([c], TODAY, [rec({ product_name: "Lionrock Protect", amount: "80.00" })]), []);
});

test("one premium per policy: printed twice counts once; two documents that may be one policy count neither (TE pr158 F3, Critic R284 M2)", () => {
  assert.equal(amounts([cover({}), cover({ cover: "Death Benefit" })]).length, 1, "a benefit and its death benefit print one premium");
  assert.equal(amounts([cover({}), cover({ source: src("doc-a", "Summary: premium 100.00 monthly") as never })]).length, 1, "the same premium on two pages of one document");
  assert.equal(amounts([cover({}), cover({ product: "Harbour CI Plus", source: src("doc-a", "Instalment Premium : 100.00") as never })]).length, 1, "two covers quoting one premium line");
  // A basic plan and its rider, each with its own premium on one schedule, are two premiums.
  const rider = cover({ product: "Harbour Early Rider", premium: 30, source: src("doc-a", "Early Rider\t30.00") as never });
  assert.deepEqual(amounts([cover({}), rider]).map((x) => x[1]), [100, 30]);
  assert.deepEqual(amounts([cover({}), cover({ doc: "doc-b", premium: 120 })]), [], "the same product on two documents");
  assert.deepEqual(amounts([cover({}), cover({ doc: "doc-b", product: "Harbour Critical-Illness Plan", premium: 100 })]), [], "spelled differently, no number");
  assert.deepEqual(amounts([cover({ policyNumber: "00918273" }), cover({ doc: "doc-b", product: "Renamed plan", policyNumber: "918273" })]), [], "one number with and without zeros");
  assert.equal(amounts([cover({}), cover({ doc: "doc-b", product: "Thames Term", policyNumber: "TT-9" })]).length, 2, "two different policies");
});

test("no household, insurer or product is written into the premium code", async () => {
  const { readFile } = await import("node:fs/promises");
  const code = await readFile("lib/policies/premium-summary.ts", "utf8");
  assert.doesNotMatch(code, /Singlife|Desmond|Charmaine|Comprehensive Critical|470\.85|376\.68/i);
});

test("a plan row that shares the page's first-year line but prints no start is part of that premium, never named as left out (live check #560)", () => {
  // One critical-illness schedule page: the basic plan prints its start; the rider row carries the same first-year line and no start.
  const note = "the page prints a different premium for the first policy year";
  const plan = cover({ product: "Example Total CI Plan", cover: "Critical Illness Benefit", premium: 269.05, firstYearPremium: 376.68, premiumNote: note, startDate: "19/10/2026", premiumCurrency: undefined });
  const rider = cover({ product: "Example Total CI Plan", cover: "Health Extra", premium: 201.8, firstYearPremium: 376.68, premiumNote: note, startDate: null, documentPeriodFrom: null, premiumCurrency: undefined });
  const r = run([plan, rider]);
  assert.deepEqual(r.items.map((i) => [i.amount, i.currency]), [[376.68, "SGD"]], "the first-year premium counted once");
  assert.deepEqual(r.leftOut, [], "never also said to be left out");
  assert.equal(r.items[0].detail, "first policy year", "no later figure that would leave the rider's own later premium out");
  // Negative controls: a different first-year figure, or another page, is not that premium; alone it is still named.
  assert.deepEqual(run([plan, cover({ ...rider, firstYearPremium: 90 })]).leftOut, [{ name: "Example Total CI Plan", why: "not_current" }]);
  assert.deepEqual(run([plan, cover({ ...rider, source: { ...src("doc-a"), page: 2 } as never })]).leftOut, [{ name: "Example Total CI Plan", why: "not_current" }]);
  // A no-start row printing another policy number, or another frequency, is not known to be this premium (Critic #563 MED-1).
  const numbered = cover({ ...plan, policyNumber: "EX-1001" });
  assert.deepEqual(run([numbered, cover({ ...rider, policyNumber: "EX-2002" })]).leftOut, [{ name: "Example Total CI Plan", why: "unclear" }]);
  assert.deepEqual(run([numbered, cover({ ...rider, policyNumber: "EX 1001" })]).leftOut, [], "control: the same number, spaced differently");
  assert.deepEqual(run([plan, cover({ ...rider, premiumFrequency: "Annual" })]).leftOut, [{ name: "Example Total CI Plan", why: "unclear" }]);
  // These documents print a frequency and a currency: neither narrower sentence would be true, so no single reason is
  // recorded and the note keeps the wider wording (TE, #719).
  for (const r of [run([numbered, cover({ ...rider, policyNumber: "EX-2002" })]), run([plan, cover({ ...rider, premiumFrequency: "Annual" })])]) {
    assert.equal(r.unsaid.size, 0);
    assert.equal(tableLeftOutNote(r.leftOut, r.unsaid, false), "The total leaves out Example Total CI Plan: its document does not say plainly how often, or in what currency, the premium is paid.");
  }
  assert.deepEqual(run([rider]).items, []);
  assert.deepEqual(run([rider]).leftOut, [{ name: "Example Total CI Plan", why: "not_current" }]);
  // Control: the plan alone keeps its later figure from the anniversary.
  assert.equal(run([plan]).items[0].detail, "first policy year; S$269.05 monthly from 19 October 2027");
});

test("the first policy year starts at the policy start the premium's page labels, never an issue date", () => {
  const read = (text: string) => checkReading({ id: "d1", name: "s.pdf", readable: true, people: ["Lim Ah Kow"], pages: [{ page: 3, text }] },
    { document: { kind: "personal_proof", product: "Harbour CI", namedPeople: ["Lim Ah Kow"] }, covers: [{ page: 3, person: "Lim Ah Kow", product: "Harbour CI", cover: "Critical Illness Benefit", plan: null,
      quote: "Critical Illness Benefit\t300,000.00\t269.05", sumInsured: 300000 }], benefits: [] }).covers[0];
  const page = (dates: string) => `Policy Schedule\n${dates}\nAssured\t: Lim Ah Kow\nFirst Year Instalment Premium * : 376.68\n: Singapore Dollar\nInstalment Premium\t: 470.85\tCurrency\nPayment Frequency\t: Monthly\nCritical Illness Benefit\t300,000.00\t269.05`;
  assert.equal(read(page("Policy Number\t: 1234\tPolicy Issue Date\t: 20/10/2026\nPolicy Effective Date\t: 19/10/2026\tPolicy Expiry Date\t: 19/10/2036")).firstYearFrom, "19/10/2026");
  assert.equal(read(page("POLICY START DATE\t27 JUN 2020")).firstYearFrom, "27 JUN 2020", "a schedule that sets label and value apart by a tab");
  assert.equal(read(page("Commencement Date: 1 March 2026")).firstYearFrom, "1 March 2026");
  assert.equal(read(page("Policy Issue Date\t: 20/10/2026")).firstYearFrom, null, "an issue date is not the start");
  assert.equal(read(page("Policy Effective Date\t: 19/10/2026\nCommencement Date : 01/11/2026")).firstYearFrom, null, "two different starts");
});

test("an unsure drop is always named; numbers that differ are different policies (TE pr158 O1-O4, Y6)", () => {
  // O1: two policies of one product with different printed numbers are both counted.
  assert.deepEqual(amounts([cover({ product: "Term Shield", policyNumber: "LT11112222", premium: 50 }), cover({ doc: "doc-b", product: "Term Shield", policyNumber: "LT33334444", premium: 80 })]).map((x) => x[1]), [50, 80]);
  // Two documents that may be one policy: neither is counted, and both are named.
  const twice = run([cover({}), cover({ doc: "doc-b", premium: 120 })]);
  assert.deepEqual(twice.items, []); assert.deepEqual(twice.leftOut, [{ name: "Harbour Critical Illness", why: "two_documents" }]);
  // O2: a record of the same amount for another insurer's numbered policy, against a numbered cover: different policies.
  assert.equal(amounts([cover({ product: "Harbourline Saver", policyNumber: "HB-1" })], TODAY, [rec({ product_name: "Thamesgate Protect", amount: "100.00", policy_number: "TG-9" })]).length, 1);
  // The same amount with no number to tell them apart: left out and named.
  const same = run([cover({ product: "Harbourline Saver" })], TODAY, [rec({ product_name: "Thamesgate Protect", amount: "100.00" })]);
  assert.deepEqual(same.items, []); assert.deepEqual(same.leftOut, [{ name: "Harbourline Saver", why: "maybe_counted" }]);
  // O3: a record named just "Plan" does not stop "Hospital Plan".
  assert.equal(amounts([cover({ product: "Hospital Plan" })], TODAY, [rec({ product_name: "Plan", amount: "12.00", insurer: null })]).length, 1);
  // O4: a same-insurer record for a numbered policy, against a cover with no number anywhere: left out and named.
  const ins = run([cover({ product: "Harbour Protect" })], TODAY, [rec({ product_name: "Harbour Saver Max", insurer: "Harbour Life", policy_number: "HL-55" })], new Map([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]]));
  assert.deepEqual(ins.leftOut, [{ name: "Harbour Protect", why: "maybe_counted" }]);
  // Y6: a renewal period that started this year counts as current even when the policy started years ago.
  assert.equal(amounts([cover({ startDate: "01/01/2024", documentPeriodFrom: "01/01/2026", documentPeriodTo: null })]).length, 1);
});

test("only a personal schedule or certificate gives a current premium; a page that says the policy ended gives none (Critic R293 H1, M1)", async () => {
  const { ENDED_WORDS } = await import("@/lib/policies/premium-summary");
  for (const kind of ["letter", "policy_wording", "bill_or_receipt", "other", undefined] as const) {
    const r = run([cover({ documentKind: kind })]);
    assert.deepEqual(r.items, [], String(kind)); assert.deepEqual(r.leftOut, [{ name: "Harbour Critical Illness", why: "not_current" }], String(kind));
  }
  for (const t of ["Your policy was terminated with effect from 1 October 2026", "We have cancelled your policy on 3 Sept 2026", "The policy was surrendered on 2 May 2026",
    "This policy is void from inception", "Your policy is no longer in force", "Your policy has lapsed", "The plan lapsed on 1 Oct 2026"]) assert.match(t, ENDED_WORDS, t);
  // Words about what may happen, or a schedule's footnote, do not end a policy.
  for (const t of ["THE SUM INSURED DOES NOT REPRESENT THE AMOUNT TO BE PAID OUT FOR CLAIMS OR SURRENDER", "The policy will lapse if premiums are unpaid", "You may cancel within the free-look period",
    "Termination of policy: see clause 9", "Instalment Premium : 470.85"]) assert.doesNotMatch(t, ENDED_WORDS, t);
  const ended = run([cover({})], TODAY, [], new Map([["doc-a", { insurer: null, lapsedOrEnded: false, endedPages: [1] }]]));
  assert.deepEqual(ended.items, []); assert.deepEqual(ended.leftOut, [{ name: "Harbour Critical Illness", why: "not_current" }]);
  assert.equal(run([cover({})], TODAY, [], new Map([["doc-a", { insurer: null, lapsedOrEnded: false, endedPages: [7] }]])).items.length, 1, "another page of the document");
  // A cover with no product name is named by its insurer, or as one policy (never an empty name in the note).
  assert.deepEqual(run([cover({ product: "", documentKind: "letter" })], TODAY, [], new Map([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]])).leftOut, [{ name: "Harbour Life policy", why: "not_current" }]);
  assert.deepEqual(run([cover({ product: "", documentKind: "letter" })]).leftOut, [{ name: "one policy", why: "not_current" }]);
});

test("a record with another number but the same amount and insurer may be this policy (Critic R294 H1); an unclear premium is named", () => {
  const harbour = new Map([["doc-a", { insurer: "Harbour Life", policyNumber: "84339090", lapsedOrEnded: false }]]);
  const receipt = run([cover({ premium: 470.85 })], TODAY, [rec({ product_name: "Premium receipt", policy_number: "C98765", amount: "470.85", insurer: "Harbour Life Ltd" })], harbour);
  assert.deepEqual(receipt.items, []); assert.deepEqual(receipt.leftOut, [{ name: "Harbour Critical Illness", why: "maybe_counted" }]);
  // Another insurer, or another amount, with a different number: a different policy.
  assert.equal(run([cover({ premium: 470.85 })], TODAY, [rec({ policy_number: "C98765", amount: "470.85", insurer: "Gull Travel" })], harbour).items.length, 1);
  assert.equal(run([cover({ premium: 470.85 })], TODAY, [rec({ policy_number: "C98765", amount: "120.00", insurer: "Harbour Life" })], harbour).items.length, 1);
  assert.deepEqual(run([cover({ premiumFrequency: "6-monthly" })]).leftOut, [{ name: "Harbour Critical Illness", why: "unclear" }]);
  assert.deepEqual(run([cover({ premiumCurrency: null, currency: null })]).leftOut, [{ name: "Harbour Critical Illness", why: "unclear" }]);
});

test("a premium left out for one plain reason says that reason; anything less plain keeps the wider wording (live check, 12 Dec)", () => {
  const NAME = "Harbour Critical Illness";
  // No frequency printed, the currency known: the document does not say how often.
  const noFrequency = run([cover({ premiumFrequency: null })]);
  assert.deepEqual(noFrequency.leftOut, [{ name: NAME, why: "unclear" }]);
  assert.deepEqual([...noFrequency.unsaid], [[NAME, "frequency"]]);
  assert.equal(tableLeftOutNote(noFrequency.leftOut, noFrequency.unsaid, false), "The total leaves out " + NAME + ": its document does not say how often the premium is paid.");
  assert.deepEqual([...run([cover({ premiumFrequency: "  " })]).unsaid], [[NAME, "frequency"]], "a blank frequency is none");
  // A counted frequency, no currency: the document does not say in what currency.
  const noCurrency = run([cover({ premiumCurrency: null, currency: null })]);
  assert.deepEqual([...noCurrency.unsaid], [[NAME, "currency"]]);
  assert.equal(tableLeftOutNote(noCurrency.leftOut, noCurrency.unsaid, true), "The total also leaves out " + NAME + ": its document does not say in what currency the premium is paid.");
  // A printed frequency that names no period, and both missing: the wider wording, as before.
  const WIDE = "The total leaves out " + NAME + ": its document does not say plainly how often, or in what currency, the premium is paid.";
  for (const odd of [run([cover({ premiumFrequency: "6-monthly" })]), run([cover({ premiumFrequency: null, premiumCurrency: null, currency: null })]), run([cover({ premiumFrequency: "6-monthly", premiumCurrency: null, currency: null })])]) {
    assert.equal(odd.unsaid.size, 0);
    assert.equal(tableLeftOutNote(odd.leftOut, odd.unsaid, false), WIDE);
  }
  // Two policies, two reasons: each is named with its own; two with the same reason share one plural sentence.
  const two = run([cover({ premiumFrequency: null }), cover({ doc: "doc-b", product: "Gull Term Life", premiumCurrency: null, currency: null })]);
  assert.equal(tableLeftOutNote(two.leftOut, two.unsaid, false),
    "The total leaves out " + NAME + ": its document does not say how often the premium is paid. It also leaves out Gull Term Life: its document does not say in what currency the premium is paid.");
  const both = run([cover({ premiumFrequency: null }), cover({ doc: "doc-b", product: "Gull Term Life", premiumFrequency: null })]);
  assert.equal(tableLeftOutNote(both.leftOut, both.unsaid, false), "The total leaves out " + NAME + " and Gull Term Life: their documents do not say how often the premiums are paid.");
  // One name left out for two different reasons (two of its documents): no single reason, so the wider wording.
  const mixed = run([cover({ premiumFrequency: null }), cover({ doc: "doc-b", premium: 55, premiumCurrency: null, currency: null })]);
  assert.equal(mixed.unsaid.size, 0);
  assert.equal(tableLeftOutNote(mixed.leftOut, mixed.unsaid, false), WIDE);
  // More than four policies left out for one reason: four are named and the rest are counted, never dropped silently.
  const five = run(["Alder", "Birch", "Cedar", "Dogwood", "Elm"].map((product, i) => cover({ doc: "doc-" + i, product: product + " Life", premium: 100 + i, premiumFrequency: null })));
  assert.equal(five.leftOut.length, 5);
  assert.equal(tableLeftOutNote(five.leftOut, five.unsaid, false), "The total leaves out Alder Life, Birch Life, Cedar Life, Dogwood Life and 1 more: their documents do not say how often the premiums are paid.");
  const six = run(["Alder", "Birch", "Cedar", "Dogwood", "Elm", "Fir"].map((product, i) => cover({ doc: "doc-" + i, product: product + " Life", premium: 100 + i, premiumFrequency: null })));
  assert.match(tableLeftOutNote(six.leftOut, six.unsaid, false)!, /Dogwood Life and 2 more: their documents/);
  // The one list rule every Payments note uses: up to four as they are, beyond that the rest are counted.
  assert.equal(firstFourAndMore([]), "");
  assert.equal(firstFourAndMore(["A"]), "A");
  assert.equal(firstFourAndMore(["A", "B", "C", "D"]), "A, B, C and D");
  assert.equal(firstFourAndMore(["A", "B"]), "A and B");
  assert.equal(firstFourAndMore(["A", "B", "C", "D", "E"]), "A, B, C, D and 1 more");
  assert.equal(firstFourAndMore(["A", "B", "C", "D", "E", "F", "G"]), "A, B, C, D and 3 more");
  // Other reasons are worded as before.
  assert.equal(tableLeftOutNote([{ name: NAME, why: "not_current" }], new Map(), false), "The total leaves out " + NAME + ": the premium its document prints may not be what is paid now.");
  assert.equal(tableLeftOutNote([], new Map(), false), null);
});

// ---------------------------------------------------------------- the premium check reads a value set over its label

const schedule = (premiumLines: string, currency = "CURRENCY\tSINGAPORE DOLLARS", person = "LEE SIEW MEI", extra = "", sign = "S$") =>
  `SCHEDULE PAGE\nPOLICY NUMBER\nLIFE INSURED\t${person}\nPOLICY START DATE\t27 JUN 2020\nPLAN NAME\tHARBOUR SAVER 10\n${currency}\n${premiumLines}\nBASIC/CORE BENEFIT\tSUM INSURED\tBENEFIT START\nHARBOUR SAVER 10\t${sign}49,000.00\t27 JUN 2020\t27 JUN 2112${extra}`;
const readOne = (text: string, cover: Record<string, unknown> = {}, people = ["LEE SIEW MEI"], sign = "S$") =>
  checkReading({ id: "d1", name: "schedule.pdf", readable: true, people, pages: [{ page: 3, text }] },
    { document: { kind: "personal_proof", product: "HARBOUR SAVER 10", namedPeople: [people[0]] }, covers: [{ page: 3, person: people[0], product: "HARBOUR SAVER 10", cover: "HARBOUR SAVER 10", plan: null,
      quote: `HARBOUR SAVER 10\t${sign}49,000.00\t27 JUN 2020\t27 JUN 2112`, sumInsured: 49000, ...cover }], benefits: [] }).covers[0];

test("a premium figure set over (or under) its plain label is the policy's premium, in every market", () => {
  const sg = readOne(schedule("S$399.24 (MONTHLY)\nPREMIUM"));
  assert.deepEqual([sg.premium, sg.premiumCurrency, sg.premiumFrequency, sg.premiumLabel], [399.24, "SGD", "MONTHLY", "PREMIUM"]);
  // The reading gave it, quoting the figure line: kept, labelled by the line under it.
  const given = readOne(schedule("S$399.24 (MONTHLY)\nPREMIUM"), { premium: 399.24, premiumQuote: "S$399.24 (MONTHLY)", premiumFrequency: "monthly" });
  assert.deepEqual([given.premium, given.premiumLabel, given.premiumFrequency], [399.24, "PREMIUM", "monthly"]);
  const my = readOne(schedule("RM 150.00 (MONTHLY)\nPREMIUM", "MATA WANG\tRM", undefined, "", "RM"), {}, undefined, "RM");
  assert.deepEqual([my.premium, my.premiumCurrency, my.premiumFrequency], [150, "MYR", "MONTHLY"]);
  const uk = readOne(schedule("£45.00 Monthly\nTotal Premium", "CURRENCY\tGBP", undefined, "", "£"), {}, undefined, "£");
  // Blank lines between rows (PDF text) are not read.
  const gaps = readOne(schedule("\nS$399.24 (MONTHLY)\n\nPREMIUM\n"));
  assert.deepEqual([gaps.premium, gaps.premiumFrequency], [399.24, "MONTHLY"]);
  // A premium in another currency than the cover's own line is not this cover's (check.ts).
  assert.equal(readOne(schedule("RM 150.00 (MONTHLY)\nPREMIUM", "MATA WANG\tRM")).premium, null);
  assert.deepEqual([uk.premium, uk.premiumCurrency, uk.premiumFrequency], [45, "GBP", "Monthly"]);
  assert.deepEqual(stackedPremiumLines("CURRENCY\tSGD\nS$399.24 (MONTHLY)\nPREMIUM").map((x) => [x.amount, x.label, x.frequency]), [[399.24, "PREMIUM", "MONTHLY"]]);
  // At the page's top the figure's own label may be on the page before, so none.
  assert.deepEqual(stackedPremiumLines("S$399.24 (MONTHLY)\nPREMIUM"), []);
});

test("a stacked figure that is not plainly the one premium is never used", () => {
  const none = (text: string, why: string, cover: Record<string, unknown> = {}, people?: string[]) => assert.equal(readOne(text, cover, people).premium, null, why);
  none(schedule("PREMIUM\nS$399.24 (MONTHLY)\nPREMIUM"), "a label above and below: which one is not known");
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM\nS$120.00 (MONTHLY)\nINSTALMENT PREMIUM"), "two premiums on the page, a label between them");
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM\nPOLICY TERM\nS$120.00 (MONTHLY)\nINSTALMENT PREMIUM"), "two premiums on the page, apart");
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM", undefined, undefined, "\nInstalment Premium\t: 120.00"), "a stacked and a same-line premium");
  none(schedule("S$399.24 (MONTHLY)\nRIDER PREMIUM"), "a label that qualifies the premium");
  none(schedule("S$399.24 (MONTHLY)\nSUM ASSURED"), "a label that is not a premium");
  none(schedule("S$399 (MONTHLY)\nPREMIUM"), "a whole figure is not read as a premium");
  none(schedule("S$399.24\t27 JUN 2030\nPREMIUM"), "a line with other cells is a table row, not a figure on its own");
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM") + "\nLIFE INSURED 2\tTAN AH KOW", "another life on the page", {}, ["LEE SIEW MEI", "TAN AH KOW"]);
  // A reading's figure that is not the printed one is dropped; the page's own one premium line is used, as for a same-line one.
  assert.equal(readOne(schedule("S$399.24 (MONTHLY)\nPREMIUM"), { premium: 399.42, premiumQuote: "S$399.24 (MONTHLY)" }).premium, 399.24);
});

test("a stacked figure that another field could own is never the premium, in every market (TE pr161)", () => {
  const none = (text: string, why: string, cover: Record<string, unknown> = {}, sign = "S$") => assert.equal(readOne(text, cover, undefined, sign).premium, null, why);
  const markets: [string, string][] = [["S$", "CURRENCY\tSINGAPORE DOLLARS"], ["RM ", "MATA WANG\tRM"], ["£", "CURRENCY\tGBP"]];
  for (const [sign, currency] of markets) {
    const s = (lines: string) => schedule(lines, currency, undefined, "", sign.trim());
    const f = (n: string) => `${sign}${n}`;
    none(s(`SUM ASSURED\n${f("49,000.00")}\nPREMIUM\n${f("212.40")} per month`), `${sign} label above each value: the figure above PREMIUM is the sum assured`, {}, sign.trim());
    none(s(`POLICY FEE\n${f("12.00")}\nPREMIUM\nWaived`), `${sign} the figure above PREMIUM is the policy fee`, {}, sign.trim());
    none(s(`CASH VALUE AT YEAR 10\n${f("3,450.00")}\nPREMIUM`), `${sign} the figure above PREMIUM is another field's`, {}, sign.trim());
    none(s(`PREMIUM\n${f("212.40")}\n${f("37.60")}\n${f("250.00")}`), `${sign} a column of figures under one label`, {}, sign.trim());
    none(s(`${f("212.40")} (MONTHLY)\n${f("250.00")} (MONTHLY)\nPREMIUM`), `${sign} two figures over one label`, {}, sign.trim());
    none(s(`${f("212.40")} (MONTHLY)\nBASIC PREMIUM\n${f("37.60")} (MONTHLY)\nPREMIUM`), `${sign} a qualified label above the figure`, {}, sign.trim());
    // The mirror layout: a label above each value, the next line another field's label. Unsure, so none.
    none(s(`PREMIUM\n${f("212.40")} (MONTHLY)\nSUM ASSURED\n${f("49,000.00")}`), `${sign} the figure under PREMIUM sits over another field's label`, {}, sign.trim());
  }
  // A figure equal to the cover's sum insured is never its premium, from the reading or from the page.
  none(schedule("SUM ASSURED\tTERM (S$)\nS$49,000.00\nPREMIUM"), "the sum insured set over the premium label");
  none(schedule("S$49,000.00\nSUM ASSURED\nPREMIUM\nWaived"), "the reading gives the sum insured as the premium", { premium: 49000, premiumQuote: "S$49,000.00" });
  none(schedule("S$49,000.00\nPREMIUM"), "the reading quotes a stacked sum insured over PREMIUM", { premium: 49000, premiumQuote: "S$49,000.00" });
  none(schedule("S$49,000.00\nPREMIUM"), "the page's stacked sum insured over PREMIUM, the reading giving none");
  // Blank lines are not read, so a figure two lines from a label is beside it (Critic R297 H1).
  none(schedule("RIDER PREMIUM\n\nS$50.00\nPREMIUM\n\nS$399.24 (MONTHLY)"), "a rider's figure under its label, blank-separated");
  none(schedule("FIRST YEAR PREMIUM\n\nS$376.68\nPREMIUM\n\nS$470.85 per month"), "a first-year figure under its label, blank-separated");
  // A header row of field names over a lone figure may own it (Critic R297 H2); only the currency row is harmless there.
  none(schedule("RIDER\tSUM ASSURED\nS$50,000.00\nPREMIUM\n\nS$399.24 per month"), "a two-cell header over the figure");
  none(schedule("PLAN\tSUM ASSURED\tTERM\nS$50,000.00\nPREMIUM"), "a three-cell header over the figure");
  // Label above its figure, with the cover table's header under the figure: that header could own it, so none (a known gap).
  none(schedule("Total Premium\nS$45.00 Monthly"), "label above the figure, a header row under it");
  // The label's other side: a value of its own ("POLICY TERM\t10 YEARS" holds a figure) gives none.
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM\nPOLICY TERM\t10 YEARS"), "the line under the label holds a figure");
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM\nWAIVED\tFROM\tYEAR 2"), "three cells under the label, one with a figure");
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM\nWaived"), "a value under the label");
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM\nWaived\tYearly"), "a two-cell value under the label");
  // Only a currency row is harmless over the figure: a key with any other value is not one.
  none(schedule("S$399.24 (MONTHLY)\nPREMIUM", "CURRENCY\tSEE BELOW"), "a currency key with no currency");
});

// ---------------------------------------------------------------- a policy with no premium read is named, never silent

test("a current schedule's policy with no premium read and nothing counted for it is named, once per document, in every market", () => {
  const docs = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }], ["doc-b", { insurer: "Selat Takaful", lapsedOrEnded: false }],
    ["doc-c", { insurer: "Thames Mutual", lapsedOrEnded: false }]]);
  const none = { premium: null, premiumFrequency: null, premiumCurrency: null };
  const covers = [cover({ ...none, product: "Harbour Protector" }), cover({ ...none, product: "Harbour Protector", cover: "Total and Permanent Disability" }),
    cover({ ...none, doc: "doc-b", product: "Pelan Lindung", currency: "MYR" }), cover({ ...none, doc: "doc-c", product: "", currency: "GBP" })];
  assert.deepEqual(unreadPremiumCovers(covers, [], docs, new Set(), TODAY), [{ name: "Harbour Protector", why: "unread" }, { name: "Pelan Lindung", why: "unread" }, { name: "Thames Mutual policy", why: "unread" }]);
});

test("a policy is not named as unread when its premium is counted, read, already named, or not a current personal schedule", () => {
  const docs = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", policyNumber: "HL-0042", lapsedOrEnded: false }], ["doc-e", { insurer: "Harbour Life", lapsedOrEnded: true }]]);
  const bare = cover({ premium: null, premiumFrequency: null, premiumCurrency: null, product: "Harbour Protector" });
  const item = (over: Record<string, unknown>) => ({ policy_id: null, policy_number: null, product_name: "Other Plan", amount: 50, insurer: "Gull Insurance", ...over });
  const unread = (covers: TablePremiumCover[], counted: ReturnType<typeof item>[] = [], named = new Set<string>()) => unreadPremiumCovers(covers, counted as never, docs, named, TODAY);
  assert.deepEqual(unread([bare], [item({ policy_id: "doc-a", product_name: null })]), [], "a premium counted from this document");
  // The document's filed number does not tie another plan's premium to this one (Critic R303 H1): it may be this one's.
  assert.deepEqual(unread([bare], [item({ policy_id: "doc-a" })]), [{ name: "Harbour Protector", why: "maybe_counted" }]);
  assert.deepEqual(unread([bare], [item({ policy_number: "HL 42" })]), [], "a record with this policy's number");
  assert.deepEqual(unread([bare], [], new Set(["doc-a"])), [], "already named as missing by the inventory");
  // Another cover of the same document gave a premium: tablePremiumItems counts it or names it, so not named again here.
  assert.deepEqual(unread([bare, cover({ product: "Harbour Protector Rider" })]), []);
  assert.deepEqual(unread([{ ...bare, documentKind: "reference" as never }]), [], "a wording proves nobody's premium");
  assert.deepEqual(unread([{ ...bare, ended: "the cover ended" as never }]), [], "an ended cover is no current cost");
  assert.deepEqual(unread([{ ...bare, source: src("doc-e") as never }]), [], "a document whose pages say the policy ended");
  assert.deepEqual(unread([{ ...bare, source: src("doc-gone") as never }]), [], "a deleted or superseded document (not in the current documents)");
  // An ending word on the page may still be a held policy: named, its document perhaps out of date (TE pr163 N6-N8, Critic
  // R301 H3). Changed 31 Oct (DC: every policy is in force): a period that ran out, or an old start, is plainly unread now.
  const old = [{ name: "Harbour Protector", why: "unread_old" }];
  assert.deepEqual(unread([{ ...bare, documentPeriodFrom: "01/03/2023", documentPeriodTo: "28/02/2024" }]), [{ name: "Harbour Protector", why: "unread" }], "a period that ran out");
  assert.deepEqual(unread([{ ...bare, documentPeriodFrom: "05/01/2019", documentPeriodTo: null }]), [{ name: "Harbour Protector", why: "unread" }], "an old start, no end");
  assert.deepEqual(unread([{ ...bare, documentPeriodFrom: null, documentPeriodTo: null }]), [{ name: "Harbour Protector", why: "unread" }], "no dates printed");
  const endedDocs = new Map([...docs, ["doc-t", { insurer: "Harbour Life", lapsedOrEnded: false, endedPages: [1] }]]);
  assert.deepEqual(unreadPremiumCovers([{ ...bare, source: src("doc-t") as never }], [], endedDocs, new Set(), TODAY), old, "a page with an ending word");
  // The cover's own number matches a record's (TE U11); an ended rider's premium does not mark its document as read (TE U12).
  assert.deepEqual(unread([{ ...bare, policyNumber: "HL-0099" }], [item({ policy_number: "HL 99", insurer: "Gull Insurance" })]), []);
  assert.deepEqual(unread([bare, cover({ product: "Harbour Protector Rider", ended: "the rider ended" as never })]), [{ name: "Harbour Protector", why: "unread" }]);
  // The same insurer alone, another product: plainly unread (Critic R300 M1). A product that may be it: maybe counted.
  assert.deepEqual(unread([bare], [item({ insurer: "Harbour Life" })]), [{ name: "Harbour Protector", why: "unread" }]);
  assert.deepEqual(unread([bare], [item({ insurer: "Harbour Life", product_name: "Harbour Protector" })]), [{ name: "Harbour Protector", why: "maybe_counted" }]);
  // Plainly another policy: named as unread.
  assert.deepEqual(unread([bare], [item({ policy_number: "GI-77", product_name: "Gull Travel" })]), [{ name: "Harbour Protector", why: "unread" }]);
});

test("a combined schedule's second policy is named; a rider of a named plan is not; insurer alone is no 'maybe' (Critic R300)", () => {
  const docs = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]]);
  const none = { premium: null, premiumFrequency: null, premiumCurrency: null };
  const a = cover({ ...none, product: "Harbour Protector", policyNumber: "HL-1001" }), b = cover({ ...none, product: "Harbour Health Saver", policyNumber: "HL-2002" });
  const names = (covers: TablePremiumCover[], counted: unknown[] = [], named: { policy_number: string | null; product_name: string | null; insurer: string | null }[] = []) =>
    unreadPremiumCovers(covers, counted as never, docs, new Set(), TODAY, named);
  assert.deepEqual(names([a, b]), [{ name: "Harbour Protector", why: "unread" }, { name: "Harbour Health Saver", why: "unread" }]);
  // One policy's premium read on the combined schedule: the other is still named.
  assert.deepEqual(names([{ ...a, premium: 50, premiumFrequency: "Monthly", premiumCurrency: "SGD" }, b]), [{ name: "Harbour Health Saver", why: "unread" }]);
  // A counted premium from this document with the other policy's number does not hide it.
  assert.deepEqual(names([b], [{ policy_id: "doc-a", policy_number: "HL-1001", product_name: "Harbour Protector", amount: 50, insurer: "Harbour Life" }]), [{ name: "Harbour Health Saver", why: "unread" }]);
  // No number printed anywhere: one entry for the document (TE pr163 R1b), naming each product not another's rider by name (Critic R303 M1).
  const docsBare = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]]);
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, product: "Harbour Protector" }), cover({ ...none, product: "Harbour Protector Rider: Waiver of Premium" }), cover({ ...none, product: "Early CI Rider" })],
    [], docsBare, new Set(), TODAY), [{ name: "Harbour Protector and Early CI Rider", why: "unread" }]);
  // A schedule filed under one number with two plans that print none (Critic R303): one plan's premium read does not hide the
  // other (H1); neither read, both are named (M1); a record naming neither on a schedule printing two numbers hides neither (M2).
  const filed = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", policyNumber: "HL-1001", lapsedOrEnded: false }]]);
  const saver = cover({ ...none, product: "Harbour Health Saver" });
  assert.deepEqual(unreadPremiumCovers([cover({ product: "Harbour Protector" }), saver], [], filed, new Set(), TODAY), [{ name: "Harbour Health Saver", why: "unread" }]);
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, product: "Harbour Protector" }), saver], [], filed, new Set(), TODAY), [{ name: "Harbour Protector and Harbour Health Saver", why: "unread" }]);
  assert.deepEqual(names([a, b], [{ policy_id: "doc-a", policy_number: null, product_name: null, amount: 50, insurer: null }]), [{ name: "Harbour Protector", why: "maybe_counted" }, { name: "Harbour Health Saver", why: "maybe_counted" }]);
  // No number, a rider's premium read: the plan's is not, so the plan is named (TE pr163 R3); counted, it may be the plan's.
  const riderRead = cover({ product: "Early CI Rider", premium: 12.5, premiumFrequency: "Monthly", premiumCurrency: "SGD" }), plan = cover({ ...none, product: "Harbour Protector" });
  assert.deepEqual(unreadPremiumCovers([plan, riderRead], [], docsBare, new Set(), TODAY), [{ name: "Harbour Protector", why: "unread" }]);
  assert.deepEqual(unreadPremiumCovers([plan, riderRead], [{ policy_id: "doc-a", policy_number: null, product_name: "Early CI Rider", amount: 12.5, insurer: "Harbour Life" }] as never, docsBare, new Set(), TODAY),
    [{ name: "Harbour Protector", why: "maybe_counted" }]);
  // The plan's own premium read: not named, nor a rider named after it.
  assert.deepEqual(unreadPremiumCovers([{ ...plan, premium: 80, premiumFrequency: "Monthly", premiumCurrency: "SGD" }, cover({ ...none, product: "Harbour Protector Rider: Waiver of Premium" })], [], docsBare, new Set(), TODAY), []);
  // A rider whose term ran out listed first: still named (TE pr163 R5, Critic R304 H1). Changed 31 Oct (DC: every policy
  // is in force): its passed end no longer moves it after the plan, so both are named in the order printed.
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, product: "Term Rider 5", endDate: "28/02/2026" }), plan], [], new Map([["doc-a", { insurer: "Harbour Life", policyNumber: "HL-1001", lapsedOrEnded: false }]]), new Set(), TODAY), [{ name: "Term Rider 5 and Harbour Protector", why: "unread" }]);
  // A rider printed with no number of its own is the plan's: named once.
  const docsNo = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", policyNumber: "HL-1001", lapsedOrEnded: false }]]);
  assert.deepEqual(unreadPremiumCovers([{ ...a, policyNumber: null }, cover({ ...none, product: "Harbour Protector", cover: "Waiver of Premium" })], [], docsNo, new Set(), TODAY), [{ name: "Harbour Protector", why: "unread" }]);
  // The same insurer, another product, no numbers: plainly unread, not "may be counted" (M1).
  const plain = cover({ ...none, product: "Harbour Protector" });
  assert.deepEqual(names([plain], [{ policy_id: null, policy_number: null, product_name: "Harbour Travel Basic", amount: 20, insurer: "Harbour Life" }]), [{ name: "Harbour Protector", why: "unread" }]);
  // A product name that may be the counted one stays "may be counted".
  assert.deepEqual(names([plain], [{ policy_id: null, policy_number: null, product_name: "Harbour Protector", amount: 20, insurer: "Harbour Life" }]), [{ name: "Harbour Protector", why: "maybe_counted" }]);
  // A policy the inventory already names as missing, on another document, is not named twice (L1).
  assert.deepEqual(names([a], [], [{ policy_number: "HL 1001", product_name: "Harbour Protector", insurer: "Harbour Life" }]), []);
  assert.deepEqual(names([plain], [], [{ policy_number: null, product_name: "Harbour Protector", insurer: "Harbour Life" }]), []);
  assert.deepEqual(names([plain], [], [{ policy_number: null, product_name: "Selat Shield", insurer: "Harbour Life" }]), [{ name: "Harbour Protector", why: "unread" }]);
});

test("no plan on a schedule without numbers of its own is left out by an old product, a filed number or a premium elsewhere (Critic R304, TE pr163)", () => {
  const none = { premium: null, premiumFrequency: null, premiumCurrency: null };
  const filed = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", policyNumber: "HL-1001", lapsedOrEnded: false }], ["doc-b", { insurer: "Harbour Life", policyNumber: "HL-2002", lapsedOrEnded: false }]]);
  const run = (covers: TablePremiumCover[], counted: unknown[] = []) => unreadPremiumCovers(covers, counted as never, filed, new Set(), TODAY);
  const protector = cover({ ...none, product: "Harbour Protector", endDate: "01/01/2040" }), saver = cover({ ...none, product: "Harbour Health Saver" });
  // P: a whole-life plan started 2019 with no end beside a current plan is named too (H1).
  assert.deepEqual(run([protector, cover({ ...none, product: "Harbour Whole Life", startDate: "01/03/2019", documentPeriodFrom: null })]), [{ name: "Harbour Protector and Harbour Whole Life", why: "unread" }]);
  // Q: a record printing the filed number and one plan's name does not hide the other plan (H2).
  assert.deepEqual(run([protector, saver], [{ policy_id: "doc-a", policy_number: "HL-1001", product_name: "Harbour Protector", amount: 50, insurer: "Harbour Life" }]), [{ name: "Harbour Health Saver", why: "maybe_counted" }]);
  assert.deepEqual(run([protector, saver], [{ policy_id: "r9", policy_number: "HL-1001", product_name: "Harbour Protector", amount: 50, insurer: "Harbour Life" }]), [{ name: "Harbour Health Saver", why: "unread" }]);
  // R: a same-document record naming no number and no product ties neither of two plans (Critic R305 H1).
  assert.deepEqual(run([protector, saver], [{ policy_id: "doc-a", policy_number: null, product_name: null, amount: 50, insurer: null }]), [{ name: "Harbour Protector and Harbour Health Saver", why: "maybe_counted" }]);
  // One plan, a record from elsewhere printing the filed number: that plan's premium (filed number holds with one product).
  assert.deepEqual(run([saver], [{ policy_id: "r9", policy_number: "HL-0001001", product_name: "Something", amount: 50, insurer: "Harbour Life" }]), []);
  // TE S5c and T6: an ended second plan does not stop a bare record, or the filed number, tying the live plan.
  const endedSaver = cover({ ...none, product: "Harbour Health Saver", ended: "Surrendered 2025" } as never);
  assert.deepEqual(run([protector, endedSaver], [{ policy_id: "doc-a", policy_number: null, product_name: null, amount: 50, insurer: null }]), []);
  assert.deepEqual(run([protector, endedSaver], [{ policy_id: "r9", policy_number: "HL-0001001", product_name: null, amount: 50, insurer: "Harbour Life" }]), []);
  // TE S5e: two policies of one plan, each printing its own number, a bare same-document record: neither hidden.
  assert.deepEqual(run([cover({ ...none, product: "Harbour Protector", policyNumber: "HL-111" }), cover({ ...none, product: "Harbour Protector", policyNumber: "HL-222" })],
    [{ policy_id: "doc-a", policy_number: null, product_name: null, amount: 50, insurer: null }]).map((x) => x.why), ["maybe_counted", "maybe_counted"]);
  // TE S11: one plan on an ended page and a live page is named by its live cover's spelling.
  // Changed 31 Oct (DC: every policy is in force): the cover whose printed end passed is no longer passed over for the name;
  // the product is still named once.
  assert.deepEqual(run([cover({ ...none, product: "HARBOUR PROTECTOR PLAN", endDate: "28/02/2026" }), cover({ ...none, product: "Harbour Protector" })]), [{ name: "HARBOUR PROTECTOR PLAN", why: "unread" }]);
  // TE S2: a read premium and a rider printing the same own number in another format: one policy.
  assert.deepEqual(run([cover({ product: "Harbour Protector", policyNumber: "HL001234" }), cover({ ...none, product: "Rider Wakaf", policyNumber: "hl-1234" })]), []);
  // TE S9: a premium read on another document never hides this one.
  assert.deepEqual(run([cover({ product: "Harbour Protector", doc: "doc-b" }), cover({ ...none, product: "Harbour Protector" })]), [{ name: "Harbour Protector", why: "unread" }]);
  // TE S10 and S6: a plan of the entry that may be counted makes it 'maybe_counted', once.
  assert.deepEqual(run([cover({ ...none, product: "Harbour Protector" }), saver], [{ policy_id: "r9", policy_number: null, product_name: "Harbour Health Saver Plan", amount: 70, insurer: "Harbour Life" }]).map((x) => x.why), ["maybe_counted"]);
  const bare = new Map<string, TablePremiumDocument>([["doc-a", { insurer: "Harbour Life", lapsedOrEnded: false }]]);
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, product: "Harbour Protector" }), cover({ ...none, product: "Early CI Rider" })], [{ policy_id: "doc-a", policy_number: null, product_name: "Early CI Rider", amount: 9, insurer: "Harbour Life" }] as never, bare, new Set(), TODAY),
    [{ name: "Harbour Protector", why: "maybe_counted" }]);
});

test("last year's and this year's schedule of one policy: the renewal's premium counts, whatever the old one's end date (Critic R453 M1)", () => {
  for (const [currency, sign] of [["SGD", "S$"], ["MYR", "RM"], ["GBP", "£"]] as const) {
    const old = cover({ doc: "doc-2025", policyNumber: "HP-77", premium: 90, currency, premiumCurrency: currency, documentPeriodFrom: "01/03/2025", documentPeriodTo: "28/02/2026" });
    const renewal = cover({ doc: "doc-2026", policyNumber: "HP-77", premium: 100, currency, premiumCurrency: currency, documentPeriodFrom: "01/03/2026", documentPeriodTo: "28/02/2027" });
    for (const order of [[old, renewal], [renewal, old]]) {
      const r = run(order);
      assert.deepEqual(r.items.map((i) => [i.policy_id, i.amount, i.currency]), [["doc-2026", 100, currency]], sign);
      assert.deepEqual(r.leftOut, [], sign);
    }
    // Read long after both periods: still the renewal (no end date drops either).
    assert.deepEqual(run([old, renewal], day("01/01/2031")).items.map((i) => i.policy_id), ["doc-2026"], sign);
  }
  // The same start, or a start missing on one: which is current is not known, so neither counts and both are named.
  const a = cover({ doc: "doc-x", policyNumber: "HP-77" }), b = cover({ doc: "doc-y", policyNumber: "HP-77", premium: 120 });
  assert.deepEqual(run([a, b]).items, []);
  assert.deepEqual(run([a, { ...b, documentPeriodFrom: null }]).items, []);
  // One product name and no numbers may be two real policies (two single trips): neither is chosen, both named (Critic R455).
  const t1 = cover({ doc: "trip-1", product: "Kestrel Single Trip", documentPeriodFrom: "01/03/2025" }), t2 = cover({ doc: "trip-2", product: "Kestrel Single Trip", premium: 40, documentPeriodFrom: "01/06/2026" });
  assert.deepEqual(run([t1, t2]).items, []);
  assert.deepEqual(run([t1, t2]).leftOut, [{ name: "Kestrel Single Trip", why: "two_documents" }]);
});

test("next year's schedule uploaded early: this year's premium counts until the next one starts, which is named with its start (TE2 round 47 #1)", () => {
  const now = cover({ doc: "doc-2026", policyNumber: "HP-77", premium: 85, documentPeriodFrom: "01/02/2026", documentPeriodTo: "31/01/2027" });
  const next = cover({ doc: "doc-2027", policyNumber: "HP-77", premium: 90, documentPeriodFrom: "01/02/2027", documentPeriodTo: "31/01/2028" });
  for (const order of [[now, next], [next, now]]) {
    const r = run(order, day("17/12/2026"));
    assert.deepEqual(r.items.map((i) => [i.policy_id, i.amount]), [["doc-2026", 85]], "today's premium counts");
    assert.deepEqual(r.upcoming.map((i) => [i.policy_id, i.amount, i.period_start]), [["doc-2027", 90, "2027-02-01"]], "the next one is named, never dropped");
    assert.deepEqual(r.leftOut, []);
    // From its start the next schedule is the current one, as before.
    const later = run(order, day("01/02/2027"));
    assert.deepEqual(later.items.map((i) => [i.policy_id, i.amount]), [["doc-2027", 90]]);
    assert.deepEqual(later.upcoming, []);
  }
  // A single schedule that starts later (no started version on file) is counted as before: nothing to count in its place.
  assert.deepEqual(run([next], day("17/12/2026")).items.map((i) => i.amount), [90]);
  // Only a version that is surely the same policy holds it back: a different number is a different policy, both counted.
  const other = { ...next, policyNumber: "HP-88" };
  assert.deepEqual(run([now, other], day("17/12/2026")).items.map((i) => i.amount).sort(), [85, 90]);
});

test("a page's one first-year premium is counted once, however many plans on it carry a premium (3 Nov: S$376.68 counted twice)", () => {
  // A made-up schedule (RM, other insurer): a basic plan and a rider each print their own premium, and the page prints one
  // first-year premium for the policy. The reading gives that line to every plan with a premium.
  const text = "Jadual Polisi / Policy Schedule\nPolicy Effective Date\t: 01/06/2026\nLife Assured\t: Siti Aminah\nFirst Year Premium : 300.00\nCurrency\t: Ringgit Malaysia\n"
    + "Payment Frequency\t: Monthly\nBenefit\tSum Assured\tPremium\nKestrel Critical Care\t200,000.00\t250.00\nHospital Booster Rider\t50,000.00\t125.00";
  const read = checkReading({ id: "d9", name: "s.pdf", readable: true, people: ["Siti Aminah"], pages: [{ page: 2, text }] },
    { document: { kind: "personal_proof", product: "Kestrel Critical Care", namedPeople: ["Siti Aminah"] }, covers: [
      { page: 2, person: "Siti Aminah", product: "Kestrel Critical Care", cover: "Critical Illness", plan: null, quote: "Kestrel Critical Care\t200,000.00\t250.00", sumInsured: 200000, premium: 250, premiumFrequency: "Monthly" },
      { page: 2, person: "Siti Aminah", product: "Kestrel Critical Care", cover: "Hospital Booster Rider", plan: null, quote: "Hospital Booster Rider\t50,000.00\t125.00", sumInsured: 50000, premium: 125, premiumFrequency: "Monthly" },
    ], benefits: [] } as never).covers;
  assert.deepEqual(read.map((c) => [c.premium, c.firstYearPremium]), [[250, 300], [125, 300]], "the shape the reading stores");
  const plans = read.map((c) => cover({ product: c.product, cover: c.cover, premium: c.premium, firstYearPremium: c.firstYearPremium, premiumNote: c.premiumNote ?? null,
    firstYearFrom: c.firstYearFrom ?? null, currency: "MYR", premiumCurrency: "MYR", documentPeriodFrom: "01/06/2026", premiumSource: { ...src("doc-a"), page: 2 } as never }));
  const inFirstYear = run(plans, day("03/11/2026")).items;
  assert.deepEqual(inFirstYear.map((i) => [i.amount, i.currency, i.annual]), [[300, "MYR", 3600]], "one first-year premium, not one per plan");
  assert.equal(inFirstYear[0].detail, "first policy year; MYR 375.00 monthly from 1 June 2027", "the later premium is both plans'");
  const after = run(plans, day("03/11/2027")).items;
  assert.deepEqual(after.map((i) => i.amount), [250, 125], "after the first year each plan's own premium counts");
  // Two documents each printing a first-year premium are two policies, and both count.
  const other = plans.map((c) => ({ ...c, product: "Thames Life", source: src("doc-b") as never, premiumSource: { ...src("doc-b"), page: 2 } as never }));
  assert.equal(run([plans[0], other[0]], day("03/11/2026")).items.length, 2);
  // Different first-year figures on one document are not merged.
  assert.equal(run([plans[0], { ...plans[1], firstYearPremium: 90 }], day("03/11/2026")).items.length, 2);
  // Plans paid at different frequencies: how often the one first-year figure is paid is not stated, so it is left out and
  // named, never counted once per plan (Critic R299 H1, TE pr299 F1: £35 counted monthly and yearly).
  const gbp = (product: string, premium: number, premiumFrequency: string) => cover({ product, premium, premiumFrequency, firstYearPremium: 35, firstYearFrom: "01/06/2026",
    currency: "GBP", premiumCurrency: "GBP", premiumNote: "the page prints a different premium for the first policy year", premiumSource: { ...src("doc-a"), page: 2 } as never });
  const mixed = run([gbp("Thames Protect", 40, "Monthly"), gbp("Thames Income Rider", 300, "Yearly")], day("03/11/2026"));
  assert.deepEqual(mixed.items, []);
  assert.deepEqual(mixed.leftOut, [{ name: "Thames Protect", why: "unclear" }, { name: "Thames Income Rider", why: "unclear" }]);
  // Each prints a frequency ("Monthly", "Yearly"): "does not say how often" would be untrue, so the wider wording stays (TE, #719).
  assert.equal(mixed.unsaid.size, 0);
  assert.equal(tableLeftOutNote(mixed.leftOut, mixed.unsaid, false), "The total leaves out Thames Protect and Thames Income Rider: their documents do not say plainly how often, or in what currency, the premiums are paid.");
  assert.deepEqual(run([gbp("Thames Protect", 40, "Monthly"), gbp("Thames Income Rider", 300, "Yearly")], day("03/11/2027")).items.map((i) => i.annual), [480, 300],
    "after the first year each plan's own premium counts");
  // Two policy numbers on one page carrying one first-year line: whose it is is not known (Critic R299 M2).
  const two = run([{ ...plans[0], product: "Kestrel Term", policyNumber: "P-111" }, { ...plans[1], product: "Kestrel Saver", policyNumber: "P-222" }], day("03/11/2026"));
  assert.deepEqual([two.items.length, two.leftOut.map((x) => x.name)], [0, ["Kestrel Term", "Kestrel Saver"]]);
  // One number printed on both rows, or on one row only, is one policy.
  assert.equal(run([{ ...plans[0], policyNumber: "P-111" }, { ...plans[1], policyNumber: "P111" }], day("03/11/2026")).items.length, 1);
  assert.equal(run([{ ...plans[0], policyNumber: "P-111" }, plans[1]], day("03/11/2026")).items.length, 1);
});

test("after the first policy year, a plan row with no start of its own counts its own later premium with its sibling's (27 Nov trace)", () => {
  const note = "the page prints a different premium for the first policy year";
  const plan = cover({ product: "Example Total CI Plan", cover: "Critical Illness Benefit", policyNumber: "EX-1001", premium: 269.05, firstYearPremium: 376.68, premiumNote: note, startDate: "19/10/2026", premiumCurrency: undefined });
  const rider = cover({ product: "Example Total CI Plan", cover: "Health Extra", policyNumber: "EX-1001", premium: 201.8, firstYearPremium: 376.68, premiumNote: note, startDate: null, documentPeriodFrom: null, premiumCurrency: undefined });
  const total = (covers: TablePremiumCover[], today: number) => Math.round(run(covers, today).items.reduce((s, i) => s + i.monthly, 0) * 100) / 100;
  assert.equal(total([plan, rider], day("28/10/2026")), 376.68, "first year: the page's one first-year premium, once");
  assert.equal(total([plan, rider], day("19/10/2027")), 470.85, "on the anniversary: plan + rider, nothing dropped");
  assert.equal(total([plan, rider], day("20/10/2028")), 470.85);
  assert.deepEqual(run([plan, rider], day("20/10/2027")).leftOut, [], "nothing named as left out");
  // Not known to be the same policy or paid the same way: still left out and named, never added.
  const after = day("20/10/2027");
  assert.deepEqual(run([plan, cover({ ...rider, policyNumber: "EX-2002" })], after).leftOut, [{ name: "Example Total CI Plan", why: "not_current" }]);
  assert.equal(run([plan, cover({ ...rider, policyNumber: "EX-2002" })], after).items.length, 1);
  assert.deepEqual(run([plan, cover({ ...rider, premiumFrequency: "Annual" })], after).leftOut, [{ name: "Example Total CI Plan", why: "not_current" }]);
  assert.deepEqual(run([plan, cover({ ...rider, firstYearPremium: 90 })], after).leftOut, [{ name: "Example Total CI Plan", why: "not_current" }]);
  assert.deepEqual(run([rider], after).items, [], "a rider alone is still not counted");
});

test("the currency-not-stated note names each policy once and counts those beyond the fourth (TE pr721 MED)", async () => {
  const { unstatedCurrencyNote } = await import("@/lib/policies/counted-premiums");
  assert.equal(unstatedCurrencyNote([], false), null);
  assert.equal(unstatedCurrencyNote(["A"], false), "The total leaves out A: its record does not say which currency the premium is in.");
  // The same policy twice is one policy: "its record", named once.
  assert.equal(unstatedCurrencyNote(["A", "A"], true), "The total also leaves out A: its record does not say which currency the premium is in.");
  assert.equal(unstatedCurrencyNote(["A", "B", "C", "D"], false), "The total leaves out A, B, C and D: their records do not say which currency the premium is in.");
  assert.equal(unstatedCurrencyNote(["A", "B", "C", "D", "E"], false), "The total leaves out A, B, C, D and 1 more: their records do not say which currency the premium is in.");
  assert.equal(unstatedCurrencyNote(["A", "B", "C", "D", "E", "F", "A", "G"], false), "The total leaves out A, B, C, D and 3 more: their records do not say which currency the premium is in.");
});

test("a person whose only premiums the employer pays is told so in one line (TE2 round 40 #5)", () => {
  assert.equal(employerPaidLine(["Group policy no. KG-4410"]), "The employer pays the premium for Group policy no. KG-4410, as its document prints.");
  assert.equal(employerPaidLine(["A", "B", "A"]), "The employer pays the premiums for A and B, as their documents print.");
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.ok(page.includes(':p.employerPaidLine?p.employerPaidLine:applicationOnly?applicationPremiumLine(person.display_name,person.applications!):person.read&&asksToUpload(p)&&!p.reading?noPremiumInDocumentsLine(person.display_name,person.read):"No premium found yet."'), "the line stands in for 'no total yet'");
  assert.ok(page.includes("&&!p.oneOff.length&&!p.employerPaidLine;"), "and it is never dropped as a left-out-only line");
  assert.ok(page.includes("const noteShown=!!note&&!(p.employerPaidLine&&!p.totals.length);") && page.includes("{noteShown&&<LeftOutNote note={note} total={p.totals.length>0} elsewhere={p.elsewhereNote}/>}"), "and the folded note does not say it again");
});

test("a person whose premium is counted under someone else is told where once, not again in the folded note (TE2 round 50 #3)", () => {
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.ok(page.includes('const sharedHeadline=!p.totals.length&&!p.items.length&&!!p.countedElsewhere?.length&&(!p.missing.length||(!p.oneOff.length&&!p.employerPaidLine));'), "the headline case, also beside an own policy with no premium printed (TE2 round 51 #1)");
  assert.ok(page.includes('sharedHeadline?sharedElsewhereHeadline(person.display_name,p.countedElsewhere!,p.missing.length>0||p.oneOff.length>0):'), "the headline drops 'No separate premium' when an own premium is missing, or one of their own is paid once (TE2 round 53 #3)");
  assert.ok(page.includes('const note=sharedHeadline&&p.elsewhereNote&&p.note?p.note.replace(p.elsewhereNote,"").trim()||null:p.note;'), "its sentence is taken out of the note");
  // A record linked to no one person names the people its document covers, never a made-up "Shared family payment" (TE2 round 63 #4).
  assert.ok(page.includes('[r.family_member_name??r.covered_names,r.policy_number].filter(Boolean).join(" · ")'), "a record linked to no one person names the people its document covers");
  assert.ok(!page.includes("Shared family payment") && !page.includes("Not linked to a person"));
  const summary = readFileSync("lib/policies/premium-summary.ts", "utf8");
  assert.ok(summary.includes("...(elsewhereNote ? { elsewhereNote } : {})"), "the summary sends that sentence");
  assert.ok(summary.includes('const note = [missingNote, shortNote, unclearNote, readingNote, tableNote, upcomingNote, elsewhereNote].filter(Boolean).join(" ") || null;'), "and it is the note's own sentence, word for word");
});

test("a premium paid once is explained once for the page, not under each person (TE2 round 53 #4)", () => {
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.equal(page.split("is listed but not counted in the monthly or yearly cost").length - 1, 1);
  // Only beside counted premiums: a person whose only premiums are paid once is told in their own line (TE2 round 86 #4).
  assert.ok(page.includes('{!allEmpty&&people?.some(person=>person.premiums.oneOff.length>0&&(person.premiums.totals.length>0||person.premiums.items.length>0||!!person.premiums.countedElsewhere?.length))&&<p className="note" data-testid="premiums-once-note">'));
  const personSection = page.slice(page.indexOf("function PersonPremiums"), page.indexOf("export default"));
  assert.doesNotMatch(personSection, /premiums-once-note|is listed but not counted/);
});

test("the label form, right after the word premium, is the same plain statement (TE2 round 50 #2)", () => {
  for (const yes of ["Premium: paid in full by the employer.", "Premiums: fully borne by your employer", "Premium \u2013 paid by the employer."])
    assert.equal(employerPaysPremium("Group Term Life\nInsured: Mia Sato (employee)\n" + yes), true, yes);
  for (const no of ["Premium: paid by the employee.", "Premium: not paid by the employer.", "Premium for dependants: paid by the employer.",
    "Premium: paid by the employer if eligible.", "Dependant premium: paid by the employer.", "Dependants' Premium: paid by the employer", "Additional premium: paid by the employer.",
    "Rider premium: paid by the employer.", "Optional Premium: paid by the employer", "Dependant premium is paid by the employer.", "Premium: S$40 a month, paid by the employer.", "Premium: paid by the employer.\nDependant premium: deducted from salary."])
    assert.equal(employerPaysPremium("Group Term Life\n" + no), false, no);
});

test("a certificate that plainly prints the employer pays the premium: said so, no upload asked (TE2 round 36 #2)", () => {
  for (const yes of ["Premium is paid by the employer.", "Premiums are fully borne by your employer.", "Note: premiums are funded by the employer"])
    assert.equal(employerPaysPremium("Group Hospital and Surgical\n" + yes), true, yes);
  for (const no of ["Premium is not paid by the employer.", "If the premium is paid by the employer, no receipt is issued.", "Part of the premium is paid by the employer.",
    "Premium is paid by the employer and the employee contribution is S$20.", "The employer may pay the premium.", "Premium is paid by the employee.", "Paid by employer",
    // TE2 #956: the employer pays for some people only; a dependant must never be told the employer pays.
    "Premium for the employee is paid by the employer; premium for dependants is paid by the employee.",
    "Employee premium is paid by the company. Dependant premiums are deducted from your salary.",
    "Premium is paid by the employer. Spouse and children cover is optional at your own cost.",
    "Premium is paid by the employer for the first year only.", "Premium is paid by the employer for staff in Grade A and above.",
    "Premium is paid by the employer.\nPremiums for dependants are payable by the insured person.",
    // A premium amount elsewhere, even split across table lines or with no paid-by words (TE2 #956 round 2).
    "Premium is paid by the employer.\nPremium for dependants:\nS$420 a year, payable by the insured person.",
    "Premium is paid by the employer.\nDependant cover: S$35 per month.", "Premium is paid by the employer.\nTop-up plan premium S$200 a year is deducted via GIRO.",
    "Premium is paid by the employer.\nMonthly premium\nS$12.50",
    // Any other payer, named in any words (Critic #956), and "the Company", which a wording uses for the insurer.
    "Premium is paid by the employer. Additional premium for riders is payable by the member.", "Premium is paid by the employer\nPremium for additional cover is borne by Mr Tan.",
    "Basic premium is paid by the employer and the extra premium is deducted from your salary.", "Premium is paid by the Company.",
    "Premium is paid by the employer for employees only; dependants pay their own.",
    "Premium is paid by the employer. Additional cover is payable by the insured.",
    "Premium is paid by the employer. Dependant cover can be added by the member at a rate shown in the brochure.",
    // TE2 #956 round 4: any other word on premiums or buying cover keeps the upload ask.
    "Premium is paid by the employer. Premiums for your spouse are charged to you.", "Premium is paid by the employer.\nSpouse premium: billed to employee.",
    "Premium is paid by the employer. You may buy extra cover for your family.", "Premium is paid by the employer.\nOptional dependant cover available.",
    "Premium is paid by the employer. Dependant cover at member's expense.", "Premium is paid by the employer. The member settles their share."])
    assert.equal(employerPaysPremium(no), false, no);
  // Sums insured and daily benefits printed with no premium word or period keep the employer-paid reason.
  assert.equal(employerPaysPremium("Group Term Life\nSum insured S$200,000\nRoom and board S$100 per day\nPremium is paid by the employer."), true);
  assert.equal(employerPaysPremium("Group Hospital and Surgical\nSurgical expenses: as charged\nDeductible: S$3,000 per policy year\nInsured: Maya Tan (dependant)\nPremium is paid by the employer."), true);
  // TE2 #1006: yearly benefit limits are not premiums; a recurring figure with a cost, payer or plan word still vetoes.
  // Whose limit it is never counts as a payer (TE2 #1006 round 2).
  assert.equal(employerPaysPremium("Group Hospital and Surgical\nHospital: up to S$20,000 a year for Ana Reed (employee).\nHospital: up to S$20,000 a year for Ben Reed (spouse).\nHospital: up to S$20,000 a year for Cal Reed (child).\nOutpatient: limit S$500 a year for each insured member.\nDental: maximum S$300 per year per family member.\nThe premium is paid by the employer."), true);
  // A line with no limit word may be a price (Critic #1006): it keeps the upload ask.
  for (const line of ["Group hospital plan: up to S$80,000 each year", "Hospital and surgical plan: limit S$20,000 a year", "Group dental plan: up to £500 per year"]) assert.equal(employerPaysPremium(`Group term life: S$150,000\n${line}\nPremium: paid by your employer`), true, line);
  for (const line of ["Hospital top-up plan: up to S$80,000 each year", "Hospital plan B: up to S$80,000 each year", "Group hospital plan: S$20 a month", "Dental plan: up to S$500 a year at S$8 a month"]) assert.equal(employerPaysPremium(`Group term life: S$150,000\n${line}\nPremium: paid by your employer`), false, line);
  for (const no of ["Premium is paid by the employer.\nHospital: up to S$20,000 a year\nPremium: S$45 a month deducted from salary",
    "Premium is paid by the employer.\nHospital: up to S$20,000 a year\nSpouse cover: S$20 a month", "Premium is paid by the employer.\nBenefit plan B: S$30 per month",
    "Premium is paid by the employer.\nS$30 a month", "Premium is paid by the employer.\nOutpatient: S$500 per year",
    "Group hospital cover: S$38.50 monthly", "Dental: S$12 a month", "Outpatient S$15 per month", "Hospital and surgical S$480 a year",
    "Surgical cover charged S$9 monthly", "Clinic visits: S$12 a month", "Surgical S$22.40 monthly",
    "Hospital: up to S$20,000 a year, charged S$9 monthly", "Top-up plan: up to S$50,000 a year",
    "Up to S$20,000 a year for Cal Reed (child) at S$8 a month.", "Maximum S$480 a year, Spouse S$20 a month"].map((l) => l.startsWith("Premium is") ? l : `Group Hospital and Surgical\n${l}\nPremium is paid by the employer.`))
    assert.equal(employerPaysPremium(no), false, no);
  // The insurer paying benefits is not another premium payer.
  assert.equal(employerPaysPremium("Premium is paid by the employer.\nBenefits are payable by the Company to the insured member."), true);
  const none = { premium: null, premiumFrequency: null, premiumCurrency: null };
  const docs = new Map<string, TablePremiumDocument>([["grp", { insurer: "Meridian General", lapsedOrEnded: false, employerPaid: true }], ["own", { insurer: "Coral", lapsedOrEnded: false }]]);
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, doc: "grp", product: "Group Hospital and Surgical" })], [], docs, new Set(), TODAY), [{ name: "Group Hospital and Surgical", why: "employer_paid" }]);
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, doc: "own", product: "Coral Shield" })], [], docs, new Set(), TODAY), [{ name: "Coral Shield", why: "unread" }]);
  assert.equal(tableLeftOutNote([{ name: "Group Hospital and Surgical", why: "employer_paid" }], new Map(), false),
    "The total leaves out Group Hospital and Surgical: its document prints that the employer pays the premium.");
});

test("an employer-paid or lapsed cover left out does not make the total \"so far\" (TE2 #984 LOW)", () => {
  assert.equal(leftOutKeepsTotal("employer_paid"), true);
  assert.equal(leftOutKeepsTotal("lapsed"), true);
  for (const why of ["unread", "unread_old", "maybe_counted", "not_current"] as const) assert.equal(leftOutKeepsTotal(why), false, why);
  assert.ok(readFileSync("lib/policies/premium-summary.ts", "utf8").includes("tableLeftOut.every((x) => leftOutKeepsTotal(x.why))"), "complete uses it");
});

test("a premium a school, sponsor or union pays is named with that payer, never as no premium printed (TE2 round 66 #1)", () => {
  for (const [text, payer] of [
    ["School Personal Accident\nInsured: Isla Morgan (pupil)\nPremium: paid by the school.", "school"],
    ["Group Life\nPremiums are paid by the scheme sponsor.", "scheme sponsor"],
    ["Member Accident Cover\nThe premium is fully funded by your union.", "union"],
    ["Student Health Plan\nPremium: paid in full by the University.", "university"],
    ["Group Term Life\nPremium is paid by the employer.", "employer"],
  ] as const) assert.equal(premiumPayer(text), payer, text);
  // Controls: the household, a hedge, an amount in any currency, or two different payers keep the usual line.
  for (const no of [
    "School Personal Accident\nPremium: paid by the parent.",
    "School Personal Accident\nPremium: paid by the school.\nOptional sibling cover: £35 per month.",
    "School Personal Accident\nPremium: paid by the school.\nDependant cover: €12 a month.",
    "School Personal Accident\nPremium: paid by the school.\nSibling cover: CHF 12 a month.",
    "School Personal Accident\nPremium is paid by the school unless the pupil leaves.",
    "Group Life\nPremium: paid by the school.\nRider premium is paid by the union.",
    "School Personal Accident\nPremium is not paid by the school.",
    // The payer must close its clause, and a cost passed back through fees or dues is the household's (Critic #1131).
    "School Personal Accident\nPremium: paid by the school on behalf of parents.",
    "School Personal Accident\nPremium is paid by the school and included in your fees.",
    "School Personal Accident\nPremium: paid by the school. Parents reimburse the school each term.",
    "Club Accident Cover\nPremium: paid by the association members through their dues.",
    // A comma does not close the payer; the cost passed on to parents or members is the household's (second Critic #1131).
    "School Accident\nPremium is paid by the school, and charged to parents in the term bill.",
    "School Accident\nPremium is paid by the school, which recovers it from parents.",
    "School Accident\nPremium: paid by the school, then billed to parents.",
    "Club Accident\nPremium: paid by the club, recouped through membership subscriptions.",
    "Member Accident\nPremium is paid by the union, out of members' subscriptions.",
    "School Accident\nPremium: paid by the school\nThe cost is passed on to parents.",
    "School Accident\nPremium: paid by the school, college or university.",
    "School Accident\nPremium: paid by the school.\nThe school bills each family for this cover.",
    "School Accident\nPremium: paid by the school.\nThis cover is included in the annual school charges.",
    "School Accident\nPremium: paid by the school.\nThe school charges each family for this cover.",
    "School Accident\nPremium: paid by the school.\nThis cover is part of the term fees.",
    "School Accident\nPremium: paid by the school.\nThe cover's cost is in the term fees.",
    "School Accident\nPremium: paid by the school.\nThe school charges each family for this cover, which covers sports injuries.",
    "School Accident\nPremium: paid by the school.\nThis cover, which pays for injuries at school, is part of the term fees.",
    "School Accident\nPremium: paid by the school.\nThis cover covers sports injuries and is included in the term fees.",
    "School Accident\nPremium: paid by the school.\nThis cover is paid for by parents.",
    "Group Life\nPremium: paid by the employer.\nDependant cover is paid for by the employee.",
  ]) assert.equal(premiumPayer(no), null, no);
  // Fees elsewhere in the document, not about the premium, do not veto.
  assert.equal(premiumPayer("Group Hospital\nSurgical fees up to S$5,000\nPremium: paid by the employer."), "employer");
  // TE2 round 84 #1: a table-style certificate prints the payer line with no full stop and more lines after it.
  for (const [text, payer] of [
    ["Lakeview Secondary School (fictitious)\nStudent Personal Accident - Certificate\nInsured student: Koh Jia Hui\nPremium: paid by the school\nClaims: within 30 days", "school"],
    ["Student Personal Accident\nInsured student: Koh Jia Hui\nPremium: paid by the school\nPeriod: 1 Jan 2026 to 31 Dec 2026", "school"],
    ["Group Term Life\nInsured member: Koh Wei Ming\nPremium: paid by the employer\nClaims: within 30 days", "employer"],
  ] as const) assert.equal(premiumPayer(text), payer, text);
  // Still never when the payer runs on into more words, or when the line passes the premium on.
  for (const no of ["Student PA\nInsured student: Koh Jia Hui\nPremium: paid by the school on behalf of parents\nClaims: within 30 days",
    "Student PA\nInsured student: Koh Jia Hui\nPremium: included in school fees and paid by the school\nClaims: within 30 days",
    "Group Term Life\nInsured member: Koh Wei Ming\nPremium: paid by the employer\nDependant premium: paid by the member"]) assert.equal(premiumPayer(no), null, no);
  assert.equal(premiumPayer("Group Hospital\nPremium: paid by the employer.\nThe cost of hospital fees is covered."), "employer");
  // Benefit lines that print fees or reimbursement leave the payer (Critic + TE2 on 1131's second head).
  for (const benefit of ["Legal fees are not covered.", "Administration fee: nil", "Ambulance fees reimbursed up to cost", "Hospital fees: as charged", "GP consultation: reimbursement of fees up to S$40 per visit", "The policy covers hospital fees in full.", "This policy pays hospital charges up to S$200 a day.", "This policy pays hospital charges in full."])
    assert.equal(premiumPayer("Group Hospital\nPremium is paid by the employer.\n" + benefit), "employer", benefit);
  for (const benefit of ["Medical expenses reimbursed up to £2,000", "Lost school fees: up to £500 per term"])
    assert.equal(premiumPayer("School Accident\nPremium: paid by the school.\n" + benefit), "school", benefit);
  // A payer outside the closed list is never guessed at.
  assert.equal(premiumPayer("Premium: paid by Riverside Academy Trust."), null);
  // TE2 round 161 #3: the same statement the other way round, a whole sentence or none.
  for (const [line, payer] of [["The school pays the premium.", "school"], ["Your employer pays the full premium", "employer"], ["The employer pays all premiums in full.", "employer"], ["The Trade Union has paid the premium.", "union"], ["The school pays for the premium.", "school"]] as const)
    assert.equal(premiumPayer(`School Accident\nInsured pupil: Isla Moreno\nAccidental death: S$10,000\n${line}\nCall us with any question.`), payer, line);
  for (const line of ["The school pays the premium for the first year.", "The school pays the premium\nfor the first year.", "The school pays half the premium.", "The school pays the premium and recovers it from parents.", "The school pays the premium.\nParents are billed each term.", "If you stay,\nthe school pays the premium.", "The school does not pay the premium.",
    "The employer pays the premium. Dependants' premiums are paid by the member.", "The school pays the premium.\nThe employer pays the premium.", "Riverside Academy pays the premium.", "The school pays the premium.\nPremium for siblings: S$12 a month"])
    assert.equal(premiumPayer(`School Accident\n${line}`), null, line);
  const none = { premium: null, premiumFrequency: null, premiumCurrency: null };
  const docs = new Map<string, TablePremiumDocument>([["sch", { insurer: "Harbour Mutual", lapsedOrEnded: false, employerPaid: true, payer: "school" }], ["grp", { insurer: "Meridian", lapsedOrEnded: false, employerPaid: true }]]);
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, doc: "sch", product: "School Personal Accident" })], [], docs, new Set(), TODAY), [{ name: "School Personal Accident", why: "employer_paid", payer: "school" }]);
  // Each document's cover keeps its own payer.
  assert.deepEqual(unreadPremiumCovers([cover({ ...none, doc: "sch", product: "School Accident" }), cover({ ...none, doc: "grp", product: "Group Life" })], [], docs, new Set(), TODAY).map((x) => x.payer ?? "employer"), ["school", "employer"]);
  assert.equal(tableLeftOutNote([{ name: "School Personal Accident", why: "employer_paid", payer: "school" }, { name: "Group Life", why: "employer_paid" }], new Map(), false),
    "The total leaves out School Personal Accident: its document prints that the school pays the premium. It also leaves out Group Life: its document prints that the employer pays the premium.");
  assert.equal(paidByOthersLine([{ name: "School Personal Accident", why: "employer_paid", payer: "school" }]), "The school pays the premium for School Personal Accident, as its document prints.");
  assert.equal(paidByOthersLine([{ name: "A", why: "employer_paid" }, { name: "B", why: "employer_paid", payer: "union" }]), "The employer pays the premium for A, as its document prints. The union pays the premium for B, as its document prints.");
});
