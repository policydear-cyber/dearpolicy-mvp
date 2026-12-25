import { printedDay } from "@/lib/benefit-table/dates";
import { printedDateMatches } from "@/lib/documents/evidence";
import { onlyOtherPolicyOn, takenBack } from "@/lib/policies/printed-lapse";
/**
 * Whether an insurer's page states, as a fact, that the policy itself has ended or matured: "The policy has now ended.",
 * "Your plan matured on 1 March 2016.", "The maturity payout of S$38,450.00 was paid to you on 01/03/2016." (TE2 round 107
 * #2: an endowment whose maturity letter says it ended stayed "Death: Covered" on Home and asked "Renewed?").
 *
 * Every policy stays in force until something on file says otherwise (DC, 31 Oct): a printed end date alone never ends
 * it. This is that something, printed by the insurer, as the household's "I didn't renew it" is the household's word. So:
 * - only a sentence whose subject is this/the/your policy, plan or contract, ending in "has ended", "has matured" or
 *   "matured on <date>", with nothing else after it, never a future or a condition ("will end", "If the policy has
 *   matured…", "Upon maturity…"), an illustration, or something else ending ("has ended its premium term");
 * - or the policy's maturity payout, benefit or value printed as paid on a date, with nothing after it;
 * - never a rider's, benefit's or add-on's end, and never on a page that also says the policy remains in force, any cover
 *   continues, it was reinstated, renewed or rolled into a new policy, or that it is whole-life cover.
 * Pure; no I/O. The sentences found are returned as printed, so a card can quote them.
 */
export type PrintedEnd = { sentences: string[]; matured: boolean; /** The insurer printed it cancelled (from the start, or
 * on a date) or surrendered on a date: it ends the policy whatever end date its schedule prints (TE2 round 128: a term
 * life cancelled in its free-look period still showed Covered until 2056 and counted in Premiums). */ cancelled?: boolean;
  /** The end was a surrender (TE2 round 144 A1/A2): said as one, never as "cancelled". */ surrendered?: boolean;
  /** The date a maturity sentence prints for itself ("Your policy matured on 01/12/2026.", "The maturity payout was paid to
   * you on 01/03/2016."), as printed: a maturity on a day that has come ends a policy whose schedule prints no end date. */
  maturedOn?: string;
  /** The day a "has ended" page gives for the end itself: "Your policy ended on 10/12/2026.", or, for "The policy has now
   * ended.", the day it says the claim was paid (TE2 round 158: a policy that had paid S$250,000 on a death stayed
   * "Covered" to 2042 with its premium counted). Such an end can come before the end date its schedule prints. */
  endedOn?: string };

/** A printed date: "1 March 2016", "1 Mar 2016", "March 1, 2016", "01/03/2016". */
const DATE = String.raw`(?:\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})`;
const MONEY = String.raw`(?:[A-Z]{1,3}\$|\$|[A-Z]{3}\s?|RM\s?)\s*\d[\d,]*(?:\.\d+)?`;
/** The sentence ends there, or only a date of the end follows (an allow-list: "has ended its premium term", "has ended
 * for Imran", "matured in value to S$12,000" never end the policy; Critic and TE2 on #1284). */
const ENDS_HERE = String.raw`(?:\s+(?:on|as\s+at|with\s+effect\s+from|w\.?e\.?f\.?|since)\s+${DATE})?\s*[.!]?\s*$`;
const ENDED = new RegExp(String.raw`\b(?:this|the|your)\s+(?:policy|plan|contract)\s+(?:has\s+(?:now\s+)?|had\s+|is\s+now\s+)?(?:fully\s+)?(?:ended|matured)` + ENDS_HERE, "i");
/** What else a letter may say in the sentence that ends the policy, set aside before it is read: "and no more premiums are
 * due", "when we paid the claim", "following payment of the death claim". Closed, at the end of the sentence. */
