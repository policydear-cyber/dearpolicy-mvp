/**
 * TE2 round 78 #2: a Turkish policy prints its amounts as "18.450,00 TL", "₺1.240,50" or "TRY 18,450.00", and its premium
 * as "Yıllık prim". None was read as money, and "prim" was no premium word, so every cover amount and all three premiums
 * would be dropped once the document kept its kind. The lira's marks are money now, and so are the Polish złoty and the
 * Russian ruble codes. Each language's premium word counts. "TL" alone vouches only for a money-shaped figure ("TL 5" is a
 * level or a team).
 */
import assert from "node:assert/strict";
import { factCheckExtraction, moneyPrinted } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

const money: [string, number, boolean][] = [
  ["Yıllık prim: 18.450,00 TL", 18450, true],
  ["Yıllık prim: 18.450,00 TL", 18.45, false],
  ["Prim: ₺1.240,50", 1240.5, true],
  ["₺1,240.50", 1240.5, true],
  ["Teminat: 1.250.000 TL", 1250000, true],
  ["Premium: TRY 18,450.00", 18450, true],
  ["18.450,00 TRY", 18450, true],
  ["Składka roczna: 2 340,00 PLN", 2340, true],
  ["Premium PLN 2,340.00", 2340, true],
  ["Страховая премия: 15 000 RUB", 15000, true],
  ["Składka: 450,00 zł", 450, true],
  ["Страховая премия: 15 000 ₽", 15000, true],
  ["Премия 1.500.000 руб.", 1500000, true],
  ["1.500.000 RUB", 1500000, true],
  ["Страховая премия: 15 000 руб.", 15000, true],
  ["Suma ubezpieczenia: 1 500 000 zł", 1500000, true],
  ["5 руб.", 5, false],
  ["PRESS TRY 5", 5, false],
  ["5 TRY", 5, false],
  ["Level TL 5", 5, false],
  ["5 TL", 5, false],
];
for (const [text, value, printed] of money) assert.equal(moneyPrinted(text, value), printed, `${text} → ${value}`);

const PERSON = "Ayşe Yılmaz";
const extraction = (amount: number, currency: string) => PolicyExtractionSchema.parse({
  documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Anadolu Örnek Sigorta (fictitious)", productName: "Sağlık Plus", productsMentioned: ["Sağlık Plus"],
  policyNumber: "TSS-2026-88412", groupPolicyNumber: null, policyType: "Health", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [{ name: PERSON, relationshipHint: "self", coverages: [] }],
  referenceCoverages: [], premium: { amount, currency, frequency: "yearly" }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const kept = (text: string, amount: number, currency = "TRY") => factCheckExtraction(extraction(amount, currency), [{ pageNumber: 1, text }]).extraction.premium.amount;
const page = (line: string) => `Poliçe No: TSS-2026-88412\nSigortalı: ${PERSON}\n${line}`;
assert.equal(kept(page("Yıllık prim: 18.450,00 TL"), 18450), 18450);
assert.equal(kept(page("Toplam Primi: ₺18.450,00"), 18450), 18450);
assert.equal(kept(page("Składka roczna: 2 340,00 PLN"), 2340, "PLN"), 2340);
assert.equal(kept(page("Prim tutarı: 18.450,00 TL"), 18450), 18450);
// A premium refund, waiver or discount is not a premium paid (TE2 on #1192).
assert.equal(kept(page("Yıllık prim iadesi: 1.200,00 TL"), 1200), null);
assert.equal(kept(page("Yıllık prim indirimi: 1.200,00 TL"), 1200), null);
// Turkish "prim" counts only as a label: Italian "primi" (first) and an English "prim" are never a premium line (Critic on #1192).
assert.equal(kept(page("Massimale € 50.000 nei primi 12 mesi"), 50000, "EUR"), null);
assert.equal(kept(page("Primi 3 anni: € 900,00"), 900, "EUR"), null);
assert.equal(kept(page("Prim Street office fee 300.00 EUR"), 300, "EUR"), null);
// A lira amount that is cover, not a premium, is not kept as the premium.
assert.equal(kept(page("Teminat limiti: 18.450,00 TL"), 18450), null);
console.log(`turkish-lira-test: ${money.length + 10} passed`);
