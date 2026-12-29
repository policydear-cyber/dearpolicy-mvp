import { printedDay } from "@/lib/benefit-table/dates";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { DATE, escaped, NOT_A_LETTERHEAD, ROW, sentencesOf, SIGN_OFF } from "@/lib/policies/person-cover-end";
import { maturityDay } from "@/lib/policies/printed-ended";

/**
 * An insurer's letter saying the policy ended before the end date its schedule prints, as when it has paid the claim it
 * was for: "We paid S$250,000 to your bank account on 10/12/2026. The policy has now ended and no more premiums are due."
 * (TE2 round 158: Death stayed "Covered" to 2042 and its premium counted.)
 *
 * It takes a running policy off current cover, so it is as strict as one person's end (person-cover-end.ts; Critic on
 * #1474). The end is a whole sentence in a closed shape, about this/the/your policy and no named other. Its day is printed
 * in it, or, with none, is the day the same letter says a death, critical illness or disability claim was paid. And every
 * other line of the letter must be understood: a letterhead row, the claim, one of a few ordinary sentences, or a sign-off.
 * Anything else ("This applies to the hospital part only.", "Premium holiday", "Draft") and nothing is ended.
 */
export type EarlyPolicyEnd = { /** The insurer's own sentence. */ sentence: string; /** The letter's own line for the day ("Date of cancellation: 30/11/2026"), when the sentence doesn't print it. */ dayLine?: string; /** The day, as printed. */ on: string; /** That day (a day count). */ day: number; /** The letter says it was cancelled, not that it ran out or paid. */ cancelled?: true; /** It was said of a day still to come when the letter was written ("ends on"). */ ahead?: true; /** Whom the "Insured person" rows of a cancellation name (never of a paid claim, which names who died). */ insured?: string[] };
/** What the letter is on file as: its policy number, and names that may stand alone on a line. */
export type EndLetter = { number: string | null; insurer?: string | null; /** The policy's own names, never the letter's: a rider's letter carries its base policy's number. */ products?: readonly string[]; people?: readonly string[] };

const NUMBER = String.raw`(?:,?\s+(?:number\s+|no\.?\s*)?(?=[\w/-]*\d)[\w/-]+,?)?`;
const POLICY = String.raw`(?:policy|plan|contract)`;
const MONEY = String.raw`(?:[A-Z]{0,3}\p{Sc}|[A-Z]{3}\s?)\s?\d[\d,]*(?:\.\d+)?`;
const KIND = String.raw`(?:death|critical\s+illness|terminal\s+illness|(?:total\s+(?:and|&)\s+permanent\s+)?disability|tpd)`;
const CLAIM = String.raw`(?:the|your|this)\s+(?:${KIND}\s+)?(?:claim|benefit)`;
const LEAD = String.raw`(?:(?:(?:we\s+(?:write|are\s+writing|wish|would\s+like|regret)\s+to\s+(?:confirm|inform\s+you|let\s+you\s+know|advise\s+you)|we\s+confirm|this\s+(?:letter\s+)?(?:confirms|is\s+to\s+confirm)|please\s+note)(?:\s+that)?|as\s+a\s+result,?|following\s+(?:this|the)\s+payment,?)\s+)?`;
const NO_MORE = String.raw`(?:no\s+(?:more|further)\s+premiums?\s+(?:is|are|will\s+be)\s+(?:due|payable|needed|collected|deducted|charged|taken)|you\s+(?:do\s+not|don['’]t)\s+(?:need|have)\s+to\s+pay\s+(?:any\s+)?(?:more|further)\s+premiums?)`;
const TAIL = String.raw`(?:,?\s+(?:(?:when\s+we\s+paid|(?:following|after|on|upon)\s+(?:the\s+)?payment\s+of)\s+${CLAIM}(?:\s+on\s+(?<tail>${DATE}))?|and\s+${NO_MORE}))*`;
const END = new RegExp(String.raw`^${LEAD}(?:this|the|your)\s+${POLICY}(${NUMBER})\s+(?:has\s+(?:(?:now|therefore)\s+)?(?:ended|ceased|terminated|come\s+to\s+an\s+end)|(?:therefore\s+)?(?:ended|ceased|terminated|came\s+to\s+an\s+end))(?:\s+(?:on|with\s+effect\s+from)\s+(${DATE}))?${TAIL}\s*[.!]?$`, "iu");
/** The policy cancelled, as a fact, at the household's own request or not: "We have cancelled your policy at your request.",
 * "As you asked, we cancelled your policy from 30/11/2026.", "We confirm the cancellation of your policy with effect from
 * 30/11/2026." (TE2 round 159 #1: a hospital plan they had switched away from stayed Covered beside its replacement.) Held
 * to the same whole-letter reading as an end; a reason of the insurer's own is not one of these shapes. */
