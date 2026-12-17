/** Whether a document is an amendment that sets a policy's sum insured to a new figure ("the sum insured is increased to
 * S$200,000 with effect from 1 January 2026"), so the figure it prints replaces the one on the policy's earlier schedule
 * (new-household score round 43 #1: an endorsement's cover and the schedule's old cover showed as two covers). Pure.
 *
 * All of: a page's heading (its first lines) calls the document an endorsement, alteration or amendment; a sentence sets the sum insured or assured
 * "to" a figure (increased, reduced, revised, changed, amended or altered to); and nothing says the figure is added on top
 * (additional, extra, top-up, supplementary, "in addition to"), which is a second cover, never a replacement. */
const AMENDING = /\b(?:endorsement|alteration|amendment)s?\b/i;
const SET_TO = /\bsum\s+(?:insured|assured)\b[^.\n]{0,60}?\b(?:increased|decreased|reduced|revised|changed|amended|altered)\s+(?:from\s+[^.\n]{0,40}?\s+)?to\b/i;
// Words adding to the cover anywhere (additional, extra, top-up, supplementary, in addition to): never a replacement, unless
// the word is followed straight by a charge ("an additional premium of S$300 is payable" goes with a raised sum; TE2 #1000).
// Fails closed: any other use keeps both covers (Critic #1000).
const ADDED = /\b(?:additional|extra|top[\s-]?up|supplementary|in\s+addition\s+to)\b(?!\s+(?:annual\s+|yearly\s+|monthly\s+)?(?:premiums?|charges?|fees?|levy|levies|loading|payments?|contributions?|stamp\s+duty)\b)/i;

export function setsSumInsured(pages: { text: string }[]): boolean {
  const text = pages.map((p) => p.text ?? "").join("\n");
  // The document names itself an endorsement in its heading (a page's first lines), not in passing ("Endorsements: none"
  // beside an indexation clause; Critic #1000).
  const heading = pages.some((p) => (p.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6).some((l) => AMENDING.test(l) && !/:\s*(?:none|nil|n\/a|-)\s*$/i.test(l)));
  if (!heading || !SET_TO.test(text)) return false;
  // Any words adding to the sum or cover: never a replacement.
  return !ADDED.test(text);
}
