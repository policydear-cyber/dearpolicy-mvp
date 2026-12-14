/** Coverage on a phone (<= 720px): a benefit's name and conditions take the full row width, and its amount and page link
 * sit on a line under it, never in a column beside it that squeezed the name to a few words a line (launch roadmap,
 * 14 Dec). Source checks on app/globals.css; the last phone rule for each cell decides.
 *   node --import tsx scripts/format/coverage-phone-rows-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const css = readFileSync("app/globals.css", "utf8");
const last = (re: RegExp) => { const all = [...css.matchAll(new RegExp(re.source, "g"))]; return all.at(-1)?.[0] ?? ""; };

test("table rows: the name spans the row; amount and page share the line under it", () => {
  assert.match(last(/\.cov-table td\.b \{[^}]*\}/), /grid-column: 1 \/ -1; grid-row: 1;/);
  assert.match(last(/\.cov-table td\.v \{[^}]*\}/), /grid-column: 1; grid-row: 2; max-width: none;/);
  assert.match(last(/\.cov-table td\.p \{[^}]*\}/), /grid-column: 2; grid-row: 2;/);
});

test("key rows: the same layout by grid areas", () => {
  assert.match(last(/\.cov-key li \{ grid-template-columns[^}]*\}/), /grid-template-areas: "b b" "v pg";/);
  assert.match(last(/\.cov-key li \.v \{[^}]*\}/), /max-width: none;/);
});

test("on a phone the page link is a 44px target", () => {
  assert.match(css, /\.cov-table td\.p \.pg, \.cov-key li \.pg \{ min-height: 44px; min-width: 44px;/);
});

test("on a phone the cover header's page link is a 44px target too, inside the phone block, after its 32px rule", () => {
  const rule = ".cov-cover-head .pg { min-height: 44px; min-width: 44px; justify-content: flex-start; }";
  const i = css.lastIndexOf(rule);
  assert.ok(i > 0, "rule present");
  const media = css.lastIndexOf("@media (max-width: 720px)", i);
  assert.ok(media > 0 && !css.slice(media, i).includes("}\n}"), "inside a phone media block");
  assert.ok(i > css.lastIndexOf(".cov-cover-head .pg { font-size: var(--fs-sm); min-height: 32px;"), "after the 32px rule, so it wins");
});

test("on a phone the cover header's premium wraps as one line under the sum, never a narrow column beside it", () => {
  const rule = ".cov-cover-head .cov-si { display: flex; flex-wrap: wrap; align-items: center;";
  const i = css.lastIndexOf(rule);
  assert.ok(i > 0, "rule present");
  const media = css.lastIndexOf("@media (max-width: 720px)", i);
  assert.ok(media > 0 && !css.slice(media, i).includes("}\n}"), "inside a phone media block");
  assert.ok(i > css.lastIndexOf(".cov-si { text-align: left; grid-template-columns: auto auto;"), "after the old two-column phone rule");
  assert.match(css, /\.cov-cover-head \.cov-si small \{ display: inline-flex; flex-wrap: wrap;/);
});

test("on a phone the unplaced-page links are 44px targets too, inside the phone block", () => {
  const rule = ".cov-unplaced-pages .pg { min-height: 44px; min-width: 44px;";
  const i = css.lastIndexOf(rule);
  assert.ok(i > 0, "rule present");
  const media = css.lastIndexOf("@media (max-width: 720px)", i);
  assert.ok(media > 0 && !css.slice(media, i).includes("}\n}"), "inside a phone media block");
});

test("the new rules sit inside the phone media query, after the old ones", () => {
  const i = css.lastIndexOf("grid-template-areas: \"b b\" \"v pg\"");
  const media = css.lastIndexOf("@media (max-width: 720px)", i);
  assert.ok(media > css.indexOf("grid-template-areas: \"b v\" \"b pg\""), "after the old phone rule");
  assert.ok(!css.slice(media, i).includes("}\n}"), "inside the same media block");
});

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
if (failures.length) process.exit(1);