const ASKED = String.raw`(?:at\s+your\s+(?:own\s+)?request|as\s+(?:you\s+(?:have\s+|had\s+)?)?(?:asked|requested|instructed)|(?:following|further\s+to|in\s+line\s+with)\s+your\s+(?:request|instructions?))`;
const ASKED_BY_THEM = new RegExp(ASKED, "iu");
const FROM_DAY = (name: string) => String.raw`(?:,?\s+(?:on|from|as\s+of|with\s+effect\s+from|effective(?:\s+from)?)\s+(?<${name}>${DATE}))?`;
const CANCEL_LEAD = String.raw`(?:${ASKED},?\s+)?${LEAD}(?:${ASKED},?\s+)?`;
const CANCELS = [
  String.raw`${CANCEL_LEAD}we\s+(?:have\s+)?(?:now\s+)?(?:cancell?ed|terminated)\s+(?:this|the|your)\s+${POLICY}(?<num>${NUMBER})${FROM_DAY("a")}(?:,?\s+${ASKED})?${FROM_DAY("b")}`,
  String.raw`${CANCEL_LEAD}(?:this|the|your)\s+${POLICY}(?<num>${NUMBER})\s+(?:was|has\s+(?:now\s+)?been|is\s+now)\s+(?:cancell?ed|terminated)${FROM_DAY("a")}(?:,?\s+${ASKED})?${FROM_DAY("b")}`,
  String.raw`(?:we\s+(?:(?:write|are\s+writing)\s+to\s+)?confirm|this\s+(?:letter\s+)?(?:confirms|is\s+to\s+confirm))\s+the\s+(?:cancellation|termination)\s+of\s+(?:this|the|your)\s+${POLICY}(?<num>${NUMBER})${FROM_DAY("a")}(?:,?\s+${ASKED})?${FROM_DAY("b")}`,
  // "Your policy is cancelled from 30/11/2026.": said of now, so only with its day.
  String.raw`${CANCEL_LEAD}(?:this|the|your)\s+${POLICY}(?<num>${NUMBER})\s+is\s+(?:cancell?ed|terminated)(?:,?\s+${ASKED})?,?\s+(?:on|from|as\s+of|with\s+effect\s+from|effective(?:\s+from)?)\s+(?<a>${DATE})(?:,?\s+${ASKED})?`,
].map((b) => new RegExp(`^(?:${b})\\s*[.!]?$`, "iu"));
/** "Your home plan ends on 15 January 2027." (TE2 round 211 #1: a house sold, and both pages said "Cover until 31 Mar 2027".) A
 * renewal notice says the same of a term's ordinary end, so it counts only where the letter also says why: they told the
 * insurer they sold it or moved, they asked for it to be cancelled, or money is refunded. */
const ENDS_ON = new RegExp(String.raw`^(?<lead>(?:(?:so|therefore),?\s+)?${CANCEL_LEAD})(?:this|the|your)\s+${POLICY}(?<num>${NUMBER})\s+(?:will\s+(?:(?:now|therefore)\s+)?(?:end|stop|cease|terminate|come\s+to\s+an\s+end|be\s+(?:cancell?ed|terminated|ended))|is\s+(?:now\s+)?(?:ending|coming\s+to\s+an\s+end)|(?:therefore\s+|now\s+)?(?:ends|stops|ceases|terminates|comes\s+to\s+an\s+end))(?:\s+at\s+midnight)?\s+(?:on|from|with\s+effect\s+from)\s+(?<a>${DATE})(?:\s+at\s+midnight)?(?:,\s+the\s+(?:day|date)\s+(?:of\s+(?:the|your)\s+(?:sale|move)|you\s+move(?:\s+out)?|the\s+sale\s+completes))?\s*[.!]?$`, "iu");
const TOLD_US = new RegExp(String.raw`^(?![^\n]*\b(?:still|cover\w*|insured|until|till|remains?|stays?|not|but|and|another|continu\w*|in\s+force|keep\w*|kept|polic(?:y|ies)|plans?|part|if|may|might)\b)(?:as\s+)?you\s+(?:have\s+|had\s+)?(?:recently\s+)?(?:told|informed|notified)\s+us(?:\s+on\s+${DATE})?(?:\s+that)?\s+you\s+(?:(?:have\s+|had\s+|have\s+now\s+)?(?:sold|moved(?:\s+out)?(?:\s+(?:of|from|to))?)|(?:are|were)\s+(?:selling|moving(?:\s+out)?(?:\s+(?:of|from|to))?)|no\s+longer\s+(?:own|rent|live\s+(?:at|in)))\s+[^.;:]{2,80}[.!]?$`, "iu");
const ASKED_US = new RegExp(String.raw`^(?:on\s+${DATE},?\s+)?you\s+(?:have\s+)?(?:asked\s+us(?:\s+on\s+${DATE})?\s+to|told\s+us(?:\s+that)?\s+you\s+(?:want(?:ed)?|would\s+like|wish(?:ed)?)\s+to)\s+(?:cancel|terminate|end|stop)\s+(?:this|the|your)\s+${POLICY}(?<num>${NUMBER})${FROM_DAY("a")}\s*[.!]?$`, "iu");
const REFUNDED = new RegExp(String.raw`^(?:we\s+(?:will\s+refund|have\s+refunded)|(?:a|the|your)\s+refund\s+of)\b.*${MONEY}`, "iu");
/** The day in a row of its own. It dates a cancellation the letter states; alone it ends nothing. */
const CANCEL_ROW = new RegExp(String.raw`^(?:(?:effective\s+)?date\s+of\s+(?:cancellation|termination)|(?:cancellation|termination)\s+(?:effective\s+)?date|cancelled\s+(?:from|on|with\s+effect\s+from))\s*:\s*(${DATE})\s*\.?$`, "iu");
/** The day cover stopped, in a sentence of its own: "Your cover ended on 30 November 2026." (TE2 round 203: a hospital plan they
 * had cancelled stayed Covered beside the new one.) Like the row it dates a cancellation the letter states, and alone it
 * ends nothing: it may be one person's cover, or one part's. */
