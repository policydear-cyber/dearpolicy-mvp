/** Fresh-household review, 12 Dec 2026: on a certificate that prints a bare "$" ("$120 per day"), Coverage showed "S$120 a
 * day" with "Currency from your account settings." while the chat card for the same row showed "$120 - Currency not
 * stated". The chat reads its amounts from the same table rows, so a row the table shows in the household's set currency
 * (household-currency.ts, fromSettings) is shown the same way in the chat, with the same note. Controls: no currency set,
 * a document that prints another currency, another person's figure, and a figure the table did not fill.
 * Made-up households; no model, database or network.
 *   npm run -s benefit-table:chat-set-currency-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { amountsFromRows, chatRows, copiedName, keepLabelledAmounts, saysHowOften } from "@/lib/benefit-table/chat";
import { readFileSync } from "node:fs";
import { pageCurrenciesOf } from "@/lib/benefit-table/service";
import { withHouseholdCurrency } from "@/lib/benefit-table/household-currency";
import { settingFiguresFromRows } from "@/lib/simple-chat/set-currency";
import { HOUSEHOLD_CURRENCY_NOTE } from "@/lib/documents/household-currency";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const ACC = "44444444-4444-4444-4444-444444444466";
const ID = "eeeeeeee-0000-4000-8000-0000000000d1";
const PERSON = "Anita Fernando";
const PRODUCT = "Silver Hospital Cash";

/** A one-page certificate whose amounts print `sign` ("$", "", "US$"). `household`: the set currency, or null. */
function build(sign: string, household: string | null, o: { fill?: boolean; extra?: string; step?: boolean; cover?: { premiumSign: string } } = {}) {
  const lines: [string, string, string, number][] = [["Daily hospital cash", `${sign}120 per day, up to 90 days per stay`, "per_day", 120], ["Get-well benefit", `${sign}300 per stay`, "amount", 300],
    ["Accidental death", `${sign}20,000`, "amount", 20000]];
  const page = [`${PRODUCT.toUpperCase()} - CERTIFICATE`, "Certificate number: SHC-40771", `Insured person: ${PERSON}`, "Benefit\tAmount", ...lines.map(([n, w]) => `${n}\t${w}`),
    ...(o.cover ? [`Sum insured: ${sign}50,000`, `Annual premium: ${o.cover.premiumSign}228.00`] : []), o.extra ?? ""].join("\n");
  const doc: Household["documents"][number] = { policyId: ID, name: "Silver Hospital Cash.pdf", insurer: "Juniper Mutual", productName: PRODUCT, policyNumber: "SHC-40771",
    documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-10-01", uploadedFor: null, linkedPeople: [PERSON], supersededAt: null,
    processingStatus: "ready", pages: [{ page: 1, text: page }] };
  const house: Household = { accountId: ACC, members: [{ name: PERSON, relationship: "parent" }], documents: [doc], currency: household };
  const src: SourceDoc = { id: ID, name: doc.name, readable: true, pages: doc.pages };
  const covers = [{ person: PERSON, product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null, policyNumber: "SHC-40771", premium: o.cover ? 228 : null, premiumFrequency: o.cover ? "annual" : null, asOf: null, startDate: null, endDate: null,
    page: 1, sumInsured: o.cover ? 50000 : null, quote: o.cover ? `Sum insured: ${sign}50,000` : `Insured person: ${PERSON}` }];
  const benefits = lines.map(([n, w, pays, value]) => ({ section: null, column: null, benefit: n, pays, value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null,
    cap: null, capQuote: null, fromDay: null, maxDays: pays === "per_day" ? 90 : null, conditions: [], page: 1, quote: `${n}\t${w}` }));
  const reading = checkReading(src, { document: { kind: "personal_proof", product: PRODUCT, insurer: "Juniper Mutual", namedPeople: [PERSON], plan: null, periodFrom: null, periodTo: null }, covers, benefits });
  assert.equal(reading.benefits.length, 3, "every row checks against its page");
  const shown = o.fill === false ? [reading] : withHouseholdCurrency([{ ...reading, pageCurrencies: pageCurrenciesOf(src) }], household);
  const family: FamilyMember[] = [{ id: "m0", display_name: PERSON }];
  const table = assembleTable(shown, family, [{ section: sectionKeyOf(ID, reading.benefits[0]), cover: coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null }), why: "the plan's benefits" }]);
  const rows = chatRows(table, house);
  if (o.step !== false) settingFiguresFromRows(house, rows);
  return { house, rows };
}
function ask(h: ReturnType<typeof build>, benefit: RegExp, person = PERSON) {
  const row = h.rows.find((r) => benefit.test(r.benefit) && r.figure.kind !== "none");
  assert.ok(row, `the table has a row with a figure for ${benefit}`);
  const raw = { bottomLine: "The amounts are below.", nextSteps: [], question: null, statements: [{ kind: "amount", text: row!.benefit, person, document: null, quote: null, amount: null, percentOf: null,
    conditions: [], alternativeGroup: null, perDay: null, ofBill: null, row: row!.id, rowBenefit: row!.benefit, eventFit: "any_event", waiting: null, period: { from: "", to: "", eventOn: "" } }] };
  const q = "She was in hospital. What can she get?";
  const fromRows = amountsFromRows(raw, h.rows, h.house, new Date("2026-12-12T04:00:00Z"), q, []);
  const { answer } = verifyAnswer(h.house, readModelAnswer(fromRows.json)!, [q], new Set(fromRows.report.labels), fromRows.report.figures ?? []);
  const { kept } = keepLabelledAmounts(answer.statements ?? [], fromRows.report);
  return kept.filter((s) => s.amount).map((s) => [(s.amount as unknown as { text: string }).text, (s.amount as unknown as { currencyResolved: boolean }).currencyResolved, s.basis ?? null]);
}

