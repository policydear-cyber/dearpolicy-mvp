/**
 * An insurer's warning that a premium is unpaid and the policy will lapse on a printed date unless it is paid ("Your
 * premium of S$1,560.00 due on 01/11/2026 has not been received… If we do not receive the premium by 31/12/2026, the
 * policy will lapse."). Reading files it as a notice ("other", lib/documents/messy.ts statusNoticeRole), never as cover,
 * so the one deadline a household must act on showed nowhere (TE2 round 130 #1). The policy is still in force: this is
 * a date to pay by, never a lapse, never cover, and never an amount (the notice proves only the date it prints).
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { letterDay } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";
import { insurerShortName, isPaperTypeName, normalizedIdentifier } from "@/lib/policies/document-name";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";

/** A printed date: "31 December 2026", "31 Dec 2026", "31/12/2026", "31-12-2026", "2026-12-31". */
const DATE = String.raw`(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})`;
/** The premium is said to be unpaid, as a fact. */
const UNPAID = /\b(?:premium|contribution|payment)s?\b(?:[^.]|\.\d|\d\.){0,120}?\b(?:has|have)\s+not\s+(?:yet\s+)?been\s+(?:received|paid)\b|\b(?:premium|contribution)s?\b(?:[^.]|\.\d|\d\.){0,80}?\b(?:is|are|remains?)\s+(?:still\s+)?(?:unpaid|outstanding|overdue)\b|\b(?:unpaid|outstanding|overdue)\s+(?:premium|contribution)s?\b|\bwe\s+have\s+not\s+(?:yet\s+)?received\s+(?:your|the)\s+(?:premium|contribution|payment)/i;
/** The sentence that says when the policy lapses: "the policy will lapse", "your policy lapses on", "before your policy
 * lapses", "the grace period ends on". The date is taken from this sentence only. */
