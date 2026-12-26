import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCHEDULE_JUMP_FROM, scheduleGroupId, scheduleJumpEntries } from "@/lib/policies/schedule-jump";

let passed = 0; const failures: string[] = [];
function test(name: string, run: () => void) { try { run(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } }
const g = (n: number) => Array.from({ length: n }, (_, i) => ({ insurer: i % 2 ? `Insurer ${i}` : null, heading: `Plan ${i}` }));

test("no list for a short page", () => {
  assert.equal(SCHEDULE_JUMP_FROM, 3);
  assert.deepEqual(scheduleJumpEntries(g(0), false), []);
  assert.deepEqual(scheduleJumpEntries(g(2), false), []);
});
test("one entry per group, in page order, from three groups", () => {
  const list = scheduleJumpEntries(g(3), false);
  assert.deepEqual(list.map((e) => e.id), ["policy-group-1", "policy-group-2", "policy-group-3"]);
  assert.deepEqual(list.map((e) => e.heading), ["Plan 0", "Plan 1", "Plan 2"]);
  assert.deepEqual(list.map((e) => e.insurer), [null, "Insurer 1", null]);
});
test("no list while a search narrows the page", () => { assert.deepEqual(scheduleJumpEntries(g(6), true), []); });
test("two groups with one heading still get their own anchor", () => {
  const list = scheduleJumpEntries([{ insurer: "A", heading: "Same" }, { insurer: "A", heading: "Same" }, { insurer: " ", heading: "Other" }], false);
  assert.equal(new Set(list.map((e) => e.id)).size, 3);
  assert.equal(list[2].insurer, null);
});
test("the page links each entry to the group that carries its anchor", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /groups\.map\(\(\[product,rows\],groupIndex\)=>\s*<section className="section schedule-group" key=\{product\} id=\{scheduleGroupId\(groupIndex\)\}>/);
  assert.match(page, /<details className="schedule-jump" data-testid="schedule-jump"><summary>Jump to a policy \(\{jump\.length\}\)<\/summary>/);
  assert.match(page, /<a className="text-link" href=\{`#\$\{j\.id\}`\}>\{j\.insurer\?`\$\{j\.insurer\}: `:""\}\{j\.heading\}<\/a>/);
  // The list is built from the same groups, in the same order, with the same heading the group shows.
  assert.match(page, /scheduleJumpEntries\(groups\.map\(\(\[product,rows\]\)=>\(\{insurer:shownInsurer\(rows\[0\]\.insurer\)\?\?null,heading:groupHeading\(groups,product\)\}\)\),search\.trim\(\)!==""\)/);
  assert.equal(scheduleGroupId(0), "policy-group-1");
});

test("a jump clears the sticky top bar on a computer", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\n\.schedule-group \{ scroll-margin-top: var\(--sp-4\); \}/);
  const wide = css.slice(css.indexOf("  .sidebar { position: sticky; top: 0; z-index: 40;"));
  assert.match(wide.slice(0, 600), /\n  \.schedule-group \{ scroll-margin-top: 10px; \}/);
  assert.match(css, /@media \(min-width: 901px\) \{ html:has\(\.app-shell\) \{ scroll-padding-block: 86px 8px; \} \}/, "96px in all");
});

test("each jump row is a 44px target", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\n\.schedule-jump li \{[^}]*min-height: 44px/);
  assert.match(css, /\n\.schedule-jump li a \{ flex: 1; display: flex; align-items: center; min-height: 44px; \}/);
});

console.log(`schedule-jump: ${passed} passed${failures.length ? `, ${failures.length} failed\n${failures.join("\n")}` : ""}`);
if (failures.length) process.exit(1);
