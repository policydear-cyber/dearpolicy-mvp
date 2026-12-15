/** A premium answer to "how much a year / in total" gets each person's yearly total as the Payments page counts it, from
 * the same computation, never added by the model (live 15 Dec: eleven premium cards and "not added into a yearly total"
 * while Payments showed a yearly figure per person). Pure: the Payments count is a stand-in; no model, network or database.
 *   npm run simple:premium-total-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AnswerStatement } from "@/components/answer-cards";
import type { CountedPremiums } from "@/lib/policies/counted-premiums";
import type { ClaimPerson } from "@/lib/claims/person";
import { ASKS_YEARLY, YEARLY_TOTAL_ID, yearlyPremiumStatements } from "@/lib/simple-chat/premium-total";

let passed = 0;
const failed: string[] = [];
async function check(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log("ok - " + name); }
  catch (e) { failed.push(name); console.log("not ok - " + name + "\n  " + (e instanceof Error ? e.message.split("\n")[0] : String(e))); }
}

const ANN: ClaimPerson = { id: "m1", display_name: "Ann Lee", preferred_name: null, relationship: "self" };
const BEN: ClaimPerson = { id: "m2", display_name: "Ben Lee", preferred_name: null, relationship: "spouse" };
const card = (person: string | null, amount: string, charged = true): AnswerStatement => ({ id: `c-${person}-${amount}`, kind: "benefit_terms", text: "Premium (Plan).", fullText: "Premium (Plan).",
  personName: person, amount: { text: amount, currencyResolved: true, illustration: false }, conditions: [], ...(charged ? { charged: true } : {}) });
const counted = (annual: number | null, currency: string | null = "SGD", extra: Partial<CountedPremiums> = {}): CountedPremiums => ({ monthly: annual == null ? null : annual / 12, annual, currency,
  totals: [], items: [], oneOff: [], cashAnnual: null, medisaveAnnual: null, missing: [], countedElsewhere: [], complete: true, note: null, uploadCanHelp: false, ...extra });
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const run = (statements: AnswerStatement[], message: string, by: Record<string, CountedPremiums | null | Error>) => yearlyPremiumStatements(statements, message, [ANN, BEN], same,
  async (m) => { const v = by[m.id]; if (v instanceof Error) throw v; return v ?? null; });

async function main() {
  await check("each person with premium cards gets their yearly total, in the order the cards come, as Payments counts it", async () => {
    const out = await run([card("Ben Lee", "S$376.68"), card("Ann Lee", "S$200"), card("Ben Lee", "S$73.17")], "How much do we pay in premiums each year?", { m1: counted(7190.88), m2: counted(4520.16) });
    assert.deepEqual(out.map((s) => [s.personName, s.amount?.text, s.kind, s.id]), [["Ben Lee", "S$4,520.16", "calculation", `${YEARLY_TOTAL_ID}-1`], ["Ann Lee", "S$7,190.88", "calculation", `${YEARLY_TOTAL_ID}-2`]]);
    assert.ok(out.every((s) => (s as { charged?: true }).charged), "a premium, never 'depends on your case'");
    assert.equal(out[0].text, "Total premiums a year, as counted on the Payments page.");
    assert.doesNotMatch(out[0].text, /\d/, "the figure is on the card, not in the words");
  });
  await check("what the total leaves out is said under it, in Payments' own words; one-off premiums are named as left out", async () => {
    const note = "The total leaves out Kestrel Life: its record does not say which currency the premium is in.";
    const [s] = await run([card("Ann Lee", "S$200")], "What are our annual premiums?", { m1: counted(2400, "SGD", { note, complete: false, oneOff: [{ product_name: "Business Single Trip" } as never] }) });
    assert.equal(s.basis, `${note} One-off premiums (Business Single Trip) are not in it.`);
  });
  await check("no total: not a yearly question, no premium card, no person, no Payments figure, two currencies, nothing counted, or the count fails", async () => {
    const cards = [card("Ann Lee", "S$200")];
    assert.deepEqual(await run(cards, "Which premiums are monthly?", { m1: counted(2400) }), [], "not asked");
    assert.deepEqual(await run([card("Ann Lee", "S$200", false)], "What do we pay each year?", { m1: counted(2400) }), [], "a benefit card");
    assert.deepEqual(await run([card(null, "S$200")], "What do we pay each year?", { m1: counted(2400) }), [], "no person");
    assert.deepEqual(await run([card("Cy Lee", "S$200")], "What do we pay each year?", { m1: counted(2400) }), [], "not in the family");
    for (const v of [counted(null, null), counted(2400, null), counted(0), null, new Error("db down")])
      assert.deepEqual(await run(cards, "What do we pay each year?", { m1: v }), [], String(v && (v as CountedPremiums).annual));
  });
  await check("the yearly wording: 'each year', 'per year', 'a year', 'annual', 'yearly', 'p.a.', 'in total', 'altogether', 'add them up'; not 'this year' or 'monthly'", () => {
    for (const q of ["each year", "per year", "a year", "every year", "annual premium", "annually", "yearly", "S$ p.a.", "in total", "the total", "altogether", "in all", "add them up", "added up"])
      assert.ok(ASKS_YEARLY.test(`How much do we pay ${q}?`), q);
    for (const q of ["Which premiums are monthly?", "When is the premium due this year?", "Is the premium paid in advance?"]) assert.equal(ASKS_YEARLY.test(q), false, q);
    // "Total" in a benefit's name matches the words, but such an answer has no premium card, so no total (above).
  });
  await check("wired in the chat turn after the answer's checks, with the household's own Payments count", () => {
    const hook = readFileSync("lib/simple-chat/hook.ts", "utf8");
    assert.match(hook, /yearlyPremiumStatements\(answer\.statements, message, context\.family, samePerson,\s*\(m\) => countedPremiums\(request\.accountId,/);
  });

  console.log(`\n${passed} passed, ${failed.length} failed`);
  if (failed.length) process.exit(1);
}
main();