const COVER_DAY = new RegExp(String.raw`^(?:(?:(?:your|the|all)\s+)?cover(?:age)?(?:\s+under\s+(?:this|the|your)\s+${POLICY})?\s+(?:(?:has\s+)?(?:ended|stopped|ceased)|will\s+(?:end|stop|cease)|ends|stops|ceases)(?:\s+at\s+midnight)?\s+(?:on|from|with\s+effect\s+from)|(?:your|the)\s+last\s+day\s+of\s+cover(?:age)?\s+(?:was|is)|you\s+(?:were|are)\s+covered\s+(?:up\s+)?(?:to|until|till)(?:\s+and\s+including)?|you\s+(?:are|were)\s+(?:no\s+longer|not)\s+(?:covered|insured)\s+(?:from|after|since))\s+(${DATE})(?:\s+at\s+midnight)?\s*\.?$`, "iu");
/** Words no person's name holds: "Payee: Omar Aziz still covered" is more than a name. */
const NAME_ONLY = String.raw`\b(?:still|cover\w*|insured|assured|until|till|from|is|are|was|were|remains?|stays?|not|only|and|continu\w*|in\s+force|active|reinstat\w*|revers\w*)\b`;
/** Beside a cancellation or an end, what a letter of one says and nothing more. */
const AFTER_CANCEL = [
  String.raw`we\s+(?:refer\s+to|(?:have\s+)?received|thank\s+you\s+for)\s+your\s+(?:recent\s+)?(?:request|instructions?|letter|email)(?:\s+(?:dated|of|on)\s+${DATE})?(?:\s+to\s+(?:cancel|terminate|end)\s+(?:this|the|your)\s+${POLICY})?(?:\s+(?:dated|of|on)\s+${DATE})?`,
  String.raw`(?:a|the|your)\s+refund\s+of\s+${MONEY}(?:\s+(?:of|for)\s+(?:the\s+|your\s+)?(?:unused|unexpired|remaining)?\s*(?:premiums?|period|cover))?\s+(?:will\s+be|has\s+been|was)\s+(?:paid|credited|made|sent|returned)(?:\s+(?:in)?to\s+(?:you|your\s+(?:\w+\s+){0,2}account))?(?:\s+(?:within|in)\s+\d{1,2}\s+(?:working\s+|business\s+)?days|\s+on\s+${DATE})?`,
  String.raw`we\s+(?:will\s+refund|have\s+refunded)\s+(?:you\s+)?${MONEY}(?:\s+(?:of|for)\s+(?:the\s+|your\s+)?(?:unused|unexpired|remaining)?\s*(?:premiums?|period|cover))?(?:\s+(?:in)?to\s+(?:you|your\s+(?:\w+\s+){0,2}account))?`,
  String.raw`(?:no|there\s+is\s+no)\s+(?:premium\s+)?refund(?:\s+is\s+(?:due|payable))?`,
  String.raw`(?:your\s+cover|cover\s+under\s+(?:this|the|your)\s+${POLICY})\s+(?:ended|stopped|ceased)\s+on\s+(?:that|the\s+same)\s+date`,
  String.raw`(?:any\s+)?claims?\s+for\s+(?:treatment|events?)\s+(?:received\s+|happening\s+)?(?:after|on\s+or\s+after)\s+(?:that|this)\s+date\s+(?:will|can)\s*not\s+be\s+(?:paid|accepted|covered|made)`,
  String.raw`(?:you\s+(?:can|may)\s+still\s+(?:claim|send\s+(?:us\s+)?claims)|claims?\s+(?:can|may)\s+still\s+be\s+(?:made|sent|submitted))\s+for\s+(?:treatment|events?)\s+(?:received\s+|that\s+happened\s+)?before\s+(?:that|this)\s+date`,
  String.raw`please\s+(?:destroy|return|cut\s+up)\s+your\s+(?:medical|insurance|membership|health|policy)\s+cards?`, String.raw`you\s+are\s+no\s+longer\s+(?:covered|insured)(?:\s+(?:from|after)\s+(?:that|this)\s+date)?`,
  String.raw`(?:the|your)\s+refund\s+will\s+be\s+(?:paid|credited|made)(?:\s+(?:in)?to\s+(?:you|your\s+(?:\w+\s+){0,2}account))?\s+(?:by|on|before)\s+${DATE}`, String.raw`we\s+have\s+(?:now\s+)?processed\s+(?:your\s+request\s+to\s+(?:cancel|terminate|end)\s+(?:this|the|your)\s+${POLICY}|(?:your|the)\s+(?:cancellation(?:\s+request)?|request\s+for\s+cancellation))`,
  // Ordinary lines of such a letter (TE2 round 204).
  String.raw`you\s+(?:can\s+no\s+longer|can\s*not)\s+(?:claim|make\s+(?:a\s+)?claims?)\s+for\s+(?:treatment|events?)\s+(?:received\s+|happening\s+|that\s+happens?\s+)?(?:on\s+or\s+)?after\s+(?:that|this)\s+date`,
  String.raw`claims?\s+for\s+(?:treatment|events?)\s+(?:received\s+|that\s+happened\s+)?(?:on\s+or\s+)?before\s+(?:that|this)\s+date\s+(?:can|may)\s+still\s+be\s+(?:made|sent|submitted)(?:\s+to\s+us)?`,
  String.raw`if\s+you\s+did\s+not\s+(?:ask\s+for|request|make)\s+(?:this|this\s+(?:request|cancellation)|the\s+cancellation),?\s+please\s+(?:call|contact|tell|write\s+to|email)\s+us(?:\s+(?:at\s+once|immediately|right\s+away|straight\s+away))?`,
  String.raw`(?:about|important\s+information\s+about|changes?\s+to)\s+your\s+${POLICY}`,
  String.raw`we\s+are\s+sorry\s+to\s+see\s+you\s+(?:go|leave)`, String.raw`we\s+hope\s+to\s+(?:serve|insure|welcome)\s+you\s+(?:again|back)(?:\s+(?:soon|in\s+(?:the\s+)?future))?`,
  String.raw`(?:(?:re|subject)\s*:\s*)?(?:(?:notice|confirmation|letter)\s+of\s+)?(?:${POLICY}\s+cancellation|cancellation(?:\s+of\s+(?:your\s+|the\s+)?${POLICY})?)(?:\s+(?:notice|letter|confirmation))?`,
  // The title "Your policy is cancelled" (TE2 round 209): with no day it dates nothing, and alone it ends nothing.
  String.raw`(?:(?:re|subject)\s*:\s*)?(?:your|this)\s+${POLICY}\s+is\s+(?:now\s+)?(?:cancell?ed|terminated)`,
].map((b) => new RegExp(`^(?:${b})\\s*[.!]?$`, "iu"));
/** What such a letter is headed: "Your home plan is ending" (TE2 round 211). It gives no day and no reason, so alone it ends nothing. */
const TITLES = [
  String.raw`(?:your|this)\s+${POLICY}\s+(?:is\s+(?:now\s+)?(?:ending|coming\s+to\s+an\s+end|being\s+cancell?ed)|will\s+(?:end|be\s+cancell?ed)|ends)(?:\s+(?:early|soon))?`,
  String.raw`(?:(?:an?\s+)?(?:important\s+)?(?:notice|news|update|letter|information|message)|(?:a\s+)?changes?)\s+(?:about|to|on|for)\s+your\s+(?:${POLICY}|cover(?:age)?)`,
  String.raw`(?:early\s+)?(?:end|ending|cancellation|termination)\s+of\s+(?:your|the|this)\s+(?:${POLICY}|cover(?:age)?)`, String.raw`your\s+cover(?:age)?\s+is\s+(?:now\s+)?(?:ending|coming\s+to\s+an\s+end)`,
  String.raw`thank\s+you\s+for\s+(?:letting\s+us\s+know|telling\s+us)`,
].map((b) => new RegExp(`^(?:(?:re|subject)\\s*:\\s*)?(?:${b})\\s*[.!]?$`, "iu"));
const TITLE = String.raw`(?:(?:mr|mrs|ms|miss|mdm|madam|master|dr)\.?\s+)?`;
const FOR_WHOM = String.raw`(?:\s+(?:for|on|following)\s+the\s+(?:sad\s+)?death\s+of\s+[\p{L}][\p{L}.'’ -]{1,60}?)?(?:\s+on\s+${DATE})?`;
/** Whom it was paid to, by name alone: "to Marian Ashdown", never "to Marian Ashdown for the hospital stay" (TE2 round 207 #2). */
const PAYEE = String.raw`(?:${TITLE}(?!(?:the|your|a|an)\b)(?:(?!(?:for|of|as|under|with|in|by|on|towards?|part|after|before|still|cover\w*|insured|only|and)\b)[\p{L}][\p{L}.'’-]*)(?:\s+(?!(?:for|of|as|under|with|in|by|on|towards?|part|after|before|still|cover\w*|insured|only|and)\b)[\p{L}][\p{L}.'’-]*){1,4})`;
const PAID = new RegExp(String.raw`^(?:we\s+(?:have\s+)?paid\s+(?:you\s+)?(?:${CLAIM}(?:\s+of\s+)?)?(?:${MONEY})?|(?:the|your)\s+(?:${KIND}\s+)?(?:claim|benefit|payment)(?:\s+of\s+${MONEY})?\s+(?:was|has\s+been)\s+paid)(?:\s+(?:to\s+you|(?:in)?to\s+your\s+(?:\w+\s+){0,2}account|to\s+${PAYEE}))?\s+on\s+(${DATE})\s*[.!]?$`, "iu");
/** The claim that ends a policy, named as such: never a hospital bill or a refund. */
const ENDING_CLAIM = new RegExp(String.raw`\b${KIND}\b`, "iu");
const FINE = [
  String.raw`we\s+(?:have\s+)?(?:accepted|approved|settled|assessed\s+and\s+accepted)\s+${CLAIM}(?:\s+of\s+${MONEY})?(?:\s+(?:under|on)\s+(?:this|the|your)\s+${POLICY}${NUMBER})?${FOR_WHOM}`,
  String.raw`(?:the|your)\s+(?:${KIND}\s+)?claim(?:\s+of\s+${MONEY})?${FOR_WHOM}\s+(?:was|has\s+been)\s+(?:accepted|approved|settled)(?:\s+on\s+${DATE})?`,
  String.raw`we\s+are\s+(?:very\s+|deeply\s+)?sorry\s+(?:for\s+your\s+loss|(?:to\s+(?:hear|learn)\s+(?:of|about)|for)\s+the\s+(?:death|loss|passing)\s+of\s+[\p{L}][\p{L}.'’ -]{1,60}?(?:,?\s+(?:who\s+died\s+)?on\s+${DATE})?)`,
  // "We are sorry for the loss of your husband, Edwin Ashdown, who died on 3 October 2026." (TE2 round 207 #2).
  String.raw`we\s+(?:are|were)\s+(?:very\s+|deeply\s+)?sorry\s+(?:(?:to\s+(?:hear|learn)\s+(?:of|about)|for)\s+the\s+(?:death|loss|passing)\s+of\s+your\s+(?:husband|wife|spouse|partner|mother|father|son|daughter|parent|child),?\s+(?![^\n]*${NAME_ONLY})[\p{L}][\p{L}.'’ -]{1,60}?(?:,?\s+(?:who\s+died\s+)?on\s+${DATE})?|to\s+(?:hear|learn)\s+that\s+(?![^\n]*${NAME_ONLY})(?:your\s+(?:husband|wife|spouse|partner|mother|father|son|daughter|parent|child),?\s+)?[\p{L}][\p{L}.'’ -]{1,60}?,?\s+(?:has\s+)?(?:died|passed\s+away)(?:\s+on\s+${DATE})?)`,
  String.raw`(?:please\s+accept|we\s+offer(?:\s+you)?)\s+our\s+(?:\w+\s+)?condolences(?:\s+(?:on|for)\s+(?:your\s+loss|the\s+(?:death|loss|passing)\s+of\s+[\p{L}][\p{L}.'’ -]{1,60}))?`,
  String.raw`we\s+refer\s+to\s+your\s+(?:${KIND}\s+)?claim(?:\s+dated\s+${DATE})?`,
  NO_MORE,
  String.raw`(?:any|a)\s+(?:refund\s+of\s+(?:the\s+)?premiums?|premiums?\s+(?:you\s+)?(?:have\s+)?paid\s+after\s+(?:this|that)\s+date)(?:\s+of\s+${MONEY})?\s+(?:will\s+be|has\s+been)\s+(?:paid|credited|refunded|returned)(?:\s+to\s+(?:you|your\s+(?:\w+\s+){0,2}account))?`,
  String.raw`please\s+(?:cancel|stop)\s+(?:your|any)\s+(?:giro|direct\s+debit|standing\s+order|standing\s+instructions?)(?:\s+arrangement)?(?:\s+for\s+(?:this|the|your)\s+${POLICY})?(?:\s+with\s+your\s+bank)?`,
  String.raw`please\s+keep\s+this\s+(?:letter|notice)(?:\s+for\s+your\s+records?)?`,
  String.raw`thank\s+you(?:\s+for\s+(?:insuring|being)\s+with\s+us|\s+for\s+being\s+(?:our|a)\s+(?:valued\s+|loyal\s+)?(?:customer|policyholder|member)|\s+for\s+(?:your\s+(?:support|business)|choosing\s+[\p{L}\d ]{2,40}))?`,
  String.raw`this\s+is\s+a\s+computer[\s-]generated\s+(?:letter|notice|document)(?:[.,;]?\s+(?:and\s+)?no\s+signature\s+is\s+(?:required|needed))?`, String.raw`no\s+signature\s+is\s+(?:required|needed)`,
  String.raw`(?:(?:if\s+you\s+have\s+(?:any\s+)?(?:questions?|queries)|for\s+(?:any\s+)?(?:enquir(?:y|ies)|quer(?:y|ies)|questions?|help)),?\s+)?(?:please\s+)?(?:call|contact|speak\s+to|email|write\s+to)\s+(?:(?:us|your\s+(?:\w+\s+)?(?:adviser|advisor|agent))(?:\s+(?:on|at)\s+[\w\s+@.-]{3,60})?|(?:us\s+)?(?:(?:on|at)\s+)?\+?\d[\d\s-]{5,16}\d)(?:\s+if\s+you\s+have\s+(?:any\s+)?(?:questions?|queries))?`,
  String.raw`private\s+(?:and|&)\s+confidential|letter|by\s+(?:post|email|registered\s+(?:post|mail))`,
  String.raw`(?:amount|sum|total)\s+paid\s*:\s*${MONEY}|(?:sum\s+(?:assured|insured)|${KIND}\s+(?:benefit|claim))\s*:\s*${MONEY}|payee\s*:\s*(?![^\n]*${NAME_ONLY})[\p{L}][\p{L}.'’ -]{1,60}|(?:payment|paid|settlement)\s+(?:date|on)\s*:\s*${DATE}`,
  String.raw`(?:we\s+enclose|please\s+find\s+enclosed|enclosed\s+is)\s+(?:a|the|your)\s+(?:claim\s+|settlement\s+|payment\s+)+(?:statement|advice|voucher|letter)(?:\s+for\s+your\s+(?:records?|reference))?`,
  String.raw`(?:the|this)\s+payment\s+(?:will\s+be|should\s+be|was|has\s+been)\s+credited(?:\s+to\s+your\s+(?:\w+\s+){0,2}account)?(?:\s+(?:within|in)\s+\d{1,2}\s+(?:working\s+|business\s+)?days)?`,
  String.raw`please\s+allow\s+(?:up\s+to\s+)?\d{1,2}\s+(?:working\s+|business\s+)?days\s+for\s+(?:the\s+)?(?:payment|money|funds)\s+to\s+(?:reach|arrive|be\s+credited)(?:\s+(?:in|to)?\s*your\s+(?:\w+\s+){0,2}account)?`,
  String.raw`your\s+(?:giro|direct\s+debit|standing\s+order)(?:\s+(?:deductions?|payments?|arrangement))?\s+(?:for\s+(?:this|the)\s+${POLICY}\s+)?(?:will\s+stop|has\s+stopped|will\s+be\s+(?:stopped|cancell?ed)|has\s+been\s+(?:stopped|cancell?ed))(?:\s+(?:on|from)\s+${DATE})?`,
  // The letter's own title.
  String.raw`(?:(?:re|subject)\s*:\s*)?(?:(?:notice|confirmation|letter)\s+of\s+)?(?:(?:(?:payment|settlement)\s+of\s+)?(?:your\s+|the\s+)?${KIND}\s+claim(?:\s+(?:payment|settlement|paid))?(?:\s*[-–:]\s*(?![^\n]*${NAME_ONLY})[\p{L}][\p{L}.'’ -]{1,60})?|(?:your\s+)?claim\s+(?:payment|settlement|paid)|your\s+(?:${KIND}\s+)?claim\s+(?:has\s+been|was|is)\s+paid|end\s+of\s+(?:your\s+|the\s+)?${POLICY}|your\s+${POLICY}\s+has\s+ended)`,
  String.raw`claim\s+(?:number|no\.?|reference|ref\.?)\s*:\s*\S+`,
  String.raw`(?:(?:life|person|name)\s+(?:assured|insured)|insured(?:\s+(?:person|member|name))?)\s*:\s*(?![^\n]*${NAME_ONLY})[\p{L}][\p{L}.'’ -]{1,60}`,
].map((b) => new RegExp(`^(?:${b})\\s*[.!]?$`, "iu"));
/** A name of something that is not the policy itself, standing where an insurer's name or address would. */
const NOT_A_NAME = /\b(?:polic(?:y|ies)|plans?|contracts?|premiums?|instal?ments?|giro|payments?|holiday|cash|other|loan|account|vision|travel|cover(?:age)?|notice|letter|copy|void)\b/iu;
/** A rider's or an add-on's letter: that part ended, not the policy (Critic on #1474). */
const PART = /\b(?:riders?|supplementary|add-?ons?|optional|additional\s+benefits?)\b/iu;
/** After the sign-off stand a name and a title, never a cover or a remark. */
const NOT_A_SIGNATURE = /\b(?:hospital|income|accident|medical|dental|critical|illness|disability|death|part|only|is|are|was|were|not|wrong|this|that|if|you|we|error|please|disregard|ignore|void|pending|draft|withdrawn|under\s+review|approval|subject\s+to)\b/iu;
/** An address below the sign-off, in a closed shape: a house or block number and a street, a unit, a building, the city and its
 * postcode. "Still in force until 31/12/2027, Singapore" and "Reversed on 15/12/2026, see level 2" are not one (Critic on
 * #1489). */
