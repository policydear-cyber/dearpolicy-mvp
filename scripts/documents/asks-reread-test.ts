/**
 * Documents: a card whose own words ask for a re-read shows Read again in its row without opening Details
 * (new-household score round 17: after #876 a "Benefits not read yet" card said "Reading it again can try once more"
 * while Read again sat under Details). Fully read cards keep it under Details; cards with their own in-card button are
 * left alone. Pure function, no network, no model.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { asksReread, type RereadCard } from "@/lib/documents/asks-reread";
import * as errors from "@/lib/documents/processing-errors";

const BENEFITS = "DearPolicy could not finish reading this document's benefit rules, so they are not used yet";
const SEARCH = "Semantic search could not be built for this document, so questions about it rely on keyword matching until it is re-analysed";
const card = (over: Partial<RereadCard> = {}): RereadCard => ({ processing_status: "ready", processing_message: "Ready.", processing_error: null, needs_review: false, review_reason: null, benefits: null, benefitsNotReadShown: false, ...over });

test("a fully read card keeps Read again under Details", () => {
  assert.equal(asksReread(card()), false);
  assert.equal(asksReread(card({ benefits: { state: "done" } })), false);
  // A review note with no step (who it is for) is not a re-read ask.
  assert.equal(asksReread(card({ needs_review: true, review_reason: "The people this document was read as covering are not named in it, so it was kept with the profile it was uploaded to. Check this is the right person" })), false);
});

test("the card's words ask for a re-read: Read again shows in the row", () => {
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS })), true, "benefits note with its step");
  assert.equal(asksReread(card({ needs_review: true, review_reason: SEARCH })), true, "search note with its step");
  assert.equal(asksReread(card({ benefits: { state: "failed", reason: "Use Read again to try once more." }, benefitsNotReadShown: true })), true, "benefits reason naming Read again");
  assert.equal(asksReread(card({ processing_message: "Read in part. Some amounts in it could not be checked against the page they came from, so they are not used." })), true, "read in part");
});

test("no ask, or the card already carries its own button: not doubled in the row", () => {
  // Benefits note left out because the status says "Benefits not read yet" and its reason names no Read again.
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS, benefits: { state: "failed", reason: null }, benefitsNotReadShown: true })), false);
  assert.equal(asksReread(card({ benefits: { state: "backed_off", reason: null }, benefitsNotReadShown: true })), false, "tries again on its own");
  // Benefits being read now: the note waits, nothing to press.
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS, benefits: { state: "reading" } })), false);
  // In-card buttons: pages not read, pages couldn't be read, cover reading final.
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS, processing_message: "Ready. Page 3 could not be read, so anything printed only there is not available." })), false);
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS, processing_message: "Ready. Page 2 is a scanned page that has not been read yet, so anything printed only there is not available." })), false);
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS, processing_message: errors.DOCUMENT_READ_IN_PART_FINAL_MESSAGE })), false);
  // Cover reading still to retry on its own: nothing to press, and its review notes are not shown.
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS, processing_message: errors.DOCUMENT_READ_IN_PART_MESSAGE })), false);
  // Not ready, or a processing error: the failed card has its own "Try reading it again".
  assert.equal(asksReread(card({ processing_status: "failed", needs_review: true, review_reason: BENEFITS })), false);
  assert.equal(asksReread(card({ needs_review: true, review_reason: BENEFITS, processing_error: "x" })), false);
  assert.equal(asksReread(card({ processing_error: "x", processing_message: "Read in part. Some amounts in it could not be checked against the page they came from, so they are not used." })), false);
  assert.equal(asksReread(card({ processing_error: "x", benefits: { state: "failed", reason: "Use Read again to try once more." }, benefitsNotReadShown: true })), false);
});

test("the Documents row uses it beside Details", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /policy\.processing_status === "ready" && \(manageOpen\(policy\) \|\| cardAsksReread\(policy\)\) && <button type="button" className="mini-button" data-testid="read-again-row"/);
  assert.match(page, /const cardAsksReread = \(p: Policy\) => !isProcessing\(p\) && asksReread\(\{ \.\.\.p, benefits: benefitReading\[p\.id\] \?\? null, benefitsNotReadShown: benefitsNotReadShown\(p\) \}\);/);
});
