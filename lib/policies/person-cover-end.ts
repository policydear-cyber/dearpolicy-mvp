import { activePredicate } from "@/lib/lifecycle/scopes";
import { searchFor, widened } from "@/lib/db/page-search";
import { query } from "@/lib/db/client";
import { oncePerRequest } from "@/lib/db/once-per-request";
import { printedDay } from "@/lib/benefit-table/dates";
import { REFERENCE_ROLES } from "@/lib/documents/intelligence";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maturityDay, maturityDayCame } from "@/lib/policies/printed-ended";

/**
 * An insurer's letter that ends one insured person's cover while the policy goes on for the others: "Cover for Kiran under
 * this policy was cancelled on 30/11/2026. Cover for your other dependants continues." (TE2 round 156: the child still
 * showed as covered). It ends nothing for anyone else and never the policy (printed-ended.ts reads that).
 *
 * It only ever takes cover away, so it is strict both ways (Critic on #1461). The end is a whole sentence in a closed shape:
 * the person named in full, or "your son" on a letter linked to that one child; a printed date; the policy's own number if
 * one is printed; a listed reason. And every other line of the letter must be understood: a letterhead row, one of a few
 * ordinary sentences (harmless), another person's own end, or a sign-off. Anything else and nothing is ended.
 */
export type PersonCoverEnd = { memberId: string; /** The printed day, ISO. */ on: string; /** That day has come: the cover is no longer current. */ passed: boolean;
  /** The last day the letter prints for converting to a personal plan, ISO. */ convertBy: string | null; /** The insurer's own sentence. */ sentence: string; /** The letter. */ documentId: string;
  /** Ended with this person's own cover ("your family's cover"): only on papers that name them both. */ withMember?: string;
  /** The letter says the cover has ended and dates only the leaving, so no page may say it "ended on" that day. */ dayNotPrinted?: true };
export type CoverEndPerson = { id: string; /** Full names. */ names: string[]; relationship: string | null; /** The letter is linked to this person and no one else. */ only?: boolean };

export const DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})`;
const NUMBERED = String.raw`(?:\s+(?:number\s+|no\.?\s*)?(?=[\w/-]*\d)[\w/-]+)?`;
const POLICY = String.raw`(?:this|the|your)\s+(?:group\s+)?(?:policy|plan|scheme)${NUMBERED}`;
const UNDER = String.raw`(?:\s+(?:under|on|by)\s+${POLICY})?`;
const COVER = String.raw`(?:insurance\s+)?cover(?:age)?`;
const PAST = String.raw`(?:(?:has\s+)?ended|has\s+(?:now\s+)?ceased|ceased|stopped|(?:was|has\s+(?:now\s+)?been)\s+(?:cancell?ed|terminated|ended|stopped))`;
const COMING = String.raw`(?:ends|ceases|stops|(?:will|is\s+(?:due\s+)?to)\s+(?:end|cease|stop|be\s+(?:cancell?ed|terminated|ended|stopped)))`;
const ON = String.raw`\s+(on|after|from|with\s+effect\s+from|effective(?:\s+from)?|w\.?e\.?f\.?)\s+(${DATE})`;
/** The kind of relative a plan drops as a whole ("parents are no longer covered"). */
const GROUP = String.raw`(?:parents|children|spouses|dependants|dependents)`;
/** A listed reason may follow: age, a request, marriage, leaving. Never a part of the cover or a second clause. */
const REASON = String.raw`(?:\s*,?\s+(?:at\s+your\s+request|(?:as|because|since|following|due\s+to)\s+(?=[^,;.]*\b(?:age|aged|turn(?:s|ed)|request(?:ed)?|married|marriage|left|leaving|resigned|resignation|death|died|passed\s+away)\b)(?:(?!\b(?:cover\w*|benefits?|treatment|but|if|unless|until|except|only|may|might)\b)[^,;.?!]){0,100}|(?:which\s+(?:is|was)\s+)?the\s+(?:date|day)\s+(?:of\s+(?:his|her|their)\s+death|(?:he|she|they)\s+(?:died|passed\s+away))|(?:as|because|since)\s+${GROUP}\s+are\s+no\s+longer\s+(?:covered|eligible|insured)(?:\s+(?:under|on|by|for)\s+${POLICY})?))?`;
const LEAD = String.raw`^(?:(?:we\s+(?:write|are\s+writing|wish|would\s+like)\s+to\s+(?:confirm|inform\s+you|let\s+you\s+know|advise\s+you)|we\s+confirm|please\s+note)(?:\s+that)?\s+)?`;
const END = String.raw`\s*[.!]?\s*$`;

export const escaped = (s: string) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, String.raw`\s+`);
const TITLE = String.raw`(?:(?:mr|mrs|ms|miss|mdm|madam|master|dr)\.?\s+)?`;
const CHILD = /^(?:child|son|daughter)$/i, SPOUSE = /^(?:spouse|husband|wife|partner)$/i, PARENT = /^(?:parent|mother|father)$/i;
/** What a letter to the policyholder may call this person. "Your son" is a child saved as a son, or the household's only
 * child: never a guess between two (Critic on #1461). */
function relationWords(relationship: string | null, onlyChild: boolean, onlyParent: boolean): string | null {
  const r = (relationship ?? "").toLowerCase();
  if (CHILD.test(r)) return ["child", "dependant", "dependent", ...(r !== "daughter" && (r === "son" || onlyChild) ? ["son"] : []), ...(r !== "son" && (r === "daughter" || onlyChild) ? ["daughter"] : [])].join("|");
  if (SPOUSE.test(r)) return ["spouse", "partner", "dependant", "dependent", ...(r !== "wife" ? ["husband"] : []), ...(r !== "husband" ? ["wife"] : [])].join("|");
  if (PARENT.test(r)) return ["parent", "dependant", "dependent", ...(r !== "father" && (r === "mother" || onlyParent) ? ["mother"] : []), ...(r !== "mother" && (r === "father" || onlyParent) ? ["father"] : [])].join("|");
  return null;
}
/** The same person as one of a kind the plan drops. */
const groupOf = (relationship: string | null): string | null => { const r = relationship ?? ""; return CHILD.test(r) ? "children" : SPOUSE.test(r) ? "spouses" : PARENT.test(r) ? "parents" : null; };
/** "you and your children": the one written to and relatives of another kind than this person, so never a word about them. */
const keptWith = (relationship: string | null): string => {
  const kinds = [[CHILD, "children|child|son|daughter"], [SPOUSE, "spouse|husband|wife|partner"], [PARENT, "parents?|mother|father"]] as const;
  const own = kinds.findIndex(([re]) => re.test(relationship ?? ""));
  return own < 0 ? "(?!)" : String.raw`you(?:\s+and\s+your\s+(?:${kinds.filter((_, k) => k !== own).map(([, w]) => w).join("|")}))?`;
};
const ANY_RELATION = "(?:son|daughter|child|mother|father|parent|spouse|husband|wife|partner|dependant|dependent)";

function shapes(person: CoverEndPerson, onlyChild: boolean, onlyParent = false, toSomeoneElse = true, /** First names that are surely theirs on this letter (calledIn). */ called: readonly string[] = []): { subject: string; past: RegExp[]; coming: RegExp[] } | null {
  const names = person.names.map((n) => n.trim()).filter((n) => n.split(/\s+/).length > 1).map((n) => TITLE + escaped(n));
  const relation = person.only && toSomeoneElse ? relationWords(person.relationship, onlyChild, onlyParent) : null;
  // "From 01/04/2027 your plan will no longer cover parents.", on a letter linked to the parent and no one else (TE2 round 182).
  const group = person.only && toSomeoneElse ? groupOf(person.relationship) : null;
  const alone = relation ? [String.raw`your\s+(?:${relation})`] : [];
  // "your son Kiran Rao", "your son, Kiran Rao,": the name decides.
  const named = [...names, ...(names.length ? called.map(escaped) : [])].map((n) => String.raw`(?:your\s+${ANY_RELATION},?\s+)?${n}(?:,(?=\s))?`);
  if (!named.length && !alone.length) return null;
  const who = `(?:${[...named, ...alone].join("|")})`;
  // "Cover for Edwin Ashdown ended when he died on 3 October 2026." (TE2 round 207 #3).
  const both = (verb: string) => [String.raw`(?:(?:your|the)\s+)?${COVER}\s+(?:for|of)\s+${who}${UNDER}\s+${verb}${ON}${UNDER}`, String.raw`${who}['’]s?\s+${COVER}${UNDER}\s+${verb}${ON}${UNDER}`];
  // "Your cover under this policy ends on your last day of work, 30/12/2026." on a letter linked to this person alone (TE2
  // round 165 #2): only someone leaving a job is written to so, and `mine` holds it to the person the letter greets.
  const leaving = (verb: string) => person.only ? [String.raw`your\s+${COVER}${UNDER}\s+${verb}\s+(on|after)\s+(?:your\s+)last\s+(?:working\s+day|day\s+(?:of|at)\s+(?:work|employment|service))\s*[,:(]?\s*(${DATE})\)?`] : [];
  const dropped = `(?:${[who, ...(group ? [group] : [])].join("|")})`, noLonger = String.raw`${POLICY}\s+(?:will\s+no\s+longer|does\s+not|no\s+longer|will\s+not)\s+covers?\s+${dropped}`;
  // Only the day after the last one is sure here: "not renewed on" a day could be either.
  const NOT_RENEWED = String.raw`\s+(after|from|with\s+effect\s+from)\s+(${DATE})`;
  const full = (body: string) => new RegExp(LEAD + body + REASON + END, "i");
  // A birthday that ends a child's cover (TE2 round 212 #1): "Theo Farrow turns 25 on 20 January 2027 and will no longer be covered
  // from that day.", "... ends on 20 January 2027, when Theo turns 25.", "When Theo turns 25 on 20 January 2027, their cover will end."
  const AGED = String.raw`(?:turns?|will\s+turn|reach(?:es)?|will\s+reach)\s+(?:the\s+)?(?:age\s+(?:of\s+)?)?\d{1,3}`;
  const WHEN_AGED = String.raw`,?\s+(?:when|as|the\s+(?:day|date))\s+(?:${who}|he|she|they)\s+${AGED}`, FROM_THAT = String.raw`\b(on|from|after)\s+(?:that|the\s+same)\s+(?:day|date)\s*[.!]?\s*$`;
  const NOT_COVERED = String.raw`(?:no\s+longer(?:\s+be)?|not\s+be)\s+(?:covered|insured)`;
  return { subject: who,
    past: [...both(PAST), ...both(PAST + String.raw`\s+when\s+(?:he|she|they)\s+(?:died|passed\s+away)`), ...leaving(PAST), String.raw`${who}\s+(?:was|has\s+been)\s+removed\s+from\s+${POLICY}${ON}`, String.raw`we\s+(?:have\s+)?removed\s+${who}\s+from\s+${POLICY}${ON}`].map(full),
    coming: [...both(COMING), ...both(COMING).map((b) => b + WHEN_AGED), ...leaving(COMING), String.raw`(?=.*${FROM_THAT})${who}\s+${AGED}\s+on\s+(${DATE}),?\s+and\s+(?:(?:he|she|they)\s+)?(?:will|is|are)\s+${NOT_COVERED}${UNDER}\s+(?:on|from|after)\s+(?:that|the\s+same)\s+(?:day|date)`,
      String.raw`(?=.*${FROM_THAT})${who}\s+${AGED}\s+on\s+(${DATE}),?\s+and\s+(?:his|her|their)\s+${COVER}${UNDER}\s+${COMING}\s+(?:on|from|after)\s+(?:that|the\s+same)\s+(?:day|date)`,
      String.raw`(?:when|as)\s+${who}\s+${AGED}\s+(on)\s+(${DATE}),\s+(?:his|her|their|${who}['’]s?)\s+${COVER}${UNDER}\s+${COMING}`,
      String.raw`(from|with\s+effect\s+from|after)\s+(${DATE}),?\s+${who}\s+(?:is|will)\s+${NOT_COVERED}${UNDER}`, String.raw`we\s+(?:will|shall)\s+(?:stop\s+covering|no\s+longer\s+cover)\s+${who}${UNDER}${ON}${UNDER}`,
      String.raw`${who}\s+will\s+be\s+too\s+old\s+for\s+${POLICY}${ON}`, String.raw`${who}\s+(?:is|was|will)\s+(?:no\s+longer(?:\s+be)?|not\s+be)\s+(?:covered|insured)${UNDER}${ON}${UNDER}`, String.raw`${who}\s+(?:will|is\s+to)\s+be\s+removed\s+from\s+${POLICY}${ON}`,
      String.raw`${who}['’]s?\s+last\s+day\s+of\s+${COVER}${UNDER}\s+(on|is|was|will\s+be)\s+(${DATE})`,
      String.raw`we\s+(?:will|shall)\s+not\s+(?:be\s+renewing|renew)\s+(?:${COVER}\s+for\s+${who}|${who}['’]s?\s+${COVER})${UNDER}${NOT_RENEWED}`, String.raw`(?:(?:(?:your|the)\s+)?${COVER}\s+(?:for|of)\s+${who}|${who}['’]s?\s+${COVER})${UNDER}\s+will\s+not\s+be\s+renewed${NOT_RENEWED}`,
      String.raw`(from|with\s+effect\s+from)\s+(${DATE}),?\s+${noLonger}`, String.raw`${noLonger}\s+(from|with\s+effect\s+from|after)\s+(${DATE})`].map(full) };
}
/** An insurer writing to somebody who has left a job (TE2 round 188 #1: "You left Alder Trading Pte Ltd on 31/08/2026. Your
 * cover under your employer's plan ended on that day.", and the old plan still showed as cover). Said to "you", so it is read
 * only on a letter linked to one person and written to them (`writtenTo`). A plain "your cover ends on" a day to come is most
 * often a term's last day, so a coming end needs the job in its own words. */