const CLAIM = String.raw`(?:(?:the|your|this)\s+)?(?:(?:death|critical\s+illness|terminal\s+illness|disability|tpd)\s+)?(?:claim|benefit)`;
const ENDING_TAIL = new RegExp(String.raw`(?:,?\s+(?:when\s+we\s+paid\s+${CLAIM}|(?:following|after|on|upon)\s+(?:the\s+)?payment\s+of\s+${CLAIM}|and\s+(?:no\s+(?:more|further)\s+premiums?\s+(?:is|are|will\s+be)\s+(?:due|payable)|you\s+(?:do\s+not|don['’]t)\s+need\s+to\s+pay\s+(?:any\s+)?(?:more|further)\s+premiums?)))+\s*[.!]?\s*$`, "i");
/** The claim printed as paid on a date, as a whole sentence: "We paid S$250,000 to your bank account on 10/12/2026." */
const CLAIM_PAID = new RegExp(String.raw`^(?:we\s+(?:have\s+)?paid\s+(?:you\s+)?(?:${CLAIM}(?:\s+of\s+)?)?(?:${MONEY})?|(?:the|your)\s+(?:(?:death|critical\s+illness|disability)\s+)?(?:claim|benefit)(?:\s+of\s+${MONEY})?\s+(?:was|has\s+been)\s+paid)(?:\s+(?:to\s+you|(?:in)?to\s+your\s+(?:\w+\s+){0,2}account))?\s+on\s+(${DATE})\s*[.!]?$`, "i");
/** The page is about a claim that ends a policy, not a hospital bill or a refund. */
const ENDING_CLAIM = /\b(?:death|critical\s+illness|terminal\s+illness|total\s+(?:and\s+|&\s+)?permanent\s+disability|tpd)\b/i;
/** The policy's own maturity payout printed as paid on a date, and nothing after it: "The maturity payout of S$38,450.00
 * was paid to you on 01/03/2016." Never a payout with no date, or under another plan. */
const PAID = new RegExp(String.raw`\b(?:the|your)\s+(?:guaranteed\s+|total\s+)?maturity\s+(?:payout|pay-?out|benefit|value|proceeds|amount|sum)(?:\s+of\s+${MONEY})?\s+(?:was|has\s+been)\s+(?:paid|credited|disbursed)(?:\s+(?:to\s+you|into\s+your\s+(?:\w+\s+){0,2}account))?\s+on\s+${DATE}\s*[.!]?\s*$`, "i");
/** "Your policy was cancelled from the start on 05/12/2026 and is not in force.", "The policy has been cancelled with
 * effect from 1 March 2026." Only cancelled, voided or rescinded as a fact (a termination is a lapse notice's, printed-lapse.ts); only "from the start / inception",
 * a date, and "and is not / no longer in force" may follow (an allow-list: "cancelled due to non-payment", "cancelled at
 * your request if…" and "terminated for the rider" never end it here). */
const CANCELLED = new RegExp(String.raw`\b(?:this|the|your)\s+(?:policy|plan|contract)\s+(?:was|has\s+(?:now\s+)?been|had\s+been|is\s+now)\s+(?:cancell?ed|voided|rescinded)(?:\s+(?:from\s+(?:the\s+start|inception|(?:its|the)\s+(?:start|commencement|issue)(?:\s+date)?)|ab\s+initio))?(?:\s+(?:on|as\s+at|with\s+effect\s+from|w\.?e\.?f\.?|since|effective)\s+${DATE})?(?:\s*,?\s+and\s+(?:is|was)\s+(?:not|no\s+longer)\s+in\s+force)?\s*[.!]?\s*$`, "i");
/** "Your policy was surrendered on 02/11/2026.", "The plan has been surrendered and cancelled with effect from 1 July 2026,
 * and the cash value was paid to you." A surrender ends the whole policy for good, as a fact on a date (TE2 round 144
 * A1/A2: a surrendered whole life still counted on Home's Death tile and in Premiums). Never "partially surrendered",
 * units or a rider surrendered, a surrender value quoted, or one that will or may happen (CONDITIONAL, PART below). */
const SURRENDERED = new RegExp(String.raw`\b(?:this|the|your)\s+(?:policy|plan|contract)\s+(?:was|has\s+(?:now\s+)?been|had\s+been)\s+(?:fully\s+)?surrendered(?:\s+and\s+cancell?ed)?\s+(?:on|as\s+at|with\s+effect\s+from|w\.?e\.?f\.?|effective(?:\s+from)?)\s+${DATE}\b`, "i");
/** After a surrender's date, words that make it a part, a condition or someone else's (Critic on PR 1351: "surrendered on
 * 02/11/2026 subject to receipt of the original policy", "... for 3 units", "... by the previous owner and later transferred
 * to you"). "and the cash value was paid to you" is an ordinary close and still ends it. */
