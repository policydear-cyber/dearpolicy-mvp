/** Offline test of the chat's tone and style guide and the general clean-ups that go with it: the guide file is loaded
 * into the simple chat's instructions without displacing the accuracy rules, it is traced into every server route,
 * a table's row letters are not part of a benefit's name, and "not a total" is said once.
 *   npm run simple:style-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerStyle } from "@/lib/chat/answer-style";
import { SIMPLE_SYSTEM_PROMPT } from "@/lib/simple-chat/prompt";
import { benefitName, benefitNames } from "@/lib/benefit-table/headline";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnswerCards, SETTINGS_CURRENCY_NOTE, SETTINGS_CURRENCY_ONCE, mayStateAmount, onePersonLine, settingsCurrencyFor, type StructuredAnswer } from "@/components/answer-cards";
import { HOUSEHOLD_CURRENCY_NOTE } from "@/lib/documents/household-currency";
import { documentCurrency, personalFileName, verifyAnswer } from "@/lib/simple-chat/verify";
import { RULE_PAGE } from "@/lib/benefit-table/chat";
import type { Household, HouseholdDocument } from "@/lib/simple-chat/library";
import type { ModelStatement } from "@/lib/simple-chat/prompt";

let passed = 0;
const t = (name: string, run: () => void) => { run(); passed++; console.log("ok - " + name); };

t("the style guide is read from its file, without the note for people editing it", () => {
  const style = answerStyle();
  assert.match(style, /^## Voice/);
  assert.doesNotMatch(style, /This file sets the tone/);
  for (const h of ["Answer first", "Only what was asked", "Say each thing once", "Follow-ups and corrections", "Plain labels"]) assert.match(style, new RegExp(`## ${h}`));
});
t("the prompt carries the guide after the accuracy rules, which still win", () => {
  const at = SIMPLE_SYSTEM_PROMPT.indexOf("<style>");
  assert.ok(at > 0 && SIMPLE_SYSTEM_PROMPT.includes(answerStyle()));
  assert.ok(SIMPLE_SYSTEM_PROMPT.indexOf("Never add amounts together") < at, "accuracy rules come first");
  assert.match(SIMPLE_SYSTEM_PROMPT, /The rules above always win over it/);
});
t("every server route carries the guide file", () => {
  assert.match(readFileSync("next.config.ts", "utf8"), /"\/\*\*": \["lib\/chat\/answer-style\.md"\]/);
});
t("a table's row letter or number is not part of a benefit's name", () => {
  const cases: [string, string][] = [["J, Accidental Hospital Recuperation Benefit", "Accidental Hospital Recuperation Benefit"], ["D. Daily Hospital Cash Benefit", "Daily Hospital Cash Benefit"],
    ["(a) Death", "Death"], ["12. Hip", "Hip"], ["(iv) Loss of limb", "Loss of limb"], ["A Death benefit", "A Death benefit"], ["D, E and F Benefit", "D, E and F Benefit"], ["J, Accidental Hospital Recuperation Benefit", "Accidental Hospital Recuperation Benefit"], ["Arm, Elbow, Wrist or Ribs", "Arm, Elbow, Wrist or Ribs"], ["X-ray", "X-ray"]];
  for (const [raw, name] of cases) assert.equal(benefitName(raw), name, raw);
});

const doc = { insurer: "Testlife", productName: "Test Extras", policyNumber: "T2", documentType: "personal_accident", documentRole: "certificate", effectiveDate: "2026-01-01", expiryDate: null, uploadedAt: "2026-09-01", uploadedFor: "Lim Ah Kow", linkedPeople: ["Lim Ah Kow"], supersededAt: null, processingStatus: "ready" };
const HOUSE = { accountId: "11111111-1111-1111-1111-111111111111", members: [{ name: "Lim Ah Kow", relationship: "self" }],
  documents: [{ ...doc, policyId: "aaaaaaaa-0000-0000-0000-000000000002", name: "Extras.pdf", pages: [{ page: 1, text: "Ambulance Cost\tUp to S$500 per incident\nAccidental Hospital Recuperation Benefit\tS$250\nWritten notice is due within 30 days of the accident." }] }] } as unknown as Household;
const st = (x: Partial<ModelStatement>): ModelStatement => ({ kind: "amount", text: "", person: null, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null, ...x } as ModelStatement);
const two = [st({ text: "Ambulance cost.", person: "Lim Ah Kow", document: "D1", quote: "Ambulance Cost Up to S$500 per incident", amount: "S$500", alternativeGroup: "x" }),
  st({ text: "Recuperation benefit.", person: "Lim Ah Kow", document: "D1", quote: "Accidental Hospital Recuperation Benefit S$250", amount: "S$250", alternativeGroup: "x" })];
t("separate benefits grouped by the model get the server's 'not a total' note once", () => {
  const { answer } = verifyAnswer(HOUSE, { bottomLine: "Two benefits could pay.", nextSteps: [], question: null, statements: two });
  assert.equal(answer.statements!.filter((s) => /not a total/.test(s.text)).length, 1);
});
t("the server's note is kept when the model only says the documents differ (Critic R121-1)", () => {
  const { answer } = verifyAnswer(HOUSE, { bottomLine: "Two benefits could pay.", nextSteps: [], question: null, statements: [...two,
    st({ kind: "uncertainty", text: "The two documents print different figures.", document: "D1" })] });
  assert.equal(answer.statements!.filter((s) => s.id.startsWith("not-total-")).length, 1);
  assert.ok(answer.statements!.some((s) => /different figures/.test(s.text)), "the model's own point stays");
});
t("a point of the model's that only repeats 'not a total' is left out; the server's note with the amounts stays", () => {
  const { answer } = verifyAnswer(HOUSE, { bottomLine: "Two benefits could pay.", nextSteps: [], question: null, statements: [...two,
    st({ kind: "uncertainty", text: "These are different benefits, not a total.", document: "D1" })] });
  const notes = answer.statements!.filter((s) => /not a total/.test(s.text));
  assert.equal(notes.length, 1);
  assert.ok(notes[0].id.startsWith("not-total-") && /S\$500/.test(notes[0].text), "the kept note names the amounts");
  assert.equal(answer.statements!.filter((s) => s.amount).length, 2, "both amounts stay");
});
t("a missing guide file never stops the chat: the guide is empty (Critic R121-2)", () => {
  assert.equal(answerStyle("/nonexistent/answer-style.md"), "");
});
t("the guide names no real household member (Critic R121-4)", () => {
  assert.doesNotMatch(readFileSync("lib/chat/answer-style.md", "utf8"), /Raymond|Josephine/);
});
t("stripping row letters never makes two benefits of one cover read the same (TE #101)", () => {
  const rows = [{ benefit: "A. Death", coverKey: "c1" }, { benefit: "B. Death", coverKey: "c1" }, { benefit: "C. Hip", coverKey: "c1" }, { benefit: "A. Death", coverKey: "c2" }];
  const name = benefitNames(rows);
  assert.deepEqual(rows.map(name), ["A. Death", "B. Death", "Hip", "Death"]);
});
t("a point keeps its other words when only its 'not a total' sentence repeats the server's note (Critic R122-1)", () => {
  const { answer } = verifyAnswer(HOUSE, { bottomLine: "Two benefits could pay.", nextSteps: [], question: null, statements: [...two,
    st({ kind: "uncertainty", text: "These are not a total. Written notice is due within 30 days of the accident.", document: "D1" })] });
  assert.equal(answer.statements!.filter((s) => /not a total/.test(s.text)).length, 1);
  assert.ok(answer.statements!.some((s) => /within 30 days/.test(s.text)), "the deadline stays");
  const mixed = verifyAnswer(HOUSE, { bottomLine: "Two benefits could pay.", nextSteps: [], question: null, statements: [...two,
    st({ kind: "uncertainty", text: "They are not a total and must be claimed within 30 days.", document: "D1" })] }).answer;
  assert.ok(mixed.statements!.some((s) => /must be claimed within 30 days/.test(s.text)), "a sentence with more than 'not a total' stays whole");
});
const card = (currencyResolved: boolean, kind = "fact") => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [],
  statements: [{ id: "s1", kind, personName: "Lim Ah Kow", text: "Recuperation.", fullText: "Recuperation.", conditions: [], amount: { text: "$250", currencyResolved, illustration: false } }] } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
t("a figure whose currency the document does not state says so on its card; others carry no label (TE #101)", () => {
  assert.match(card(false), /Currency not stated/);
  assert.doesNotMatch(card(true), /Currency not stated|illustration|printed amount/);
  // A printed benefit's figure carries no "Depends on your case" either (DC, 16 Dec: only high-value lines are shown).
  assert.doesNotMatch(card(true, "benefit_terms"), /Depends on your case|Currency not stated/);
});
t("what every amount card would repeat is said once for the answer: whose the amounts are, and the settings currency (Live tester, 13 Dec)", () => {
  assert.equal(SETTINGS_CURRENCY_NOTE, HOUSEHOLD_CURRENCY_NOTE, "the card note compared is the note the server writes");
  type C = { person: string; note?: string | null };
  const view = (cards: C[], extra: unknown[] = []) => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [],
    statements: [...cards.map((c, i) => ({ id: "c" + i, kind: "benefit_terms", personName: c.person, text: "Benefit " + i + ".", fullText: "Benefit " + i + ".", conditions: [], charged: true,
      amount: { text: "S$" + (i + 1) + "00", currencyResolved: true, illustration: false }, source: { policyName: "Harbour Plan", page: 1, note: c.note ?? null } })), ...extra] } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
  // Counted in the answer itself: the collapsed "Where this comes from" keeps each source's own note beside its source.
  const count = (html: string, re: RegExp) => (html.split('class="answer-more"')[0].match(re) ?? []).length;
  const A = "Lim Ah Kow", B = "Tan Mei Ling", N = HOUSEHOLD_CURRENCY_NOTE;
  // Ten cards, one person, every figure in the settings currency: each line once, every card and figure kept.
  const ten = view(Array.from({ length: 10 }, () => ({ person: A, note: N })));
  assert.equal(count(ten, /data-testid="answer-card"/g), 10);
  assert.equal(count(ten, /<strong>S\$\d+00<\/strong>/g), 10, "every figure stays");
  assert.equal(count(ten, /Lim Ah Kow/g), 1); assert.ok(ten.includes(onePersonLine(A)));
  assert.equal(count(ten, /data-testid="answer-card-person"/g), 0);
  assert.equal(count(ten, /account settings/g), 1); assert.ok(ten.includes(SETTINGS_CURRENCY_ONCE));
  assert.equal(count(ten, /data-testid="answer-card-note"/g), 0);
  assert.equal((ten.split('class="answer-more"')[1].match(/account settings/g) ?? []).length, 10, "each source keeps its note in the detail");
  // The line about whose they are comes before the first card; the currency line after the last.
  assert.ok(ten.indexOf(onePersonLine(A)) < ten.indexOf('data-testid="answer-card"') && ten.lastIndexOf('data-testid="answer-card"') < ten.indexOf(SETTINGS_CURRENCY_ONCE));
  // One card keeps its own lines.
  const lone = view([{ person: A, note: N }]);
  assert.equal(count(lone, /data-testid="answer-card-person"/g), 1); assert.equal(count(lone, /data-testid="answer-card-note"/g), 1);
  assert.ok(!lone.includes(onePersonLine(A)) && !lone.includes(SETTINGS_CURRENCY_ONCE));
  // Two people: every card says whose it is; no line for the whole answer.
  const two = view([{ person: A, note: N }, { person: B, note: N }, { person: A, note: N }]);
  assert.equal(count(two, /data-testid="answer-card-person"/g), 3); assert.equal(count(two, /data-testid="answer-cards-person"/g), 0);
  assert.equal(count(two, /account settings/g), 1, "the currency is still said once");
  // Runs of one person's cards, with two people (DC 15 Dec: cluttered; live premium answer said "For <name>" on seven cards
  // in a row): each run says whose once, above its first card, and every card sits under a heading or keeps its own line.
  const runs = view([{ person: A, note: N }, { person: A, note: N }, { person: A, note: N }, { person: B, note: N }, { person: B, note: N }]);
  assert.equal(count(runs, /data-testid="answer-card"/g), 5); assert.equal(count(runs, /<strong>S\$\d+00<\/strong>/g), 5, "every figure stays");
  assert.equal(count(runs, /data-testid="answer-person-run"/g), 2); assert.equal(count(runs, /data-testid="answer-card-person"/g), 0);
  assert.ok(runs.indexOf("For " + A) < runs.indexOf('data-testid="answer-card"') && runs.indexOf("For " + B) > runs.indexOf("S$300") && runs.indexOf("For " + B) < runs.indexOf("S$400"), "each heading sits right above its run");
  // A point between two cards of one person ends the run: no heading ever stands over a line that is not a card.
  const broken = view([{ person: A, note: N }, { person: B, note: N }], [{ id: "p", kind: "fact", text: "The plan is in force.", fullText: "The plan is in force.", conditions: [] }]);
  assert.equal(count(broken, /data-testid="answer-person-run"/g), 0);
  const split = renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [], statements: [
    ...["a1", "pt", "a2", "b1"].map((id) => id === "pt" ? { id, kind: "fact", text: "Claims need a form.", fullText: "Claims need a form.", conditions: [] }
      : { id, kind: "benefit_terms", personName: id[0] === "a" ? A : B, text: "Benefit " + id + ".", fullText: "Benefit " + id + ".", conditions: [], charged: true, amount: { text: "S$100", currencyResolved: true, illustration: false }, source: { policyName: "Harbour Plan", page: 1, note: null } })] } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
  assert.equal(count(split, /data-testid="answer-person-run"/g), 0); assert.equal(count(split, /data-testid="answer-card-person"/g), 3);
  // An amount outside a card: the answer-wide once-lines are not said (TE pr731 F1), but a run's heading still is. It sits
  // right above its cards and the run ends at the loose sentence, so it never stands over that amount (DC, 16 Dec: live,
  // "For <name>" on four cards in a row because one sentence held a percentage).
  const looseRun = view([{ person: A, note: N }, { person: A, note: N }, { person: B, note: N }], [{ id: "x", kind: "fact", text: "Another plan pays S$50.", fullText: "Another plan pays S$50.", conditions: [] }]);
  assert.equal(count(looseRun, /data-testid="answer-person-run"/g), 1); assert.equal(count(looseRun, /data-testid="answer-card-person"/g), 1);
  assert.ok(!looseRun.includes(onePersonLine(A)) && looseRun.indexOf("For " + A) < looseRun.indexOf("S$100") && looseRun.indexOf("Another plan pays S$50") > looseRun.indexOf("S$300"), "the heading is above A's cards; the loose amount comes after every card");
  // A point that names the same person, or an either/or member, between one person's cards also ends the run (TE #882 L1).
  const mk = (id: string, person: string, extra: Record<string, unknown> = {}) => ({ id, kind: "benefit_terms", personName: person, text: "Benefit " + id + ".", fullText: "Benefit " + id + ".", conditions: [], charged: true,
    amount: { text: "S$100", currencyResolved: true, illustration: false }, source: { policyName: "Harbour Plan", page: 1, note: null }, ...extra });
  const cardsOf = (list: unknown[]) => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [], statements: list } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
  const personPoint = cardsOf([mk("a1", A), { id: "pp", kind: "fact", personName: A, text: "Claims need a form.", fullText: "Claims need a form.", conditions: [] }, mk("a2", A), mk("b1", B)]);
  assert.equal(count(personPoint, /data-testid="answer-person-run"/g), 0); assert.equal(count(personPoint, /data-testid="answer-card-person"/g), 3);
  const eitherBetween = cardsOf([mk("a1", A), mk("e1", A, { group: { kind: "either_or", id: "g", note: "One or the other." } }), mk("e2", A, { group: { kind: "either_or", id: "g", note: "One or the other." } }), mk("a2", A), mk("b1", B)]);
  assert.equal(count(eitherBetween, /data-testid="answer-person-run"/g), 0);
  // Only some cards use the settings currency, all of their documents' cards do: said once, naming those documents, and
  // no card repeats it (DC 15 Dec: cluttered; live, five of eleven premium cards said it).
  const doc = (id: string, person: string, policyName: string, basis: string | null) => mk(id, person, { basis, source: { policyName, page: 1, note: null } });
  const someDocs = cardsOf([doc("d1", A, "Harbour Plan", null), doc("d2", B, "Pier Plan", N), doc("d3", B, "Pier Plan", N), doc("d4", B, "Quay Plan", N)]);
  assert.equal(count(someDocs, /Currency from your account settings/g), 0, "no card repeats it");
  assert.ok(someDocs.includes(settingsCurrencyFor(["Pier Plan", "Quay Plan"])));
  assert.equal(settingsCurrencyFor(["Pier Plan", "Quay Plan"]), "Amounts from Pier Plan and Quay Plan use the currency from your account settings, where the documents print none.");
  // A document with one card in a stated currency: its cards keep their own note, and it is not named in the line.
  const mixedDoc = cardsOf([doc("d1", A, "Harbour Plan", null), doc("d2", B, "Pier Plan", N), doc("d3", B, "Pier Plan", null), doc("d4", B, "Quay Plan", N), doc("d5", B, "Quay Plan", N)]);
  assert.equal(count(mixedDoc, /Currency from your account settings/g), 1); assert.ok(mixedDoc.includes(settingsCurrencyFor(["Quay Plan"])));
  // Only one card carries it: it keeps its own note, no line.
  const oneDoc = cardsOf([doc("d1", A, "Harbour Plan", null), doc("d2", B, "Pier Plan", N)]);
  assert.equal(count(oneDoc, /Currency from your account settings/g), 1); assert.equal(count(oneDoc, /data-testid="answer-cards-currency-some"/g), 0);
  // An amount outside a card: every card keeps its own note (the #731 guard).
  const looseDocs = cardsOf([doc("d1", A, "Harbour Plan", null), doc("d2", B, "Pier Plan", N), doc("d3", B, "Pier Plan", N), { id: "x", kind: "fact", text: "Another plan pays S$50.", fullText: "Another plan pays S$50.", conditions: [] }]);
  assert.equal(count(looseDocs, /Currency from your account settings/g), 2); assert.equal(count(looseDocs, /data-testid="answer-cards-currency-some"/g), 0);
  // Only some figures use the settings currency: each of those keeps the note on its own figure; nothing is said for all.
  const some = view([{ person: A, note: N }, { person: A }, { person: A, note: N }]);
  assert.equal(count(some, /data-testid="answer-card-note"/g), 2); assert.ok(!some.includes(SETTINGS_CURRENCY_ONCE));
  // The note carried as each card's basis, as the chat's own check stores it, is the same note (live check of #731: four
  // premium cards each kept it and nothing was said once). A basis that says anything else stays on its card.
  const asBasis = (list: { basis: string | null }[]) => view([], list.map((c, i) => ({ id: "b" + i, kind: "benefit_terms", personName: A, text: "Premium " + i + ".", fullText: "Premium " + i + ".", conditions: [], charged: true,
    basis: c.basis, amount: { text: "S$" + (i + 1) + "50", currencyResolved: true, illustration: false }, source: { policyName: "Harbour Plan", page: 3, note: null } })));
  const based = asBasis([{ basis: N }, { basis: N }, { basis: N }, { basis: N }]);
  assert.equal(count(based, /data-testid="answer-card"/g), 4); assert.equal(count(based, /<strong>S\$\d50<\/strong>/g), 4, "every figure stays");
  assert.equal(count(based, /account settings/g), 1, "said once, not on each card"); assert.ok(based.includes(SETTINGS_CURRENCY_ONCE));
  const basedSome = asBasis([{ basis: N }, { basis: null }, { basis: N }]);
  assert.equal(count(basedSome, /Currency from your account settings/g), 2, "only some: each keeps its own"); assert.ok(!basedSome.includes(SETTINGS_CURRENCY_ONCE));
  const basedOther = asBasis([{ basis: N }, { basis: "20% of the sum assured of S$100,000." }]);
  assert.ok(basedOther.includes("20% of the sum assured") && !basedOther.includes(SETTINGS_CURRENCY_ONCE));
  assert.equal(count(asBasis([{ basis: N }]), /Currency from your account settings/g), 1, "a lone card keeps it");
  // A card with the settings basis and another note of its own: nothing is said once, and its own note stays on it (Critic on #734).
  const mixed = view([], [0, 1].map((i) => ({ id: "m" + i, kind: "benefit_terms", personName: A, text: "Premium " + i + ".", fullText: "Premium " + i + ".", conditions: [], charged: true,
    basis: N, amount: { text: "S$" + (i + 1) + "50", currencyResolved: true, illustration: false }, source: { policyName: "Harbour Plan", page: 3, note: i ? null : "Amount is per year only." } })));
  assert.equal(count(mixed, /Amount is per year only/g), 1); assert.ok(!mixed.includes(SETTINGS_CURRENCY_ONCE));
  assert.equal(count(mixed, /Currency from your account settings/g), 2);
  // Another note on a card is that card's own and stays on it.
  const other = view([{ person: A, note: N }, { person: A, note: "See footnote 2." }]);
  assert.equal(count(other, /data-testid="answer-card-note"/g), 2); assert.ok(other.includes("See footnote 2."));
  // An amount with no person is never a card, so it does not count towards "every amount".
  const nameless = view([{ person: A, note: N }, { person: A, note: N }], [{ id: "x", kind: "fact", text: "The plan also pays S$50.", fullText: "The plan also pays S$50.", conditions: [], amount: { text: "S$50", currencyResolved: true, illustration: false } }]);
  assert.ok(nameless.includes("The plan also pays S$50."));
  // A figure written in the prose, a sentence point or a next step is an amount under the line too (TE pr731 F1).
  const withText = (o: { prose?: string[]; steps?: string[]; point?: string }) => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: o.steps ?? [], questions: [], citations: [],
    statements: [...[0, 1].map((i) => ({ id: "w" + i, kind: "benefit_terms", personName: A, text: "Benefit " + i + ".", fullText: "Benefit " + i + ".", conditions: [], charged: true,
      amount: { text: "S$" + (i + 1) + "00", currencyResolved: true, illustration: false }, source: { policyName: "Harbour Plan", page: 1, note: N } })), ...(o.point ? [{ id: "pt", kind: "fact", text: o.point, fullText: o.point, conditions: [] }] : [])] } as unknown as StructuredAnswer,
    render: (x: string) => x, prose: o.prose ?? [] }));
  for (const o of [{ prose: ["Tan Mei Ling\u2019s other plan pays S$900 for the same event."] }, { prose: ["Another plan pays 12,000 for the same event."] }, { steps: ["Ask Tan Mei Ling to claim S$500 from her plan."] }, { point: "Her plan pays USD 900 instead." }, { point: "Her plan pays RM900 instead." }]) {
    const html = withText(o);
    assert.ok(!html.includes(onePersonLine(A)) && !html.includes(SETTINGS_CURRENCY_ONCE), JSON.stringify(o));
    // The cards' own run heading still says whose they are, once, right above them (DC, 16 Dec); the loose figure is not in the run.
    assert.equal(count(html, /data-testid="answer-card-person"/g), 0, JSON.stringify(o)); assert.equal(count(html, /data-testid="answer-person-run"/g), 1, JSON.stringify(o));
    assert.equal(count(html, /data-testid="answer-card-note"/g), 2, JSON.stringify(o));
  }
  // Any way a sentence may state an amount counts (TE pr731 retest); an identifier or a plain sentence does not.
  for (const t of ["pays 900 dollars", "nine hundred dollars", "900 SGD", "2,5k", "1.2 million", "10 000", "900/month", "900 a month", "\u4e5d\u767e\u5143", "S$\uff19\uff10\uff10", "pays 900", "sgd 900", "S$900", "within 30 days", "policy 123456", "Sam\u2019s other plan pays S$1000000.", "cover of $2000000", "SGD 12345678"])
    assert.equal(mayStateAmount(t), true, t);
  for (const t of ["Call the insurer.", "Quote policy number 54079519.", "Call 18005550100 to claim.", "The plan is in force."]) assert.equal(mayStateAmount(t), false, t);
  assert.ok(!withText({ steps: ["Ask Tan Mei Ling to claim nine hundred dollars from her plan."] }).includes(onePersonLine(A)));
  assert.ok(withText({ steps: ["Ask the insurer to confirm, quoting policy number 54079519."] }).includes(onePersonLine(A)), "an identifier is not an amount");
  // Text with no figure changes nothing: the lines are said once.
  const plain = withText({ prose: ["The claim must be made promptly."], steps: ["Call the insurer."], point: "The plan is in force." });
  assert.ok(plain.includes(onePersonLine(A)) && plain.includes(SETTINGS_CURRENCY_ONCE));
  // Every card is compared, not only the first two; and a name that differs by a mark is another person (TE F2, F4).
  // (Two A cards in a row then one B: the A cards are grouped under one "For A", and B keeps its own line; never the
  // one-person line.)
  const aab = view([{ person: A, note: N }, { person: A, note: N }, { person: B, note: N }]);
  assert.ok(!aab.includes(onePersonLine(A)));
  assert.equal(count(aab, /data-testid="answer-person-run"/g), 1); assert.equal(count(aab, /data-testid="answer-card-person"/g), 1);
  assert.equal(count(aab, /Lim Ah Kow/g), 1); assert.equal(count(aab, /Tan Mei Ling/g), 1);
  assert.equal(count(view([{ person: "Ana O\u2019Brien", note: N }, { person: "Ana OBrien", note: N }]), /data-testid="answer-card-person"/g), 2);
  // An amount with no person whose sentence writes no figure still counts: its figure is drawn from the statement.
  const silent = view([{ person: A, note: N }, { person: A, note: N }], [{ id: "y", kind: "fact", text: "The plan also pays a lump sum.", fullText: "The plan also pays a lump sum.", conditions: [], amount: { text: "S$50", currencyResolved: true, illustration: false } }]);
  assert.ok(!silent.includes(onePersonLine(A)) && !silent.includes(SETTINGS_CURRENCY_ONCE));
  // With it in the answer nothing is said for "every amount": each card keeps its own note, and the cards' name is said
  // once by their run's heading, which ends before the nameless amount (DC, 16 Dec).
  assert.equal(count(nameless, /data-testid="answer-card-person"/g), 0); assert.equal(count(nameless, /data-testid="answer-person-run"/g), 1);
  assert.ok(nameless.indexOf("answer-person-run") < nameless.indexOf("The plan also pays S$50."));
  assert.equal(count(nameless, /data-testid="answer-card-note"/g), 2);
  assert.ok(!nameless.includes(onePersonLine(A)) && !nameless.includes(SETTINGS_CURRENCY_ONCE));
});
const printedCards = (n: number) => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [],
  statements: Array.from({ length: n }, (_, i) => ({ id: "p" + i, kind: "benefit_terms", personName: "Lim Ah Kow", text: "Benefit " + i + ".", fullText: "Benefit " + i + ".", conditions: [], amount: { text: "S$" + (i + 1) + ",000", currencyResolved: true, illustration: false } })) } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
t("printed amounts carry no 'Depends on your case', on a card or once above them; every amount stays (DC, 16 Dec)", () => {
  for (const n of [1, 2, 3, 5]) {
    const out = printedCards(n);
    assert.doesNotMatch(out, /Depends on your case|answer-printed-note/, `${n} cards`);
    assert.equal((out.match(/data-testid="answer-card"/g) ?? []).length, n, "every amount stays");
  }
  // Premiums, and a premium whose currency is not stated: that currency label is the only one left, and it stays (TE, #716).
  const st = (i: number, charged: boolean) => ({ id: (charged ? "c" : "b") + i, kind: "benefit_terms", personName: "Lim Ah Kow", text: (charged ? "Premium " : "Benefit ") + i + ".", fullText: "x", conditions: [], charged,
    amount: { text: "S$" + (i + 1) + "0", currencyResolved: true, illustration: false } });
  const view = (statements: unknown[]) => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [], statements } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
  const bare = view([{ ...st(0, true), amount: { text: "$150", currencyResolved: false, illustration: false } }]);
  assert.match(bare, /Currency not stated/);
  assert.doesNotMatch(view([...Array.from({ length: 4 }, (_, i) => st(i, true)), st(7, false), st(8, false), st(9, false)]), /Depends on your case|answer-printed-note/);
});
t("printed policy figures, premiums and conditional estimates carry distinct labels", () => {
  const pc = (i: number) => ({ id: "m" + i, kind: "benefit_terms", personName: "Lim Ah Kow", text: "Benefit " + i + ".", fullText: "Benefit " + i + ".", conditions: [], amount: { text: "S$" + (i + 1) + ",000", currencyResolved: true, illustration: false } });
  const worked = { id: "w", kind: "calculation", personName: "Lim Ah Kow", text: "For a 4-day stay.", fullText: "For a 4-day stay.", conditions: [], amount: { text: "S$400", currencyResolved: true, illustration: true } };
  const view = (statements: unknown[]) => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [], statements } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
  const mixed = view([pc(0), pc(1), worked]);
  assert.equal((mixed.match(/As printed</g) ?? []).length, 2, "each printed card, not the worked one");
  assert.equal((view([pc(0), pc(1)]).match(/As printed</g) ?? []).length, 2);
  assert.match(mixed, /Conditional estimate/);
  assert.match(mixed, /Benefit 0\.<\/p>[\s\S]*?<strong>S\$1,000<\/strong>/, "benefit description appears before the amount");
  // A premium beside a worked figure is charged, not claimed.
  const charged = view([{ ...pc(0), charged: true }, worked]);
  assert.match(charged, /<small>Premium<\/small>/);
  assert.doesNotMatch(charged, /As printed</);
});
t("one person's cards are headed once even when a loose amount stops the once-lines (live 16 Dec: 'For <name>' on four cards)", () => {
  const cards = Array.from({ length: 3 }, (_, i) => ({ id: "r" + i, kind: "benefit_terms", personName: "Lim Ah Kow", text: "Benefit " + i + ".", fullText: "Benefit " + i + ".", conditions: [], amount: { text: "S$" + (i + 1) + ",000", currencyResolved: true, illustration: false } }));
  const loose = { id: "z", kind: "fact", text: "The other plan pays 105% of premiums paid.", fullText: "The other plan pays 105% of premiums paid.", conditions: [] };
  const out = renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [], statements: [...cards, loose] } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
  assert.equal((out.match(/data-testid="answer-person-run"/g) ?? []).length, 1, "one heading above the run");
  assert.equal((out.match(/data-testid="answer-card-person"/g) ?? []).length, 0, "no name on each card");
  assert.ok(!out.includes(onePersonLine("Lim Ah Kow")), "no 'every amount below' line: the loose sentence is not a card");
  assert.ok(out.indexOf("answer-person-run") < out.indexOf("105%"), "the heading is above the cards, the loose sentence after the run");
});
t("the prompt tells the model to name a stated, unmet or open condition first, and never to invent one", () => {
  assert.match(SIMPLE_SYSTEM_PROMPT, /documents state that the main cover applies only if a condition holds/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /names that condition first, not a bare "Yes, covered"/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /Never invent a condition the documents do not state/);
});
t("a point's conditions are headed as its conditions, never a bare line; a card's sit under its figure (live 637c547)", () => {
  const html = (amount: unknown, conditions: string[]) => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [],
    statements: [{ id: "s2", kind: "fact", personName: "Ana Ruiz", text: "The group scheme pays a daily hospital cash amount from the 11th day of a stay.", fullText: null, conditions, amount }] } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
  const one = html(null, ["Pays for at most 30 days of continuous hospitalisation"]);
  assert.match(one, /Condition from the document:<\/p><ul class="answer-card-conditions"><li>Pays for at most 30 days/);
  assert.match(html(null, ["Paid per stay", "Not paid outside Malaysia"]), /Conditions from the document:/);
  assert.doesNotMatch(html(null, []), /from the document:/);
  assert.doesNotMatch(html({ text: "RM 80", currencyResolved: true, illustration: false }, ["Paid per stay"]), /from the document:/);
});
// ------------------------------------------------------------------ second round (DC, 22 Oct: live answers on 159b954)
t("the same benefit printed with and without its row letter in two documents loses the letter", () => {
  const rows = [{ benefit: "J, Accidental Hospital Recuperation Benefit", coverKey: "gpa" }, { benefit: "Accidental Hospital Recuperation Benefit", coverKey: "gpa" },
    { benefit: "A. Death", coverKey: "c1" }, { benefit: "B. Death", coverKey: "c1" }, { benefit: "A. Death", coverKey: "c1" }];
  assert.deepEqual(rows.map(benefitNames(rows)), ["Accidental Hospital Recuperation Benefit", "Accidental Hospital Recuperation Benefit", "A. Death", "B. Death", "A. Death"]);
});
t("a source is named by its document, never by a file name a machine gave it", () => {
  for (const n of ["0a1b2c3d-0000-4000-8000-00000000abcd.pdf", "output_202601010900001.pdf", "Scan_20261003.pdf", "IMG-4412.jpg", "0012345.pdf", "WhatsApp Image 2026-09-01 at 10.15.32.pdf",
    "Screenshot 2026-09-01 at 10.15.32 AM.pdf", "document (3).pdf", "Download (1).pdf", "PXL_20260901_101532.pdf", "CamScanner 09-01-2026 10.15.pdf"]) assert.equal(personalFileName(n), null, n);
  for (const [n, want] of [["Product Summary.pdf", "Product Summary"], ["Alex travel policy.pdf", "Alex travel policy"]]) assert.equal(personalFileName(n), want);
  const house = { ...HOUSE, documents: [{ ...HOUSE.documents[0], name: "0a1b2c3d-0000-4000-8000-00000000abcd.pdf", productName: null, insurer: "Example Insurance", documentRole: "policy_wording" }] } as Household;
  const { answer } = verifyAnswer(house, { bottomLine: "x", nextSteps: [], question: null, statements: [st({ text: "Recuperation.", person: "Lim Ah Kow", document: "D1", quote: "Accidental Hospital Recuperation Benefit S$250", amount: "S$250" })] });
  const json = JSON.stringify(answer);
  assert.doesNotMatch(json, /0a1b2c3d/);
  assert.equal(answer.statements!.find((s) => s.amount)?.source?.policyName, "Example Insurance policy wording");
});
t("a point that could not be checked is left out without a line saying so; a left-out amount is still said", () => {
  const { answer, report } = verifyAnswer(HOUSE, { bottomLine: "x", nextSteps: [], question: null, statements: [st({ kind: "fact", text: "Something unprintable.", document: "D1", quote: "words that are not on any page" })] });
  assert.equal(report.dropped.length, 1);
  assert.doesNotMatch(JSON.stringify(answer), /left out a point/);
  const amount = verifyAnswer(HOUSE, { bottomLine: "x", nextSteps: [], question: null, statements: [st({ text: "Made up.", person: "Lim Ah Kow", document: "D1", quote: "nowhere S$777", amount: "S$777" })] }).answer;
  assert.ok(amount.statements!.some((s) => s.id === "left-out-amount"));
});
t("with the server's 'not a total' note, the model's 'documents print different figures, the insurer decides which' is not said again", () => {
  const { answer } = verifyAnswer(HOUSE, { bottomLine: "Two benefits could pay.", nextSteps: [], question: null, statements: [...two,
    st({ kind: "uncertainty", text: "The two documents print different figures for the same recuperation benefit, so the insurer decides which applies. Written notice is due within 30 days.", document: "D1" })] });
  assert.equal(answer.statements!.filter((s) => /insurer decides which/.test(s.text)).length, 1, "only the server's note");
  assert.ok(answer.statements!.some((s) => s.text === "Written notice is due within 30 days."), "the deadline stays");
  const note = answer.statements!.find((s) => s.id.startsWith("not-total-"))!;
  assert.doesNotMatch(note.text, /Lim Ah Kow/, "one person's amounts: the note does not name them again");
  assert.match(note.text, /^Up to S\$500 and S\$250 come from/);
});
t("a 'different figures' sentence stays when it carries a condition, or when the server's notes don't cover every amount (TE #102)", () => {
  const said = (extra: ModelStatement[], text: string) => verifyAnswer(HOUSE, { bottomLine: "x", nextSteps: [], question: null, statements: [...two, ...extra,
    st({ kind: "uncertainty", text, document: "D1" })] }).answer.statements!.some((s) => s.text.includes(text.slice(0, 30)));
  assert.ok(said([], "The two documents print different figures for the same benefit if you were hospitalised, so the insurer decides which applies."));
  const loose = st({ text: "Hospital cash.", person: "Lim Ah Kow", document: "D1", quote: "Accidental Hospital Recuperation Benefit S$250", amount: "S$250" });
  const house2 = { ...HOUSE, documents: [{ ...HOUSE.documents[0], pages: [{ page: 1, text: HOUSE.documents[0].pages[0].text + "\nDaily cash\tS$75" }] }] } as Household;
  const other = verifyAnswer(house2, { bottomLine: "x", nextSteps: [], question: null, statements: [...two, { ...loose, quote: "Daily cash S$75", amount: "S$75" },
    st({ kind: "uncertainty", text: "The two documents print different figures for the same benefit, so the insurer decides which applies.", document: "D1" })] }).answer;
  assert.ok(other.statements!.some((s) => /print different figures/.test(s.text)), "S$75 has no server note, so the model's sentence stays");
});
t("the style guide covers corrections, several covers on one event, and 'not covered' answers", () => {
  const style = answerStyle();
  for (const h of ["When several covers could pay", "When it isn't covered"]) assert.match(style, new RegExp(`## ${h}`));
  assert.match(style, /corrected answer is short/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /never tell them how or by when to claim on that cover/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /the earlier answer stands except for what the correction changes/);
  // DC, 16 Nov 2026: the separate-covers narration is no longer said; the rule that amounts are never added up stays.
  assert.doesNotMatch(SIMPLE_SYSTEM_PROMPT + style, /These are separate covers\. The pages I used/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /When the pages shown print no such rule, say nothing about it: each amount is shown on its own card and the app never adds them up\. Never say they each pay, and never add them up\./);
  assert.match(style, /When they print nothing about it, say nothing about it\./);
  // Never a promise that each pays (Critic R124-2); a "not shown to be covered" answer keeps a printed deadline as a condition (R124-3).
  assert.doesNotMatch(SIMPLE_SYSTEM_PROMPT + style, /each paid on its own terms|each pay on their own terms/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /If FWD confirms cover, claim within 30 days/);
});
t("pages printing how covers limit each other are sent with the table (Critic R124-2)", () => {
  for (const line of ["This Benefit can only be claimed either under the Core Scheme or the Voluntary Scheme", "provided no other benefit has been paid",
    "the balance of the sum insured will be paid", "Cover is terminated upon payment of the full Sum Insured under GTL or GPA", "paid in lieu of", "will be reduced by", "is deducted from"])
    assert.ok(RULE_PAGE.test(line), line);
});
t("a bare $ is S$ only in a document that names Singapore dollars and nothing that may be another currency (Critic R124-1)", () => {
  const mk = (text: string) => ({ pages: [{ page: 1, text: "Benefit Schedule (SGD$)\nAmbulance S$500\nRecuperation $250\n" + text }] }) as unknown as HouseholdDocument;
  for (const ok of ["", "GPA 600 and GTL 1 (scheme codes)", "Payable in Singapore dollars", "We won't pay for self-inflicted injury.", "We won’t pay for war.",
    // An amount in no particular currency (AIA schedule wording).
    "We may impose limits on the dollar amount of benefits.", "a dollar limit applies", "paid dollar-for-dollar", "reduced dollar for dollar", "the total dollar value",
    // Wrapped mid-sentence, and a place named in another sentence or as the pronoun "us".
    "We may impose limits on the\ndollar amount of benefits.", "Claims are paid to us. The dollar limit applies.", "The dollar amount payable to us is shown.",
    // Neighbouring clauses that name nothing (a unit-linked plan's right-to-limit clause).
    "the price per unit may differ by day;\n(ii)\timpose limits on the dollar amount (or number of Units) credited to your Policy, or redeemed.\n2.\tProvided always that we are not liable for our decisions;"]) assert.equal(documentCurrency(mk(ok)), "SGD", ok);
  for (const other of ["Paid in U.S. dollars", "Limit 5,000 yen", "RMB 300", "300 RMB", "NT$ 400", "Canadian dollars", "Rs 500", "₹500", "USD500", "HK$100", "5,000 baht",
    "RM 200 in ringgit", "100 pesos", "₩ 10,000", "฿ 900", "₱ 50", "converted at the exchange rate", "claims in a foreign currency", "20 francs",
    "the US dollar amount", "in Australian dollar amounts", "the dollars you paid abroad", "a dollar", "the dollar", "any dollars paid", "dollar amounts in Hong Kong dollars",
    // A place, currency or funds in the same sentence (TE pr203 XN1-XN5, Critic R392 L1).
    "the dollar amount in US currency", "in Australian currency, the dollar amount", "the dollar amount (U.S.)", "the total dollar value in Canadian funds",
    "the dollar amount in Hong Kong currency", "the dollar amount, in Australian terms", "a dollar limit of 500 Canadian", "the same dollar amounts as the Brunei plan",
    "the dollar limit\nin Hong Kong",
    // ... or in the sentence before or after it, across a blank line or a semicolon (TE pr203 XQ5-XQ7).
    "The dollar amount is shown below. All amounts are in US currency.", "The dollar amount is shown below.\n\nAll amounts are in US currency.",
    "Amounts are in Canadian funds. The dollar amount is shown below.", "the dollar limits; amounts are in Canadian funds",
    "the dollar amount in the States", "the dollar amount in the issuing country's money", "the dollar amount in local money"])
    assert.equal(documentCurrency(mk(other)), null, other);
});
t("a clarifying question says what is settled first; identifiers by their label; counts from links; read files never called unreadable (live run 22 Oct)", () => {
  const style = answerStyle();
  assert.match(SIMPLE_SYSTEM_PROMPT, /first say what the documents already settle for each person it could be/);
  assert.match(style, /If it's Alex, nothing uploaded covers Alex/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /give the one printed next to that same label \(a "Group Policy No\." for the group policy number\)/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /comes only from each document's linked_people/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /never correct an earlier sentence in a later one/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /Never say such a document could not be read or has no text/);
  assert.ok(RULE_PAGE.test("All claims will be paid directly to the Insured Person, proper claimant or legal representative, as applicable."));
});
t("same-event smaller benefits are given, and no sentence says a cover is one person's and not another's (live run 22 Oct, H10, C5)", () => {
  assert.match(SIMPLE_SYSTEM_PROMPT, /smaller benefits a cover pays on that same event \(a funeral or compassionate allowance, a child education fund/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /Never write that a cover or amount is one person's and not another's/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /A point that mentions an amount gives it/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /gets an amount statement only when the event is on that list/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /"from the 11th day" and "after the 10th day"/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /only when their figures, days or conditions differ/);
});
t("overview answers lead with the policies; reading is never narrated; the one note is drawn last and quietly (DC, 18 Nov)", () => {
  const style = answerStyle();
  assert.match(style, /For an overview \("tell me about Alex's policies"\), lead with the policies/);
  assert.match(style, /Never say which pages of a document were read or checked unless the question is about that, or the answer turns on those pages/);
  // Critic #539 MED2: the app's line comes only with amounts, so a document not readable, still being read or on hold is still said.
  assert.match(style, /A document that could not be read, is still being read or is on hold is still said plainly, once, when it matters to the answer/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /This is only about pages read in part: the rules below for a document not readable, still being read or on hold still apply/);
  assert.match(style, /Sound sure of what the documents print/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /Never open with how many documents are linked, never list file names, and never name pages read in part/);
  // TE #539 M2: an overview never silently leaves out a policy whose document is not read.
  assert.match(SIMPLE_SYSTEM_PROMPT, /A policy whose document could not be read, is still being read or is on hold is still named, after the others, in one short sentence saying so/);
  assert.match(style, /A figure the documents themselves leave open \(a "to confirm" amount, a condition not yet known\) is still said as open/);
  assert.match(SIMPLE_SYSTEM_PROMPT, /when amounts are shown, the app adds one short line about documents not fully read, so never add your own/);
  const html = renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "Alex has two policies.", bottomLine: "Alex has two policies.", nextSteps: [], questions: [], citations: [],
    statements: [
      { id: "cover-note", kind: "uncertainty", text: "Two documents are not fully read, so some details may be missing (the Documents page shows which).", fullText: "", conditions: [] },
      { id: "s1", kind: "benefit_terms", personName: "Alex Tan", text: "Death benefit.", fullText: "Death benefit.", conditions: [], amount: { text: "S$5,000", currencyResolved: true, illustration: false } }] } as unknown as StructuredAnswer,
    render: (x: string) => x, prose: ["Alex has two policies."], after: createElement("div", { className: "next-steps" }, "Call the insurer.") }));
  const at = html.indexOf("not fully read");
  assert.equal(html.split("not fully read").length - 1, 1, "said once");
  assert.ok(at > html.indexOf("S$5,000") && at > html.indexOf("Call the insurer."), "after the cards and next steps");
  assert.match(html, /<p class="answer-cards-foot" data-testid="answer-cover-note">Two documents are not fully read/);
  assert.doesNotMatch(html, /answer-point caution[^>]*><p>Two documents/);
});
console.log(`style: ${passed} passed, 0 failed`);