const MY_PLAN = String.raw`(?:\s+(?:under|on|by)\s+(?:${POLICY}|(?:your|the)\s+(?:(?:former|previous|old)\s+)?(?:employer|company)['’]s\s+(?:group\s+)?(?:(?:insurance|health|medical)\s+)?(?:plan|policy|scheme|insurance)))?`;
const AND_FAMILY = String.raw`(?:\s+and\s+(?:your\s+family['’]s\s+cover(?:age)?|(?:that|the\s+cover(?:age)?)\s+(?:of|for)\s+your\s+family))`;
const MY_COVER = String.raw`your\s+(?:group\s+)?(?:insurance|(?:insurance\s+)?cover(?:age)?)${AND_FAMILY}?${MY_PLAN}`;
/** An employer's name, and nothing said after it: "You left Alder Trading and remain insured as Arjun's spouse", "... and have
 * rejoined", "You left the dental plan", "You left hospital" are no such statement, and a line not understood ends nothing. */
const EMPLOYER = String.raw`(?!(?:the\s+)?hospital\s+on\b)(?:(?!\b(?:if|when|before|unless|but|cover\w*|insured|plan|policy|scheme|section|riders?|dental|vision|optical|outpatient|benefits?|and\s+(?:you|then|now|later)|have|has|had|are|is|was|were|will|may|can|remain\w*|still|again|continu\w*|re-?join\w*|join\w*|return\w*|moved?|transfer\w*|became|become|start\w*)\b|\bon\s+${DATE})[^,;:]){2,80}?`;
const LEFT = String.raw`you\s+(?:have\s+)?(?:left|resigned\s+from)\s+${EMPLOYER}`;
const LEFT_ON = String.raw`(?:${LEFT}\s+(on)\s+(${DATE})|your\s+employment(?:\s+(?:with|at)\s+${EMPLOYER})?\s+(?:ended|ends|(?:was|has\s+been)\s+terminated)\s+(on)\s+(${DATE})|your\s+last\s+(?:working\s+day|day\s+(?:of|at)\s+(?:work|employment|service))(?:\s+(?:with|at)\s+${EMPLOYER})?\s+(was|is)\s+(${DATE}))`;
const THAT_DAY = String.raw`(?:on\s+)?(?:that|the\s+same)\s+(?:day|date)`;
const yours = (body: string) => new RegExp(LEAD + body + END, "i");
const YOURS: RegExp[] = [
  String.raw`(?:(?:as|because|since)\s+${LEFT}(?:\s+on\s+${DATE})?,\s+)?${MY_COVER}\s+${PAST}${ON}${MY_PLAN}${REASON}`,
  String.raw`(?:as|because|since)\s+${LEFT}(?:\s+on\s+${DATE})?,\s+${MY_COVER}\s+${COMING}${ON}${MY_PLAN}`,
  String.raw`(?:(?:as|because|since)\s+${LEFT}(?:\s+on\s+${DATE})?,\s+)?you\s+(?:are|were|will)\s+no\s+longer(?:\s+be)?\s+(?:covered|insured)${MY_PLAN}${ON}${MY_PLAN}`,
  String.raw`${LEFT_ON}[.,;]?\s+(?:and\s+)?${MY_COVER}\s+(?:also\s+)?(?:${PAST}|${COMING})\s+${THAT_DAY}`,
  String.raw`${LEFT_ON},?\s+and\s+so\s+(?:did|has|does)\s+${MY_COVER}`,
  String.raw`(?:as|because|since)\s+${LEFT_ON},\s+${MY_COVER}\s+(?:has\s+(?:now\s+)?(?:ended|ceased|stopped)|has\s+(?:now\s+)?been\s+(?:cancell?ed|terminated|ended|stopped))`,
].map(yours);
/** An end that names one part of the cover is not the end of it all. */
const ONE_PART = /\b(?:dental|vision|optical|outpatient|section|riders?)\b/i;
/** Someone's cover is said to go on. */
const SOMEONE_GOES_ON = /\b(?:continu\w*|remains?|still|stays?|unaffected|unchanged|not\s+affected)\b/i;
/** Beside such an end: the leaving itself, and the family's own cover going with it. */
const LEFT_ONLY = yours(String.raw`(?:${LEFT}|${LEFT_ON}|(?:we\s+(?:understand|note)\s+(?:that\s+)?)${LEFT}(?:\s+on\s+${DATE})?)`);
const FAMILY_TOO = yours(String.raw`(?:(?:the\s+)?cover(?:age)?\s+(?:of|for)\s+your\s+(?:family|dependants|dependents)|your\s+(?:family|dependants|dependents)['’]s?\s+cover(?:age)?)${MY_PLAN}\s+(?:has\s+)?(?:also\s+)?(?:ended|ceased|stopped)(?:\s+${THAT_DAY}|\s+too|\s+as\s+well)?`);
/** What such a letter goes on to offer (TE2, 26 Dec: "You can change your group life cover to a personal policy. Please apply by
 * 30/09/2026. No health questions are asked." silenced the end above it). A plan still to be bought is no cover today. */