const SURRENDER_NOT_WHOLE = /\b(?:subject\s+to|pending|provided|conditional\w*|units?|portion|partial\w*|part\s+of|withdraw\w*|transferr?ed|assigned|assignment|previous\s+(?:owner|policyholder)|former\s+(?:owner|policyholder))\b/i;
/** "Your policy was not renewed.", "... was not renewed when it expired on 19/11/2026.", "Your policy expired on 19/11/2026
 * and was not renewed." (TE2 round 151: an old car policy's no-claim letter; its S$1,340 a year stayed in the total). The
 * whole sentence, so "not renewed yet", "not renewed if…" and "not renewed for the rider" say nothing. Like "has ended", it
 * ends only a policy whose printed end date has passed (policy-dates-load.ts). */
const NOT_RENEWED = new RegExp(String.raw`\b(?:this|the|your)\s+(?:(?:car|motor|vehicle|travel|home|health|medical)\s+)?(?:insurance\s+)?(?:policy|plan|contract)\s+(?:was\s+not\s+renewed(?:\s+(?:on|after)\s+${DATE}|\s+when\s+it\s+(?:ended|expired)(?:\s+on\s+${DATE})?|\s+and\s+(?:has\s+)?(?:ended|expired)(?:\s+on\s+${DATE})?)?|(?:has\s+)?(?:ended|expired)\s+on\s+${DATE}\s+and\s+was\s+not\s+renewed)\s*[.!]?\s*$`, "i");
const CONDITIONAL = /\b(?:if|when|whenever|once|should|unless|upon|until|in\s+the\s+event|will|would|shall|may|might|can|could|expected)\b/i;
/** A terms page's standing rule ("Where premiums are unpaid, the policy is cancelled", "in case of fraud the policy may be
 * voided") is not a letter saying this policy was cancelled (Critic, PR 1311). */
const CANCEL_RULE = /\b(?:where|wherever|in\s+case|provided|event|whether|upon|may\s+be)\b/i;
const NOT_A_FACT = /\b(?:illustrat\w*|example|projected|projection|assum\w*|hypothetical|e\.g\.)/i;
const PART = /\b(?:riders?|supplementary|add-?on|optional\s+benefits?|additional\s+benefits?)\b/i;
/** The page says cover goes on, or the policy came back or rolled into another: never an end. */
const STILL_ON = /\b(?:remains?|continues?|stays?|is\s+still)\s+in\s+force\b|\bcover(?:age)?\b[^.]{0,80}?\b(?:continues?|remains?|stays?)\b|\breinstat\w*|\bnew\s+(?:policy|plan|contract)\b|\brolled?\s+over\b|\b(?:has\s+been|was|is)\s+renewed\b|\bwhole[\s-]+(?:of[\s-]+)?life\b|\blifetime\s+cover|\b(?:remains?|is\s+still|stays?)\s+active\b|\bwill\s+(?:be\s+)?renew|\b(?:restored|reactivated|revived|resumed|reissued)\b|\bno\s+longer\s+(?:cancell?ed|void(?:ed)?|rescinded)\b/i;
/** "no cover continues", "no further coverage continues": the policy ended, said the other way round. */
const WHOLE_LIFE = /\bwhole[\s-]+(?:of[\s-]+)?life\b|\blifetime\s+cover/gi;
/** The letter says this same policy carries on (TE2 on #1384: "…matured on 01/12/2026. The proceeds were reinvested in
 * the same policy, which continues."). Closed shapes (Critic on #1399): reinvested in this policy itself, never in
 * something else; "this/the/your policy continues" as a plain fact, never another policy's, a negation or a condition. */
const CARRY_TAIL = String.raw`(?:\s+(?:on\s+the\s+same\s+terms|unchanged|as\s+before|in\s+force|with\s+the\s+same\s+cover|for\s+a\s+further\s+\d{1,2}\s+years?))?`;
/** Whole sentences only, stated as a fact: the proceeds were reinvested in this policy itself (and nothing after it but
 * ", which continues"), or this policy continues (and nothing after it but a closed tail). */