const PLACE = String.raw`(?:\p{Lu}[\p{L}'’.-]*|of)(?:\s+(?:\p{Lu}[\p{L}'’.-]*|of|the|\d{1,3}))` + "{0,4}", UNIT = String.raw`(?:#\d{1,3}-\d{1,5}[A-Za-z]?|(?:Level|Floor|Unit)\s+\d{1,3}[A-Za-z]?)`;
const STREET = String.raw`(?:Road|Rd|Street|St|Avenue|Ave|Lane|Drive|Crescent|Close|Way|Place|Walk|Boulevard|Quay|Square|Terrace|Rise|Link|Grove|Park|Hill|View|Central|Tower|Building|House|Centre|Center|Plaza)\.?`;
const MORE_THAN_A_NAME = new RegExp(String.raw`(?!\band\b)${NAME_ONLY}`, "iu");
const ADDRESS_BELOW = new RegExp(String.raw`^(?:(?:(?:Blk|Block)\s+)?\d{1,5}[A-Za-z]?,?\s+(?:${PLACE}\s+)?${STREET}(?:\s+\d{1,3})?|${UNIT}|P\.?O\.?\s+Box\s+\d{1,6}|${PLACE}\s+(?:Tower|Building|House|Centre|Center|Plaza)|Singapore)(?:,?\s+(?:${UNIT}|${PLACE}\s+(?:Tower|Building|House|Centre|Center|Plaza)|Singapore))*(?:,?\s+\(?\d{5,6}\)?)?[,.]?$`, "u");
const ADDRESS = /\b(?:road|rd|street|st|avenue|ave|lane|drive|crescent|close|way|place|walk|boulevard|quay|block|blk|tower|building|floor|level|centre|center|po\s+box|singapore)\b|#\d/iu;
const wordsOf = (n: string) => new Set(n.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(?:the|pte|ltd|limited|plc|inc|co|company|singapore|of|and)$/.test(w)));
/** One name written longer or shorter: "Osprey Life" and "Osprey Life Assurance Pte Ltd". */
const sameName = (a: string, b: string) => { const x = wordsOf(a), y = wordsOf(b); return x.size > 0 && y.size > 0 && ([...x].every((w) => y.has(w)) || [...y].every((w) => x.has(w))); };
/** A row naming this policy: every word of it is in the policy's own name, "plan" or "(Level)" aside, and it is two words of
 * that name or the whole of it. "Heron Family Term Accident" is an add-on named after its base (Critic on #1474). */