const YOU_ALL = String.raw`you(?:\s+and\s+your\s+(?:family|spouse|children|dependants|dependents))?`;
const OWN_PLAN = String.raw`(?:(?:a|an)\s+(?:new\s+)?(?:personal|individual)|your\s+own(?:\s+(?:personal|individual))?)\s+(?:(?:term\s+)?(?:life|health|hospital|medical|insurance)\s+)?(?:plan|policy|cover(?:age)?)`;
const WITHIN = String.raw`within\s+(?:\d{1,3})\s+days(?:\s+(?:of|after|from)\s+(?:${THAT_DAY}|this\s+(?:letter|date)|${DATE}|leaving|your\s+last\s+day(?:\s+(?:of|at)\s+work)?))?`;
const APPLY_WHEN = String.raw`(?:(?:\s+if\s+you\s+apply)?\s+(?:${WITHIN}|(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+${DATE}))?`;
const OFFER = String.raw`${YOU_ALL}\s+(?:can|may)\s+(?:(?:change|convert|switch|move)\s+(?:(?:your|the|this)\s+(?:group\s+)?(?:(?:term\s+)?(?:life|health|hospital|medical)\s+)?(?:insurance|cover(?:age)?|plan|policy)\s+)?(?:in)?to|buy|take\s+(?:up|out)|apply\s+for)\s+${OWN_PLAN}`;
/** "... without health questions if you apply by 15 January 2027": the offer and its last day in one sentence (TE2 round 198). */
const NO_HEALTH = String.raw`(?:\s+(?:without|with\s+no)\s+(?:any\s+|new\s+|further\s+|answering\s+(?:any\s+)?)?(?:health|medical)\s+(?:questions?|checks?|check-?ups?|examinations?|exams?|tests?|underwriting))?`;
const IF_APPLY = String.raw`if\s+you\s+apply\s+(?:${WITHIN}|(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+${DATE}),\s+${OFFER}${NO_HEALTH}`;
const APPLY = String.raw`(?:please\s+apply|you\s+(?:must|need\s+to|have\s+to|should|can|may)\s+apply(?:\s+for\s+(?:it|this))?|to\s+do\s+(?:so|this),\s+(?:please\s+)?apply)`;
const STILL_CLAIM = String.raw`${YOU_ALL}\s+(?:can|may)\s+(?:still\s+)?(?:claim|make\s+(?:a\s+)?claims?|send\s+(?:us\s+)?claims?)\s+for\s+(?:any\s+)?(?:treatment|bills?|visits?)\s+(?:you\s+(?:had|received)\s+|received\s+|dated\s+)?(?:before|up\s+to|on\s+or\s+before|until)\s+(?:(?:and\s+including\s+)?${DATE}|${THAT_DAY.replace(String.raw`(?:on\s+)?`, "")}|then)`;
const AFTER_LEAVING: RegExp[] = [OFFER + NO_HEALTH + APPLY_WHEN, IF_APPLY, APPLY + APPLY_WHEN, String.raw`(?:no|we\s+(?:do|will)\s+not\s+ask\s+(?:any\s+)?)\s*(?:health|medical)\s+questions?(?:\s+(?:are|will\s+be)\s+asked)?`, String.raw`no\s+(?:health|medical)\s+(?:check|check-?up|examination|exam|test)s?\s+(?:is|are|will\s+be)\s+(?:needed|required)`,
  STILL_CLAIM + String.raw`(?:\s+(?:by|until)\s+${DATE})?`, String.raw`we\s+wish\s+you\s+(?:well|all\s+the\s+best|every\s+success)(?:\s+in\s+your\s+(?:new\s+)?(?:job|role|career|future\s+endeavou?rs))?`].map(yours);
const CLAIMS_BEFORE = [yours(STILL_CLAIM + String.raw`(?:\s+(?:by|until)\s+${DATE})?`), /^claims?\s+for\s+treatment\b.*\bstill\s+be\b/i];
/** "You can still claim for treatment up to 30/09/2026" after an end on 31/08/2026: cover for treatment runs on, or that is the
 * last day to claim. Which is not sure, so nothing is ended. */
const TREATED_UNTIL = new RegExp(String.raw`\bclaims?\s+for\s+(?:any\s+)?(?:treatment|bills?|visits?)\s+(?:you\s+(?:had|received)\s+|received\s+|dated\s+)?(before|up\s+to|on\s+or\s+before|until)\s+(?:and\s+including\s+)?(${DATE})`, "gi");
/** The day to apply by, on the offer's own sentence or the "Please apply by" right after it. */
const OFFER_BY = new RegExp(String.raw`(?:${OFFER}${NO_HEALTH}(?:[.;]?\s+(?:${APPLY}|if\s+you\s+apply))?|if\s+you\s+apply(?=[^.]{0,60},\s+${OFFER}))\s+(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+(${DATE})`, "i");
const FAMILY_NAMED = new RegExp(AND_FAMILY, "i");
/** One relative whose cover ends with theirs: "Your cover and your husband's cover ended on ...", "Cover for you and Callum Dacre
 * ended on ..." (TE2 round 198 #1). Read as "Your cover ended on ...", and the relative goes with them. A relation is the one
 * person of the family it can only be; one the family does not have ends nothing for anyone else. A name must be the family's. */
