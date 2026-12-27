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
const story = readFileSync("components/public/landing-story.tsx", "utf8");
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
  assert.match(css, /\.landing-pile\[data-silent\] \.landing-doc\[data-place="front"\] \{ outline: 2px dashed var\(--unresolved-line\);/);
  assert.doesNotMatch(css.slice(css.indexOf(".landing {")), /--critical/);
});
test("M4 the picks are real tabs that a keyboard can reach, and the answer is announced", () => {
  assert.match(demo, /role="tablist" aria-label="Try a question"/);
  assert.match(demo, /role="tab"[^>]*aria-selected=\{x\.id === q\.id\}/);
  assert.match(demo, /role="tabpanel"[^>]*aria-live="polite">/);
  assert.doesNotMatch(demo.slice(demo.indexOf('role="tabpanel"') - 200, demo.indexOf('role="tabpanel"') + 200), /aria-live="polite" key=/, "the live region itself stays mounted; only its contents are keyed, so each answer is announced");
  assert.match(demo, /tabIndex=\{x\.id === q\.id \? 0 : -1\}/, "one tab stop for the questions");
  assert.match(demo, /e\.key === "ArrowRight"[\s\S]*e\.key === "ArrowLeft"[\s\S]*e\.key === "Home"[\s\S]*e\.key === "End"/, "arrows, Home and End move between them");
  assert.match(demo, /tab\?\.focus\(\);\n\s*tab\?\.scrollIntoView\(INTO_VIEW\);/, "focus follows the selection and the chip is scrolled fully into view on a phone (Test engineer, PR 841)");
  assert.match(demo, /onClick=\{\(e\) => \{ setPick\(x\.id\); e\.currentTarget\.scrollIntoView\(INTO_VIEW\); \}\}/, "a tapped chip that was partly hidden scrolls in too");
  assert.match(demo, /const INTO_VIEW: ScrollIntoViewOptions = \{ inline: "start", block: "nearest" \};/, "\"start\" lands on a snap point; \"nearest\" is pulled back by mandatory snapping");
  assert.match(css, /\.landing-demo-picks \{ flex-wrap: nowrap; overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding-inline: var\(--sp-3\); scrollbar-width: none; margin-inline: calc\(-1 \* var\(--sp-3\)\); padding: var\(--sp-1\) var\(--sp-3\); \}/, "inline and vertical padding keep the focus ring inside the row");
  assert.match(css, /\.landing-pick:focus-visible \{ outline: none; box-shadow: var\(--focus\); \}/);
  assert.match(demo, /<div className="landing-pile" aria-hidden="true"/, "the drawn pile is decoration; the answer says it in words");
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
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.landing-doc, \.landing-doc-row::before, [^{]*\{ transition: none; \}/);
});

