/** Ask: each amount card in an answer is drawn in its kind of cover's colour with the kind's icon, as on Coverage and
 * Home (components/answer-cards.tsx, coverSheet). The kind is read from the benefit's own name first, then its document's
 * name; a name that places nowhere is the plain sheet. A printed figure (a policy's terms) stays on a plain header with a
 * coloured edge, so it never looks like a figure worked out for the case. Made-up names; no database, no network.
 *   node --import tsx scripts/format/answer-sheet-colour-test.ts */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnswerCards, type StructuredAnswer } from "@/components/answer-cards";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const card = (text: string, policyName: string, kind = "benefit_terms") => renderToStaticMarkup(createElement(AnswerCards, { answer: { summary: "", bottomLine: "x", nextSteps: [], questions: [], citations: [],
  statements: [{ id: "s1", kind, personName: "Lim Ah Kow", text, fullText: text, conditions: [], amount: { text: "S$1,000", currencyResolved: true, illustration: false }, source: { policyName, page: 2 } }] } as unknown as StructuredAnswer, render: (x: string) => x, prose: [] }));
const kindOf = (html: string) => /data-testid="answer-card" data-card="([a-z]+)"/.exec(html)?.[1];

test("the benefit's own name decides the colour, before its document's name", () => {
  assert.equal(kindOf(card("Critical Illness Benefit (plan Gold): pays on diagnosis.", "Harbour Life Plan")), "ci");
  assert.equal(kindOf(card("Hospital Cash Benefit: a daily amount.", "Harbour Plan")), "cash");
  assert.equal(kindOf(card("Death Benefit: paid on death.", "Harbour Hospital Plan")), "death");
  // Words after a bracket or colon do not decide it: a critical illness benefit that mentions death stays critical illness.
  assert.equal(kindOf(card("Critical Illness Benefit: brings forward the death benefit.", "Harbour Plan")), "ci");
});

test("with no kind in the benefit's name, its document's name decides; nothing placed is the plain sheet", () => {
  assert.equal(kindOf(card("Room and board, per day.", "Lantern Hospital and Surgical Plan")), "hospital");
  assert.equal(kindOf(card("Benefit 1.", "Harbour Plan")), "other");
});

test("each kind gets its own colour token and icon (never another kind's)", () => {
  const css = readFileSync("app/globals.css", "utf8");
  for (const k of ["hospital", "cash", "death", "ci", "disability", "accident", "travel", "property"]) assert.match(css, new RegExp(`\\.answer-card\\[data-card="${k}"\\] \\{ --cover: var\\(--cover-${k}\\); \\}`), k);
  const icon = (html: string) => /class="answer-card-icon" aria-hidden="true">(<svg[\s\S]*?<\/svg>)/.exec(html)?.[1];
  assert.notEqual(icon(card("Death Benefit.", "Harbour Plan")), icon(card("Benefit 1.", "Harbour Plan")));
  assert.notEqual(icon(card("Travel Benefit.", "Harbour Plan")), icon(card("Hospital Cash Benefit.", "Harbour Plan")));
  // Only the benefit's name before a bracket or colon is read: a bracketed plan name never decides the kind.
  assert.equal(kindOf(card("Benefit 1 (Harbour Travel Plan).", "Harbour Plan")), "other");
});

test("dark mode lifts the printed card's edge and icon circle off the dark surfaces", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /:root\[data-theme="dark"\] \.answer-card\.printed \{ border-left-color: color-mix\(in srgb, var\(--cover\) 55%, var\(--on-cover\)\); \}/);
  assert.match(css, /\.answer-card\.printed \.answer-card-icon \{ border-color: var\(--cover\); background: var\(--cover\); color: var\(--on-cover\); \}/);
  assert.match(css, /:root\[data-theme="dark"\] \.answer-card\.printed \.answer-card-icon \{ background: color-mix\(in srgb, var\(--cover\) 55%, var\(--on-cover\)\); border-color: transparent;/);
  // The glyph on the lifted circle is the dark surface colour, never white or the cover colour (both fall under 3:1).
  assert.match(css, /:root\[data-theme="dark"\] \.answer-card\.printed \.answer-card-icon \{ color: var\(--surface\); \}/);
  // A printed figure's header is a light tint of its kind, not the full colour of a worked-out header.
  assert.match(css, /\.answer-card\.printed \.answer-card-amount \{ background: color-mix\(in srgb, var\(--cover\) 12%, var\(--surface\)\); \}/);
});

test("a printed card of no named kind is drawn unresolved (dashed edge, plain header), never like an accident card", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.answer-card\.printed\[data-card="other"\] \{ border-left-style: dashed; border-left-color: var\(--unresolved-line\); \}/);
  assert.match(css, /:root\[data-theme="dark"\] \.answer-card\.printed\[data-card="other"\] \{ border-left-color: var\(--unresolved-line\); \}/);
  assert.match(css, /:root\[data-theme="dark"\] \.answer-card\.printed\[data-card="other"\] \.answer-card-amount \{ background: var\(--surface-2\); \}/);
  assert.match(css, /:root\[data-theme="dark"\] \.answer-card\.printed\[data-card="other"\] \.answer-card-icon \{ background: transparent; border: 1\.5px dashed var\(--unresolved-line\); color: var\(--ink-2\); \}/);
  assert.equal(kindOf(card("Sum Assured.", "Lantern Protector")), "other");
  assert.equal(kindOf(card("Accident Assist Sum Assured.", "Lantern Protector")), "accident");
});

test("a worked-out card of no named kind is drawn unresolved too, never on accident's slate (Test engineer, PR 783)", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.answer-card:not\(\.printed\)\[data-card="other"\] \{ border: 1\.5px dashed var\(--unresolved-line\); \}/);
  assert.match(css, /\.answer-card:not\(\.printed\)\[data-card="other"\] \.answer-card-amount \{ background: var\(--surface-2\); color: var\(--ink\); border-bottom: 1\.5px dashed var\(--unresolved-line\); \}/);
  assert.match(css, /\.answer-card:not\(\.printed\)\[data-card="other"\] \.answer-card-amount strong \{ color: var\(--ink\); \}/);
  assert.match(css, /\.answer-card:not\(\.printed\)\[data-card="other"\] \.answer-card-icon \{ background: transparent; border: 1\.5px dashed var\(--unresolved-line\); color: var\(--ink-2\); \}/);
  // A worked-out card of a named kind keeps its coloured header.
  assert.match(card("Death Benefit.", "Harbour Plan", "fact"), /data-card="death"/);
});

test("every amount card carries the kind's icon beside the figure", () => {
  assert.match(card("Death Benefit.", "Harbour Plan"), /class="answer-number-line"><span class="answer-card-icon" aria-hidden="true"><svg[\s\S]*?<\/svg><\/span><strong>S\$1,000<\/strong>/);
});

test("a printed figure keeps a plain header; only a worked-out figure sits on the coloured header", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.answer-card-amount \{ background: var\(--cover\); align-items: center; \}/);
  assert.match(css, /\.answer-card\.printed \{ background: var\(--surface\); border-left: 6px solid var\(--cover\); \}/);
  // The plain header for a printed figure is declared before the coloured one and must still win by specificity.
  assert.match(css, /\.answer-card\.printed \.answer-card-amount \{ background: var\(--surface-2\); color: var\(--ink\); \}/);
  assert.match(card("Death Benefit.", "Harbour Plan"), /class="answer-card printed"/);
  assert.doesNotMatch(card("Death Benefit.", "Harbour Plan", "fact"), /answer-card printed/);
});

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
if (failures.length) process.exit(1);