function withRelative(sentence: string, person: CoverEndPerson, rest: readonly CoverEndPerson[], onlyChild: boolean): { said: string; also: string[] } {
  const names = rest.flatMap((p) => p.names.map((n) => n.trim()).filter((n) => n.split(/\s+/).length > 1)).map((n) => TITLE + escaped(n)).join("|") || "(?!)";
  const word = "spouse|husband|wife|partner|child|son|daughter|children", whom = String.raw`(?:your\s+(?:${word})(?:,?\s+(?:${names}))?|${names})`, of = String.raw`(?:['’]s?)`;
  const m = [String.raw`your\s+${COVER}\s+and\s+(?<who>${whom})${of}\s+${COVER}`, String.raw`your\s+${COVER}\s+and\s+(?:that|the\s+${COVER})\s+(?:of|for)\s+(?<who>${whom})`,
    String.raw`your\s+(?:own\s+)?and\s+(?<who>${whom})${of}\s+${COVER}`, String.raw`(?:the\s+)?${COVER}\s+for\s+you\s+and\s+(?<who>${whom})`].map((b) => new RegExp(`(?<![\\p{L}])${b}(?=\\s)`, "iu").exec(sentence)).find(Boolean);
  if (!m) return { said: sentence, also: [] };
  const who = m.groups!.who, is = (re: RegExp) => (p: CoverEndPerson) => re.test(p.relationship ?? ""), self = is(/^self$/i)(person), partner = is(SPOUSE)(person);
  const byName = rest.filter((p) => p.names.some((n) => n.trim().split(/\s+/).length > 1 && new RegExp(String.raw`^(?:your\s+(?:${word}),?\s+)?${TITLE}${escaped(n)}$`, "iu").test(who)));
  const said = new RegExp(String.raw`^your\s+(${word})\b`, "i").exec(who)?.[1].toLowerCase();
  // "Your son" and "your husband" are said to the household's own two adults; to anyone else only a name is sure.
  const byWord = !said || !(self || partner) ? [] : said === "children" ? rest.filter(is(CHILD)) : partner && /^(?:spouse|husband|wife|partner)$/.test(said) ? rest.filter(is(/^self$/i))
    : rest.filter((p) => !PARENT.test(p.relationship ?? "") && (relationWords(p.relationship, onlyChild, false)?.split("|").includes(said) ?? false));
  const also = byName.length ? byName : said === "children" || byWord.length === 1 ? byWord : [];
  return { said: `${sentence.slice(0, m.index)}${m.index ? "your" : "Your"} cover${sentence.slice(m.index + m[0].length)}`, also: also.map((p) => p.id) };
}
/** "You left X Pte. Ltd. on 31/08/2026." and "Your cover ended on that day." are one statement: they are read together. */
function leavingJoined(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    if (/^(?:(?:as|because|since)\s+)?(?:you\s+(?:have\s+)?(?:left|resigned)|your\s+(?:employment|last\s+(?:working\s+)?day))\b/i.test(l)) {
      while (/\b(?:pte|ltd|co|inc|corp|sdn|bhd)\.$/i.test(l) && i + 1 < lines.length && /^(?:ltd|bhd|on|is|was|ended|[a-z(])/i.test(lines[i + 1]) && !/^your\b/i.test(lines[i + 1])) l += ` ${lines[++i]}`;
      if (i + 1 < lines.length && /[.\d]$/.test(l) && new RegExp(String.raw`^your\b.*${THAT_DAY}[.!]?$`, "i").test(lines[i + 1])) l += ` ${lines[++i]}`;
    }
    out.push(l);
  }
  return out;
}
/** The end was taken back, on this letter or a later one. */
export const TAKEN_BACK = /\b(?:in\s+error|by\s+mistake|disregard|ignore\s+(?:this|our|the)|withdrawn|reinstat\w*|re-instat\w*|restor\w*|added|re-?added|put\s+back|re-?joined|continu\w*|remains?|still|renew\w*|restart\w*|resum\w*|again|(?:is|are)\s+(?:now\s+)?(?:covered|insured))\b/i;
const PART_LETTER = /\b(?:riders?|supplementary|add-?on|optional\s+benefits?)\b/i;
/** A line that sets up the next one ("We cannot confirm that", "If we do not hear from you by 1 November,"). */
const SETS_UP = /,$|\b(?:that|whether|if|when|unless|once|until|cannot|not|asked|you|we|by|before|after|or|and|but)\b/i;
/** A letterhead row that says something about the letter itself or one part of the cover. */
export const NOT_A_LETTERHEAD = /\b(?:draft|sample|specimen|proposed|proposal|example\s+letter|section|benefits?|dental|vision|optical|outpatient|only|if|please|riders?)\b/i;
export const ROW = new RegExp(String.raw`^(?:(?:group\s+)?policy(?:\s+(?:number|no\.?|holder|owner))?|policyholder|plan|scheme|product|insurer|employer|employee|company|certificate(?:\s+(?:number|no\.?))?|member(?:ship)?(?:\s+(?:number|no\.?|id))?|(?:our\s+|your\s+)?ref(?:erence)?(?:\s+no\.?)?|(?:letter\s+|statement\s+)?date(?:\s+of\s+letter)?|address|tel(?:ephone)?|phone|email|website)\s*[:.]\s*\S.*$|^${DATE}$|^page\s+\d+(?:\s+of\s+\d+)?$`, "i");
export const SIGN_OFF = /^(?:yours\s+(?:sincerely|faithfully|truly)|(?:kind|best|warm)\s+regards|regards|sincerely)\s*,?$/i;
const OTHERS = String.raw`(?:your\s+own|your\s+other\s+(?:dependants?|dependents?|children|child|family\s+members)|(?:all\s+|the\s+)?other\s+(?:insured\s+)?(?:persons?|people|members|dependants?|dependents?|children)|(?:the\s+)?rest\s+of\s+(?:your|the)\s+family|everyone\s+else(?:\s+(?:on|under)\s+${POLICY})?)`;
const GOES_ON = String.raw`(?:continues?|(?:is|are)\s+(?:not\s+affected|unaffected|unchanged)|remains?\s+(?:in\s+force|unchanged|covered)|(?:is|are)\s+still\s+covered|stays?\s+(?:covered|the\s+same|in\s+force)|does\s+not\s+change)`;
const PERSONAL_PLAN = String.raw`(?:a|an)\s+(?:new\s+)?(?:personal|individual)\s+(?:\w+\s+)?(?:plan|policy)`;
const CONVERT_WHEN = String.raw`(?:\s+(?:within\s+\d{1,3}\s+days\s+(?:of|after|from)\s+(?:that|this)\s+date|(?:by|before|no\s+later\s+than)\s+${DATE}))?`;
/** The relative's own new plan, and the day to apply for it by. */
const THEIR_DAY = String.raw`(?:within\s+\d{1,3}\s+days(?:\s+(?:of|after|from)\s+(?:that|this)\s+(?:date|day))?|(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+${DATE})`;
const OWN_ONE = String.raw`(?:can|may)\s+(?:take(?:\s+(?:up|out))?|buy|apply\s+for|have|get|move\s+to|change\s+to|switch\s+to)\s+(?:(?:a|an)\s+(?:new\s+)?(?:\w+\s+)?(?:plan|policy)\s+(?:of|in)\s+(?:his|her|their)\s+own(?:\s+name)?|(?:his|her|their)\s+own\s+(?:\w+\s+)?(?:plan|policy)|${PERSONAL_PLAN})(?:\s+(?:without|with\s+no)\s+(?:any\s+|new\s+|further\s+)?(?:health|medical)\s+(?:questions?|checks?|check-?ups?|examinations?|exams?|tests?))?`;
const TAKE_OWN_PLAN = String.raw`${OWN_ONE}(?:,?\s+(?:if\s+(?:he|she|they|you)\s+(?:applies|apply)\s+)?${THEIR_DAY})?`;
/** "Please apply by 31 January 2027." in a sentence of its own, after the offer. */
const THEN_APPLY = String.raw`(?:please\s+apply|(?:you|he|she|they)\s+(?:must|need(?:s)?\s+to|ha(?:ve|s)\s+to|should)\s+apply)`;
const THEIR_PLAN_BY = new RegExp(String.raw`(?:${OWN_ONE}[.;]\s+${THEN_APPLY}\s+|${OWN_ONE},?\s+(?:if\s+(?:he|she|they|you)\s+(?:applies|apply)\s+)?|if\s+[^.,;]{2,60}?\s(?:applies|apply)\s+)(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+(${DATE})`, "i");
/** A plan of one's own offered to `who`, or, told by "he" or "they", to whoever was named last. */
const offerTo = (who: string) => new RegExp(String.raw`^(?:${who})\s+(?:${TAKE_OWN_PLAN}|(?:may|can)\s+apply\s+for\s+${PERSONAL_PLAN}(?:${CONVERT_WHEN}|\s+within\s+\d{1,3}\s+days))\s*[.!]?$`, "iu");
const OFFER_TOLD = new RegExp(String.raw`^(?:(?:he|she|they|you)\s+(?:can|may)|if\s+(?:he|she|they|you)\s+appl(?:y|ies)|${THEN_APPLY})\b`, "i");
/** Words of coming back that put this person back on nothing: a denial, a chance to ask, another person's own return. */
const notBack = (who: string, family: string): string[] => [
  String.raw`(?:${COVER}\s+for\s+${who}|${who}['’]s?\s+${COVER}|(?:his|her|this|the)\s+${COVER})${UNDER}\s+(?:has\s+not\s+been|was\s+not|will\s+not\s+be|cannot\s+be)\s+(?:reinstated|restored|renewed)`,
  String.raw`(?:${who}|he|she|you)\s+(?:may|can)\s+apply\s+(?:to\s+have\s+(?:${COVER}|(?:his|her|this|the)\s+${COVER}|${COVER}\s+for\s+${who})\s+reinstated|to\s+reinstate\s+(?:${COVER}|(?:his|her|this|the)\s+${COVER}|${COVER}\s+for\s+${who})|for\s+reinstatement)(?:\s+(?:within\s+\d{1,3}\s+days(?:\s+(?:of|after|from)\s+(?:that|this)\s+date)?|(?:by|before)\s+${DATE}))?`,
  String.raw`(?:${COVER}\s+for\s+(?:${family})|(?:${family})['’]s?\s+${COVER})${UNDER}\s+(?:has\s+(?:now\s+)?been|was|is)\s+(?:reinstated|restored|renewed)(?:\s+(?:on|from|with\s+effect\s+from)\s+${DATE})?`,
];
/** Beside an end that names them in full, their first name alone is still them, when no one else in the family has it. */
const alsoFirst = (person: CoverEndPerson, rest: readonly CoverEndPerson[], subject: string): string => {
  const first = (p: CoverEndPerson) => p.names.map((n) => n.trim().split(/\s+/)[0].toLowerCase());
  const mine = [...new Set(first(person))].filter((n) => n.length > 1 && !rest.some((p) => p.names.some((o) => o.toLowerCase().split(/\s+/).includes(n))));
  return mine.length ? `(?:${subject}|${mine.map(escaped).join("|")})` : subject;
};
/** What the letter calls a person it has named in full: "Nico Harte turns 21 on 20 February 2027. Nico's cover under this plan will
 * end on 28 February 2027." (TE2 round 205 #1). Their first name, when their full name is printed, no one else in the family
 * has that word, and it stands before no other surname on the letter ("Nico Tan"). Pure. */
