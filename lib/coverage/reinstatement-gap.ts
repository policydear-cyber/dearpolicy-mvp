import { normalizeCoverageCategory } from "@/lib/insurance";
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
/** The sentences the notes below read: something not covered, a waiting period, or the reinstatement itself. */
export const GAP_SENTENCE_SQL = String.raw`${NOT_COVERED_SQL}|\mwaiting[[:space:]]+period|${REINSTATED_SQL}`;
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

export type GapDocument = { policy_number: string | null; gap_sentences?: string[] | null; document_role?: string | null; /** The people the document is linked to. */ linked?: string[] | null };
export const numberKey = (n: string | null | undefined) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The papers that speak to this person: linked to them, or linked to no one with a number no one else's paper carries. A
 * group's number is shared, and one member's reinstatement letter says nothing of another's cover (Critic on #1478). */
export function gapDocumentsFor<T extends GapDocument>(documents: readonly T[], memberId: string): T[] {
  const others = new Set(documents.filter((d) => (d.linked ?? []).some((m) => m !== memberId)).map((d) => numberKey(d.policy_number)));
  return documents.filter((d) => (d.linked ?? []).includes(memberId) || (!(d.linked ?? []).length && !others.has(numberKey(d.policy_number))));
}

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

/** A reinstated policy's letter often starts its waiting period again: "Your policy has been reinstated with effect from
 * 15/10/2026. Cover for critical illness starts again after a new waiting period of 90 days from that date." The tile said
 * Covered with no word of it (TE2 round 158 #2), and a claim inside those days may be refused. The note repeats the
 * length and the day it runs from, as printed, and stops once those days are over. Whole sentences in closed shapes only,
 * about a policy the same document says was reinstated; a day it names as "that date" is the one printed reinstatement
 * date. A cover it names must be the tile's own. Anything else says nothing. Pure. */
