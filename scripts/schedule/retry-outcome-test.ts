/** Benefits page "Try again" says what it did (new-household score round 19). Pure function and source pins. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RETRY_OUTCOME_TEXT, retryOutcome } from "@/lib/schedule/retry-outcome";

test("outcome: read now says nothing; ran but unread says it tried; never started says so", () => {
  assert.equal(retryOutcome(true, false), null);
  assert.equal(retryOutcome(false, false), null);
  assert.equal(retryOutcome(true, true), "still_unread");
  assert.equal(retryOutcome(false, true), "not_started");
  assert.match(RETRY_OUTCOME_TEXT.still_unread, /^Tried again, and it still/);
  assert.match(RETRY_OUTCOME_TEXT.not_started, /didn’t start/);
  // Never a promise a failed read may not keep.
  for (const t of Object.values(RETRY_OUTCOME_TEXT)) assert.doesNotMatch(t, /on its own|automatically/);
});

test("the Benefits page sets it after each Try again and shows it in both stalled messages", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /if\(response\.ok\)started=true;/);
  assert.match(page, /setRetried\(retryOutcome\(started,unread\)\);/);
  assert.match(page, /if\(!unread\)\{setReadStalled\(false\);setRetried\(null\);\}/);
  assert.equal(page.split('data-testid="retry-result"').length - 1, 2);
});