const LAPSE_SENTENCE = /\b(?:policy|plan|contract|cover(?:age)?)\s+(?:will|shall|would)\s+lapse\b|\b(?:policy|plan|contract)\s+lapses\s+on\b|\bbefore\s+(?:your|the|this)\s+(?:policy|plan|contract)\s+lapses\b|\bgrace\s+period\s+(?:ends|expires|will\s+end|will\s+expire)\b|\b(?:policy|plan|contract)\s+will\s+be\s+(?:terminated|cancelled)\s+if\b/i;
/** The month a premium is named by: "your December premium" (TE2 round 214 #1). */
const MONTH = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December)`, OF_MONTH = String.raw`(?:${MONTH}\s+(?:\d{4}\s+)?)?`;
/** "We did not receive your premium of RM145.00 due on 01/12/2026." What was not received must be the premium itself, never
 * "your payment details" or "any premium for your rider" (Critic on #1510). */
const NOT_RECEIVED = new RegExp(String.raw`\bwe\s+(?:did\s+not\s+receive|didn[’']t\s+receive|haven[’']t\s+(?:yet\s+)?received|are\s+(?:still|yet)\s+to\s+receive|have\s+not\s+(?:yet\s+)?received)\s+(?:your|the)\s+${OF_MONTH}(?:(?:monthly|quarterly|half-yearly|yearly|annual|latest|last|renewal)\s+)?(?:premium|contribution|payment)s?(?=\s*(?:[.,;]|$)|\s+(?:of\s+(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM)\s?\d|due\b|that\s+was\s+due\b|by\b|on\b|for\s+(?:\d|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b|this\s+(?:policy|month|year)\b)))`, "iu");
// The policy ends because the premium stays unpaid, in a whole sentence of a closed shape (TE2 round 168): "If we do not
// receive it, your policy will end on 31/12/2026.", "Please pay by 31/12/2026 or your policy will lapse." Nothing may stand
// beside it ("for your spouse", "for critical illness only"), and paying is never the reason ("If you pay by …").
const DAY = DATE.replace(/^\(/, "(?:"), SUM = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\d[\d,]*(?:\.\d{1,2})?`;
const THE_PREMIUM = String.raw`(?:it|this|(?:(?:the|your|this)\s+)?(?:(?:overdue|unpaid|outstanding|full|missed|late)\s+)?(?:premium|payment|contribution|amount|sum)s?(?:\s+due)?(?:\s+of\s+${SUM})?|${SUM})`;
const WHEN = String.raw`(?:\s+(?:to\s+us|in\s+full))?(?:\s+(?:by|before|on|on\s+or\s+before|no\s+later\s+than)\s+${DAY})?`;
/** The insurer's next try fails too: "If that payment also fails", "If we still cannot collect it" (TE2 round 214 #1). */
const NEXT_FAILS = String.raw`(?:(?:(?:that|this|the|our|your)\s+(?:(?:second|next|final|last|new|further)\s+)?(?:payment|premium|attempt|collection|deduction|try)|that|this|it)\s+(?:(?:also|again|still)\s+)?(?:fails|does\s+not\s+(?:go\s+through|succeed)|(?:is|cannot\s+be)\s+(?:(?:also|again|still)\s+)?(?:unsuccessful|not\s+successful|rejected|returned|collected|deducted|taken))|we\s+(?:still\s+)?(?:cannot|can[’']t|are\s+(?:still\s+)?(?:unable|not\s+able)\s+to)\s+(?:collect|deduct|take|debit)\s+${THE_PREMIUM})(?:\s+(?:again|too|as\s+well|then))?`;
const NOT_PAID = String.raw`(?:if\s+(?:${NEXT_FAILS}|we\s+(?:do\s+not|don[’']t|have\s+not|haven[’']t)\s+receive[d]?\s+${THE_PREMIUM}|you\s+(?:do\s+not|don[’']t|have\s+not|haven[’']t)\s+(?:pay|paid)(?:\s+${THE_PREMIUM})?|${THE_PREMIUM}\s+(?:is|has)\s+(?:still\s+)?(?:not\s+(?:been\s+)?(?:received|paid|made)|unpaid|outstanding|overdue)|${THE_PREMIUM}\s+(?:remains?|stays?)\s+unpaid)|unless\s+(?:you\s+pay(?:\s+${THE_PREMIUM})?|we\s+receive\s+${THE_PREMIUM}|${THE_PREMIUM}\s+(?:is|has\s+been)\s+(?:received|paid|made)))${WHEN}`;
const POLICY_ENDS = String.raw`(?:(?:your|the|this)\s+(?:policy|plan|contract|cover(?:age)?)\s+(?:will|shall)\s+(?:lapse|end|stop|cease|terminate|be\s+(?:cancelled|canceled|terminated|ended|stopped))|we\s+(?:will|shall)\s+(?:have\s+to\s+)?(?:cancel|end|stop|terminate)\s+(?:your|the|this)\s+(?:policy|plan|contract|cover(?:age)?))(?:\s+(?:on|from|with\s+effect\s+from)\s+(?:(?<ends>${DAY})|that\s+(?:day|date)))?`;
const PAY_BY = String.raw`(?:please\s+|you\s+must\s+|you\s+need\s+to\s+)?(?:pay|make)(?:\s+${THE_PREMIUM})?${WHEN}`;
const ENDS_UNPAID = [String.raw`${NOT_PAID},?\s+(?:then\s+)?${POLICY_ENDS}`, String.raw`${POLICY_ENDS},?\s+${NOT_PAID}`, String.raw`${POLICY_ENDS}\s+(?:because|as)\s+(?:the|your)\s+(?:premium|payment)\s+(?:was|is|has)\s+(?:not\s+(?:been\s+)?(?:paid|received)|unpaid|overdue)`,
  String.raw`${PAY_BY}(?:,|\.)?\s+(?:or(?:\s+else)?|otherwise),?\s+${POLICY_ENDS}`].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** "Your premium of S$155.00 due on 01/12/2026 has not arrived.", the whole sentence (TE2 on #1522). */
const NOT_ARRIVED = new RegExp(String.raw`^(?:your|the)\s+${OF_MONTH}(?:(?:monthly|quarterly|half-yearly|yearly|annual|latest|last|renewal)\s+)?(?:premium|contribution|payment)(?:\s+of\s+${SUM})?(?:,?\s+(?:which\s+was\s+)?due\s+on\s+${DAY},?)?\s+(?:(?:has\s+(?:still\s+)?not|hasn[’']t)\s+(?:yet\s+|actually\s+)?(?:arrived|reached\s+us|come\s+in)|did(?:\s+not|n[’']t)\s+(?:arrive|reach\s+us|come\s+in))[.!]?$`, "iu");
/** The premium was tried for and not had, the whole sentence: "We could not collect your premium of S$52.00 on 1 December 2026.",
 * "Your bank did not pay your premium of S$52.00 due on 1 December 2026." (TE2 round 208 #1). */
const MISSED = String.raw`(?:your|the)\s+${OF_MONTH}(?:(?:monthly|quarterly|half-yearly|yearly|annual|latest|last|renewal)\s+)?(?:premium|contribution)(?:\s+(?:payment|deduction))?(?:\s+of\s+${SUM})?`;
const MISSED_ON = String.raw`(?:,?\s+(?:(?:which\s+was\s+)?due\s+)?(?:on|for)\s+(?:${DAY}|(?:\p{L}{3,9}\s+)?\d{4}|${MONTH}))?`, OUT_OF = String.raw`(?:\s+(?:from\s+your\s+(?:[\p{L}-]+\s+){0,2}(?:account|card)|(?:by|through|via)\s+(?:your\s+)?(?:GIRO|direct\s+debit|bank|card)))?`;
const TAKE = String.raw`(?:collect|deduct|take|debit|charge)`, CANNOT = String.raw`(?:could\s+not|couldn[’']t|were\s+(?:unable|not\s+able)\s+to|was\s+unable\s+to|did\s+not\s+manage\s+to)`;
export const NOT_COLLECTED = new RegExp(String.raw`^(?:${[
  String.raw`(?:we|your\s+bank)\s+${CANNOT}\s+(?:${TAKE}|pay)\s+${MISSED}${OUT_OF}${MISSED_ON}${OUT_OF}`,
  String.raw`your\s+bank\s+(?:did\s+not\s+pay|has\s+not\s+paid|didn[’']t\s+pay|rejected|returned|declined|refused)\s+${MISSED}${OUT_OF}${MISSED_ON}${OUT_OF}`,
  String.raw`${MISSED}${MISSED_ON}\s+(?:could\s+not|couldn[’']t|was\s+not|has\s+not\s+been)\s+(?:be\s+)?(?:collected|deducted|taken|debited|charged|paid\s+by\s+your\s+bank)${OUT_OF}${MISSED_ON}`,
  // "Your premium deduction on 1 December 2026 was unsuccessful.", "Your GIRO payment of S$52.00 ... was not successful." (TE2).
  String.raw`(?:${MISSED}|(?:your|the)\s+(?:monthly\s+)?(?:GIRO|direct\s+debit)\s+(?:premium\s+)?(?:payment|deduction)(?:\s+of\s+${SUM})?)${MISSED_ON}${OUT_OF}\s+(?:was|has\s+been)\s+(?:unsuccessful|not\s+successful|rejected\s+by\s+your\s+bank|returned\s+by\s+your\s+bank)`,
].join("|")})(?:,?\s+(?:because|as)\s+(?:there\s+was\s+)?(?:not\s+enough|insufficient)\s+(?:money|funds|balance)(?:\s+in\s+your\s+(?:[\p{L}-]+\s+){0,2}account)?)?[.!]?$`, "iu");
/** The page says, as a fact, that the money came: "We received it on 05/12/2026.", "We have since taken it from your card." */
export const CAME_IN = /\b(?:we|you)\s+(?:have\s+)?(?:now\s+|since\s+|already\s+)*(?:received|paid|taken|collected|got)\b(?!\s+(?:no|nothing)\b)|(?<!\bno\s)\b(?:premium|payment)s?\b[^.;]{0,30}?\b(?<!(?:\b(?:not|never)|n[’']t)\s+(?:yet\s+|actually\s+|even\s+)?)(?:reached\s+us|came\s+in|cleared|arrived|went\s+through)\b/iu;
/** The letter itself is taken back, in a whole sentence about this letter only: never "Do not ignore this letter." or
 * "The receipt was sent to you in error." (Critic on #1522). */
export const WRONG_LETTER = /^(?:(?:we\s+are\s+)?sorry,?\s+(?:but\s+)?|we\s+apologi[sz]e,?\s+(?:but\s+)?)?(?:(?:this|our|your)\s+(?:letter|notice|reminder)\s+(?:was|has\s+been)\s+(?:sent|issued)(?:\s+to\s+you)?\s+(?:in\s+error|by\s+mistake)|(?:please\s+)?(?:disregard|ignore)\s+this\s+(?:letter|notice|reminder)(?:,?\s+(?:it|which)\s+was\s+(?:sent|issued)\s+(?:to\s+you\s+)?(?:in\s+error|by\s+mistake))?)[.!]?$/iu;
const NEXT_FAILS_SAID = new RegExp(String.raw`\bif\s+${NEXT_FAILS}`, "iu");
/** The date a sentence of that shape gives: the end's own, else the one day to pay by. */
function endsUnpaidOn(sentence: string): string | null {
  const m = ENDS_UNPAID.map((re) => re.exec(sentence)).find(Boolean);
  if (!m) return null;
  const all = [...sentence.matchAll(new RegExp(DATE, "gi"))].map((x) => x[1]);
  // "If we cannot collect it on 5 January 2027, your cover will stop.": that is the day they try again, not the day it stops.
  if (!m.groups?.ends && NEXT_FAILS_SAID.test(sentence) && !/\b(?:on|from|with\s+effect\s+from)\s+that\s+(?:day|date)\b/i.test(sentence)) return null;
  return m.groups?.ends ?? (all.length === 1 ? all[0] : null);
}
/** The page says the premium was paid after all, or the policy came back: no warning stands. */
const SETTLED = /\b(?:thank\s+you\s+for\s+your\s+(?:payment|premium)|(?:premium|payment)\s+(?:has\s+been|was)\s+received|(?:was|has\s+been|is\s+now)\s+reinstated)\b/i;
/** A later letter says that this premium came. "We have received your claim.", "We have paid your claim." and "We received your new address."
 * say the same of something else, and a warning they ended was the one deadline the household had. */
const PREMIUM = String.raw`(?:(?:your|the)\s+${OF_MONTH}(?:(?:monthly|quarterly|half-yearly|yearly|annual|latest|last|renewal|overdue|unpaid|outstanding|missed|late|full)\s+){0,2}(?:premium|contribution)s?(?:\s+payment)?|(?:your|the)\s+(?:(?:overdue|missed|late|outstanding)\s+)?payment)(?:\s+of\s+${SUM})?`;
const NOT_OTHER = String.raw`(?!\s+(?:for|of|towards)\s+(?:your|the|an?)\s+(?!(?:policy|plan|overdue|premium|(?:${MONTH})\b))|\s+(?:details|form|instructions?|query|request|arrangement|method|history)\b)`;
const PREMIUM_CAME = new RegExp(String.raw`\b(?:we(?:\s+have|['’]ve)?\s+(?:(?:now|since|already)\s+)*(?:received|taken|collected|deducted|got)|you(?:\s+have|['’]ve)\s+(?:(?:now|since|already)\s+)*paid)\s+${PREMIUM}${NOT_OTHER}|\b${PREMIUM}\s+(?:(?:on|due\s+on)\s+${DAY}\s+)?(?:has\s+(?:now\s+|since\s+)?(?:been\s+(?:received|paid|collected|taken|deducted|cleared)|reached\s+us|come\s+in|arrived|cleared|gone\s+through)|was\s+(?:received|paid|collected|taken|deducted|cleared)|(?:reached\s+us|came\s+in|arrived|cleared|went\s+through))\b|\bthank\s+you\s+for\s+(?:paying\s+)?${PREMIUM}${NOT_OTHER}|\b(?:policy|plan|cover(?:age)?)\s+(?:was|has\s+(?:now\s+)?been|is\s+now)\s+reinstated\b`, "iu");
const IT_CAME = /^(?:we(?:\s+have|['’]ve)?\s+(?:(?:now|since|already)\s+)*(?:received|taken|collected|deducted|got)\s+it|it\s+(?:has\s+(?:now\s+)?(?:been\s+(?:received|collected|paid)|gone\s+through)|went\s+through|was\s+(?:received|collected|paid)))\b/iu;
const MONTH_OF = new RegExp(String.raw`\b(${MONTH})\s+(?:\d{4}\s+)?(?:(?:monthly|overdue|unpaid|missed|late)\s+)?(?:premium|contribution)|\b(?:premium|contribution)\s+(?:payment\s+)?(?:of\s+${SUM}\s+)?for\s+(${MONTH})\b`, "giu");
const monthsOf = (ss: readonly string[]) => new Set(ss.flatMap((s) => [...s.matchAll(MONTH_OF)].map((m) => (m[1] ?? m[2]).toLowerCase())));
/** Whether a later letter ends the warning of `warned`. Pure. */
export function saysPremiumCame(later: { text: string }[], warned: { text: string }[], written: number | null = null): boolean {
  const all = sentencesOf(later), fact = (s: string) => s.replace(/\b(?:if|once|when|unless|until)\b.*$/iu, "");
  // Another premium is still missed, or one of another month came.
  if (all.some((s) => !CONDITION.test(s) && ((UNPAID.test(s) && !PREMIUM_CAME.test(s)) || NOT_RECEIVED.test(s) || NOT_ARRIVED.test(s) || NOT_COLLECTED.test(s)))) return false;
  const missed = monthsOf(sentencesOf(warned));
  return all.some((raw, i) => {
    const s = fact(raw);
    if (PART.test(s) || OTHER_SUBJECT.test(s) || /\b(?:not|never|refund\w*)\b|n['’]t\b/i.test(s)) return false;
    if (!PREMIUM_CAME.test(s) && !(IT_CAME.test(s) && /\b(?:premium|contribution)\b/i.test(all[i - 1] ?? ""))) return false;
    const came = monthsOf([s, ...(IT_CAME.test(s) ? [all[i - 1] ?? ""] : [])]);
    if (missed.size && came.size && ![...came].some((m) => missed.has(m))) return false;
    // "We received your premium on 1 October 2026." in a letter of January is an earlier one.
    const on = [...s.matchAll(new RegExp(DATE, "gi"))].map((m) => dayOf(m[1])).filter((d): d is number => d != null);
    return written == null || !on.length || Math.max(...on) >= written - 31;
  });
}
const NOT_A_FACT = /\b(?:illustrat\w*|example|e\.g\.|sample|specimen|hypothetical)\b/i;
const PART = /\b(?:riders?|supplementary|add-?on)\b/i;
/** A lapse sentence about someone else's policy ("Your spouse's policy will lapse…") is not this policy's (Critic LOW on #1317). */
const OTHER_SUBJECT = /\b(?:spouse|wife|husband|son|daughter|child|children|dependant|dependent|parent|mother|father)['’]s\b|\b(?:[Pp]olicy|[Pp]lan|[Cc]ontract)\s+[A-Z0-9]{1,3}\b\s*:/;

export type LapseWarning = { /** The printed date the policy lapses if the premium stays unpaid, as printed. */ lapsesOn: string; sentence: string };

/** What a notice prints about an unpaid premium and the date the policy lapses, or null. Pure. */
/** The lapse date itself: a date straight after "lapse(s) on/by", "ends/expires on", or a pay-by word ("receive the
 * premium by", "before", "no later than", "on or before"), never after "due", "from", "after", "as at" or "within N days"
 * (Critic on #1317: "within 30 days from 01/11/2026" is the due date, "As at 05/12/2026" the notice's date). */
const LAPSE_DATE = new RegExp(String.raw`(?:\blapses?\s+(?:on|by)|\b(?:ends|expires|end|expire)\s+on|(?<!\bdue\s)(?<!\bdue\s\s)\b(?:by|before|no\s+later\s+than|on\s+or\s+before))\s+` + DATE, "gi");
/** A clause word that makes what follows a rule, not a fact ("If your premium has not been received…"). */
const CONDITION = /\b(?:if|unless|should|whether|in\s+case|where|wherever|when|whenever|once|provided)\b/i;
/** Whether the sentence states, as a fact, that the premium is unpaid: the match has no condition word before it. */
const unpaidFact = (sentence: string) => { const m = UNPAID.exec(sentence); return !!m && !CONDITION.test(sentence.slice(0, m.index)); };

const sentencesOf = (pages: { text: string }[]) => pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
/** What a notice prints about an unpaid premium and the date the policy lapses, or null. Pure. */
export function lapseWarningOf(pages: { page: number; text: string }[]): LapseWarning | null {
  const flat = pages.map((p) => p.text.replace(/\s+/g, " ")).join(" ");
  if (SETTLED.test(flat)) return null;
  // A notice that the policy has already lapsed is a lapse notice (lib/policies/lapse-notice.ts), not a warning.
  if (printedPolicyLapse(pages)?.printed) return null;
  const heading = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  if (heading.some((l) => PART.test(l))) return null;
  const sentences = sentencesOf(pages);
  const dated: LapseWarning[] = [];
  const cameIn = sentences.some((s) => (CAME_IN.test(s) || WRONG_LETTER.test(s)) && !CONDITION.test(s)), about = (s: string) => !PART.test(s) && !OTHER_SUBJECT.test(s) && !/\b\p{Lu}[\p{L}-]*['’]s?\s+(?:premium|payment|contribution)/u.test(s);
  sentences.forEach((sentence, i) => {
    // "Please pay by 31/12/2026. Otherwise, your policy will lapse." is one statement.
    const before = [sentences[i - 1] ?? "", sentences[i - 2] ?? ""], joined = /^otherwise\b/i.test(sentence) ? `${before[0]} ${sentence}` : sentence, ends = cameIn ? null : endsUnpaidOn(joined);
    // The unpaid fact may stand a few lines up ("This policy covers you, Milo and Nina.", "Please pay by …" between them).
    if (ends && dayOf(ends) != null && !NOT_A_FACT.test(joined) && [sentence, ...sentences.slice(Math.max(0, i - 6), i)].some((s) => about(s) && (unpaidFact(s) || ((NOT_RECEIVED.test(s) || NOT_ARRIVED.test(s) || NOT_COLLECTED.test(s)) && !CONDITION.test(s))))) { dated.push({ lapsesOn: ends, sentence: joined }); return; }
    if (!LAPSE_SENTENCE.test(sentence) || NOT_A_FACT.test(sentence) || PART.test(sentence) || OTHER_SUBJECT.test(sentence) || sentence.length > 260) return;
    // The unpaid fact is in this sentence or one of the two just before it, never only somewhere else on the page.
    if (![sentence, ...before].some(unpaidFact)) return;
    for (const m of sentence.matchAll(LAPSE_DATE)) if (dayOf(m[1]) != null) dated.push({ lapsesOn: m[1], sentence });
  });
  // Two different lapse dates on one notice: which one stands is not known, so none is said.
  const days = new Set(dated.map((d) => dayOf(d.lapsesOn)));
  return dated.length && days.size === 1 ? dated[0] : null;
}

export type LapseWarningDoc = LapseWarning & { id: string; product_name: string | null; insurer: string | null; policy_number: string | null; original_filename: string | null;
  /** The name the person's own policy of that number is on file under (its schedule or certificate), when there is one. */
  policy_name?: string | null; policy_name_insurer?: string | null };

/** A stored product that is only a paper's heading ("Premium Reminder", "Final Notice", "Lapse Warning Letter", "Premium
 * Receipt", "Annual Statement"): no name of a policy, so Home never says "Premium Reminder lapses on …". Pure. */
export function isNoticeHeading(name: string | null | undefined): boolean {
  return /\b(?:reminder|notice|letter|warning|receipt|statement)\b/i.test(String(name ?? ""));
}
const insurerKey = (n: string | null | undefined) => (n?.trim() ? insurerShortName(n) : "").replace(/[^a-z0-9]/gi, "").toLowerCase();
/** A policy number alone can be another insurer's: when both papers print an insurer, it must be the same one. Pure. */
export function maybeSameInsurer(one: string | null | undefined, other: string | null | undefined): boolean {
  const a = insurerKey(one), b = insurerKey(other);
  return !a || !b || a === b;
}
/** The policy a lapse warning names on Home: the person's own policy of that number as it is on file, else the notice's
 * own product unless that is only the letter's heading; null then, and Home says "A policy". Pure. */
export function lapseWarningTitle(w: Pick<LapseWarningDoc, "product_name" | "policy_name"> & Partial<Pick<LapseWarningDoc, "insurer" | "policy_name_insurer">>): string | null {
  const own = w.policy_name?.trim(), printed = w.product_name?.trim();
  // A name that only says what kind of paper it is ("Certificate of Insurance", "Policy Schedule") names no policy either.
  const named = (n: string | undefined) => !!n && !isNoticeHeading(n) && !isPaperTypeName(n);
  return named(own) && maybeSameInsurer(w.insurer, w.policy_name_insurer) ? own! : named(printed) ? printed! : null;
}

export type NoticeAbout = Omit<LapseWarningDoc, keyof LapseWarning> & { pages: { page: number; text: string }[]; /** The day the letter prints as its own. */ day: number | null };

/** The person's own notices of these roles (linked to them, or carrying the number of a current document of theirs), with
 * their first three pages: notices are short. `pattern` keeps only those whose pages print it. */
export async function noticesAbout(accountId: string, familyMemberId: string, roles: string[], pattern: string | null, most = 12): Promise<NoticeAbout[]> {
  const docs = await query<Omit<LapseWarningDoc, keyof LapseWarning | "policy_name" | "policy_name_insurer"> & { named_paper: { name: string | null; insurer: string | null } | null }>(
    `SELECT p.id::text AS id,p.product_name,p.original_filename,p.insurer,p.policy_number,
            -- The policy itself, as the person's own schedule or certificate of that number names it (not another letter).
            (SELECT json_build_object('name',named.product_name,'insurer',named.insurer) FROM policies named JOIN policy_members npm ON npm.policy_id=named.id AND npm.account_id=named.account_id
              WHERE named.account_id=p.account_id AND named.id<>p.id AND ${activePredicate("named")} AND named.superseded_at IS NULL AND named.processing_status='ready'
                AND npm.family_member_id=$2 AND npm.source<>'scheme_reference_match' AND coalesce(named.document_role,'') NOT IN ('other','insurer_letter')
                AND nullif(btrim(coalesce(named.product_name,'')),'') IS NOT NULL
                AND length(regexp_replace(lower(coalesce(p.policy_number,'')),'[^a-z0-9]','','g'))>=5
                AND regexp_replace(lower(coalesce(named.policy_number,'')),'[^a-z0-9]','','g')=regexp_replace(lower(coalesce(p.policy_number,'')),'[^a-z0-9]','','g')
              -- The schedule or certificate before a receipt or statement of the policy, then the newest.
              ORDER BY (coalesce(named.document_role,'') IN ('personal_schedule','certificate')) DESC,named.created_at DESC LIMIT 1) AS named_paper
       FROM policies p
      WHERE p.account_id=$1 AND p.document_role=ANY($3::text[]) AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")}
        AND (EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
          -- A reminder is often linked only by its printed policy number (TE2 on #1317): it counts when that number is the
          -- number of a current document of the person's own, linked to them directly.
          OR (length(regexp_replace(lower(coalesce(p.policy_number,'')),'[^a-z0-9]','','g'))>=5 AND EXISTS(SELECT 1 FROM policies own JOIN policy_members opm ON opm.policy_id=own.id AND opm.account_id=own.account_id
                WHERE own.account_id=p.account_id AND own.id<>p.id AND ${activePredicate("own")} AND own.superseded_at IS NULL AND opm.family_member_id=$2 AND opm.source<>'scheme_reference_match'
                  AND regexp_replace(lower(coalesce(own.policy_number,'')),'[^a-z0-9]','','g')=regexp_replace(lower(coalesce(p.policy_number,'')),'[^a-z0-9]','','g'))))
        AND EXISTS(SELECT 1 FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id AND pg.page_number<=3 AND ($4::text IS NULL OR pg.text ~* $4))
      ORDER BY p.created_at DESC LIMIT $5`, [accountId, familyMemberId, roles, pattern, most]);
  if (!docs.rows.length) return [];
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number`,
    [accountId, docs.rows.map((d) => d.id)]);
  return docs.rows.map(({ named_paper, ...doc }) => {
    const own = pages.rows.filter((p) => p.policy_id === doc.id).map((p) => ({ page: p.page_number, text: p.text ?? "" }));
    return { ...doc, policy_name: named_paper?.name ?? null, policy_name_insurer: named_paper?.insurer ?? null, pages: own, day: letterDay(own.find((p) => p.page === 1)?.text) };
  });
}