function calledIn(text: string, person: CoverEndPerson, rest: readonly CoverEndPerson[], /** Enough where the sentence only says their cover goes on ("Tessa's cover is not affected."). */ firstAlone = false): string[] {
  const full = person.names.map((n) => n.trim().split(/\s+/)).filter((w) => w.length > 1), flat = text.replace(/\s+/g, " ");
  // "Mats Bakke Jr" and "Mei Tan Xiu Ling" are other people than Mats Bakke and Mei Tan: their letter is not about these.
  if (full.some((w) => [...text.matchAll(new RegExp(`(?<![\\p{L}])${escaped(w.join(" "))},?[ ](?:(?:[Jj](?:n?r|unior|UNIOR|N?R)|[Ss](?:n?r|enior|ENIOR|N?R)|I{2,3}|IV)(?![\\p{L}])|\\p{Lu}\\p{L}+)`, "gu"))].some((m) => !full.some((o) => m[0].replace(",", "").toLowerCase() === o.join(" ").toLowerCase())))) return [];
  return [...new Set(full.filter((w) => firstAlone || new RegExp(`(?<![\\p{L}])${escaped(w.join(" "))}(?![\\p{L}])`, "iu").test(flat)).map((w) => w[0]))].filter((first) => {
    if (first.length < 3 || rest.some((p) => p.names.some((n) => n.toLowerCase().split(/\s+/).includes(first.toLowerCase())))) return false;
    const mine = new Set(full.flat().map((w) => w.toLowerCase()));
    // The same line only: the next line's first word is no surname.
    return ![...text.matchAll(new RegExp(`(?<![\\p{L}])${escaped(first)}[ \\t]+(\\p{Lu}[\\p{L}'’-]+)`, "gu"))].some((m) => !mine.has(m[1].toLowerCase()) && !mine.has(m[1].toLowerCase().replace(/['’]s?$/, "")));
  });
}
const harmless = (who: string, family: string, /** "you and your children", never this person's own kind of relative. */ kept = "(?!)"): RegExp[] => [
  String.raw`(?:${COVER}\s+for\s+)?(?:${family})(?:['’]s?\s+${COVER})?\s+${GOES_ON}`,
  // The others kept on after a death, the new holder, and the insurer's word of sympathy (TE2 round 207 #3).
  String.raw`(?:${COVER}\s+for\s+)?(?:${family})(?:(?:,|,?\s+and)\s+(?:${family}))*(?:['’]s?\s+${COVER})?${UNDER}\s+${GOES_ON}${UNDER}(?:\s+until\s+${DATE})?`,
  String.raw`(?:${family})\s+(?:is\s+now|has\s+(?:now\s+)?become|becomes|will\s+be(?:come)?)\s+the\s+(?:new\s+)?policy\s*(?:holder|owner)(?:\s+(?:from|on|with\s+effect\s+from)\s+${DATE})?`,
  String.raw`we\s+(?:are|were)\s+(?:very\s+|deeply\s+)?sorry\s+(?:for\s+your\s+loss|(?:to\s+(?:hear|learn)\s+)?that\s+${who}\s+(?:has\s+)?(?:died|passed\s+away)(?:\s+on\s+${DATE})?|(?:to\s+(?:hear|learn)\s+(?:of|about)|for)\s+the\s+(?:death|loss|passing)\s+of\s+${who}(?:,?\s+(?:who\s+died\s+)?on\s+${DATE})?)`,
  String.raw`(?:a|any)\s+refund\s+of\s+(?:the\s+)?premiums?(?:\s+of\s+[\p{L}$£€]{0,4}\s?[\d,.]*\d)?\s+(?:will\s+be|has\s+been)\s+(?:paid|credited|made)(?:\s+to\s+(?:you|your\s+(?:bank\s+)?account))?`,
  String.raw`thank\s+you(?:\s+for\s+(?:insuring|being)\s+with\s+us|\s+for\s+(?:your\s+(?:support|business)|choosing\s+[\w\s]{2,40}))?`,
  String.raw`this\s+is\s+a\s+computer[\s-]generated\s+(?:letter|notice|document)(?:[.,;]?\s+(?:and\s+)?no\s+signature\s+is\s+(?:required|needed))?`, String.raw`no\s+signature\s+is\s+(?:required|needed)`,
  String.raw`(?:${who}|he|she)\s+(?:turns|turned|reaches|reached|has\s+(?:turned|reached)|will\s+(?:turn|reach))\s+(?:the\s+)?(?:age\s+(?:of\s+)?)?(?:\d{1,3}|(?:maximum\s+)?age\s+limit)(?:\s+on\s+${DATE})?`,
  String.raw`(?:${who}|he|she|you)\s+(?:may|can)\s+convert\s+(?:(?:it|this\s+cover|his\s+cover|her\s+cover|the\s+cover)\s+)?(?:in)?to\s+${PERSONAL_PLAN}${CONVERT_WHEN}`,
  String.raw`you\s+(?:may|can)\s+convert\s+(?:your|the)\s+(?:group\s+)?(?:term\s+)?(?:life|health|hospital|medical|insurance)?\s*(?:cover(?:age)?|insurance|plan)?\s+(?:in)?to\s+${PERSONAL_PLAN}(?:\s+within\s+\d{1,3}\s+days)?${CONVERT_WHEN}`,
  String.raw`(?:${COVER}\s+for\s+)?(?:${OTHERS}|${kept})(?:\s+${COVER})?\s+${GOES_ON}`,
  String.raw`this\s+(?:change\s+)?(?:does|will)\s+not\s+(?:affect|change)\s+(?:(?:the\s+)?${COVER}\s+(?:for|of)\s+)?(?:${OTHERS}|${kept})(?:['’]s?)?(?:\s+${COVER})?`,
  String.raw`claims?\s+for\s+treatment\s+(?:received\s+)?(?:before|up\s+to)\s+(?:that|this)\s+date\s+(?:can|may|will)\s+still\s+be\s+(?:made|paid|submitted|claimed)`,
  String.raw`(?:your|the)\s+(?:next\s+)?premium\s+(?:has\s+been|will\s+be)\s+(?:reduced|adjusted|recalculated)(?:\s+from\s+${DATE})?`,
  String.raw`(?:if\s+you\s+have\s+(?:any\s+)?(?:questions?|queries)[^.;]{0,40},\s+)?please\s+(?:call|contact|speak\s+to|email|write\s+to)\s+(?:us|your\s+(?:\w+\s+)?(?:adviser|advisor|agent|HR\s+(?:team|department)))(?:\s+(?:on|at)\s+[\w\s+@.-]{3,60})?(?:\s+if\s+you\s+have\s+(?:any\s+)?(?:questions?|queries))?`,
  // What such letters ordinarily add (TE2 on #1461): the card, the phone line, claims after the day, the request, the new premium.
  String.raw`(?:please\s+|kindly\s+)(?:return|destroy|cut\s+up)\s+(?:the|his|her|their|your|any)\s+(?:(?:medical|membership|member|health|insurance|e-?)\s*)?cards?(?:\s+(?:for|of|issued\s+to)\s+(?:${who}|him|her))?(?:\s+to\s+(?:us|your\s+(?:HR\s+(?:team|department)|employer|adviser|advisor|agent)))?`,
  String.raw`for\s+(?:any\s+)?(?:enquir(?:y|ies)|quer(?:y|ies)|questions?|assistance|help),?\s+(?:please\s+)?(?:call|contact|email)(?:\s+us)?(?:\s+(?:on|at))?\s+(?:\+?\d[\d\s-]{5,16}\d|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)`,
  String.raw`we\s+(?:are|were)\s+sorry\s+to\s+see\s+(?:you|him|her|them|${who})\s+go`,
  String.raw`no\s+claims?\s+(?:will|can)\s+be\s+(?:paid|made|accepted)\s+for\s+treatment\s+(?:received\s+)?(?:after|on\s+or\s+after|from)\s+(?:that|this)\s+date`,
  String.raw`treatment\s+(?:received\s+)?(?:after|on\s+or\s+after|from)\s+(?:that|this)\s+date\s+(?:is|will)\s+not\s+(?:be\s+)?(?:covered|paid)`,
  String.raw`(?:we\s+refer\s+to|thank\s+you\s+for)\s+your\s+(?:request|letter|e-?mail|instructions?)\s+(?:dated|of)\s+${DATE}(?:\s+to\s+remove\s+${who}\s+from\s+${POLICY})?`,
  String.raw`(?:your|the)\s+new\s+(?:(?:total|yearly|annual|monthly)\s+)?premium\s+(?:is|will\s+be)\s+[\p{L}$£€]{0,4}\s?\d[\d,.]*(?:\s*(?:a|an|per|each|every)\s+(?:year|annum|month|quarter)|\s+(?:yearly|annually|monthly))?(?:\s+(?:from|with\s+effect\s+from)\s+${DATE})?`,
  String.raw`any\s+claims?\s+for\s+treatment\s+(?:received\s+)?(?:after|on\s+or\s+after|from)\s+(?:that|this)\s+date\s+will\s+not\s+be\s+(?:paid|accepted|covered)`,
  String.raw`a\s+refund\s+of\s+[\p{L}$£€]{0,4}\s?\d[\d,.]*\s+(?:will\s+be|has\s+been)\s+(?:paid|credited|made)(?:\s+to\s+(?:you|your\s+(?:bank\s+)?account))?`,
  String.raw`(?:${who}|he|she|you)\s+(?:may|can)\s+apply\s+for\s+${PERSONAL_PLAN}${CONVERT_WHEN}`, String.raw`(?:${who}|he|she|you)\s+(?:may|can)\s+apply\s+for\s+${PERSONAL_PLAN}\s+within\s+\d{1,3}\s+days`,
  // "Nico can take a plan of his own without health questions if he applies by 30 April 2027." (TE2 round 205 #1).
  String.raw`(?:${who}|he|she|they)\s+${TAKE_OWN_PLAN}`, String.raw`${THEN_APPLY}\s+${THEIR_DAY}`, String.raw`if\s+(?:${who}|he|she|they|you)\s+(?:applies|apply)\s+${THEIR_DAY},\s+(?:${who}|he|she|they)\s+${TAKE_OWN_PLAN}`,
  String.raw`this\s+is\s+because\s+(?:${who}|he|she)\s+(?:has\s+)?(?:reached|turned|passed)\s+(?:the\s+)?(?:(?:maximum\s+)?age(?:\s+limit)?(?:\s+of)?\s+)?\d{1,3}(?:\s+on\s+${DATE})?`,
  String.raw`claims?\s+for\s+treatment\s+(?:received\s+)?(?:before|up\s+to)\s+(?:that|this)\s+date\s+(?:can|may|will)\s+still\s+be\s+(?:made|paid|submitted|claimed)(?:\s+(?:by|until)\s+${DATE}|\s+within\s+\d{1,3}\s+days)?`,
  // Not back, only able to ask, or someone else back.
  ...notBack(who, family),
  String.raw`(?:insured\s+)?(?:person|dependant|dependent|member|child|spouse|name)\s*:\s*${who}`,
  String.raw`(?:(?:re|subject)\s*:\s*)?(?:notice\s+of\s+)?(?:end|termination|cancellation)\s+of\s+(?:dependant['’]?s?\s+|dependent['’]?s?\s+)?${COVER}(?:\s*(?:for|of|:|-|–)\s*${who})?`,
  String.raw`(?:${who})`,
].map((b) => new RegExp(`^(?:${b})\\s*[.!]?$`, "iu"));
const CONVERT_WITHIN = /\bconvert\b[^.;]{0,80}?\bwithin\s+(\d{1,3})\s+days\s+(?:of|after|from)\s+(?:that|this)\s+date\b/i;
const CONVERT_BY = new RegExp(String.raw`\bconvert\b[^.;]{0,80}?\b(?:by|before|no\s+later\s+than)\s+(${DATE})`, "i");
const OWN_PLAN_WITHIN = new RegExp(String.raw`${OWN_ONE},?\s+(?:if\s+(?:he|she|they|you)\s+(?:applies|apply)\s+)?within\s+(\d{1,3})\s+days\s+(?:of|after|from)\s+(?:that|this)\s+(?:date|day)\b`, "i");
const isoOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const dayFrom = (printed: string) => maturityDay(printed.replace(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/, "$2 $1 $3"));

export const MONTH_FIRST = (text: string) => [...text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}\b/g)].some((m) => +m[1] <= 12 && +m[2] > 12);
export const EITHER_WAY = (printed: string) => { const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}$/.exec(printed); return !!m && +m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2]; };
/** The letter in sentences, in order; a line ending mid-sentence is kept apart (`open`), so the next can be read with it. */
export const sentencesOf = (pages: { text: string }[]) => pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split("\n").flatMap((l) => l.replace(/\s+/g, " ").trim().split(/(?<=[.!?])(?<!\b(?:no|ref|mr|mrs|ms|mdm|dr)\.)\s+/i)).filter(Boolean));
const isOpen = (s: string) => !/[.!?]$/.test(s);