test("M7 the demo pile keeps one height per screen size (no jump when another question is picked) and its front document sits in the flow, clear of the answer", () => {
  assert.match(css, /\.landing-pile \{ grid-area: pile; position: relative; padding-bottom: 72px; \}/);
  assert.match(css, /\.landing-doc\[data-place="front"\] \{ position: relative;/);
  assert.match(css, /\n\.landing-pile \{ min-height: 424px; margin-inline-start: var\(--sp-2\); \}/, "the back document stays inside the example card (DC 23 Dec: nothing on the landing page may look broken)");
  assert.match(css, /@media \(max-width: 720px\) \{ \.landing-pile \{ padding-bottom: 104px; min-height: 404px; margin-inline-start: var\(--sp-3\); \} \.landing-doc\[data-place="back"\] \{ rotate: -3deg; \} \}/);
  assert.match(css, /@media \(max-width: 371px\) \{ \.landing-pile \{ min-height: 484px; \} \}/);
  assert.doesNotMatch(css, /\.landing-fan \.policy-sheet-head \{ white-space: nowrap/, "the closing fan's titles may wrap: one line cuts \"Hospital stay\" on a 320px phone");
});

test("M8 the outcomes stay careful and the fine print stays on the page, both announced as lists", () => {
  assert.match(page, /<ul className="landing-steps" role="list">/);
  assert.match(page, /<ul className="landing-fineprint" role="list" aria-label="Good to know">[\s\S]*FINE_PRINT\.map/);
  assert.match(page, /title: "A place for each person", text: "Link each document to the family member it applies to\."/);
  assert.doesNotMatch(page, /who is covered for what/);
  assert.match(page, /title: "Your policies, together", text: "Keep PDFs, scans and photos from different insurers in one place\."/);
  assert.ok(page.indexOf('className="landing-family"') < page.indexOf('className="landing-moment"'));
  assert.ok(page.indexOf('className="landing-moment"') < page.indexOf('id="landing-how"'));
  assert.ok(page.indexOf('id="landing-how"') < page.indexOf('<LandingDemo />'));
});

test("M9 the scroll story: decoration beside the outcomes in words, the finished scene without script or motion, and an answer that keeps its condition and page", () => {
  assert.match(page, /<div className="landing-story" data-testid="landing-story">\s*<LandingStoryStage \/>\s*<ul className="landing-steps" role="list">/);
  assert.match(page, /<LandingStory \/>/);
  assert.match(story, /<div className="landing-story-stage" aria-hidden="true">/, "the drawn scene is decoration; the outcomes say it in words");
  assert.doesNotMatch(story, /landing-story-madeup|Made-up family/, "no \"made-up\" tag on the scene (DC 23 Dec: it reads as a demo on the page that sells the product)");
  assert.match(story, /if \(!story \|\| window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches\) return;[\s\S]*story\.dataset\.story = "on";/, "the story plays only when motion is allowed");
  const a = story.match(/<div className="landing-story-a">\s*<p>([\s\S]*?)<\/p>/)?.[1] ?? "";
  assert.match(a, /\blists\b[\s\S]*up to[\s\S]*S\$2,000[\s\S]*per accident, for an injury caused by an accident\./, a);
  assert.doesNotMatch(a, /\bwill (?:be )?pa(?:y|id)\b|you(?:&rsquo;|')ll get|guarantee|advice/i, a);
  assert.match(story, /className="landing-cite"><Icon name="documents" \/> Table of benefits · page 2</);
  // Every rule that moves or hides part of the scene needs data-motion and a scene the script set; the default is the finished scene.
  for (const m of css.matchAll(/^[^\n{]*\.landing-story[^\n{]*\{[^}]*\b(?:opacity: 0|translate: calc\(var\(--[mg]x\))[^}]*\}/gm)) assert.match(m[0], /^\.landing\[data-motion="on"\] \.landing-story(?:\[data-(?:scene|story)|:is\(\[data-scene=)/, m[0]);
  assert.match(css, /\.landing-story-sheet \{[^}]*translate: calc\(var\(--px\) \* 1cqw\) calc\(var\(--py\) \* 1cqh\);/, "by default each policy sits with its person");
  assert.match(css, /\.landing-story-tray \{ display: none;/, "the still picture leaves the tray out");
  // The outcomes are an ordinary list unless the story plays: dimming, stretching or pinning them needs the same guard.
  for (const m of css.matchAll(/^[^\n{]*(?:\.landing-steps(?: > li)?|\.landing-story-pin) \{[^}]*\b(?:opacity|min-height|position: sticky|padding-top)\b[^}]*\}/gm)) {
    if (/^\s*\.landing-steps \{ list-style/.test(m[0])) continue;
    assert.match(m[0], /^\s*\.landing\[data-motion="on"\] \.landing-story\[data-story="on"\]/, m[0]);
  }
  assert.match(css, /\.landing-steps > li \{ min-height: clamp\(180px, 37vh, 320px\);[^}]*opacity: \.8;/, "desktop steps stay readable without taking a whole screen each");
  assert.match(story, /if \(phone\.matches\) \{\s*delete story\.dataset\.story;\s*delete story\.dataset\.scene;\s*return;/, "the illustration stays still on phones");
  assert.match(css, /@media print \{\n  \.landing\[data-motion="on"\] \.landing-story\[data-story="on"\] \.landing-story-pin \{ position: static; \}/, "printed mid-story, nothing is pinned or faded");
});

console.log(`landing motion: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
