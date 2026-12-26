/** Scripted test: the controls the Live tester measured at 40px high on a phone (Coverage person tabs and "All N benefits" rows,
 * the "parts not in this summary" row, Learn shelf chips, the Yearly/Monthly toggle) are 44px, the size of a thumb. Source checks on
 * the style sheets. Page links ("p. 5") stay 24px by choice: 759 of them sit in dense rows on Coverage and 24px meets WCAG 2.2.
 *   npm run -s format:tap-target-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const rule = (css: string, selector: string) => {
  const found = css.split("\n").find((line) => line.startsWith(selector + " {"));
  assert.ok(found, `rule ${selector} exists`);
  return found;
};
const globals = readFileSync("app/globals.css", "utf8");
const coverage = readFileSync("components/benefit-table-coverage.tsx", "utf8");
const plans = readFileSync("components/plan-cards.css", "utf8");
const learn = readFileSync("components/learn/learn.css", "utf8");

test("T1 Coverage person tabs are 44px", () => { assert.match(rule(globals, ".cov-people a"), /min-height: 44px/); });
test("T2 Coverage 'All N benefits' rows are 44px", () => { assert.match(rule(globals, ".cov-all summary"), /min-height: 44px/); });
test("T3 the 'parts not in this summary' row is 44px and keeps its disclosure arrow", () => { const r = rule(globals, ".cov-unplaced summary"); assert.match(r, /min-height: 44px/); assert.doesNotMatch(r, /display: *(flex|grid)/, "a flex summary loses its arrow"); assert.doesNotMatch(r, /list-style/, "list-style removes the arrow"); });
test("T6 the Coverage person tabs are one scrolling row at every width, so the sticky bar stays 60px and the scroll margin clears it", () => {
  const bar = rule(globals, ".cov-people");
  assert.match(bar, /flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none/);
  assert.match(bar, /padding: var\(--sp-2\) var\(--sp-1\); scroll-padding-inline: 4px/);
  assert.match(globals, /\n\.cov-people a \{ flex: none; white-space: nowrap; \}/);
  assert.doesNotMatch(rule(globals, ".cov-people"), /flex-wrap: wrap/);
  assert.match(rule(globals, ".cov-person"), /scroll-margin-top: 56px/);
});
test("T7 a Coverage person tab is never wider than the bar: the name is cut, the count stays", () => {
  assert.match(globals, /\n\.cov-people a \{ max-width: calc\(100% - 8px\); \}/);
  assert.match(globals, /\n\.cov-people a \.cov-people-name \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: inherit; color: inherit; \}/);
  assert.match(globals, /\n\.cov-people a span:last-child \{ flex: none; \}/);
});
test("T8 on a computer the Coverage person tabs stick below the sticky top bar and a person lands below both", () => {
  const wide = globals.slice(globals.indexOf("  .sidebar { position: sticky; top: 0; z-index: 40;"));
  assert.match(wide.slice(0, 900), /\n  \.cov-people \{ top: 78px; \}\n  \.cov-person \{ scroll-margin-top: 64px; \}/);
  assert.match(globals, /@media \(min-width: 901px\) \{ html:has\(\.app-shell\) \{ scroll-padding-block: 86px 8px; \} \}/, "150px in all: the page keeps 86px clear");
});
test("T4 Learn shelf chips are 44px", () => { assert.match(rule(learn, ".learn-shelf-nav a"), /min-height: 44px/); });
test("T4b a Learn shelf chip says what its number counts, and stays on one line in the phone's scrolling row", () => {
  const page = readFileSync("app/learn/page.tsx", "utf8");
  assert.match(page, /\{group\.title\} <span>\{shelf\.length === 1 \? "1 guide" : `\$\{shelf\.length\} guides`\}<\/span><\/a>/);
  assert.ok(!/<span>\{shelf\.length\}<\/span>/.test(page), "never a bare number");
  assert.match(learn, /\.learn-shelf-nav \{ flex-wrap: nowrap; overflow-x: auto;[^}]*\}\n\s*\.learn-shelf-nav a \{ white-space: nowrap; \}/);
});
test("T5 the Yearly/Monthly toggle is 44px", () => { assert.match(rule(plans, ".plan-interval button"), /min-height: 44px/); });

test("T7 a person tab that takes keyboard focus is scrolled fully into view", () => {
  assert.match(coverage, /<a key=\{p\.id\} href=\{`#person-\$\{p\.id\}`\} onFocus=\{e=>e\.currentTarget\.scrollIntoView\(\{inline:"nearest",block:"nearest"\}\)\}>/);
});

const login = readFileSync("app/login/page.tsx", "utf8");
const signup = readFileSync("app/signup/SignupForm.tsx", "utf8");
test("T8 the Sign in and Sign up text links (Forgot your password, Create an account, Sign in) are 44px: the Live tester measured them at 19px", () => {
  assert.match(rule(globals, ".auth-links a"), /display: inline-flex; align-items: center; min-height: 44px/);
  assert.match(login, /<p className="auth-links"[^>]*>\s*<Link href="\/reset-password">Forgot your password\?<\/Link>/);
  assert.match(login, /<p className="auth-links">\s*New here\? <Link[^>]*>Create an account<\/Link>/);
  assert.match(signup, /<p className="auth-links"[^>]*>\s*Already have an account\? <Link[^>]*>Sign in<\/Link>/);
  assert.match(readFileSync("app/reset-password/page.tsx", "utf8"), /<p className="auth-links"[^>]*>\s*<Link href="\/login">Back to sign in<\/Link>/);
  assert.match(readFileSync("app/confirm/page.tsx", "utf8"), /<p className="auth-links"[^>]*>\s*<Link href="\/login">Go to sign in<\/Link>/);
});
test("T9 the footer links (Learn the basics, Sign in, Create an account) are 44px: the Live tester measured Sign in and Create an account at 41px", () => {
  const css = readFileSync("components/public/public-site.css", "utf8");
  assert.match(rule(css, ".public-footer-links a"), /display: inline-flex; align-items: center; min-height: 44px/);
  assert.match(rule(css, ".public-footer-links"), /display: flex; flex-wrap: wrap; align-items: center; gap: 0 var\(--sp-2\)/);
});
test("T10 the skip link (when focused) and 'Key terms A to Z' under the next guide are 44px: the Live tester measured them at 39px and 41px", () => {
  const pub = readFileSync("components/public/public-site.css", "utf8");
  assert.match(rule(pub, ".public-skip"), /display: inline-flex; align-items: center; min-height: 44px;/);
  assert.match(rule(pub, ".public-skip"), /left: -9999px/, "still off screen until focused");
  assert.match(rule(pub, ".public-skip"), /position: absolute;/, "a static skip link would sit visibly in the page");
  assert.match(pub, /\.public-skip:focus \{ left: 16px;/);
  assert.match(rule(learn, ".learn-next .note a.text-link"), /display: inline-flex; align-items: center; min-height: 44px; padding-block: 0;/);
});

test("T11 Documents 'What can I do?' on a partly read card is 44px and keeps its arrow (most cards now start folded)", () => { const r = rule(globals, ".accuracy-warning .warning-next summary"); assert.match(r, /min-height: 44px/); assert.doesNotMatch(r, /display: *(flex|grid)/, "a flex summary loses its arrow"); assert.doesNotMatch(r, /list-style/); });

test("T12 a button link inside a sentence keeps a 44px tap area without pushing its line taller (Family 'Add now')", () => {
  const r = globals.split("\n").map((l) => l.trim()).find((l) => l.startsWith(":is(p, li, small, .empty-row, .empty-card, .note, .lead) > button.text-link {")) ?? "";
  assert.ok(r, "rule exists (inside the phone tap-size block)");
  assert.match(r, /padding-block: var\(--sp-3\)/); assert.match(r, /margin-block: calc\(-1 \* var\(--sp-3\)\)/); assert.match(r, /min-height: 0/);
  assert.match(r, /position: relative/, "a later block can't paint over the lower half of the tap area");
  for (const sel of [".profile-missing button.text-link", ".document-person-filter button.text-link", ".matched-names button.text-link"]) assert.match(rule(globals, sel), /text-decoration: underline/, `${sel} reads as a link`);
});

test("T13 the declutter toggles (Home 'What this means' / 'Why no date?', Life stages, Who can sign in) are 44px open or closed, keep their arrow, and print open", () => {
  for (const sel of [".home-gaps-why summary, .home-date-why summary", ".life-nodates summary, .access-what summary"]) {
    const r = rule(globals, sel);
    assert.match(r, /min-height: 44px/);
    assert.doesNotMatch(r, /display: *(inline-)?(flex|grid)/, "a flex summary loses its arrow");
    assert.doesNotMatch(r, /list-style/, "list-style removes the arrow");
  }
  assert.doesNotMatch(globals, /\[open\] summary[^{]*\{[^}]*min-height: (?!44px)\d+px/, "an open toggle is never shorter than 44px");
  const print = globals.slice(globals.indexOf("/* The declutter folds print open"));
  for (const c of ["home-gaps-why", "home-date-why", "life-nodates", "access-what", "premium-left-out", "payment-records"]) assert.match(print.slice(0, 600), new RegExp(`\\.${c}[,)]`), `${c} prints open`);
  assert.match(print.slice(0, 600), /::details-content \{ content-visibility: visible; display: block; \}/);
});

console.log(`tap targets: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
