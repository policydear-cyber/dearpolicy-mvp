/** What the Documents card says for a document flagged for review (policies.needs_review), worded from its stored
 * review_reason (lib/rag/ingest.ts writes it as "; "-joined parts). Before, every flag showed "DearPolicy couldn't find
 * the page some details in this document came from", which is true only for amounts not source-verified; a search index
 * that failed or benefit rules not read showed the same words (new-household score round 4, 15 Dec).
 *
 * Parts another line on the card already says are left out here: a printed name not linked to anyone (the "Who is
 * this?" picker), pages or amounts not checked against the page image and a read in part (the pages and read-in-part
 * notes, from processing_message), and benefit rules not read (the "Benefits not read yet" status). A reason this file
 * does not know at all, or a flag with no reason, keeps the old sentence, so nothing flagged ever goes unsaid. Pure. */
export type ReviewNote = { key: string; title: string; what: string };

const PAGE_NOT_FOUND: ReviewNote = {
  key: "source",
  title: "Some details not used yet",
  what: "DearPolicy couldn’t find the page some details in this document came from, so it doesn’t use those details in answers yet.",
};

const PARTS: { test: RegExp; note: ReviewNote | null }[] = [
  { test: /could not be source-verified/i, note: PAGE_NOT_FOUND },
  { test: /does not match a family profile, so it was linked to the profile it was uploaded to/i, note: {
    key: "uploaded-for", title: "Check who this is for",
    what: "The name in this document doesn’t match anyone in Family, so it was kept with the person it was uploaded for. Check that’s the right person.",
  } },
  { test: /not named in it, so it was kept with the profile it was uploaded to/i, note: {
    key: "uploaded-for-unnamed", title: "Check who this is for",
    what: "This document doesn’t say who it covers, so it was kept with the person it was uploaded for. Check that’s the right person.",
  } },
  { test: /linked to the one family member whose name it prints/i, note: {
    key: "printed-name", title: "Check who this is for",
    what: "The people this document covers aren’t named in it, so it was linked to the family member whose name it prints. Check that’s the right person.",
  } },
  { test: /Semantic search could not be built/i, note: {
    key: "search", title: "Search for this document is limited",
    what: "Answers about it match its exact words for now. Reading it again can fix this.",
  } },
  // Said elsewhere on the card: nothing more here.
  { test: /not linked to a family profile/i, note: null },
  { test: /could not be checked against the page image/i, note: null },
  { test: /finish reading who this document covers|has not finished reading who this document covers/i, note: null },
  { test: /could not finish reading this document's benefit rules/i, note: null },
];

export function reviewNotes(reason: string | null | undefined): ReviewNote[] {
  // Matched against the whole reason, not split on "; ": a part can itself hold "; " (the names a document was kept
  // with are joined that way). A reason none of the known parts matches keeps the old sentence.
  const text = (reason ?? "").trim();
  const known = PARTS.filter((p) => p.test.test(text));
  if (!known.length) return [PAGE_NOT_FOUND];
  const notes: ReviewNote[] = [];
  for (const { note } of known) if (note && !notes.some((n) => n.key === note.key)) notes.push(note);
  return notes;
}
