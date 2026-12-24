import { dayOf, dayText } from "@/lib/policies/policy-dates";

/** A lapsed policy that was reinstated often leaves a window its letter prints as not covered ("Illnesses first diagnosed
 * between 01/06/2026 and 31/08/2026 are not covered"). Home's tile still says Covered, rightly, but must not hide that
 * window: it is a claim-time condition printed by the insurer (TE2 round 126 #1: the reinstatement letter's window showed
 * nowhere).
 *
 * Only from the document's own words: a document of the same policy number whose pages say the policy was reinstated, and
 * one sentence that says something is not covered between two printed dates, naming what (an illness diagnosed, an
 * injury, an event). The note repeats what is not covered as printed, never a wider or narrower claim; anything unclear
 * (no subject, one date, three dates, a subject too long to repeat) says nothing. Pure parts here; the SQL runs in the
 * dashboard. */

/** PostgreSQL (ARE) patterns, used with ~* on policy_pages.text. */
export const REINSTATED_SQL = String.raw`\mreinstat[[:alpha:]]*`;
export const NOT_COVERED_SQL = String.raw`\m(not|never)[[:space:]]+(be[[:space:]]+)?(covered|payable|paid|claimable)\M|\mexcluded\M`;
/** Sentences of a page: a full stop or semicolon before a space, or a blank line (a sentence may wrap across lines; a
 * date's dots never end one). */
export const GAP_SPLIT_SQL = String.raw`[.;][[:space:]]+|\n[[:space:]]*\n`;

const DATE = /\b(?:\d{1,2}(?:st|nd|rd|th)?[ /.-](?:\d{1,2}|[A-Za-z]{3,9}\.?)[ /.-]\d{4}|\d{4}-\d{2}-\d{2})\b/g;
const EVENT = /\b(?:diagnos\w*|illness(?:es)?|sickness(?:es)?|diseases?|conditions?|injur(?:y|ies)|accidents?|events?|symptoms?|claims?|hospitali[sz]ations?|treatments?)\b/i;
const PREDICATE_ONLY = /^\s*(?:(?:are|is|will|shall)\s+(?:not|never)\s+(?:be\s+)?(?:covered|payable|paid|claimable)|(?:are|is|will\s+be|shall\s+be)\s+excluded(?:\s+from\s+(?:cover|this\s+policy|the\s+policy))?)(?:\s+under\s+(?:this|the|your)\s+(?:policy|plan|contract))?\s*[.!]?\s*$/i;
/** A subject that carries its own condition or another verdict: never repeated as a plain window. */
const LEAD_VETO = /\b(?:covered|payable|paid|reinstat\w*|unless|until|if|when|except|only|provided|subject|no\s+longer|other|overseas|dependa[nt]\w*|spouse\w*|child\w*|parents?|wife|husband|son|daughter)\b|\bof\s+(?:the|a|an|your)\b/i;
const NOT_COVERED = /\b(?:not|never)\s+(?:be\s+)?(?:covered|payable|paid|claimable)\b|\bexcluded\b/i;

export type ReinstatementGap = { what: string; from: number; to: number };

/** The window one sentence prints as not covered, or null. */
export function reinstatementGap(sentence: string): ReinstatementGap | null {
  const s = String(sentence ?? "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 300 || !NOT_COVERED.test(s)) return null;
  const dates = [...s.matchAll(DATE)];
  if (dates.length !== 2) return null;
  const from = dayOf(dates[0][0].replace(/(\d)(?:st|nd|rd|th)/, "$1")), to = dayOf(dates[1][0].replace(/(\d)(?:st|nd|rd|th)/, "$1"));
  if (from == null || to == null || to < from) return null;
  // "<what> between D1 and D2 ..." / "<what> from D1 to D2 ..." / "<what> during D1 - D2 ...": the dates bound one window.
  const between = s.slice(dates[0].index! + dates[0][0].length, dates[1].index!);
  if (!/^\s*(?:and|to|until|till|-|–|—)\s*$/i.test(between)) return null;
  const lead = s.slice(0, dates[0].index!).replace(/\s*\b(?:between|from|during|in\s+the\s+period(?:\s+from)?)\s*$/i, "");
  if (lead.length === s.slice(0, dates[0].index!).length) return null;
  const what = lead.replace(/^(?:however|please\s+note|note)\s*[:,]?\s*/i, "").replace(/^(?:any|all)\s+/i, "").trim().replace(/[,:]$/, "");
  // What is not covered is the sentence's subject, and the sentence says it is not covered after the dates.
  if (!what || what.length > 60 || !EVENT.test(what) || NOT_COVERED.test(what) || !/^[A-Za-z]/.test(what)) return null;
  // Nothing but the verdict follows the window: "are not covered", "will not be covered under this policy", "are
  // excluded". A clause after it ("unless the fee is paid", "for overseas treatment", "but are covered now"), past wording
  // ("were not covered") or a negated exclusion ("are not excluded") is a condition or another claim, never repeated
  // without it (Critic, PR 1308).
  if (!PREDICATE_ONLY.test(s.slice(dates[1].index! + dates[1][0].length))) return null;
  if (LEAD_VETO.test(what)) return null;
  return { what: /^[A-Z][a-z]/.test(what) ? what[0].toLowerCase() + what.slice(1) : what, from, to };
}

export type GapDocument = { policy_number: string | null; gap_sentences?: string[] | null };
export const numberKey = (n: string | null | undefined) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The tile's line: the window one of its policies' reinstatement prints as not covered. Named by the policy when the tile
 * holds more than one policy number and the name is known; null when the windows differ or nothing is printed. */
export function gapTileNote(tileNumbers: readonly (string | null | undefined)[], documents: readonly GapDocument[], nameOf: (number: string) => string | null | undefined): string | null {
  const keys = [...new Set(tileNumbers.map(numberKey).filter((k) => k.length >= 4))];
  const hits = new Map<string, Set<string>>();
  for (const d of documents) {
    const k = numberKey(d.policy_number);
    if (!keys.includes(k)) continue;
    for (const sentence of d.gap_sentences ?? []) {
      const g = reinstatementGap(sentence);
      if (g) (hits.get(k) ?? hits.set(k, new Set()).get(k)!).add(`${g.what} ${dayText(g.from)} to ${dayText(g.to)}`);
    }
  }
  if (hits.size !== 1) return null;
  const [[key, lines]] = [...hits];
  if (lines.size !== 1) return null;
  const line = `Not covered: ${[...lines][0]}`;
  if (keys.length === 1) return line;
  const name = nameOf(key)?.trim();
  return name ? `${name}: ${line[0].toLowerCase()}${line.slice(1)}` : null;
}
