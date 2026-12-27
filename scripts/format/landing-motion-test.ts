/** Scripted test: the landing page's live demo and motion (components/public/landing-demo.tsx, landing-reveal.tsx and
 * public-site.css). Source checks: the demo's answers keep the copy rules (they say what a document lists, never what
 * will be paid), the "documents are silent" answer is drawn as unresolved and never as an error, and no motion runs or
 * hides content for a visitor who asks for reduced motion or whose browser runs no script.
 *   npm run -s format:landing-motion-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const demo = readFileSync("components/public/landing-demo.tsx", "utf8");
const reveal = readFileSync("components/public/landing-reveal.tsx", "utf8");
const page = readFileSync("app/welcome/page.tsx", "utf8");
const css = readFileSync("components/public/public-site.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const split = demo.indexOf("const GUIDED_QUESTIONS");
assert.ok(split > 0, "the guided examples are distinct from the legacy demo");
const legacyDemo = demo.slice(0, split);
const guidedDemo = demo.slice(split, demo.indexOf("export function LandingDemo", split));
const answers = [...legacyDemo.matchAll(/answer: <>([\s\S]*?)<\/>,/g)].map((m) => m[1]);
const guidedAnswers = [...guidedDemo.matchAll(/answer: <>([\s\S]*?)<\/>,/g)].map((m) => m[1]);

test("M1 four made-up questions, each with an answer and the page it came from", () => {
  assert.equal(answers.length, 4);
  assert.equal((legacyDemo.match(/cite: "/g) ?? []).length, 4);
  assert.match(page, /made-up family and insurer/);
  assert.match(page, /<LandingDemo \/>/);
});
test("M2 the answers say what a document lists and keep their conditions; none promises payment or calls itself advice", () => {
  for (const a of answers.slice(0, 3)) assert.match(a, /\blists\b/, a);
  for (const a of answers) assert.doesNotMatch(a, /\bwill (?:be )?pa(?:y|id)\b|you(?:&rsquo;|')ll get|guarantee|advice|\bcovered\.|\bnot covered\b(?! *:)/i, a);
  assert.match(answers[0], /per accident, for an injury caused by an accident/);
  assert.match(answers[1], /from the second day in hospital, for up to 30 days a year/);
  assert.match(answers[2], /Your insurer decides whether a claim is paid/);
});
test("M3 when the documents are silent, the answer says that is not the same as not covered, drawn as unresolved (dashed slate), never red", () => {
  assert.match(answers[3], /None of Mei&rsquo;s documents mention dental treatment\. That isn&rsquo;t the same as not covered/);
  assert.match(css, /\.landing-bubble-dp\[data-silent\] \{ background: var\(--unresolved-tint\); border: 1px dashed var\(--unresolved-line\);/);
  assert.doesNotMatch(css.slice(css.indexOf(".landing {")), /--critical/);
  assert.match(demo, /\{excerpt && \(/, "show an excerpt only when the policy has a matching line");
});
test("Guided demo has four distinct fictional fixed topics, not a claim assessment", () => {
  assert.equal(guidedAnswers.length, 4);
  assert.equal((guidedDemo.match(/cite: "/g) ?? []).length, 4);
  for (const a of guidedAnswers.slice(0, 3)) assert.match(a, /fictional schedule states/);
  for (const a of guidedAnswers) assert.doesNotMatch(a, /\bwill (?:be )?pa(?:y|id)\b|you(?:&rsquo;|')ll get|guarantee|advice|\bcovered\.|\bnot covered\b(?! *:)/i);
  assert.match(guidedAnswers[3], /can&rsquo;t confirm cancellation terms[\s\S]*doesn&rsquo;t mean there are none/);
  assert.doesNotMatch(guidedDemo, /Broken wrist|Days in hospital/);
});
test("M4 the picks are real tabs that a keyboard can reach, and the answer is announced", () => {
  assert.match(demo, /role="tablist" aria-label=\{guided \? "Try a policy topic" : "Try a question"\}/);
  assert.match(demo, /role="tab"[^>]*aria-selected=\{x\.id === q\.id\}/);
  assert.match(demo, /role="tabpanel"[^>]*aria-live="polite">/);
  assert.doesNotMatch(demo.slice(demo.indexOf('role="tabpanel"') - 200, demo.indexOf('role="tabpanel"') + 200), /aria-live="polite" key=/, "the live region itself stays mounted; only its contents are keyed, so each answer is announced");
  assert.match(demo, /tabIndex=\{x\.id === q\.id \? 0 : -1\}/, "one tab stop for the questions");
  assert.match(demo, /e\.key === "ArrowRight"[\s\S]*e\.key === "ArrowLeft"[\s\S]*e\.key === "Home"[\s\S]*e\.key === "End"/, "arrows, Home and End move between them");
  assert.match(demo, /document\.getElementById\(.*\)\?\.focus\(\)/, "focus follows the selection");
  assert.match(css, /\.landing-demo-picks \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/, "all four choices are visible on phones");
  assert.match(css, /\.landing-pick:focus-visible \{ outline: none; box-shadow: var\(--focus\); \}/);
});
test("M5 nothing is hidden without script or with reduced motion: hiding needs data-motion, which only the script sets, after checking the visitor's setting", () => {
  assert.match(reveal, /if \(window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches\) return;\n[\s\S]*root\.dataset\.motion = "on";/);
  const hides = [...css.matchAll(/^[^\n{]*opacity: 0[^\n]*$/gm)].map((m) => m[0]);
  for (const h of hides) assert.match(h, /\.landing\[data-motion="on"\]|@keyframes|^\s*from \{/, h);
});
test("M6 every animation and entrance sits inside prefers-reduced-motion: no-preference, and moves only transform, translate, rotate or opacity", () => {
  const start = css.indexOf("@media (prefers-reduced-motion: no-preference) {");
  assert.ok(start > 0);
  const before = css.slice(0, start);
  assert.doesNotMatch(before, /\banimation:/, "no animation outside the no-preference block");
  for (const m of css.matchAll(/transition: ([^;}]*)/g)) for (const part of m[1].split(/,(?![^(]*\))/)) {
    const prop = part.trim().split(/\s+/)[0];
    assert.ok(["transform", "translate", "rotate", "opacity", "z-index", "filter", "background-color", "color", "box-shadow", "none", "transition-duration"].includes(prop), part);
  }
  assert.match(css, /@media print \{ \.landing\[data-motion="on"\] \[data-reveal\]:not\(\[data-in\]\) \{ opacity: 1; translate: none; \} \}/, "printed before scrolling, nothing is blank");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.landing-pick, \.landing-cta-button \{ transition: none; \}/);
});

test("M7 phones read the answer before the highlighted excerpt, desktop reads them side by side", () => {
  assert.match(css, /grid-template-areas: "picks picks" "chat source"/);
  assert.match(css, /grid-template-areas: "picks" "chat" "source"/);
  assert.match(demo, /className="landing-doc" data-card=\{excerpt.card\} aria-hidden="true"/);
  assert.ok(demo.indexOf('role="tabpanel"') < demo.indexOf('className="landing-doc"'));
});

test("M8 the outcomes stay careful and the fine print stays on the page, both announced as lists", () => {
  assert.match(page, /<ul className="landing-steps" role="list">/);
  assert.match(page, /<ul className="landing-fineprint" role="list" aria-label="Good to know">[\s\S]*FINE_PRINT\.map/);
  assert.match(page, /title: "Organise by person", text: "Link each policy to a family member\."/);
  assert.doesNotMatch(page, /who is covered for what/);
  assert.match(page, /title: "Save your policies", text: "Keep PDFs, scans and photos together\."/);
  assert.ok(page.indexOf('className="landing-family"') < page.indexOf('className="landing-moment"'));
  assert.ok(page.indexOf('className="landing-moment"') < page.indexOf('<LandingDemo />'));
  assert.ok(page.indexOf('<LandingDemo />') < page.indexOf('id="landing-how"'));
});

test("M9 all three outcomes fit in one row on desktop, and stack on phones", () => {
  assert.match(css, /\.landing-steps \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.landing-steps \{ grid-template-columns: minmax\(0, 1fr\); gap: 0; \}/);
});

console.log(`landing motion: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
