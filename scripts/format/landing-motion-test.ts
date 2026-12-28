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
const outcomes = readFileSync("components/public/landing-outcomes.tsx", "utf8");
const css = readFileSync("components/public/public-site.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const answers = [...demo.matchAll(/answer: <>([\s\S]*?)<\/>,/g)].map((m) => m[1]);

test("M1 four made-up questions, each with an answer and the page it came from", () => {
  assert.equal(answers.length, 4);
  assert.equal((demo.match(/cite: "/g) ?? []).length, 4);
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
test("M4 the picks are real tabs that a keyboard can reach, and the answer is announced", () => {
  assert.match(demo, /role="tablist" aria-label="Try a question"/);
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
  const motion = css.slice(start, css.indexOf("@media print", start));
  assert.match(motion, /\.landing-source-stack, \.landing-source-missing \{ animation: landing-paper-in/);
  assert.match(motion, /\.landing-doc-row \{ animation: landing-row-find/);
  assert.match(motion, /\.landing-chat > \.landing-bubble-dp \{ animation: landing-rise/);
  assert.doesNotMatch(motion, /\binfinite\b/);
  assert.match(demo, /key=\{q\.id\} className="landing-source-stack"/, "selection replays the document motion");
  assert.match(css, /\.landing-product-frame \{ animation: landing-product-enter/);
  assert.match(outcomes, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(outcomes, /\bsetInterval\b|\bsetTimeout\b/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.landing-pick, \.landing-cta-button \{ transition: none; \}/);
});

test("M7 phones read the answer before the highlighted excerpt, desktop reads them side by side", () => {
  assert.match(css, /grid-template-areas: "chat source" "picks picks"/);
  assert.match(css, /grid-template-areas: "chat" "source" "picks"/);
  assert.match(demo, /className="landing-doc" data-card=\{excerpt.card\} aria-hidden="true"/);
  assert.ok(demo.indexOf('role="tabpanel"') < demo.indexOf('className="landing-doc"'));
  assert.match(page, /<h2 id="landing-proof-title">See a question answered\.<\/h2>/);
  assert.match(demo, /<details className="landing-demo-choices" ref=\{choices\}>\s*<summary>Try another question<\/summary>/);
  assert.ok(demo.indexOf('role="tabpanel"') < demo.indexOf('className="landing-demo-choices"'), "the optional examples follow the initial answer");
  assert.match(page, /<figure className="landing-example" aria-label="Illustrative walkthrough with invented policy and family details, not a live policy lookup">/);
  assert.doesNotMatch(page, /Explore fictional policies/);
  assert.match(demo, /!excerpt && <div className="landing-source-missing"/);
});

test("M8 the outcomes stay careful and the fine print stays on the page, both announced as lists", () => {
  assert.match(outcomes, /<ul[^>]*className="landing-steps"[^>]*role="list" aria-label="What you can do with DearPolicy"/);
  assert.match(page, /<ul className="landing-fineprint" role="list" aria-label="Good to know">[\s\S]*FINE_PRINT\.map/);
  assert.match(outcomes, /title: "For the people you look after", text: "Link each document to the right family member\."/);
  assert.doesNotMatch(page, /who is covered for what/);
  assert.match(outcomes, /title: "One less thing to look for", text: "Keep your insurance documents together\."/);
  assert.match(outcomes, /title: "Know what to ask next", text: "Read the exact wording before speaking to your insurer\."/);
  assert.ok(page.indexOf('<LandingProductPreview />') < page.indexOf('className="landing-moment"'));
  assert.ok(page.indexOf('className="landing-moment"') < page.indexOf('className="landing-family"'));
  assert.ok(page.indexOf('className="landing-moment"') < page.indexOf('<LandingDemo />'));
  assert.ok(page.indexOf('<LandingOutcomes />') < page.indexOf('<LandingDemo />'));
  assert.ok(page.indexOf('<LandingDemo />') < page.indexOf('<PricingSection />'));
});

test("M9 product-first hero and native carousel are labelled, responsive and available without script", () => {
  assert.match(css, /\.landing-hero, \.landing-moment \{ grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.landing-steps \{[^}]*overflow-x: auto;[^}]*scroll-snap-type: x mandatory/);
  assert.match(css, /\.landing-steps > li \{[^}]*scroll-snap-align: start/);
  assert.match(outcomes, /aria-label="Illustrative DearPolicy product view using invented household details"/);
  assert.match(outcomes, /aria-description="Illustrative lifestyle scenes"/);
  assert.match(outcomes, /aria-label="Previous outcome"/);
  assert.match(outcomes, /aria-label="Next outcome"/);
  assert.match(outcomes, /tabIndex=\{0\} onScroll=\{onScroll\} onKeyDown=\{onKey\}/);
  assert.match(outcomes, /e\.key === "ArrowRight"[\s\S]*e\.key === "ArrowLeft"[\s\S]*e\.key === "Home"[\s\S]*e\.key === "End"/);
  assert.match(outcomes, /OUTCOMES\.map/);
  assert.doesNotMatch(outcomes, /\bfetch\(|\bsetInterval\b|\buseRouter\b/);
});

test("M10 a bounded, simulated composer types only fixed questions; complete accessible answers and sources are never replaced by a fake live model", () => {
  assert.match(demo, /useState<"typing" \| "send" \| "question" \| "result">\("result"\)/);
  assert.match(demo, /generation\.current !== run/);
  assert.match(demo, /consumeAutoplay\(\);\s*cancelPlayback\(\);\s*setInstant\(true\);\s*setPick\(QUESTIONS\[next\]\.id\)/);
  assert.match(css, /\.landing-demo\[data-instant\] \.landing-bubble-you,[^}]*animation: none;/);
  assert.match(css, /\.landing-demo\[data-instant\] \.landing-source-panel \{ transition: none; \}/);
  assert.match(demo, /cancelAnimationFrame\(frame\.current\)/);
  assert.match(demo, /Math\.min\(2000, Math\.max\(650, question\.ask\.length \* 24\)\)/);
  assert.match(demo, /question\.ask\.slice\(0,/);
  assert.match(demo, /window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches\) return/);
  assert.match(demo, /className="landing-demo-composer" aria-hidden="true"/);
  assert.match(demo, /const actionLabel = stage === "result" \? "Replay walkthrough" : "Show answer"/);
  assert.match(demo, /new IntersectionObserver\(entries =>/);
  assert.match(demo, /autoplayConsumed\.current \|\| !entries\.some\(entry => entry\.isIntersecting\)/);
  assert.match(demo, /observer\.current\.observe\(chatFrame\.current\)/);
  assert.match(demo, /consumeAutoplay\(\);\s*if \(!media\.matches\) play\(QUESTIONS\[0\]\.id\)/);
  assert.match(demo, /observer\.current\?\.disconnect\(\)/);
  assert.match(demo, /ready && played \? <button/);
  assert.doesNotMatch(demo, /Play walkthrough/);
  assert.match(demo, /aria-label=\{actionLabel\}/);
  assert.match(demo, /className="landing-play-reserve" aria-hidden="true">Show answer<\/span>/);
  assert.match(demo, /className="landing-play-demo landing-play-placeholder" aria-hidden="true"/);
  assert.match(demo, /className="landing-demo-window-head"><span className="landing-demo-title"/);
  assert.match(css, /\.landing-demo-window-head > \.landing-demo-title \{ display: inline-flex;/);
  assert.doesNotMatch(css, /\.landing-demo-window-head > span \{/);
  assert.match(demo, /Watch the question appear/);
  assert.match(demo, /setStage\("send"\)[\s\S]*setStage\("question"\)[\s\S]*setStage\("result"\)/);
  assert.doesNotMatch(demo, /\bfetch\(|\bsetInterval\b|<textarea|<input|<form/);
  assert.match(css, /\.landing-demo:not\(\[data-stage="result"\]\) \.landing-bubble-dp, \.landing-demo:not\(\[data-stage="result"\]\) \.landing-source-panel \{ opacity: 0;/);
  assert.match(page, /Watch a question unfold\. This walkthrough uses invented details\./);
  assert.match(outcomes, /<img src=\{item\.photo\} alt="" width=\{900\} height=\{600\} loading="lazy" decoding="async" draggable=\{false\}/);
  assert.match(outcomes, />See how it works<\/p>/);
  assert.doesNotMatch(outcomes, /landing-outcome-visual|function SamplePerson\b|function SampleSource\b|SampleDocuments compact/);
  assert.match(outcomes, /<div className="landing-outcome-copy"><span className="landing-outcome-count">0\{i \+ 1\}<\/span><h3>\{item\.title\}<\/h3><p>\{item\.text\}<\/p>/);
  assert.doesNotMatch(outcomes, /Original policy wording/);
  assert.doesNotMatch(page + outcomes, /sample policies|>Demo ·|>Interactive demo/);
});

console.log(`landing motion: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
