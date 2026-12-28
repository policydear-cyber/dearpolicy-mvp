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
const fullDemo = readFileSync("components/public/landing-demo.tsx", "utf8");
const split = fullDemo.indexOf("const GUIDED_QUESTIONS");
assert.ok(split > 0, "distinct fixed topics");
const demo = fullDemo.slice(0, split);
const guidedDemo = fullDemo.slice(split, fullDemo.indexOf("function GuidedLandingDemo", split));
const guidedView = fullDemo.slice(fullDemo.indexOf("function GuidedLandingDemo", split), fullDemo.indexOf("export function LandingDemo", split));
const guidedAnswers = [...guidedDemo.matchAll(/answer: <>([\s\S]*?)<\/>,/g)].map(m => m[1]);
const reveal = readFileSync("components/public/landing-reveal.tsx", "utf8");
const page = readFileSync("app/welcome/page.tsx", "utf8");
const outcomes = readFileSync("components/public/landing-outcomes.tsx", "utf8");
const css = readFileSync("components/public/public-site.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const answers = [...demo.matchAll(/answer: <>([\s\S]*?)<\/>,/g)].map((m) => m[1]);

test("M1 one illustrated question with exact policy-supported answer and inline source", () => {
  assert.equal(answers.length, 1);
  assert.equal((demo.match(/cite: "/g) ?? []).length, 1);
  assert.match(demo, /Mei broke her wrist at school\. What does her policy say\?/);
  assert.match(demo, /Harbourline Family PA Schedule 2026 · Table of benefits · page 2/);
  assert.match(page, /made-up family and insurer/);
  assert.match(page, /<LandingDemo \/>/);
});
test("M2 the policy answer preserves the exact amount and accident condition, never a promise", () => {
  assert.match(answers[0], /\blists\b/);
  assert.match(answers[0], /up to <strong className="landing-figure">S\$2,000<\/strong> per accident, for an injury caused by an accident/);
  assert.doesNotMatch(answers[0], /\bwill (?:be )?pa(?:y|id)\b|you(?:&rsquo;|')ll get|guarantee|advice|\bcovered\./i);
  assert.match(page, /DearPolicy can help you find the relevant terms in your documents\. Claim approval and payment are determined by your insurer\./);
  assert.doesNotMatch(page, /className="landing-proof-caution"|Your insurer decides whether a claim is paid\./);
  assert.match(outcomes, /<strong>From day 2<\/strong><span>in hospital<\/span>/);
  assert.match(outcomes, /className="landing-hero-proof-condition">Up to 30 days a year\.<\/p>/);
  const hero = outcomes.slice(outcomes.indexOf("export function LandingProductPreview"), outcomes.indexOf("const OUTCOMES"));
  assert.doesNotMatch(hero, /[$€£¥]|\b(?:SGD|USD|EUR|MYR)\b/, "the hero shows policy timing, not a money figure that could look like the app price");
  assert.match(outcomes, /Benefit table · Page 3/);
  assert.match(outcomes, /Illustration · invented details/);
  assert.doesNotMatch(outcomes, /Your insurer decides whether a claim is paid\./);
});
test("M3 the one chat has only its inline source, no duplicate policy-page replica and no alternate questions", () => {
  assert.match(demo, /className="landing-cite"><Icon name="documents" \/> \{QUESTION\.cite\}/);
  assert.doesNotMatch(demo, /landing-source-panel|landing-doc-row|landing-demo-choices|role="tablist"|Try another question|Choose another question/);
  assert.match(css, /\.landing-demo \{[^}]*grid-template-areas: "chat"/);
  assert.doesNotMatch(css.slice(css.indexOf(".landing {")), /--critical/);
});
test("M4 looping motion has an accessible pause/resume control and a lasting complete transcript", () => {
  assert.match(demo, /role="group" aria-label="Illustrated policy answer"/);
  assert.doesNotMatch(demo, /aria-live=|tabIndex=|role="tab"/);
  assert.match(demo, /const actionLabel = paused \? "Resume animation" : "Pause animation"/);
  assert.match(demo, /ready && canAnimate \? <button type="button" className="landing-play-demo" aria-label=\{actionLabel\}/);
  assert.match(demo, /if \(!paused\) cancelPlayback\(\); setPaused\(!paused\)/);
  assert.match(css, /\.landing-play-demo:focus-visible \{ outline: none; box-shadow: var\(--focus\); \}/);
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
  assert.match(demo, /\bsetStage\("typing"\)/, "the visible loop begins with typing");
  assert.match(css, /\.landing-product-frame, \.landing-hero-proof \{ animation: landing-product-enter/);
  assert.match(outcomes, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(outcomes, /\bsetInterval\b|\bsetTimeout\b/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.landing-pick, \.landing-cta-button \{ transition: none; \}/);
});

test("M7 the chat is a single concise surface on phone and desktop with its inline page", () => {
  assert.match(css, /\.landing-demo \{[^}]*grid-template-areas: "chat"/);
  assert.match(demo, /role="group" aria-label="Illustrated policy answer"/);
  assert.match(demo, /className="landing-cite"/);
  assert.match(page, /<h2 id="landing-proof-title">See a question answered\.<\/h2>/);
  assert.match(page, /<figure className="landing-example" aria-label="Illustrative walkthrough with invented policy and family details, not a live policy lookup">/);
  assert.doesNotMatch(page, /Explore fictional policies/);
  assert.doesNotMatch(demo, /landing-source-panel|landing-demo-choices/);
});

test("M8 the outcomes stay careful, no technical footer guidance, and meaningful household FAQ precedes pricing", () => {
  assert.match(outcomes, /<ul[^>]*className="landing-steps"[^>]*role="list" aria-label="What you can do with DearPolicy"/);
  assert.doesNotMatch(page, /landing-fineprint|FINE_PRINT|We keep the currency shown/);
  assert.match(page, /<h2 id="landing-faq-title">Before you start<\/h2>/);
  assert.match(page, /Who can see the policies I add\?/);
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
  assert.match(outcomes, /aria-label="Illustrative policy excerpt with invented details"/);
  assert.match(outcomes, /aria-label="Choose an outcome"/);
  assert.match(outcomes, /aria-pressed=\{index===i\}/);
  assert.match(css, /\.landing-steps > li \{ flex-basis: 100%; \}/);
  assert.match(outcomes, /aria-description="Illustrative lifestyle scenes"/);
  assert.match(outcomes, /aria-label="Previous outcome"/);
  assert.match(outcomes, /aria-label="Next outcome"/);
  assert.match(outcomes, /tabIndex=\{0\} onScroll=\{onScroll\} onKeyDown=\{onKey\}/);
  assert.match(outcomes, /e\.key === "ArrowRight"[\s\S]*e\.key === "ArrowLeft"[\s\S]*e\.key === "Home"[\s\S]*e\.key === "End"/);
  assert.match(outcomes, /OUTCOMES\.map/);
  assert.doesNotMatch(outcomes, /\bfetch\(|\bsetInterval\b|\buseRouter\b/);
});

test("M10 bounded typing and an eight-second readable complete result repeat only on screen, with a static motion-safe alternative", () => {
  assert.match(demo, /useState<"typing" \| "send" \| "question" \| "result">\("result"\)/);
  assert.match(demo, /const ANSWER_DWELL_MS = 8000;/);
  assert.match(demo, /const step = \(now: number\) => \{\s*if \(generation\.current !== run\) return;\s*if \(!eligible\(\)\) \{ running = false; sync\(\); return; \}/);
  assert.match(demo, /const eligible = \(\) => supported && visible && !media\.matches && !paused && document\.visibilityState === "visible"/);
  assert.match(demo, /cancelAnimationFrame\(frame\.current\)/);
  assert.match(demo, /window\.clearTimeout\(dwell\.current\)/);
  assert.match(demo, /Math\.min\(2000, Math\.max\(650, QUESTION\.ask\.length \* 24\)\)/);
  assert.match(demo, /QUESTION\.ask\.slice\(0,/);
  assert.match(demo, /className="landing-demo-composer" aria-hidden="true"/);
  assert.match(demo, /new IntersectionObserver\(entries =>/);
  assert.match(demo, /visible = entries\.some\(entry => entry\.isIntersecting\)/);
  assert.match(demo, /dwell\.current = window\.setTimeout\(\(\) => \{\s*if \(generation\.current !== run\) return;\s*if \(!eligible\(\)\) \{ running = false; sync\(\); return; \}\s*begin\(\);/);
  assert.match(demo, /const sync = \(\) => \{\s*setCanAnimate\(supported && !media\.matches\);\s*if \(eligible\(\)\) \{ if \(!running\) begin\(\); \}\s*else \{ running = false; cancelPlayback\(\); \}/);
  assert.match(demo, /\}, ANSWER_DWELL_MS\)/);
  assert.match(demo, /observer\?\.disconnect\(\)/);
  assert.match(demo, /document\.removeEventListener\("visibilitychange", sync\)/);
  assert.match(demo, /className="landing-play-reserve" aria-hidden="true">Resume<\/span>/);
  assert.match(demo, /className="landing-play-demo landing-play-placeholder" aria-hidden="true"/);
  assert.match(css, /\.landing-demo-window-head > \.landing-demo-title \{ display: inline-flex;/);
  assert.doesNotMatch(css, /\.landing-demo-window-head > span \{/);
  assert.match(demo, /setStage\("send"\)[\s\S]*setStage\("question"\)[\s\S]*setStage\("result"\)/);
  assert.doesNotMatch(demo, /\bfetch\(|\bsetInterval\b|<textarea|<input|<form|aria-live=/);
  assert.match(css, /\.landing-demo:not\(\[data-stage="result"\]\) \.landing-bubble-dp[^}]*opacity: 0;/);
  assert.match(page, /Watch a question unfold\. This walkthrough uses invented details\./);
  assert.match(outcomes, /<img src=\{item\.photo\} alt="" width=\{900\} height=\{600\} loading="lazy" decoding="async" draggable=\{false\}/);
  assert.doesNotMatch(outcomes, /landing-outcome-visual|function SamplePerson\b|function SampleSource\b|SampleDocuments compact/);
  assert.match(outcomes, /<div className="landing-outcome-copy"><span className="landing-outcome-count">0\{i \+ 1\}<\/span><h3>\{item\.title\}<\/h3><p>\{item\.text\}<\/p>/);
  assert.doesNotMatch(page + outcomes, /sample policies|>Demo ·|>Interactive demo/);
});

test("Guided demo has four distinct fictional fixed topics, not a claim assessment", () => {
  assert.equal(guidedAnswers.length, 4);
  assert.equal((guidedDemo.match(/cite: "/g) ?? []).length, 4);
  for (const a of guidedAnswers.slice(0, 3)) assert.match(a, /fictional schedule states/);
  for (const a of guidedAnswers) assert.doesNotMatch(a, /\bwill (?:be )?pa(?:y|id)\b|you(?:&rsquo;|')ll get|guarantee|advice|\bcovered\.|\bnot covered\b(?! *:)/i);
  assert.match(guidedAnswers[3], /can&rsquo;t confirm cancellation terms[\s\S]*doesn&rsquo;t mean there are none/);
  assert.doesNotMatch(guidedDemo, /Broken wrist|Days in hospital/);
});
test("Guided and unavailable use only static fixed topics, with immediate keyboard selection and an honest cited source", () => {
  assert.match(fullDemo, /return mode === "legacy" \? <LegacyLandingDemo \/> : <GuidedLandingDemo \/>/);
  assert.match(css, /\.landing-demo\.landing-guided-demo \{ grid-template-areas: "chat" "source" "picks"; gap: var\(--sp-3\); \}/);
  assert.doesNotMatch(guidedView, /aria-live="polite" key=/);
  assert.match(guidedView, /data-stage="result" data-instant=""/);
  assert.match(guidedView, /role="tablist" aria-label="Try a policy topic"/);
  assert.match(guidedView, /role="tab"[^>]*aria-selected=\{x\.id === q\.id\}/);
  assert.match(guidedView, /role="tabpanel"[^>]*aria-live="polite">/);
  assert.match(guidedView, /tabIndex=\{x\.id === q\.id \? 0 : -1\}/);
  assert.match(guidedView, /e\.key === "ArrowRight"[\s\S]*e\.key === "ArrowLeft"[\s\S]*e\.key === "Home"[\s\S]*e\.key === "End"/);
  assert.match(guidedView, /document\.getElementById\(.*\)\?\.focus\(\)/);
  assert.match(guidedView, /\{excerpt && <div key=\{q\.id\} className="landing-source-stack">/);
  assert.match(guidedView, /!excerpt && <div className="landing-source-missing"/);
  assert.doesNotMatch(guidedView, /landing-demo-composer|landing-play-demo|requestAnimationFrame|fetch\(|IntersectionObserver|<input|<textarea|<form/);
  assert.match(page, /Fictional examples, not a live policy lookup/);
  assert.match(page, /Guided beta\. Open-ended chat and claim estimates aren’t available/);
  assert.match(page, /Policy checks are temporarily unavailable/);
  assert.match(page, /guided \? <LandingProductPreview guided \/> : <LandingProductPreview \/>/);
  const guidedHero = outcomes.slice(outcomes.indexOf("if (guided) return"), outcomes.indexOf("\n  return <figure"));
  assert.match(guidedHero, /<strong>Critical illness<\/strong>/);
  assert.match(guidedHero, /<strong>Named illnesses<\/strong><span>in the policy<\/span>/);
  assert.match(guidedHero, /As listed in the schedule\./);
  assert.match(guidedHero, /Harbourline CI Protect<br \/><b>Policy schedule · Page 1<\/b>/);
  assert.match(guidedHero, /Illustration · invented details/);
  assert.doesNotMatch(guidedHero, /HospitalCash|HospitalCare|Hospital cash|From day 2|30 days a year|[$€£¥]/);
});

console.log(`landing motion: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
