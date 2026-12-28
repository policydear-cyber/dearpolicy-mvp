/** What the Documents card says for a document flagged for review (policies.needs_review), worded from its stored
 * review_reason (lib/rag/ingest.ts writes it as "; "-joined parts). Before, every flag showed "DearPolicy couldn't find
 * the page some details in this document came from", which is true only for amounts not source-verified; a search index
 * that failed or benefit rules not read showed the same words (new-household score round 4, 15 Dec).
 *
 * Parts another line on the card already says are left out here: a printed name not linked to anyone (the "Who is
 * this?" picker), pages or amounts not checked against the page image and a read in part (the pages and read-in-part
 * notes, from processing_message). Benefit rules not read get a note the page drops where the "Benefits not read yet"
 * status shows. A part this file does not know, or a flag with no reason, keeps the old sentence, so nothing flagged ever
 * goes unsaid. Pure. */
/** `step` is the owner's next step ("Reading it again…"); the page shows it only to the owner, and a member reads who
 * can act instead (new-household score round 8). */
export type ReviewNote = { key: string; title: string; what: string; step?: string };

const PAGE_NOT_FOUND: ReviewNote = {
  key: "source",
  title: "Details to check",
  what: "This document has details that still need checking. The saved reading doesn’t say exactly why. Check the original policy before relying on those details.",
};

/** Cover amounts not source-verified: the page was found, the figure on it didn't match word for word (TE2 round 80 #5:
 * "couldn't find the page" was said of a page that was there). Same key, so it is never said twice with the fallback. */
const NOT_CHECKED_WORD_FOR_WORD: ReviewNote = {
  key: "source",
  title: "Details to check",
  what: "Some cover details still need checking against the policy pages. Until confirmed, those details are not used in answers. This does not mean you have no cover.",
  step: "Use Read again to try once more. If the details still need checking, try the insurer’s original PDF if available or ask your insurer.",
};

// Each part as ingest writes it, whole (`whole`), so what is left once every known part is taken out is a part this file
// does not know: that keeps the old sentence too (Test engineer, PR 842).
const PARTS: { whole: RegExp; note: ReviewNote | null }[] = [
  // "extracted " and "to a family profile" are left out by the recount after a name is linked (lib/policies/name-dismissals.ts).
  { whole: /\d+ (?:extracted )?coverage items? could not be source-verified/gi, note: NOT_CHECKED_WORD_FOR_WORD },
  { whole: /The name on this document does not match a family profile, so it was linked to the profile it was uploaded to:.*?Check this is the right person/gis, note: {
    key: "uploaded-for", title: "Check who this is for",
    what: "The name in this document doesn’t match anyone in Family, so it was kept with the person it was uploaded for. Check that’s the right person.",
  } },
  { whole: /The people this document was read as covering are not named in it, so it was kept with the profile it was uploaded to\. Check this is the right person/gi, note: {
    key: "uploaded-for-unnamed", title: "Check who this is for",
    what: "This document doesn’t say who it covers, so it was kept with the person it was uploaded for. Check that’s the right person.",
  } },
  { whole: /The people this document was read as covering are not named in it; it was linked to the one family member whose name it prints\. Check this is the right person/gi, note: {
    key: "printed-name", title: "Check who this is for",
    // It prints one family member's name but not as the insured, so "aren't named" read as a contradiction (TE2 round 145 #2).
    what: "This document doesn’t say who it covers, so it was linked to the one person in Family whose name it prints. Check that’s the right person.",
  } },
  // A pet or other animal policy (lib/documents/non-person-insured.ts): its cover is nobody's own (TE2 on #1331: the card said
  // "couldn't find the page some details … came from", the wrong reason).
  { whole: /This document insures an animal, not a person, so its cover is not shown as anyone's own\. It was kept with the profile it was uploaded to/gi, note: {
    key: "animal", title: "Cover for an animal",
    what: "This document insures an animal, not a person, so its cover isn’t shown as anyone’s own. It was kept with the person it was uploaded for.",
  } },
  { whole: /Semantic search could not be built for this document[^;]*/gi, note: {
    key: "search", title: "Search for this document is limited",
    what: "Answers about it match its exact words for now.", step: "Reading it again can fix this.",
  } },
  // Benefit rules not read: the card's status says "Benefits not read yet" only on some paths, so this note is given and
  // the page leaves it out where that status shows (`BENEFITS_NOTE_KEY`).
  { whole: /DearPolicy could not finish reading this document's benefit rules[^;]*/gi, note: {
    key: "benefits", title: "Benefits not read yet",
    // The title says it; the line only adds what to do (value audit, 16 Dec).
    what: "", step: "Reading it again can try once more.",
  } },
  // Said elsewhere on the card: nothing more here.
  { whole: /\d+ named insured (?:person is|people are) not linked(?: to a family profile)?/gi, note: null },
  { whole: /(?:Some amounts on )?(?:Pages?|pages?) [\d, ]+ could not be checked against the page image/gi, note: null },
  { whole: /DearPolicy has not finished reading who this document covers and its cover amounts; it will try again automatically/gi, note: null },
  { whole: /DearPolicy could not finish reading who this document covers and its cover amounts; use Read again to try once more/gi, note: null },
];

export const BENEFITS_NOTE_KEY = "benefits";

export function reviewNotes(reason: string | null | undefined): ReviewNote[] {
  // Each known part is taken out whole, not split on "; ": a part can itself hold "; " (names joined that way, the
  // read-in-part parts). Anything left over is a part this file doesn't know, and keeps the old sentence.
  let rest = (reason ?? "").trim();
  if (!rest) return [PAGE_NOT_FOUND];
  const notes: ReviewNote[] = [];
  const add = (note: ReviewNote | null) => { if (note && !notes.some((n) => n.key === note.key)) notes.push(note); };
  for (const part of PARTS) {
    part.whole.lastIndex = 0;
    if (part.whole.test(rest)) { add(part.note); part.whole.lastIndex = 0; rest = rest.replace(part.whole, " "); }
  }
  if (/[\p{L}\p{N}]/u.test(rest.replace(/[;.\s]+/g, " "))) add(PAGE_NOT_FOUND);
  return notes;
}