const PLAIN = /^(?:plan|policy|level|insurance|assurance)$/;
const namesPolicy = (row: string, own: string) => { const x = [...wordsOf(row)].filter((w) => !PLAIN.test(w)), y = wordsOf(own), core = [...y].filter((w) => !PLAIN.test(w)); return x.length > 0 && x.every((w) => y.has(w)) && (x.length > 1 || core.length === 1); };
/** The policy's own name or kind said in its place, for the closed shapes above: "your Fern Hospital Care plan", "your car
 * insurance", "policy FE-3301-8 was cancelled". The letter must already carry this policy's number, and name no rider. */
const KINDS = [["car", "motor", "vehicle", "auto"], ["health", "hospital", "medical"], ["home", "contents", "household"], ["travel"], ["life", "term"], ["pet"]];
const KIND_OF_POLICY = new RegExp(String.raw`\b(this|the|your)\s+(?:(${KINDS.flat().join("|")})\s+)?(?:(?:insurance\s+)?${POLICY}|insurance(?!\s+(?:claim|card|agent|adviser|advisor|company|needs?)))\b`, "giu");
const BARE_POLICY = new RegExp(String.raw`(^|,\s+|\b(?:that|of|cancell?ed|terminated)\s+)(?=${POLICY}\s+(?:(?:number|no\.?)\s*)?(?=[\w/-]*\d)[\w/-]{4,})`, "iu");
const kindOf = (word: string) => KINDS.findIndex((k) => k.includes(word));
/** The one kind the policy's own name says, the insurer's words aside, or -1: "Fern Car and Home" is two, so "your car
 * insurance" may be a part of it, and "Heron Life Hospital Plan" of Heron Life is a hospital plan (Critic on #1599). */
