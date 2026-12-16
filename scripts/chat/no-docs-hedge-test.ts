/**
 * TE round 16, item 2: "There are no policies on file for Jun Hao yet." was followed by "DearPolicy could not check every
 * part of your documents for this, so this is not a finding that it is missing." With nothing on file for anyone asked
 * about there was nothing to check, so the answer carries no review note (the page shows the note only when one is
 * carried and incomplete). Source-pinned: the branch runs inside the database-backed workflow; the real route is checked
 * on a local stack by the Test engineer.
 *   node --import tsx scripts/chat/no-docs-hedge-test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync("lib/chat/workflow.ts", "utf8");
const page = readFileSync("app/chat/page.tsx", "utf8");
// Dropped only when no person asked about has a document that was read (none at all, or each still being read, locked
// or unreadable: TE2 round 19, item 7), in the no-readable-policies branch.
assert.match(workflow, /noPolicies=context\.people\.length\?context\.people\.map\(p=>noPoliciesSentence\(p,docs\.get\(p\.id\)\?\?\[\]\)\)\.join\(" "\):noPolicies;\n(?:[^\n]*\n){4}\s*if\(context\.people\.length&&context\.people\.every\(p=>!\(docs\.get\(p\.id\)\?\?\[\]\)\.some\(d=>d\.status==="ready"\)\)\)delete answer\.reviewCoverage;/);
// Nothing after it gives the answer a review note again.
const after = workflow.slice(workflow.indexOf("delete answer.reviewCoverage;"));
assert.doesNotMatch(after, /answer\.reviewCoverage=/);
// The page shows the hedge only for a carried, incomplete review.
assert.match(page, /\{message\.answer\?\.reviewCoverage&&!message\.answer\.reviewCoverage\.complete\?<div className="review-coverage partial"/);
// A locked or unread document's own step replaces "upload it and ask again"; with only app screenshots it stays (#904).
assert.match(workflow, /answer\.summary=\(otherPapers\.some\(line=>!\/a summary from the app, not a policy document\/\.test\(line\)\)\?answer\.summary\.replace\(/);
console.log("no-docs hedge: 4 passed, 0 failed");