const REINVESTED_HERE = new RegExp(String.raw`^(?:the|your)\s+(?:maturity\s+)?(?:proceeds|payout|benefit|value|amount|sum)\s+(?:was|were|has\s+been|have\s+been)\s+reinvested\s+in(?:to)?\s+(?:the\s+same|this|your)\s+(?:policy|plan|contract)(?:,\s+which\s+continues${CARRY_TAIL})?$`, "i");
const POLICY_CONTINUES = new RegExp(String.raw`^(?:this|the|your)\s+(?:policy|plan|contract)\s+continues${CARRY_TAIL}$`, "i");
const policyCarriesOn = (t: string) => t.split(/(?<=[.!?])\s+/).map((x) => x.trim().replace(/[.!]+$/, "")).some((x) => REINVESTED_HERE.test(x) || POLICY_CONTINUES.test(x));
/** The end taken back (TE2 on #1435), as a whole sentence only: "We have since renewed it.", "Your policy has since been
 * renewed." A condition, a denial or another policy in it is no such sentence (Critic on #1446). */
const RENEWED_SINCE = /^(?:we\s+have\s+(?:since|now)\s+renewed\s+(it|(?:this|the|your)\s+(?:policy|plan|contract))|(it|(?:this|the|your)\s+(?:policy|plan|contract))\s+has\s+(?:since|now)\s+been\s+renewed)\s*\.?$/i;
/** A whole request still open, in the present: "Please pay S$500.00 by 5 January 2027 to keep your cover.", "To keep your
 * policy, please pay by…", "You can still renew your policy by…". What was asked once and not paid is no offer. */
const COVER = String.raw`(?:it|(?:your\s+|the\s+)?(?:cover(?:age)?|policy|plan)(?:\s+(?:going|in\s+force))?)`;
const KEEP = String.raw`(?:keep|continue|maintain|renew)\s+` + COVER;
const KEEP_COVER_OFFER = new RegExp(String.raw`^(?:please\s+pay\b(?:(?!\b(?:not|never|if|unless)\b)[^!?;:]){0,80}\bto\s+${KEEP}|to\s+${KEEP}\s*,?\s*(?:please\s+)?pay\b(?:(?!\b(?:not|never|if|unless)\b)[^!?;:]){0,80}|you\s+can\s+still\s+renew(?:\s+${COVER})?(?:\s+by\s+paying\s+(?:[A-Z]{0,3}\$|SGD\s?)?[\d.,]+)?(?:\s+(?:by|until|before)\s+[\w\s/-]{4,30})?)\s*\.?$`, "i");
const NO_COVER_ON = /\bno\s+(?:further\s+)?cover(?:age)?\s+continues\b/gi;

/** Ordinary closing sentences of a surrender, cancellation or maturity letter that hold a "still on" word and yet say
 * nothing of this policy going on: another policy is in force, this one cannot be reinstated, its cover does not continue,
 * or the reader may take a new policy (a surrendered policy stayed "Covered" for any of them). Whole sentences in closed
 * shapes only, set aside before STILL_ON is looked for; anything else keeps its say. */