const kindNamed = (product: string, insurer: string) => { if (/\band\b|[&+]/i.test(product)) return -1; const said = new Set([...wordsOf(product)].filter((w) => !wordsOf(insurer).has(w)).map(kindOf).filter((k) => k >= 0)); return said.size === 1 ? [...said][0] : -1; };
const plainly = (s: string, products: readonly string[], insurer: string) => [...products].filter((p) => wordsOf(p).size > 1).sort((a, b) => b.length - a.length)
  .reduce((t, p) => t.replace(new RegExp(String.raw`(^|\b(?:this|the|your|cancell?ed|terminated|(?:cancellation|termination)\s+of)\s+)${escaped(p.trim())}(?:\s+(?:(?:insurance\s+)?${POLICY}|insurance))?(?=\s+(?:on|from|as|with|effective|was|has|is|at)\b|\s+(?:(?:number|no\.?)\s*)?(?=[\w/-]*\d)[\w/-]{4,}|[.,]|$)`, "iu"), (_, lead: string) => `${/\b(?:this|the|your)\s+$/i.test(lead) ? lead : `${lead}your `}policy`), s)
  // "Your travel policy" is this one only when its own name says travel and nothing else.
  .replace(KIND_OF_POLICY, (all, the: string, kind?: string) => !kind || (products.length > 0 && products.every((p) => kindNamed(p, insurer) === kindOf(kind.toLowerCase()))) ? `${the} policy` : all).replace(BARE_POLICY, "$1your ")
  .replace(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+(?=\d)/giu, "");
