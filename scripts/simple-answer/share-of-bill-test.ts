/** Scripted tests: a figure on a row that is the household's own share of a bill (a deductible, excess, co-payment or
 * out-of-pocket maximum: the rule Coverage uses, lib/coverage/benefit-sum-line.ts shareOfBill) is never shown in chat as what
 * the plan pays (TE2 round 63 #2; probe 22 Dec: "Out-of-pocket maximum US$6,000" became "Up to US$6,000 — the plan pays up to
 * this for hospital bills"). The card keeps its figure as printed, with no "Up to", and words that do not say it is the
 * household's share give way to the row's own label. A cover whose name ends in "excess" (car rental excess cover) and every
 * other benefit are unchanged. Made-up household (Blue Ridge PPO, Ciaran Byrne). No model, database or network.
 *   npm run -s simple:share-of-bill-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
type Doc = Household["documents"][number];
const PAGE = ["BLUE RIDGE HEALTH - PPO SCHEDULE OF BENEFITS", "Member: Ciaran Byrne", "In-network deductible US$1,500", "Out-of-pocket maximum US$6,000",
  "Excess S$100 each and every claim", "Car rental excess cover up to US$500", "Hospital room and board US$900 a day",
  "Emergency room US$250 copay; plan then pays in full", "Specialist visit US$60 per visit copay", "Ambulance up to US$2,000 after the deductible",
  "Rental vehicle US$700 excess waiver", "Day surgery US$1,200 a day, deductible applies",
  "Annual limit US$500,000 deductible US$1,500", "Lifetime maximum US$1,000,000 co-insurance 20% after deductible", "Hospital room and board US$900 a day deductible applies",
  "Maternity benefit US$8,000 co-insurance 10%", "Accidental death US$100,000 excess of loss applies"].join("\n");
const doc = { policyId: "u", name: "u.pdf", insurer: "Blue Ridge", productName: "PPO", policyNumber: null, documentType: null, documentRole: "personal_schedule",
  effectiveDate: null, expiryDate: null, uploadedAt: "2026-11-01", uploadedFor: "Ciaran Byrne", linkedPeople: ["Ciaran Byrne"], supersededAt: null,
  processingStatus: "ready", pages: [{ page: 1, text: PAGE }] } as unknown as Doc;
const house = { accountId: "51515151-5151-4515-8515-515151515151", currency: "USD", members: [{ name: "Ciaran Byrne", relationship: "self" }], documents: [doc] } as unknown as Household;
type Card = { text: string; amount?: { text: string } | null };
function card(quote: string, text: string, bottomLine = "Here is what it prints.") {
  const amount = quote.match(/(?:US|S)\$[\d,]+/)![0];
  const raw = { bottomLine, nextSteps: [], question: null, statements: [{ kind: "amount", text, person: "Ciaran Byrne", document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, ["How much will my plan pay for a hospital stay?"]);
  const cards = ((answer.statements ?? []) as Card[]).filter((s) => s.amount);
  assert.equal(cards.length, 1, JSON.stringify(answer.statements));
  return { card: cards[0], bottomLine: String(answer.bottomLine ?? "") };
}
const SHARE = /your own share of the bill, not what the plan pays/;

test("S1 an out-of-pocket maximum said to be what the plan pays: its label, the household's share, no \"Up to\"", () => {
  const { card: c } = card("Out-of-pocket maximum US$6,000", "The plan pays up to this for hospital bills.");
  assert.equal(c.amount!.text, "US$6,000");
  assert.match(c.text, /^Out-of-pocket maximum: /);
  assert.match(c.text, SHARE);
  assert.doesNotMatch(c.text, /plan pays up to this/);
});
test("S2 a deductible said to be paid by the plan: relabelled", () => {
  const { card: c } = card("In-network deductible US$1,500", "The plan pays this for a hospital stay.");
  assert.equal(c.amount!.text, "US$1,500");
  assert.equal(c.text, "In-network deductible: your own share of the bill, not what the plan pays.");
});
test("S3 an excess on a claim said to be paid: relabelled", () => {
  const { card: c } = card("Excess S$100 each and every claim", "Claim payout.");
  assert.match(c.text, /^Excess: /);
  assert.match(c.text, SHARE);
});
test("S4 words that already say it is the household's share are kept", () => {
  assert.equal(card("In-network deductible US$1,500", "Deductible.").card.text, "Deductible.");
  assert.equal(card("Out-of-pocket maximum US$6,000", "The most you pay in a year.").card.text, "The most you pay in a year.");
});
test("S4b words that name the share but say the plan pays it give way to the label (Critic on PR 1124)", () => {
  for (const said of ["The plan pays this deductible for you.", "You pay nothing; the plan pays this.", "The deductible is covered by the policy.", "Out-of-pocket costs you can claim back."]) {
    const { card: c } = card("In-network deductible US$1,500", said);
    assert.equal(c.text, "In-network deductible: your own share of the bill, not what the plan pays.", said);
  }
});
test("S5 the rebuilt bottom line calls a share a figure, never a benefit", () => {
  const { bottomLine } = card("Out-of-pocket maximum US$6,000", "The plan pays up to this.", "The plan pays up to US$6,000.");
  assert.doesNotMatch(bottomLine, /benefit/);
  assert.match(bottomLine, /this figure/);
});
test("S6 a share named right after the figure (TE2 on PR 1124): the row's label with that word", () => {
  const { card: c } = card("Emergency room US$250 copay; plan then pays in full", "Emergency room is paid by the plan.");
  assert.equal(c.amount!.text, "US$250");
  assert.equal(c.text, "Emergency room copay: your own share of the bill, not what the plan pays.");
  assert.match(card("Specialist visit US$60 per visit copay", "Specialist visits are covered.").card.text, /^Specialist visit copay: your own share/);
  assert.equal(card("Emergency room US$250 copay; plan then pays in full", "The ER copay you pay.").card.text, "The ER copay you pay.");
});
test("C3 control: a figure followed by other words, or a cover named for the share, is unchanged", () => {
  for (const [q, t] of [["Ambulance up to US$2,000 after the deductible", "Ambulance."], ["Rental vehicle US$700 excess waiver", "Pays the rental excess."],
    ["Day surgery US$1,200 a day, deductible applies", "Day surgery."],
    // A share word with its own figure or percent after it, "applies" or "excess of": the figure is the benefit (Critic on PR 1135).
    ["Annual limit US$500,000 deductible US$1,500", "The plan pays this."], ["Lifetime maximum US$1,000,000 co-insurance 20% after deductible", "The plan pays this."],
    ["Hospital room and board US$900 a day deductible applies", "The plan pays this."], ["Maternity benefit US$8,000 co-insurance 10%", "The plan pays this."],
    ["Accidental death US$100,000 excess of loss applies", "The plan pays this."]]) assert.equal(card(q, t).card.text, t, q);
});
test("C1 control: a cover named for an excess keeps its words and its \"Up to\"", () => {
  const { card: c } = card("Car rental excess cover up to US$500", "Pays a rental car's excess.");
  assert.equal(c.amount!.text, "Up to US$500");
  assert.equal(c.text, "Pays a rental car's excess.");
});
test("C2 control: a benefit is unchanged, and the rebuilt bottom line still calls it a benefit", () => {
  const { card: c, bottomLine } = card("Hospital room and board US$900 a day", "Room and board.", "The plan pays US$900 a day.");
  assert.equal(c.text, "Room and board.");
  assert.doesNotMatch(c.text, SHARE);
  assert.match(bottomLine, /this benefit/);
});

if (failures.length) { console.error(failures.join("\n")); console.error(`share-of-bill: ${passed} passed, ${failures.length} failed`); process.exit(1); }
console.log(`share-of-bill: ${passed} passed`);