const POLICY_WORD = String.raw`(?:policy|plan|contract)`;
const NOT_THIS_ONE_ON: readonly RegExp[] = [
  new RegExp(String.raw`^(?:please\s+note\s+that\s+)?(?:(?:once|after)\s+(?:it\s+is\s+|it\s+has\s+been\s+)?(?:surrendered|cancell?ed|matured),?\s+)?(?:(?:this|the|your|a)\s+(?:(?:surrendered|cancell?ed|matured)\s+)?${POLICY_WORD}|it)\s+(?:cannot|can\s+not|can\s+no\s+longer|may\s+not|will\s+not)\s+be\s+(?:reinstated|revived|restored|reactivated|renewed)(?:\s+(?:once|after)\s+(?:it\s+(?:is|has\s+been)\s+)?(?:surrendered|cancell?ed|surrender|cancellation))?$`, "i"),
  new RegExp(String.raw`^(?:please\s+note\s+that\s+)?(?:(?:your|the|all)\s+)?cover(?:age)?(?:\s+under\s+(?:this|the|your)\s+${POLICY_WORD})?\s+(?:(?:does|will)\s+not\s+(?:continue|remain\s+in\s+force)|no\s+longer\s+(?:continues|remains\s+in\s+force))(?:\s+(?:after|beyond|from)\s+(?:this|that)\s+date)?$`, "i"),
  new RegExp(String.raw`^you\s+(?:may|can|are\s+welcome\s+to)\s+(?:apply\s+for|buy|purchase|take\s+(?:up|out))\s+a\s+new\s+${POLICY_WORD}(?:\s+(?:with\s+us|at\s+any\s+time|with\s+us\s+at\s+any\s+time))?$`, "i"),
  new RegExp(String.raw`^please\s+(?:call|contact)\s+us\s+if\s+you\s+(?:wish|want|would\s+like)\s+to\s+(?:apply\s+for|buy|purchase|take(?:\s+(?:up|out))?)\s+a\s+new\s+${POLICY_WORD}$`, "i"),
  new RegExp(String.raw`^if\s+you\s+(?:wish|want|would\s+like)\s+to\s+(?:apply\s+for|buy|purchase|take(?:\s+(?:up|out))?)\s+a\s+new\s+${POLICY_WORD}(?:\s+with\s+us)?,\s+please\s+(?:call|contact|speak\s+to|get\s+in\s+touch\s+with)\s+(?:us|your\s+(?:financial\s+)?(?:adviser|advisor|consultant|agent|representative))$`, "i"),
];
const setAside = (sentence: string) => { const t = sentence.trim().replace(/[.!]+$/, ""); return onlyOtherPolicyOn(t) || NOT_THIS_ONE_ON.some((re) => re.test(t)); };

export function printedPolicyEnd(pages: { page: number; text: string }[]): PrintedEnd | null {
  const flat = pages.map((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/).map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x && !setAside(x)).join(" "));
  // A whole-life plan's name ("Kestrel Whole Life Classic") says nothing against its surrender or cancellation: there the
  // whole-life words alone do not keep it on (TE2 round 144); every other "still on" word still does.
  if (flat.some((t) => STILL_ON.test(t.replace(NO_COVER_ON, " ").replace(WHOLE_LIFE, " ")))) return null;
  if (flat.some(policyCarriesOn)) return null;
  const wholeLifeOnly = flat.some((t) => STILL_ON.test(t.replace(NO_COVER_ON, " ")));
  // A page headed for a rider or an add-on is about that part, whatever its sentence calls it.
  const heading = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  if (heading.some((l) => PART.test(l))) return null;
  // Lines are cut apart (a heading or a "Policy No.:" line is never part of a sentence), except a line wrapped mid-sentence.
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  // An offer still open to keep the cover: "was not renewed" is not yet the end.
  const offerOpen = sentences.some((t) => KEEP_COVER_OFFER.test(t));
  const found: string[] = [];
  let matured = false, cancelled = false, surrendered = false;
  const maturedOn: string[] = [];
  const endedOn: string[] = [];
  let undatedEnd = false;
  for (const printed of sentences) {
    const sentence = printed.replace(ENDING_TAIL, ".");
    const c = CANCELLED.exec(sentence), sur = SURRENDERED.exec(sentence), nr = wholeLifeOnly || offerOpen ? null : NOT_RENEWED.exec(sentence);
    // On a page whose only "still on" words are a whole-life name, only a cancellation or surrender ends it.
    const m = (wholeLifeOnly ? null : ENDED.exec(sentence) ?? PAID.exec(sentence)) ?? c ?? sur ?? nr;
    if (!m) continue;
    const before = sentence.slice(0, m.index).trim();
    // The policy (or its maturity payout) is the subject: nothing before it but a lead-in ending in "that", a comma or a
    // colon ("We are pleased to confirm that…", "Dear Mr Lim,"). "Your son's plan under this policy has ended" is not it.
    if (before && !/(?:\bthat|[,:])$/i.test(before)) continue;
    // "when it expired on <date>" is part of the not-renewed shape itself, no condition; one before it still is.
    if (CONDITIONAL.test(m === nr ? before : sentence) || NOT_A_FACT.test(sentence) || PART.test(sentence)) continue;
    if (printed.length > 240) continue;
    if (m === c && CANCEL_RULE.test(sentence)) continue;
    if (m === sur && SURRENDER_NOT_WHOLE.test(sentence.slice(m.index))) continue;
    found.push(printed);
    if (m !== c && m !== sur && m !== nr && !/matur/i.test(m[0])) { const on = new RegExp(String.raw`\b(?:on|as\s+at|with\s+effect\s+from|w\.?e\.?f\.?|since)\s+(${DATE})\s*[.!]?\s*$`, "i").exec(m[0]); if (on) endedOn.push(on[1]); else undatedEnd = true; }
    if (/matur/i.test(m[0])) {
      matured = true;
      const on = new RegExp(String.raw`\b(?:on|as\s+at|with\s+effect\s+from|w\.?e\.?f\.?|since)\s+(${DATE})\s*[.!]?\s*$`, "i").exec(m[0]);
      if (on) maturedOn.push(on[1]);
    }
    if (m === c) cancelled = true;
    if (m === sur) { cancelled = true; surrendered = true; }
  }
  // A later sentence that says this policy is in force again, or renewed since, takes the end back (TE2 on #1435).
  const foundDays = found.flatMap((x) => printedDateMatches(x)).map((d) => printedDay(d.iso)).filter((d): d is number => d != null);
  if (found.length && takenBack(pages, new Set(found), foundDays, RENEWED_SINCE)) return null;
  if (undatedEnd && !endedOn.length && sentences.some((x) => ENDING_CLAIM.test(x))) for (const x of sentences) { const paid = CLAIM_PAID.exec(x); if (paid) endedOn.push(paid[1]); }
  const endDays = [...new Set(endedOn.map((d) => d.replace(/\s+/g, " ")))];
  return found.length ? { sentences: [...new Set(found)], matured, ...(!offerOpen && endDays.length === 1 ? { endedOn: endDays[0] } : {}), ...(cancelled ? { cancelled: true } : {}), ...(surrendered ? { surrendered: true } : {}),
    // One date only: two maturity sentences with different dates say nothing sure.
    ...(new Set(maturedOn.map((d) => d.replace(/\s+/g, " "))).size === 1 ? { maturedOn: maturedOn[0].replace(/\s+/g, " ") } : {}) } : null;
}

