/** Whether a document is an amendment that sets a policy's sum insured to a new figure ("the sum insured is increased to
 * S$200,000 with effect from 1 January 2026"), so the figure it prints replaces the one on the policy's earlier schedule
 * (new-household score round 43 #1: an endorsement's cover and the schedule's old cover showed as two covers). Pure.
 *
 * All of: a page's heading (its first lines) calls the document an endorsement, alteration or amendment; a sentence sets the sum insured or assured
 * "to" a figure (increased, reduced, revised, changed, amended or altered to); and nothing says the figure is added on top
 * (additional, extra, top-up, supplementary, "in addition to"), which is a second cover, never a replacement. */
const AMENDING = /\b(?:endorsement|alteration|amendment)s?\b/i;
// A figure's own decimal point ends no sentence ("from S$100,000.00 to").
const WORD = String.raw`(?:[^.\n]|\.\d)`;
const CHANGED = String.raw`(?:increased|decreased|reduced|raised|lowered|revised|changed|amended|altered)`;
const SET_TO = new RegExp(String.raw`\bsum\s+(?:insured|assured)\b${WORD}{0,60}?\b${CHANGED}\s+(?:from\s+${WORD}{0,40}?\s+)?to\b`, "i");
/** A figure and what may follow it: the end of the sentence, or the day the change starts. "to 150% of", "to S$150,000 if
 * death is by accident" and "to S$150,000 from age 60" are no plain new sum. */
const MONEY = String.raw`(?:(?:[A-Z]{1,3}\$|\$|£|€|₹|RM|[A-Z]{3})\s?)?(\d[\d,]*(?:\.\d{1,2})?)(?![\d,%]|\.\d)`;
const DAY = String.raw`(?:(?:with\s+)?effect(?:ive)?(?:\s+(?:from|on|date))?|from|on|as\s+(?:from|of)|starting(?:\s+(?:from|on))?)\s*:?\s*(?:the\s+)?(?:\d{1,2}(?:st|nd|rd|th)?[\s/.-]+(?:\d{1,2}|[A-Z][a-z]{2,8})[\s,/.-]+\d{2,4}|\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4})`;
const END = String.raw`(?:\s*,?\s*(?:${DAY}))?\s*(?:\.(?!\d)|;|$)`;
const FROM = String.raw`(?:\s+from\s+${MONEY.replace("(\\d", "(?:\\d")})?`;
/** The whole cover's sum in the other words an endorsement prints as a line or sentence of its own. */
const WHOLE_SUM = [
  String.raw`^\s*(?:the\s+|your\s+)?(?:cover(?:age)?\s+amount|amount\s+of\s+cover(?:age)?)\s+(?:(?:is|are|was|has\s+been|will\s+be)\s+)?(?:now\s+)?${CHANGED}${FROM}\s+to\s+${MONEY}${END}`,
  String.raw`^\s*(?:new|revised)\s+(?:basic\s+)?sum\s+(?:insured|assured)\s*[:\t]\s*${MONEY}${END}`,
  String.raw`^\s*(?:basic\s+)?sum\s+(?:insured|assured)\s*[:\t]\s*${MONEY}\s*\((?:previously|formerly|was|changed\s+from|increased\s+from|reduced\s+from)\s*:?\s*${MONEY.replace("(\\d", "(?:\\d")}\)\s*\.?\s*$`,
].map((s) => new RegExp(s, "im"));
/** The death benefit alone, in a sentence of its own. An accidental death benefit, or another person's, opens otherwise. */
const DEATH_SUM = [
  String.raw`(?:^|[.;]\s+)(?:the\s+|your\s+)?(?:basic\s+)?(?:death\s+(?:benefit|cover(?:age)?)|(?:amount\s+of\s+)?life\s+cover(?:age)?)\s+(?:(?:is|was|has\s+been|will\s+be)\s+)?(?:now\s+)?${CHANGED}${FROM}\s+to\s+${MONEY}${END}`,
  String.raw`(?:^|[.;]\s+)we\s+have\s+${CHANGED}\s+(?:the|your)\s+(?:death\s+(?:benefit|cover(?:age)?)|life\s+cover(?:age)?)${FROM}\s+to\s+${MONEY}${END}`,
].map((s) => new RegExp(s, "gim"));
// Words adding to the cover anywhere (additional, extra, top-up, supplementary, in addition to): never a replacement, unless
// the word is followed straight by a charge ("an additional premium of S$300 is payable" goes with a raised sum; TE2 #1000).
// Fails closed: any other use keeps both covers (Critic #1000).
const ADDED = /\b(?:additional|extra|top[\s-]?up|supplementary|in\s+addition\s+to)\b(?!\s+(?:annual\s+|yearly\s+|monthly\s+)?(?:premiums?|charges?|fees?|levy|levies|loading|payments?|contributions?|stamp\s+duty)\b)/i;

/** The text of a document that calls itself an amendment and adds nothing on top, else null. */
function amendmentText(pages: { text: string }[]): string | null {
  const text = pages.map((p) => p.text ?? "").join("\n");
  // The document names itself an endorsement in its heading (a page's first lines), not in passing ("Endorsements: none"
  // beside an indexation clause; Critic #1000).
  const heading = pages.some((p) => (p.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6).some((l) => AMENDING.test(l) && !/:\s*(?:none|nil|n\/a|-)\s*$/i.test(l)));
  // Any words adding to the sum or cover: never a replacement.
  return heading && !ADDED.test(text) ? text : null;
}
export function setsSumInsured(pages: { text: string }[]): boolean {
  const text = amendmentText(pages);
  return text != null && (SET_TO.test(text) || WHOLE_SUM.some((r) => r.test(text)));
}

/** The new death benefit an amendment sets ("Death benefit is increased from S$100,000 to S$150,000"; TE2 round 189 #1: both
 * sums showed as two covers of one policy), or null. Only the death benefit changes: the policy's other benefits stay as
 * their schedule prints them. Two different sums say nothing of whose each is. */
export function setsDeathBenefit(pages: { text: string }[]): number | null {
  const text = amendmentText(pages);
  if (text == null) return null;
  const sums = new Set(DEATH_SUM.flatMap((r) => [...text.matchAll(r)].map((m) => Number(m[1].replace(/,/g, "")))));
  return sums.size === 1 ? [...sums][0] : null;
}
