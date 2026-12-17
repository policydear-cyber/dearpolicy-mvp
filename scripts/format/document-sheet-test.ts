/** Documents and policy folders: each document's small policy sheet is coloured by the kind its own name says (the same
 * colours as Home and Coverage), and on a phone a folder's "All documents added" / "Not finished" pill sits under its
 * name instead of being cut to the icon column. Source checks on the markup and app/globals.css.
 *   node --import tsx scripts/format/document-sheet-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coverSheet } from "@/components/cover-kinds";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const css = readFileSync("app/globals.css", "utf8");
const page = readFileSync("app/policies/page.tsx", "utf8");
const folders = readFileSync("components/policy-folders.tsx", "utf8");

test("a document's sheet takes the kind of its own name; a name that places none stays plain", () => {
  assert.match(page, /<div className="policy-logo" data-card=\{coverSheet\(documentName\(policy\), documentName\(policy\)\)\.card\}>/);
  assert.match(folders, /<div className="policy-logo" data-card=\{coverSheet\(title, title\)\.card\}>/);
  assert.equal(coverSheet("Harbour Travel Single Trip", "Harbour Travel Single Trip").card, "travel");
  assert.equal(coverSheet("Harbour Plan A", "Harbour Plan A").card, "other");
});

test("every kind maps to its own colour token, and the band uses it with the plain grey as fallback", () => {
  for (const k of ["hospital", "cash", "death", "ci", "disability", "accident", "travel", "property"])
    assert.match(css, new RegExp(`\\.policy-logo\\[data-card="${k}"\\] \\{ --cover: var\\(--cover-${k}\\); \\}`));
  assert.match(css, /\.document-card \.policy-logo\[data-card\]:not\(:empty\), \.folder-card \.policy-logo\[data-card\]:not\(:empty\) \{\s*background: linear-gradient\(var\(--cover, var\(--cover-other\)\)/);
});

test("on a phone a folder's status pill sits under its name, upright; a document's state drops its joining dot", () => {
  assert.match(css, /\.policy-folder \.document-head > \.status \{ font-style: normal; display: inline-flex;/);
  const i = css.lastIndexOf(".policy-folder .document-head > .status { grid-column: 2; justify-self: start; }");
  assert.ok(i > 0 && css.lastIndexOf("@media (max-width: 760px)", i) > css.lastIndexOf("}\n}", i), "inside a phone block");
  assert.match(folders, /<span className="folder-doc-sep" aria-hidden="true"> · <\/span>/);
});

test("a folder shows no \"Not finished\" pill: the question below says it, and a member can't answer it (TE2 round 49 #5)", () => {
  assert.doesNotMatch(folders, /"Not finished"/);
  assert.match(folders, /\{folder\.complete && <em className="status ready" data-testid="folder-status"><Icon name="check"\/> All documents added<\/em>\}/);
});

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
if (failures.length) process.exit(1);