/** "You told us that you sold your car." on a home plan's letter is no reason for the home plan's end (TE2 round 211). */
const ofAnotherKind = (s: string, products: readonly string[], insurer: string) => { const said = [...wordsOf(s)].map(kindOf).filter((k) => k >= 0), own = products.map((p) => kindNamed(p, insurer)); return said.length > 0 && own.length > 0 && own.every((k) => k >= 0 && !said.includes(k)); };
/** Who the letter says is insured. */
const INSURED_ROW = /^(?:(?:life|person)\s+(?:assured|insured)|insured(?:\s+(?:person|member|name))?)\s*:\s*(\p{L}[\p{L}.'’ -]{1,60})$/iu;
/** "Insured persons: Omar Aziz, Nora Aziz" (TE2 round 209): each one a person the household knows, or the line isn't understood. */
const INSURED_LIST = /^(?:(?:lives|persons?)\s+(?:assured|insured)|insured(?:\s+(?:persons?|members?|people|names?))?)\s*:\s*(\p{L}[^:\d]*(?:,|&|\band\b)[^:\d]*\p{L})\.?$/iu;
const insuredList = (line: string, people: readonly string[]) => { const names = INSURED_LIST.exec(line)?.[1].split(/\s*(?:,\s*(?:and\s+)?|&|\band\b)\s*/iu) ?? []; return names.length > 1 && names.every((n) => people.some((p) => p.trim().toLowerCase() === n.trim().toLowerCase())) ? names : null; };
/** Whether these names hold everyone the policy covers. A letter that names one of several may be that one's part only. */
export const namesEveryone = (named: readonly string[], covered: readonly string[]) => !named.length || covered.every((c) => named.some((n) => sameName(c, n)));
/** Any policy number the letter prints: it must be the policy's own. */
const NUMBERS = /\b(?:policy|plan|contract|certificate)\s*(?:(?:number|no\.?|#)\s*)?[:.]?\s*((?=[\w/-]*\d)[A-Z\d][\w/-]{3,})/giu;

/** Pure. The end the letter prints, or null when any line of it isn't understood. */
export function printedEarlyEnd(pages: { text: string }[], letter: EndLetter): EarlyPolicyEnd | null {
  const own = normalizedIdentifier(letter.number ?? null), lines = sentencesOf(pages);
  if (!own) return null;
  if (lines.some((l) => [...l.matchAll(NUMBERS)].some((m) => printedDay(m[1]) == null && normalizedIdentifier(m[1]) !== own))) return null;
  if (lines.some((l) => PART.test(l))) return null;
  const products = letter.products ?? [], insurer = letter.insurer?.trim() ?? "";
  // A row may name this policy, its insurer and the letter's own reference, never another plan or a draft.
  const rowHolds = (l: string) => { const m = /^([^:.]{2,40}?)\s*(?:no\s*)?[:.]\s*(\S.*)$/iu.exec(l); if (!m) return true;
    if (/^(?:plan|scheme|product|policy|policy\s+name)$/iu.test(m[1]) && normalizedIdentifier(m[2]) !== own) return products.some((p) => namesPolicy(m[2], p));
    if (/^(?:insurer|company)$/iu.test(m[1])) return !insurer || sameName(insurer, m[2]);
    return !NOT_A_LETTERHEAD.test(m[2]); };
  const greeting = lines.findIndex((l) => /^dear\b/i.test(l));
  const alone = [letter.insurer, ...products, ...(letter.people ?? [])].filter((n): n is string => !!n?.trim()).map((n) => new RegExp(`^${TITLE}${escaped(n)}$`, "iu"));
  const ends: string[] = [], dated: string[] = [], coverDays: string[] = [], insuredNames: string[] = [], rowDays: string[] = [], rowLines: string[] = [], paid: string[] = [];
  const later: { sentence: string; on: string }[] = [];
  let claim = false, cancelled = false, signed = -1, asked = false, why = false, ahead = false;
  for (let i = 0; i < lines.length; i++) {
    let used = 0;
    // A sentence may run over up to three lines.
    for (let k = 1; k <= 3 && i + k <= lines.length; k++) {
      const s = lines.slice(i, i + k).join(" "), p = plainly(s, products, insurer), gone = CANCELS.map((re) => re.exec(p)).find(Boolean) ?? null, end = gone ?? END.exec(p), pay = end ? null : PAID.exec(s);
      if (end) { const num = gone ? gone.groups?.num ?? "" : end[1] ?? ""; if (/\d/.test(num) && normalizedIdentifier(num.replace(/^,?\s*(?:number|no\.?)?\s*|,$/giu, "")) !== own) return null; ends.push(s); for (const d of gone ? [gone.groups?.a, gone.groups?.b] : [end[2], end.groups?.tail]) if (d) dated.push(d); cancelled ||= !!gone; if (gone && ASKED_BY_THEM.test(p)) asked = true; used = k; }
      else if (pay) { paid.push(pay[1]); used = k; }
      else if (ENDS_ON.test(p) || ASKED_US.test(p)) {
        const said = ENDS_ON.exec(p), want = said ?? ASKED_US.exec(p), num = want?.groups?.num ?? "";
        if (/\d/.test(num) && normalizedIdentifier(num.replace(/^,?\s*(?:number|no\.?)?\s*|,$/giu, "")) !== own) return null;
        if (said) { later.push({ sentence: s, on: said.groups!.a }); if (ASKED_BY_THEM.test(said.groups!.lead)) asked = true; }
        else { asked = true; if (want?.groups?.a) dated.push(want.groups.a); }
        used = k;
      }
      else if (TOLD_US.test(s) && !ofAnotherKind(s, products, insurer)) { why = true; used = k; }
      else if ([...FINE, ...AFTER_CANCEL, ...TITLES].some((re) => re.test(s) || re.test(p))) used = k;
      if (used) { why ||= REFUNDED.test(s); claim ||= ENDING_CLAIM.test(s); break; }
      if (/[.!?]$/.test(lines[i + k - 1])) break;
    }
    const insuredRow = INSURED_ROW.exec(lines[i]);
    if (insuredRow) insuredNames.push(insuredRow[1].trim());
    if (used) { i += used - 1; continue; }
    const list = insuredList(lines[i], letter.people ?? []);
    if (list) { insuredNames.push(...list); continue; }
    const l = lines[i], row = CANCEL_ROW.exec(l), cover = COVER_DAY.exec(plainly(l, [], insurer));
    if (row) { rowDays.push(row[1]); rowLines.push(l); continue; }
    if (cover) { if (/\b(?:will\s+(?:end|stop|cease)|ends|stops|ceases)\b/i.test(l)) ahead = true; coverDays.push(cover[1]); rowLines.push(l); continue; }
    if (SIGN_OFF.test(l)) { signed = i; continue; }
    if (/^dear\s+[^:;]{2,60}[,:]?$/iu.test(l) || (ROW.test(l) && rowHolds(l)) || alone.some((re) => re.test(l))) continue;
    // A name and a title after the sign-off.
    if (ends.length && signed >= 0 && i - signed <= 3 && !/[.!?]$/.test(l) && !NOT_A_NAME.test(l) && !NOT_A_SIGNATURE.test(l) && !/\d/.test(l) && !MORE_THAN_A_NAME.test(l)) continue;
    // The insurer's address below the sign-off.
    if (signed >= 0 && i > signed && !NOT_A_LETTERHEAD.test(l) && !NOT_A_NAME.test(l) && !NOT_A_SIGNATURE.test(l) && ADDRESS_BELOW.test(l)) continue;
    // The letterhead above the greeting: the insurer's name on the first line, and an address.
    if (!/[.!?:]$/.test(l) && !NOT_A_LETTERHEAD.test(l) && !NOT_A_NAME.test(l) && (i === 0 ? !!insurer && sameName(insurer, l) : i < greeting && (ADDRESS.test(l) || /^\d{5,6}$/.test(l)))) continue;
    return null;
  }
  const day = (s: string) => maturityDay(s.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/, "$2 $1 $3"));
  if (later.length && !(why || asked || cancelled)) return null;
  for (const x of later) { ends.push(x.sentence); dated.push(x.on); }
  // The day cover is still to stop is read only where they asked for the end.
  if (ahead && !asked) return null;
  // "You asked us to cancel your home plan. Your cover ends on 15 January 2027.": the day cover stops is the plan's own.
  if (asked && !ends.length && coverDays.length === 1) ends.push(rowLines.find((l) => l.includes(coverDays[0]))!);
  cancelled ||= asked && ends.length > 0;
  if ((rowDays.length || coverDays.length) && !cancelled) return null;
  dated.push(...rowDays);
  // "We cancelled your policy on 1 December 2026. Your cover ended on 30 November 2026.": days close together are one end, on the
  // later of them; far apart, the letter disagrees with itself.
  if (coverDays.length) {
    const all = [...dated, ...coverDays].map((d) => ({ d, n: day(d) })), ns = all.map((x) => x.n ?? NaN), last = Math.max(...ns);
    if (!(last - Math.min(...ns) <= 31)) return null;
    dated.splice(0, dated.length, all.find((x) => x.n === last)!.d);
  }
  const on = dated.length ? dated : claim ? paid : [], days = new Set(on.map(day));
  if (!ends.length || days.size !== 1 || day(on[0]) == null) return null;
  const said = ends.find((s) => s.includes(on[0]));
  return { sentence: said ?? ends[0], ...(!said && rowLines.length ? { dayLine: rowLines.find((l) => l.includes(on[0])) ?? rowLines[0] } : {}), on: on[0], day: day(on[0])!, ...(cancelled ? { cancelled: true as const } : {}), ...(later.length || ahead ? { ahead: true as const } : {}), ...(cancelled && insuredNames.length ? { insured: insuredNames } : {}) };
}

/** The letter's own printed date (a "Date:" row, or a date alone on a line near its top), as a day count, or null. */
export function letterDay(pages: { text: string }[]): number | null {
  for (const l of sentencesOf(pages).slice(0, 12)) {
    const m = new RegExp(String.raw`^(?:(?:letter\s+)?date(?:\s+of\s+letter)?\s*[:.]\s*)?(${DATE})$`, "i").exec(l);
    if (m) return maturityDay(m[1]);
  }
  return null;
}
