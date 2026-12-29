/** The Documents card for a document flagged for review says what was flagged (lib/documents/review-note.ts): the reason
 * strings are the ones lib/rag/ingest.ts stores, quoted from it. A reason another line on the card already says adds
 * nothing; an unknown reason or none keeps the old sentence (new-household score round 4, 15 Dec). Pure, no network.
 *   node --import tsx scripts/documents/review-note-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reviewNotes } from "@/lib/documents/review-note";
import { stepBesideLink, stepForMember } from "@/lib/policies/member-step";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const keys = (r: string | null) => reviewNotes(r).map((n) => n.key);

const ingest = readFileSync("lib/rag/ingest.ts", "utf8");
const BENEFIT = "DearPolicy could not finish reading this document's benefit rules, so its amounts are not on the Benefits page yet";
const SEARCH = "Semantic search could not be built for this document, so questions about it rely on keyword matching until it is re-analysed";

test("the reason strings tested here are still the ones ingest stores", () => {
  assert.ok(ingest.includes(BENEFIT.replace("document's", "document''s")), "benefit rules");
  assert.ok(ingest.includes(SEARCH), "search");
  for (const s of ["could not be source-verified", "linked to the profile it was uploaded to", "kept with the profile it was uploaded to",
    "linked to the one family member whose name it prints", "does not match a family profile, so it was linked to the profile it was uploaded to", "not named in it, so it was kept with the profile it was uploaded to", "not linked to a family profile", "could not be checked against the page image",
    "could not finish reading who this document covers", "has not finished reading who this document covers"]) assert.ok(ingest.includes(s), s);
});
test("benefit rules not read (the local-stack case, and a live model error): its own note, never 'couldn't find the page'", () => {
  assert.deepEqual(keys(BENEFIT), ["benefits"]);
  assert.equal(reviewNotes(BENEFIT)[0].title, "Benefits not read yet");
  assert.equal(reviewNotes(BENEFIT)[0].step, "Reading it again can try once more.");
});
test("an unknown part beside a known one still keeps the old sentence (Test engineer, PR 842)", () => {
  assert.deepEqual(keys(`${BENEFIT}; Something new went wrong`), ["benefits", "source"]);
  assert.deepEqual(keys(`${SEARCH}; Something new went wrong`), ["search", "source"]);
  // Read-in-part parts hold "; " themselves and leave nothing over.
  assert.deepEqual(keys("DearPolicy could not finish reading who this document covers and its cover amounts; use Read again to try once more"), []);
  assert.deepEqual(keys("DearPolicy has not finished reading who this document covers and its cover amounts; it will try again automatically"), []);
  assert.deepEqual(keys("Some amounts on pages 2, 3 could not be checked against the page image; Page 4 could not be checked against the page image"), []);
});
test("a search index that failed says so, never that a page wasn't found", () => {
  assert.deepEqual(keys(SEARCH), ["search"]);
  assert.match(reviewNotes(SEARCH)[0].what, /exact words/);
});
test("amounts not source-verified say the figure couldn't be checked word for word, never that the page wasn't found (TE2 round 80 #5)", () => {
  assert.deepEqual(keys("2 extracted coverage items could not be source-verified"), ["source"]);
  const [note] = reviewNotes("1 coverage item could not be source-verified");
  assert.equal(note.what, "Some cover details still need checking against the policy pages. Until confirmed, those details are not used in answers. This does not mean you have no cover.");
  assert.doesNotMatch(note.what, /find the page/);
  // With an unknown part beside it, still one note.
  assert.equal(reviewNotes("1 coverage item could not be source-verified; Something new went wrong").length, 1);
});
test("kept with the uploaded-for person: asks to check the person, even with names joined by '; '", () => {
  assert.deepEqual(keys("The name on this document does not match a family profile, so it was linked to the profile it was uploaded to: Tan Wei Ming; Lee Mei Ling. Check this is the right person"), ["uploaded-for"]);
  // Not named at all (Critic, PR 842): never "the name doesn't match anyone in Family".
  const unnamed = reviewNotes("The people this document was read as covering are not named in it, so it was kept with the profile it was uploaded to. Check this is the right person");
  assert.deepEqual(unnamed.map((n) => n.key), ["uploaded-for-unnamed"]);
  assert.match(unnamed[0].what, /doesn’t say who it covers/);
  assert.doesNotMatch(unnamed[0].what, /doesn’t match anyone/);
  assert.deepEqual(keys("The people this document was read as covering are not named in it; it was linked to the one family member whose name it prints. Check this is the right person"), ["printed-name"]);
  // It prints a family member's name, so the note never says the people "aren't named" (TE2 round 145 #2).
  const printed = reviewNotes("The people this document was read as covering are not named in it; it was linked to the one family member whose name it prints. Check this is the right person");
  assert.equal(printed[0].what, "This document doesn’t say who it covers, so it was linked to the one person in Family whose name it prints. Check that’s the right person.");
  assert.doesNotMatch(printed[0].what, /aren’t named/);
});
test("parts said elsewhere on the card add nothing; several parts each say theirs once", () => {
  assert.deepEqual(keys("1 named insured person is not linked to a family profile"), []);
  assert.deepEqual(keys("Pages 2, 3 could not be checked against the page image"), []);
  assert.deepEqual(keys(`1 extracted coverage item could not be source-verified; ${SEARCH}; ${BENEFIT}`), ["source", "search", "benefits"]);
  assert.deepEqual(keys("2 named insured people are not linked to a family profile"), []);
});
test("the recount's shorter forms after a name is linked (lib/policies/name-dismissals.ts) match too (Test engineer, PR 842)", () => {
  const dismissals = readFileSync("lib/policies/name-dismissals.ts", "utf8");
  assert.ok(dismissals.includes("named insured ${unmatched === 1 ? \"person is\" : \"people are\"} not linked`"));
  assert.ok(dismissals.includes("coverage item${unverified === 1 ? \"\" : \"s\"} could not be source-verified`"));
  assert.deepEqual(keys("1 named insured person is not linked"), []);
  assert.deepEqual(keys("1 named insured person is not linked; 2 coverage items could not be source-verified"), ["source"]);
});
test("an unknown reason or none keeps the old sentence: nothing flagged goes unsaid", () => {
  assert.deepEqual(keys(null), ["source"]);
  assert.deepEqual(keys(""), ["source"]);
  assert.deepEqual(keys("Something new went wrong"), ["source"]);
  assert.doesNotMatch(reviewNotes("Something new went wrong")[0].what, /find the page|amounts not used|no cover/i);
  assert.match(reviewNotes("Something new went wrong")[0].what, /doesn’t say exactly why/);
  assert.match(reviewNotes("1 coverage item could not be source-verified")[0].step!, /Read again/);
});
test("the Documents card renders these notes, not one fixed sentence", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.ok(page.includes("reviewNotes(policy.review_reason).filter((note) => note.key !== BENEFITS_NOTE_KEY || !policy.not_insurance && !benefitsNotReadShown(policy) && !benefitsBeingRead(policy)).map((note) =>"));
  // While its benefits are being read, the card says so, never an earlier "couldn't finish" beside it (round 11).
  assert.ok(page.includes('const benefitsBeingRead = (p: Policy) => { const b = benefitReading[p.id]; return !!b && b.state !== "failed" && b.state !== "backed_off"; };'));
  // The status and the note use one test, so benefit rules not read are said exactly once.
  assert.ok(page.includes("if (benefitsNotReadShown(policy)) return"));
  assert.ok(!page.includes("<b>Some details not used yet</b>"));
});

test("a note's read-again step is the owner's: a member reads who can act; the not-fully-read step names the owner too (round 8)", () => {
  for (const key of ["search", "benefits"]) {
    const n = reviewNotes(key === "search" ? SEARCH : BENEFIT).find((x) => x.key === key)!;
    assert.ok(n.step && /^Reading it again/.test(n.step), `${key}: the step is kept apart`);
    assert.doesNotMatch(n.what, /Reading it again/, `${key}: no step in what`);
  }
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.ok(page.includes('<span>{[note.what, note.step ? (canManage ? note.step : "Only the household owner can read it again.") : ""].filter(Boolean).join(" ")}</span>'));
  assert.equal(stepForMember("One of Ann’s documents was not fully read, so cover in it may be missing here. Documents shows which and what to do."), "One of Ann’s documents was not fully read, so cover in it may be missing here. The household owner can see which and what to do on Documents.");
  assert.equal(stepForMember("Some amounts in one of Ann’s documents couldn’t be confirmed against the page itself, so they are left out of answers. Documents shows which."), "Some amounts in one of Ann’s documents couldn’t be confirmed against the page itself, so they are left out of answers. The household owner can see which on Documents.");
  const notFully = readFileSync("lib/policies/not-fully-read.ts", "utf8");
  assert.ok(notFully.includes("Documents shows which and what to do.") && notFully.includes("Documents shows which.`"), "the server's sentences stepForMember rewrites are still the ones it writes");
  assert.ok(readFileSync("components/home-not-found.tsx", "utf8").includes("{stepBesideLink(note,canManage)}"));
  assert.ok(readFileSync("app/coverage/page.tsx", "utf8").includes("{stepBesideLink(data.notFullyRead,canManage)}"));
  // Beside its "Open Documents" link the owner's "Documents shows which…" only repeats the link; a member still reads who acts (TE2 round 30 #9).
  assert.equal(stepBesideLink("One of Ann’s documents was not fully read, so cover in it may be missing here. Documents shows which and what to do. Some amounts in one other document couldn’t be confirmed against the page itself.", true), "One of Ann’s documents was not fully read, so cover in it may be missing here. Some amounts in one other document couldn’t be confirmed against the page itself.");
  assert.equal(stepBesideLink("Some amounts in one of Ann’s documents couldn’t be confirmed against the page itself, so they are left out of answers. Documents shows which.", true), "Some amounts in one of Ann’s documents couldn’t be confirmed against the page itself, so they are left out of answers.");
  assert.equal(stepBesideLink("One of Ann’s documents was not fully read, so cover in it may be missing here. Documents shows which and what to do.", false), "One of Ann’s documents was not fully read, so cover in it may be missing here. The household owner can see which and what to do on Documents.");
});

test("an animal's policy says why its cover is nobody's own, never \"couldn't find the page\" (TE2 on #1331)", () => {
  const pet = "This document insures an animal, not a person, so its cover is not shown as anyone's own. It was kept with the profile it was uploaded to";
  assert.deepEqual(reviewNotes(pet).map((n) => n.key), ["animal"]);
  assert.ok(!reviewNotes(pet).some((n) => /couldn.t find the page/.test(n.what)));
  assert.deepEqual(reviewNotes("2 coverage items could not be source-verified; " + pet).map((n) => n.key), ["source", "animal"]);
});

if (failures.length) { console.error(failures.join("\n")); console.error(`review-note: ${passed} passed, ${failures.length} failed`); process.exit(1); }
console.log(`review-note: ${passed} passed`);