/** For SQL: pages worth reading with printedPolicyEnd (a cheap first pass; the rule above decides). */
export const PRINTED_END_SQL = "(policy|plan|contract)[[:space:]]+(has[[:space:]]+|had[[:space:]]+|was[[:space:]]+|is[[:space:]]+now[[:space:]]+)?(now[[:space:]]+)?(been[[:space:]]+)?(fully[[:space:]]+)?(ended|matured)|maturity[[:space:]]+(payout|pay-?out|benefit|value|proceeds|amount|sum|claim)|(policy|plan|contract)[[:space:]]+(was|has[[:space:]]+(now[[:space:]]+)?been|had[[:space:]]+been|is[[:space:]]+now|is)[[:space:]]+(cancell?ed|voided|rescinded)|(policy|plan|contract)[[:space:]]+(was|has[[:space:]]+(now[[:space:]]+)?been|had[[:space:]]+been)[[:space:]]+(fully[[:space:]]+)?surrendered|was[[:space:]]+not[[:space:]]+renewed";

/** The day a printed maturity date reads as, or null. */
export function maturityDay(maturedOn: string | null | undefined): number | null {
  return maturedOn ? printedDay(maturedOn.replace(/,/g, "").replace(/\s+/g, " ").trim()) : null;
}
/** Has the printed maturity day come? "12/01/2026" may be 12 January or 1 December: with both parts 12 or less and
 * different, both readings must have come (Critic on #1384), so a date printed the other way round never ends a policy
 * early. */
export function maturityDayCame(maturedOn: string | null | undefined, today: number): boolean {
  const day = maturityDay(maturedOn);
  if (day == null || day > today) return false;
  const m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/.exec((maturedOn ?? "").trim());
  if (!m || +m[1] > 12 || +m[3] > 12 || +m[1] === +m[3]) return true;
  const other = printedDay(`${m[3]}${m[2]}${m[1]}${m[2]}${m[4]}`);
  return other != null && other <= today;
}