const PRINTED_DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?[ /.-](?:\d{1,2}|[A-Za-z]{3,9}\.?)[ /.-]\d{4}|\d{4}-\d{2}-\d{2})`;
const BACK_ON = new RegExp(String.raw`\b(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)(?:\s+(?:number\s+|no\.?\s*)?(?=[\w/-]*\d)[\w/-]+)?\s+(?:lapsed\s+on\s+${PRINTED_DATE}\s+and\s+)?(?:has\s+been|was|is)\s+(?:now\s+)?reinstated\s+(?:on|from|with\s+effect\s+from|effective(?:\s+from)?)\s+(${PRINTED_DATE})\s*$`, "i");
const NOT_A_FACT = /\b(?:if|when|once|unless|until|should|would|may|might|can|will\s+be\s+reinstated|not|your\s+other|another|riders?)\b/i;
const LENGTH = String.raw`(\d{1,3})[\s-](days?|months?)`;
const FROM = String.raw`(?:\s+(?:from|after|on)\s+(?:(that\s+date|the\s+(?:date\s+of\s+reinstatement|reinstatement\s+date))|(${PRINTED_DATE})))`;
const FOR = String.raw`(?:\s+(?:for|to|on)\s+(?:your\s+|the\s+)?([a-z][a-z /&-]{2,40}?)(?:\s+(?:benefits?|cover(?:age)?))?)?`;
/** `ordinary`: the sentence doesn't call the period new, so it is one only when it runs from the reinstatement itself. */
const WAITS: { re: RegExp; length: number; cover: number; that: number; date: number; ordinary?: true }[] = [
  { re: new RegExp(String.raw`^(?:your\s+|the\s+)?cover(?:age)?${FOR}\s+(?:will\s+)?(?:starts?|begins?)\s+(?:again\s+)?after\s+a\s+new\s+waiting\s+period\s+of\s+${LENGTH}${FROM}?$`, "i"), cover: 1, length: 2, that: 4, date: 5 },
  { re: new RegExp(String.raw`^a\s+new\s+waiting\s+period\s+of\s+${LENGTH}\s+(?:applies|will\s+apply|starts|begins|will\s+start)${FOR}${FROM}$`, "i"), length: 1, cover: 3, that: 4, date: 5 },
  { re: new RegExp(String.raw`^a\s+new\s+${LENGTH}\s+waiting\s+period\s+(?:applies|will\s+apply|starts|begins|will\s+start)${FOR}${FROM}$`, "i"), length: 1, cover: 3, that: 4, date: 5 },
  { re: new RegExp(String.raw`^(?:the|your)\s+waiting\s+period\s+of\s+${LENGTH}${FOR}\s+(?:will\s+)?(?:starts?|begins?|appl(?:y|ies))\s+again${FROM}$`, "i"), length: 1, cover: 3, that: 4, date: 5 },
  // "A new waiting period of 90 days will apply." with no day: the reinstatement's.
  { re: new RegExp(String.raw`^a\s+new\s+waiting\s+period\s+of\s+${LENGTH}\s+(?:applies|will\s+apply)${FOR}$`, "i"), length: 1, cover: 3, that: 4, date: 5 },
  { re: new RegExp(String.raw`^a\s+new\s+${LENGTH}\s+waiting\s+period\s+(?:applies|will\s+apply)${FOR}$`, "i"), length: 1, cover: 3, that: 4, date: 5 },
  { re: new RegExp(String.raw`^(?:a|the|your)\s+${LENGTH}\s+waiting\s+period${FOR}\s+(?:applies|will\s+apply|(?:will\s+)?(?:re-?)?(?:starts?|begins?)(?:\s+again)?)${FROM}$`, "i"), length: 1, cover: 3, that: 4, date: 5, ordinary: true },
  { re: new RegExp(String.raw`^(?:a|the|your)\s+waiting\s+period\s+of\s+${LENGTH}${FOR}\s+(?:applies|will\s+apply|(?:will\s+)?(?:re-?)?(?:starts?|begins?))${FROM}$`, "i"), length: 1, cover: 3, that: 4, date: 5, ordinary: true },
];
/** "Any critical illness diagnosed within 90 days from the date of reinstatement is not covered": the same wait, said of the
 * illness. */
WAITS.push({ re: new RegExp(String.raw`^(?:any\s+)?([a-z][a-z -]{2,40}?)\s+(?:first\s+)?diagnosed\s+(?:within|in\s+the\s+first)\s+${LENGTH}\s+(?:from|of|after)\s+(?:(that\s+date|(?:the\s+)?(?:date\s+of\s+reinstatement|reinstatement(?:\s+date)?))|(${PRINTED_DATE}))\s+(?:is|are|will)\s+not\s+(?:be\s+)?(?:covered|payable)$`, "i"), cover: 1, length: 2, that: 4, date: 5, ordinary: true });
/** Any other word of a waiting period or the reinstatement ("We have waived this waiting period.", "The reinstatement was
 * cancelled.") may change what the note says, so with one, nothing is said (Critic on #1478). A lapse letter's offer to
 * apply for reinstatement, a title and a thank-you change nothing. */
const SPEAKS = /\bwaiting\s+period|\bre-?instat/i;
const NO_CHANGE = /^(?:(?:you|the\s+policyholder)\s+(?:may|can)\s+(?:apply|ask|request)\s+(?:to\s+(?:have\s+)?|for\s+)?(?:reinstate(?:ment)?|it\s+reinstated|your\s+policy\s+reinstated)(?:\s+(?:it|of\s+(?:it|your\s+policy)|(?:this|the|your)\s+policy))?(?:\s+(?:within|before|by)\s+[\w\s/-]{2,40})?|(?:notice\s+of\s+|confirmation\s+of\s+)?reinstatement(?:\s+(?:of\s+(?:your\s+)?policy|notice|letter|confirmation))?|(?:thank\s+you\s+for|we\s+have\s+(?:received|accepted|approved))\s+your\s+(?:reinstatement\s+(?:application|request|payment)|(?:application|request)\s+(?:for\s+reinstatement|to\s+reinstate\s+(?:it|your\s+policy))))$/i;
const plain = (sentences: readonly string[]) => sentences.map((s) => String(s ?? "").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "")).filter(Boolean);
const factOf = (s: string) => { const m = BACK_ON.exec(s); return m && !NOT_A_FACT.test(m[0]) && !NOT_A_FACT.test(s.slice(Math.max(0, m.index - 40), m.index)) ? m : null; };
/** A document says something of a waiting period or the reinstatement that isn't one of the shapes read here. */
export const saysMore = (sentences: readonly string[]): boolean => plain(sentences).some((s) => SPEAKS.test(s) && !factOf(s) && !WAITS.some((w) => w.re.test(s)) && !NO_CHANGE.test(s.replace(/^.*\bdear\b[^,]{0,60},\s*/i, "")));
const cleanDate = (d: string) => dayOf(d.replace(/(\d)(?:st|nd|rd|th)/, "$1"));

/** The waiting period one document of a reinstated policy starts again, or null. */
export function reinstatementWait(sentences: readonly string[]): { days: string; from: number; until: number; cover: string | null } | null {
  const flat = plain(sentences);
  if (saysMore(sentences)) return null;
  // A page's first sentence carries the letterhead before it; the reinstatement stands at its end.
  const back = new Set(flat.flatMap((s) => { const m = factOf(s); return m ? [cleanDate(m[1])] : []; }));
  if (back.size !== 1 || [...back][0] == null) return null;
  const found = new Map<string, { days: string; from: number; until: number; cover: string | null }>();
  for (const s of flat) for (const w of WAITS) {
    const m = w.re.exec(s);
    if (!m) continue;
    const from = m[w.date] ? cleanDate(m[w.date]) : [...back][0]!;
    const n = Number(m[w.length]), unit = m[w.length + 1].toLowerCase().replace(/s$/, "");
    if (from == null || !n) return null;
    if (w.ordinary && from !== [...back][0]) return null;
    const until = unit === "day" ? from + n : (() => { const d = new Date(from * 86_400_000); d.setUTCMonth(d.getUTCMonth() + n); return Math.floor(d.getTime() / 86_400_000); })();
    const key = `${n} ${unit} ${from}`, cover = m[w.cover]?.trim() || null, before = found.get(key);
    // The same wait said twice, once of a named cover, is that cover's; of two different covers, it is unclear.
    if (before?.cover && cover && before.cover.toLowerCase() !== cover.toLowerCase()) return null;
    found.set(key, { days: `${n} ${unit}${n === 1 ? "" : "s"}`, from, until, cover: before?.cover ?? cover });
    break;
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

const LETTERS = new Set(["other", "insurer_letter", "endorsement"]);
/** The tile's line: "New waiting period of 90 days from 15 Oct 2026", while it runs. */
export function waitTileNote(category: string, tileNumbers: readonly (string | null | undefined)[], documents: readonly GapDocument[], today: number, nameOf: (number: string) => string | null | undefined): string | null {
  const keys = [...new Set(tileNumbers.map(numberKey).filter((k) => k.length >= 4))];
  const hits = new Map<string, string>();
  for (const d of documents) {
    const k = numberKey(d.policy_number);
    if (!keys.includes(k)) continue;
    const w = reinstatementWait(d.gap_sentences ?? []);
    if (!w || documents.some((o) => o !== d && numberKey(o.policy_number) === k && LETTERS.has(o.document_role ?? "") && saysMore(o.gap_sentences ?? []))) continue;
    if (w.until < today || (w.cover && normalizeCoverageCategory(w.cover) !== category)) continue;
    const line = `New waiting period of ${w.days} from ${dayText(w.from)}`;
    if (hits.has(k) && hits.get(k) !== line) return null;
    hits.set(k, line);
  }
  if (hits.size !== 1) return null;
  const [[key, line]] = [...hits];
  if (keys.length === 1) return line;
  const name = nameOf(key)?.trim();
  return name ? `${name}: ${line[0].toLowerCase()}${line.slice(1)}` : null;
}