/** The person's own notices (a notice or an insurer's letter, current) that warn a premium is unpaid and the policy lapses
 * on a date not yet passed. A warning whose policy has a premium paid on or after 92 days before that date (the grace
 * period it is about) is settled and left out, and so is one a later letter says was paid. */
export async function lapseWarningsFor(accountId: string, familyMemberId: string, today: number): Promise<LapseWarningDoc[]> {
  const found = (await noticesAbout(accountId, familyMemberId, ["other", "insurer_letter"], "laps|grace|unpaid|overdue|outstanding|(not|n.t|yet to)[[:space:]]+([a-z]+[[:space:]]+){0,2}(receive|arrive|reach|come in)|not[[:space:]]+(been[[:space:]]+)?paid|(not|n.t|unable[[:space:]]+to|able[[:space:]]+to)[[:space:]]+([a-z]+[[:space:]]+){0,2}(collect|deduct|take|debit|charge|pay|successful)|unsuccessful|(rejected|returned|declined|refused)[[:space:]]", 40)).flatMap(({ pages, day: written, ...doc }) => {
    const w = lapseWarningOf(pages);
    const day = w ? dayOf(w.lapsesOn) : null;
    return w && day != null && day >= today ? [{ written, pages, warning: { ...doc, ...w } }] : [];
  });
  if (!found.length) return [];
  const paid = await query<{ policy_number: string | null; payment_date: string }>(
    `SELECT policy_number,payment_date::text AS payment_date FROM premium_records WHERE account_id=$1 AND payment_date IS NOT NULL AND policy_number IS NOT NULL`, [accountId]);
  // A later letter about the same policy that says the money came ends the warning ("We collected your December premium.").
  const came = (await noticesAbout(accountId, familyMemberId, ["other", "insurer_letter"], "received|paid|collected|taken|cleared|reached us|deducted|came in|come in|arrived|through|thank you|reinstat", 40));
  return found.filter(({ warning: w, written, pages }) => {
    const n = normalizedIdentifier(w.policy_number), day = dayOf(w.lapsesOn)!;
    if (n && written != null && came.some((d) => d.id !== w.id && d.day != null && d.day > written && normalizedIdentifier(d.policy_number) === n && maybeSameInsurer(d.insurer, w.insurer) && saysPremiumCame(d.pages, pages, written))) return false;
    return !n || !paid.rows.some((r) => normalizedIdentifier(r.policy_number) === n && (dayOf(r.payment_date) ?? -1) >= day - 92);
  }).map((f) => f.warning);
}