test("bare '$' with S$ set: the chat card shows S$ with the settings note, as Coverage does", () => {
  const h = build("$", "SGD");
  assert.deepEqual(ask(h, /^Daily hospital cash/), [["S$120", true, HOUSEHOLD_CURRENCY_NOTE]]);
  assert.deepEqual(ask(h, /^Get-well/), [["S$300", true, HOUSEHOLD_CURRENCY_NOTE]]);
  assert.deepEqual(ask(h, /^Accidental death/), [["S$20,000", true, HOUSEHOLD_CURRENCY_NOTE]]);
});
test("the step is what does it: without the table's figures the card is as before ('$120', currency not stated)", () => {
  assert.deepEqual(ask(build("$", "SGD", { step: false }), /^Daily hospital cash/), [["$120", false, null]]);
});
test("another set currency (RM household): the same, in that currency", () => {
  const [[text, resolved, basis]] = ask(build("$", "MYR"), /^Get-well/);
  assert.ok(/^RM\s?300$/.test(String(text)) && resolved === true && basis === HOUSEHOLD_CURRENCY_NOTE, String(text));
});
test("no currency set: nothing is filled", () => {
  assert.deepEqual(ask(build("$", null), /^Daily hospital cash/), [["$120", false, null]]);
});
test("a row the table did not fill adds nothing", () => {
  const h = build("$", "SGD", { fill: false });
  assert.equal(h.house.documents[0].settingCurrencyFigures, undefined);
  assert.deepEqual(ask(h, /^Get-well/), [["$300", false, null]]);
});
test("a document that prints its own currency keeps it, with no settings note", () => {
  assert.deepEqual(ask(build("US$", "SGD"), /^Get-well/), [["US$300", true, null]]);
  assert.deepEqual(ask(build("S$", "SGD"), /^Get-well/), [["S$300", true, null]]);
});
test("a document that names another currency in words is held by the table, and the chat does not fill it either", () => {
  const h = build("$", "SGD", { extra: "All amounts are in US dollars." });
  assert.ok(!(h.house.documents[0].settingCurrencyFigures ?? []).length);
  assert.ok(!ask(h, /^Get-well/).some(([text]) => /^S\$/.test(String(text))));
});
test("only the very figure, page and person the table filled: another person's or another amount's entry fills nothing", () => {
  const h = build("$", "SGD", { step: false });
  h.house.documents[0].settingCurrencyFigures = [{ page: 1, amount: 300, person: "Someone Else" }, { page: 1, amount: 301, person: PERSON }, { page: 2, amount: 300, person: PERSON }];
  assert.deepEqual(ask(h, /^Get-well/), [["$300", false, null]]);
});
test("a cover's own sum insured and premium follow the cover: the set currency with its note, as Coverage and Payments show them (fresh review, 12 Dec)", () => {
  const h = build("$", "SGD", { cover: { premiumSign: "$" } });
  assert.deepEqual(ask(h, /^Sum insured/), [["S$50,000", true, HOUSEHOLD_CURRENCY_NOTE]]);
  assert.deepEqual(ask(h, /premium/i), [["S$228", true, HOUSEHOLD_CURRENCY_NOTE]]);
  // Controls: no currency set; a table that filled nothing; a document that prints its own currency.
  assert.deepEqual(ask(build("$", null, { cover: { premiumSign: "$" } }), /premium/i), [["$228", false, null]]);
  assert.deepEqual(ask(build("$", "SGD", { cover: { premiumSign: "$" }, fill: false }), /premium/i), [["$228", false, null]]);
  assert.deepEqual(ask(build("US$", "SGD", { cover: { premiumSign: "US$" } }), /premium/i), [["US$228", true, null]]);
  assert.deepEqual(ask(build("US$", "SGD", { cover: { premiumSign: "US$" } }), /^Sum insured/), [["US$50,000", true, null]]);
});
test("a premium row is named once for how often it is paid, and its card is marked as charged, never 'depends on your case' (fresh review, 12 Dec)", () => {
  const h = build("$", "SGD", { cover: { premiumSign: "$" } });
  assert.deepEqual(h.rows.filter((r) => /premium/i.test(r.benefit)).map((r) => r.benefit), ["Annual premium"], "not 'Annual premium, annual'");
  for (const [label, frequency, want] of [["Annual premium", "annual", true], ["Yearly premium", "annually", true], ["Premium per annum", "Yearly", true], ["Monthly instalment", "per month", true],
    ["Premium", "annual", false], ["Instalment Premium", "monthly", false], ["Annual premium", "monthly", false], ["Half-yearly premium", "annual", false], ["Half-yearly premium", "semi-annual", true],
    ["Quarterly premium", "quarterly", true], ["Premium", "", false], ["Modal premium", "modal", true], ["Premium", "single", false]] as [string, string, boolean][])
    assert.equal(saysHowOften(label, frequency), want, `${label} / ${frequency}`);
  // A copy of the row's name: the old name (", annual" added) is still this row; another frequency never is (Critic on #706).
  const premiumRow = h.rows.find((r) => r.benefit === "Annual premium")!;
  for (const [copy, want] of [["Annual premium", true], ["Annual premium, annual", true], ["Annual premium, Annually", true], ["Annual premium, yearly", true], ["Annual premium, monthly", false],
    ["Annual premium, quarterly", false], ["Annual premium, half-yearly", false], ["Annual premium, single", false]] as [string, boolean][])
    assert.equal(copiedName(copy, premiumRow, h.rows), want, copy);
  // A row that carries its own differing frequency is never matched by the label's word.
  const monthly = { ...premiumRow, id: "x", benefit: "Annual premium, monthly" };
  assert.equal(copiedName("Annual premium, annual", monthly, [monthly]), false);
  assert.equal(copiedName("Annual premium, monthly", monthly, [monthly]), true);
  const hook = readFileSync("lib/simple-chat/hook.ts", "utf8"), card = readFileSync("components/answer-cards.tsx", "utf8");
  assert.match(hook, /if \(s\.amount && chargedLabels\.has\(s\.text\)\) \(s as \{ charged\?: true \}\)\.charged = true;/, "only a card the server ties to a premium row");
  // No card carries "Depends on your case" any more (DC, 16 Dec), premium or benefit; only an unstated currency is labelled.
  assert.doesNotMatch(card, /TERMS_LABEL/);
  assert.match(card, /markPrinted && printed && !s\.charged \? "As printed" : null/, "a premium is never labelled as printed terms");
});
test("settingFiguresFromRows adds each filled row once, to its own document only", () => {
  const h = build("$", "SGD");
  settingFiguresFromRows(h.house, h.rows);
  assert.deepEqual(h.house.documents[0].settingCurrencyFigures, [{ page: 1, amount: 120, person: PERSON }, { page: 1, amount: 300, person: PERSON }, { page: 1, amount: 20000, person: PERSON }]);
});
console.log(`benefit-table chat set currency: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
