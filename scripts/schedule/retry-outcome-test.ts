/** Benefits page "Try again" says what it did (new-household score round 19). Pure function and source pins. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { retryOutcome, retryOutcomeText } from "@/lib/schedule/retry-outcome";

test("outcome: read now says nothing; ran but unread says it tried; never started says so", () => {
  assert.equal(retryOutcome(true, false), null);
  assert.equal(retryOutcome(false, false), null);
  assert.equal(retryOutcome(true, true), "still_unread");
  assert.equal(retryOutcome(false, true), "not_started");
  assert.equal(retryOutcomeText("still_unread", 1), "Tried again, and it still couldn’t be read.");
  assert.equal(retryOutcomeText("still_unread", 0), "Tried again, and they still couldn’t be read.", "the plural 'Some documents' message");
  assert.equal(retryOutcomeText("still_unread", 3), "Tried again, and they still couldn’t be read.");
  assert.match(retryOutcomeText("not_started", 1), /didn’t start/);
  // Never a promise a failed read may not keep.
  for (const t of [retryOutcomeText("still_unread", 1), retryOutcomeText("still_unread", 2), retryOutcomeText("not_started", 1)]) assert.doesNotMatch(t, /on its own|automatically/);
});

test("the Benefits page sets it after each Try again and shows it in both stalled messages", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /if\(response\.ok\)started=true;/);
  assert.match(page, /setRetried\(retryOutcome\(started,unread\)\);/);
  assert.match(page, /if\(!unread\)\{setReadStalled\(false\);setRetried\(null\);\}/);
  assert.equal(page.split('data-testid="retry-result"').length - 1, 2);
  assert.match(page, /retryOutcomeText\(retried,stuck\.length\)/);
  assert.match(page, /retryOutcomeText\(retried,0\)/);
});