const NAME_ROW = /^(policyholder|policy\s*(?:holder|owner)|employee|member|insured(?:\s+(?:person|member|employee))?|life\s+(?:assured|insured)|name(?:\s+of\s+(?:employee|member|insured(?:\s+person)?))?)(?:\s+name)?\s*:\s*(.+)$/i;
const NO_NAME = /^(?:(?:sir|madam|customer|member|policy\s*holder|valued|colleague|employee|insured|person|\/|or|and)\s*)*$/i;
const nameWords = (n: string) => n.replace(/\s*[([].*$/, "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w && !/^(?:mr|mrs|ms|miss|mdm|madam|master|dr)$/.test(w));
/** Whether every name the letter greets or prints as its employee, member or insured can be this person's: the same words, or
 * one part of it that no one else in the household shares ("Dear Ms Aziz" only where she is the one Aziz). A policyholder
 * row counts only where it shares a name with the household: it is most often the employer. A letter that greets no one by
 * name ("Dear Sir/Madam") must print this person's full name somewhere, and no other family member's (Critic on #1500). */
const BEFORE_A_NAME = String.raw`(?:^|[:,;(–-]\s*|\b(?:mr|mrs|ms|miss|mdm|madam|dr|attention|attn|to|for|re|of|name|employee|member|insured)\.?\s+)`;
const nameRun = (words: string[]) => words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s,.-]+");
function writtenTo(lines: string[], person: CoverEndPerson, rest: readonly CoverEndPerson[]): boolean {
  const greeted = lines.flatMap((l) => /^dear\s+(.+)$/i.exec(l)?.[1]?.replace(/[,.:\s]+$/, "") ?? []);
  const mine = person.names.map(nameWords).filter((w) => w.length > 1), others = rest.flatMap((p) => p.names.map(nameWords)), family = new Set([...mine, ...others].flat());
  const rows = lines.flatMap((l) => { const m = NAME_ROW.exec(l), w = nameWords(m?.[2] ?? ""); return m && w.length && (!/^policy/i.test(m[1]) || w.some((x) => family.has(x))) ? [m[2]] : []; });
  const named = greeted.filter((n) => !NO_NAME.test(n) && nameWords(n).length);
  if (!named.length) {
    const prints = (w: string[], before: string) => new RegExp(`${before}${nameRun(w)}(?![\\p{L}\\p{N}])`, "iu");
    if (others.some((o) => o.length > 1 && lines.some((l) => prints(o, "(?<![\\p{L}\\p{N}])").test(l)))) return false;
    if (!mine.some((m) => lines.some((l) => prints(m, BEFORE_A_NAME).test(l)))) return false;
  }
  return [...greeted, ...rows].filter((n) => !NO_NAME.test(n)).every((n) => {
    const w = nameWords(n);
    if (!w.length) return true;
    return mine.some((m) => m.length === w.length ? m.every((x) => w.includes(x)) : w.length < m.length ? w.every((x) => m.includes(x)) && !others.some((o) => w.every((x) => o.includes(x))) : m.every((x, k) => w[k] === x));
  });
}
/** Whether the letter is written to someone other than this person, whose relative they are. A wife's own plan that "will no
 * longer cover spouses", or "your spouse's cover ends" on her own letter, is linked to her alone and ends nothing of hers
 * (Critic, 25 Dec). A full name in the greeting or a holder's row decides; a part of one that could be theirs, or no name at
 * all, is not someone else. */
function toAnother(lines: string[], person: CoverEndPerson, rest: readonly CoverEndPerson[]): boolean {
  const mine = person.names.map(nameWords).filter((w) => w.length), family = new Set([...mine, ...rest.flatMap((p) => p.names.map(nameWords))].flat());
  const named = lines.flatMap((l) => {
    const greeted = /^dear\s+(.+)$/i.exec(l)?.[1], row = /^(?:policy\s*(?:holder|owner)|employee|member)(?:\s+name)?\s*:\s*(.+)$/i.exec(l)?.[1], w = nameWords(greeted ?? row ?? "");
    return !w.length || (greeted && NO_NAME.test(greeted.replace(/[,.:\s]+$/, ""))) || (row && !w.some((x) => family.has(x))) ? [] : [w];
  });
  const theirs = (w: string[]) => mine.some((m) => (w.length <= m.length ? w.every((x) => m.includes(x)) : m.every((x) => w.includes(x))));
  const full = named.filter((w) => w.length > 1), deciding = full.length ? full : named;
  return deciding.length > 0 && !deciding.some(theirs);
}
/** Pure. `today` is a day count (singaporeDay); `number` is the letter's own policy number. */
export function printedPersonCoverEnds(pages: { page: number; text: string }[], people: readonly CoverEndPerson[], today: number, letter: { documentId?: string; number?: string | null; /** The product the letter is filed under: its own name in the letterhead is no part of a cover ("Example Group Benefits"). */ product?: string | null; /** Its insurer on file: the same goes for its name ("Example Employee Benefits"). */ insurer?: string | null } = {}): PersonCoverEnd[] {
  const company = (n: string | null | undefined) => (n ?? "").toLowerCase().replace(/[.,()]/g, " ").replace(/\b(?:pte|ltd|limited|inc|llc|plc|berhad|bhd)\b/g, " ").replace(/\s+/g, " ").trim();
  const heading = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  if (heading.some((l) => PART_LETTER.test(l))) return [];
  const lines = leavingJoined(sentencesOf(pages)), greeting = lines.findIndex((l) => /^dear\b/i.test(l)), monthFirst = MONTH_FIRST(pages.map((p) => p.text).join("\n"));
  const onlyChild = people.filter((p) => CHILD.test(p.relationship ?? "")).length === 1;
  const onlyParent = people.filter((p) => PARENT.test(p.relationship ?? "")).length === 1;
  const own = normalizedIdentifier(letter.number ?? null);
  const out: PersonCoverEnd[] = [], wholeText = pages.map((p) => p.text).join("\n");
  const called = new Map(people.map((p) => [p.id, calledIn(wholeText, p, people.filter((o) => o !== p))]));
  for (const person of people) {
    const rest = people.filter((p) => p !== person), another = toAnother(lines, person, rest), shape = shapes(person, onlyChild, onlyParent, another, called.get(person.id));
    if (!shape) continue;
    // Another family member's own end, or cover said to go on, is no word about this person.
    const restShapes = rest.map((p) => shapes({ ...p, only: false }, false, false, true, called.get(p.id))).filter((x) => x != null);
    const goesOn = rest.map((p) => shapes({ ...p, only: false }, false, false, true, calledIn(wholeText, p, people.filter((o) => o !== p), true))).filter((x) => x != null);
    const fine = [...harmless(alsoFirst(person, rest, shape.subject), goesOn.map((x) => x.subject).join("|") || "(?!)", another ? keptWith(person.relationship) : undefined), ...restShapes.flatMap((x) => [...x.past, ...x.coming])];
    // "You" is this person only on a letter linked to them alone and written to them.
    const toThem = !!person.only && writtenTo(lines, person, rest);
    if (toThem) fine.push(LEFT_ONLY, FAMILY_TOO, ...AFTER_LEAVING);
    // Two children leaving in one letter: the other one's offer is no word about this one's cover, nor its day to apply theirs.
    const othersOffer = offerTo(goesOn.map((x) => x.subject).join("|") || "(?!)"), othersEnd = restShapes.flatMap((x) => [...x.past, ...x.coming]), notTheirs = new Set<number>();
    const theirName = new RegExp(String.raw`^(?:${alsoFirst(person, rest, shape.subject)})(?![\p{L}])`, "iu");
    let otherLast = false;
    const alongside = new Set<string>();
    const endIn = (sentence: string) => {
      const { said, also } = toThem ? withRelative(sentence, person, rest, onlyChild) : { said: sentence, also: [] };
      if (toThem && !ONE_PART.test(sentence)) for (const [k, re] of YOURS.entries()) {
        const m = re.exec(said);
        if (!m) continue;
        for (const id of also) alongside.add(id);
        const [on, day] = m.slice(1).filter((x) => x != null), printed = day.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1");
        const other = [...sentence.matchAll(/\b(?:policy|plan|scheme)\s+(?:number\s+|no\.?\s*)?((?=[\w/-]*\d)[\w/-]+)/gi)].some((x) => normalizedIdentifier(x[1]) !== own);
        return { sentence, coming: false, leftJob: k === YOURS.length - 1, day: other || (monthFirst && EITHER_WAY(printed)) ? null : dayFrom(printed), printed, first: /^(?:from|with|effective|w\.?e)/i.test(on) };
      }
      for (const [coming, list] of [[false, shape.past], [true, shape.coming]] as const) for (const re of list) {
        const m = re.exec(sentence);
        if (!m) continue;
        const printed = m[2].replace(/(\d)(?:st|nd|rd|th)\b/i, "$1");
        // "Your cover" is this person's only when no greeting or row names someone else (Critic and TE2 on #1500).
        if (/\blast\s+(?:working\s+)?day\b/i.test(sentence) && /\byour\s+(?:insurance\s+)?cover/i.test(sentence) && !writtenTo(lines, person, rest)) continue;
        // A policy number in the sentence must be the letter's own.
        const other = [...sentence.matchAll(/\b(?:policy|plan|scheme)\s+(?:number\s+|no\.?\s*)?((?=[\w/-]*\d)[\w/-]+)/gi)].some((x) => normalizedIdentifier(x[1]) !== own);
        // "from 30/11/2026" is the first day without cover; "on" or "after" it is the last day with it.
        return { sentence, coming, day: other || (monthFirst && EITHER_WAY(printed)) ? null : dayFrom(printed), printed, first: /^(?:from|with|effective|w)/i.test(m[1]) };
      }
      return null;
    };
    const hits: { sentence: string; coming: boolean; leftJob?: boolean; day: number | null; printed: string; first: boolean }[] = [];
    let clear = true;
    for (let i = 0; i < lines.length && clear; i++) {
      // A sentence may run over up to three lines; the longest reading that is an end or a harmless sentence is taken.
      let used = 0;
      for (let k = 1; k <= 3 && i + k <= lines.length; k++) {
        const joined = lines.slice(i, i + k).join(" "), end = endIn(joined);
        if (end) { if (i > 0 && isOpen(lines[i - 1]) && !/^dear\b/i.test(lines[i - 1]) && !/^[^:]{2,40}:\s*\S/.test(lines[i - 1]) && SETS_UP.test(lines[i - 1])) clear = false; hits.push(end); used = k; otherLast = false; break; }
        const offered = othersOffer.test(joined);
        if (offered || fine.some((re) => re.test(joined))) {
          used = k;
          if (offered || othersEnd.some((re) => re.test(joined))) otherLast = true;
          else if (!OFFER_TOLD.test(joined) && theirName.test(joined)) otherLast = false;
          if (offered || (otherLast && OFFER_TOLD.test(joined))) for (let j = i; j < i + k; j++) notTheirs.add(j);
          break;
        }
        if (!isOpen(lines[i + k - 1])) break;
      }
      if (used) { i += used - 1; continue; }
      if (/^dear\b/i.test(lines[i]) || ROW.test(lines[i])) continue;
      // After the sign-off comes a name and a title, on up to three lines.
      if (hits.length && lines.slice(Math.max(0, i - 3), i).some((l) => SIGN_OFF.test(l)) && isOpen(lines[i]) || SIGN_OFF.test(lines[i])) continue;
      // The letterhead: what stands above the greeting, or with no greeting the first line alone (the insurer's name).
      const above = greeting >= 0 ? i < greeting : i === 0;
      if (above && letter.product?.trim() && lines[i].toLowerCase() === letter.product.trim().toLowerCase().replace(/\s+/g, " ")) continue;
      // "Example Mutual Dental" on file as the insurer may be the letter's own department: a part of the cover still stops it.
      if (above && company(letter.insurer) && !/\b(?:dental|vision|optical|outpatient|riders?|section)\b/i.test(lines[i]) && company(lines[i]) === company(letter.insurer)) continue;
      if (above && isOpen(lines[i]) && !/:$/.test(lines[i]) && !NOT_A_LETTERHEAD.test(lines[i])) continue;
      // Every other line must have been understood (Critic on #1461).
      clear = false;
    }
    if (!clear || !hits.length || new Set(hits.map((h) => h.day)).size !== 1 || hits[0].day == null) continue;
    const { day, printed, first } = hits[0];
    const passed = maturityDayCame(printed.replace(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/, "$2 $1 $3"), first ? today : today - 1);
    if (toThem && [...lines.join(" ").matchAll(TREATED_UNTIL)].some((m) => { const until = dayFrom(m[2].replace(/(\d)(?:st|nd|rd|th)\b/i, "$1")); return until == null || until - (/^before$/i.test(m[1]) ? 1 : 0) > day; })) continue;
    const text = lines.filter((_, j) => !notTheirs.has(j)).join(" "), within = CONVERT_WITHIN.exec(text) ?? OWN_PLAN_WITHIN.exec(text), by = CONVERT_BY.exec(text) ?? (toThem ? OFFER_BY.exec(text) : null) ?? THEIR_PLAN_BY.exec(text);
    // "That date" is the last one printed before it: after "Mats turns 21 on 20 February 2027." it is not the day the cover ends.
    const thatDay = within ? dayFrom(([...text.slice(0, within.index).matchAll(new RegExp(DATE, "g"))].at(-1)?.[0] ?? "").replace(/(\d)(?:st|nd|rd|th)\b/i, "$1")) : null;
    const last = within ? (thatDay === day ? day + Number(within[1]) : null) : by && !(monthFirst && EITHER_WAY(by[1])) ? dayFrom(by[1]) : null;
    const end = { on: isoOf(day), passed, convertBy: last == null ? null : isoOf(last), sentence: hits[0].sentence, documentId: letter.documentId ?? "", ...(hits.every((h) => h.leftJob) ? { dayNotPrinted: true as const } : {}) };
    out.push({ memberId: person.id, ...end });
    // "Your cover and your family's cover ended on 31/08/2026.": everyone covered under this policy's number with them.
    // Not when the letter also says someone's cover goes on, and held to papers that name the one written to as well: a husband
    // and wife at one employer each have a certificate of their own under the same number.
    const everyone = lines.some((l) => FAMILY_TOO.test(l) || (FAMILY_NAMED.test(l) && YOURS.some((re) => re.test(l))));
    if (toThem && !lines.some((l) => SOMEONE_GOES_ON.test(l) && !CLAIMS_BEFORE.some((re) => re.test(l)))) for (const p of rest) if ((everyone || alongside.has(p.id)) && !out.some((e) => e.memberId === p.id)) out.push({ memberId: p.id, ...end, withMember: person.id });
  }
  return out;
}
/** Another letter about the same policy that names the person and says cover goes on, came back, or the end was a mistake. */
export function saysPersonBack(pages: { text: string }[], person: CoverEndPerson, people: readonly CoverEndPerson[] = []): boolean {
  const full = (p: CoverEndPerson) => shapes({ ...p, only: false }, false)?.subject, who = full(person) ?? "(?!)";
  const none = notBack(who, people.filter((p) => p.id !== person.id).map(full).filter(Boolean).join("|") || "(?!)").map((b) => new RegExp(`^(?:${b})\\s*[.!]?$`, "iu"));
  const all = sentencesOf(pages), kept = all.filter((s) => !none.some((re) => re.test(s))), own = shapes(person, false);
  // Set aside only when nothing else in the letter speaks of this person or says something was wrong ("Imran is also back.",
  // "That was wrong."; Critic on #1475). Their name alone on a line, a row, or their own dated end is no such word.
  const first = person.names.map((n) => n.trim().split(/\s+/)[0]).filter((n) => n.length > 1).map(escaped).join("|") || "(?!)";
  const more = kept.some((s) => /\b(?:wrong|incorrect|mistake\w*|error)\b/i.test(s) || (new RegExp(`(?<![\\p{L}])(?:${first})(?![\\p{L}])`, "iu").test(s)
    && !new RegExp(`^(?:${who})$`, "iu").test(s) && !/^dear\b/i.test(s) && !/^[^:]{2,40}:\s*\S/.test(s) && ![...own?.past ?? [], ...own?.coming ?? []].some((re) => re.test(s))));
  const text = (more ? all : kept).join(" ");
  return TAKEN_BACK.test(text) && (person.only || person.names.some((n) => new RegExp(escaped(n), "i").test(pages.map((p) => p.text).join(" ").replace(/\s+/g, " "))));
}

const LETTER_ROLES = ["other", "insurer_letter", "endorsement"];
/** For SQL: a page worth reading with the rule above (a cheap first pass). */
const PERSON_END_SQL = "(cover|coverage)[^.]{0,120}(ended|ends|ceased?s?|stop|end|terminated|cancell?ed)|no[[:space:]]+longer[^.]{0,20}(covered|insured)|not[[:space:]]+be[[:space:]]+(covered|insured)|not[[:space:]]+(be[[:space:]]+)?renew|(longer|not)[[:space:]]+cover|stop[[:space:]]+cover|too[[:space:]]+old|removed|last[[:space:]]+day[[:space:]]+of|group[[:space:]]+insurance[^.]{0,60}(ended|ceased|stopped|cancell?ed|terminated)|so[[:space:]]+(did|has|does)[[:space:]]+your";

/** Each schedule or certificate whose cover a letter of the same policy ends for one person, by document id. The letter must
 * print the policy's number and not another product's name; where two products share that number, the letter's own decides.
 * A schedule or certificate that starts on or after that day, or after the letter, and names the person puts them back on,
 * and so does another letter saying so. One
 * read when no letter may say so. */
export const personCoverEnds = (accountId: string, today: number): Promise<Map<string, PersonCoverEnd[]>> =>
  oncePerRequest(["person cover ends", accountId, today], () => readPersonCoverEnds(accountId, today));
async function readPersonCoverEnds(accountId: string, today: number): Promise<Map<string, PersonCoverEnd[]>> {
  const out = new Map<string, PersonCoverEnd[]>();
  const pages = (await query<{ id: string; page_number: number; text: string }>(
    `SELECT pg.policy_id::text AS id,pg.page_number,pg.text FROM policy_pages pg WHERE pg.account_id=$1 AND pg.policy_id IN (
       SELECT d.id FROM policies d JOIN policy_pages x ON x.policy_id=d.id AND x.account_id=d.account_id
        WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.processing_status='ready' AND d.superseded_at IS NULL AND d.document_role=ANY($2::text[]) AND d.policy_number IS NOT NULL AND ${searchFor("x.text", 3)})
      ORDER BY pg.policy_id,pg.page_number`, [accountId, LETTER_ROLES, widened(PERSON_END_SQL), PERSON_END_SQL])).rows;
  if (!pages.length) return out;
  const docs = (await query<{ id: string; policy_number: string | null; insurer: string | null; product_name: string | null; document_role: string | null; effective_date: string | null; people: string[] | null }>(
    `SELECT d.id::text AS id,d.policy_number,d.insurer,d.product_name,d.document_role,d.effective_date::text AS effective_date,
            ARRAY(SELECT pm.family_member_id::text FROM policy_members pm WHERE pm.policy_id=d.id AND pm.account_id=d.account_id AND pm.source<>'scheme_reference_match' UNION SELECT d.family_member_id::text WHERE d.family_member_id IS NOT NULL) AS people
       FROM policies d WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.processing_status='ready' AND d.superseded_at IS NULL AND d.policy_number IS NOT NULL`, [accountId])).rows;
  const family = (await query<{ id: string; display_name: string; preferred_name: string | null; relationship: string | null }>(
    `SELECT id::text AS id,display_name,preferred_name,relationship FROM family_members WHERE account_id=$1 AND ${activePredicate()}`, [accountId])).rows;
  const same = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase().replace(/\s+/g, " ") === (b ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  // "Group Hospital Plan" and "Example Group Hospital Plan" are one product; "Dental Plan" and "Hospital Plan" are two.
  const words = (n: string | null) => new Set((n ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const oneProduct = (a: string | null, b: string | null) => { const x = words(a), y = words(b); return !x.size || !y.size || [...x].every((w) => y.has(w)) || [...y].every((w) => x.has(w)); };
  const either = (a: string | null, b: string | null) => !a?.trim() || !b?.trim() || same(a, b);
  const names = (m: (typeof family)[number]) => [m.display_name, m.preferred_name ?? ""].filter((n) => n.trim() && family.filter((o) => same(o.display_name, n) || same(o.preferred_name, n)).length === 1);
  for (const id of new Set(pages.map((p) => p.id))) {
    const letter = docs.find((d) => d.id === id), number = normalizedIdentifier(letter?.policy_number ?? null);
    if (!letter || !number || number.length < 5) continue;
    const people = family.map((m) => ({ id: m.id, names: names(m), relationship: m.relationship, only: letter.people?.length === 1 && letter.people[0] === m.id }));
    for (const end of printedPersonCoverEnds(pages.filter((p) => p.id === id).map((p) => ({ page: p.page_number, text: p.text ?? "" })), people, today, { documentId: id, number: letter.policy_number, product: letter.product_name, insurer: letter.insurer })) {
      const papers = docs.filter((d) => d.id !== id && !LETTER_ROLES.includes(d.document_role ?? "") && !REFERENCE_ROLES.has(d.document_role ?? "")
        && d.people?.includes(end.memberId) && (!end.withMember || d.people.includes(end.withMember)) && normalizedIdentifier(d.policy_number) === number && either(d.insurer, letter.insurer));
      const mine = papers.filter((d) => oneProduct(d.product_name, letter.product_name));
      if (new Set(mine.map((d) => (d.product_name ?? "").trim().toLowerCase())).size > 1) continue;
      const dayOf = (d: (typeof docs)[number]) => d.effective_date ? printedDay(d.effective_date.slice(0, 10)) : null;
      const sent = dayOf(letter), ends = printedDay(end.on)!;
      if (mine.some((d) => { const s = dayOf(d); return s != null && (s >= ends || (sent != null && s > sent)); })) continue;
      // Any other letter of this policy that puts the person back, unless it is known to be older.
      const rest = docs.filter((d) => d.id !== id && LETTER_ROLES.includes(d.document_role ?? "") && normalizedIdentifier(d.policy_number) === number && !(sent != null && dayOf(d) != null && dayOf(d)! < sent));
      const person = people.find((p) => p.id === end.memberId)!;
      if (rest.length) {
        const texts = (await query<{ id: string; text: string }>("SELECT policy_id::text AS id,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) ORDER BY policy_id,page_number", [accountId, rest.map((d) => d.id)])).rows;
        if (rest.some((d) => saysPersonBack(texts.filter((t) => t.id === d.id).map((t) => ({ text: t.text ?? "" })), { ...person, only: d.people?.length === 1 && d.people[0] === person.id }, people)
          && !printedPersonCoverEnds(texts.filter((t) => t.id === d.id).map((t) => ({ page: 1, text: t.text ?? "" })), people, today, { number: d.policy_number, product: d.product_name, insurer: d.insurer }).some((e) => e.memberId === end.memberId))) continue;
      }
      // Two letters about one person: the later day stands.
      for (const d of mine) {
        const others = (out.get(d.id) ?? []).filter((e) => e.memberId !== end.memberId), before = (out.get(d.id) ?? []).find((e) => e.memberId === end.memberId);
        out.set(d.id, [...others, before && before.on >= end.on ? before : end]);
      }
    }
  }
  return out;
}
/** The documents whose cover has ended for this person alone. */
export async function personEndedDocumentIds(accountId: string, memberId: string, today: number): Promise<Set<string>> {
  return new Set([...await personCoverEnds(accountId, today)].filter(([, ends]) => ends.some((e) => e.memberId === memberId && e.passed)).map(([id]) => id));
}
