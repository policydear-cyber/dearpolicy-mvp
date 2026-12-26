/**
 * What an insurer's letter asks the household to send, by a printed date still ahead ("Please send us the death certificate
 * and your bank details by 31/01/2027."). The one date a family with a claim must act on was only inside the letter: Home
 * and Documents said nothing (TE2 round 158 #1). Said in the letter's own words, never as cover, and never a claim result.
 * The day until which a claim decision may be reviewed is said the same way (round 164 #3).
 * A premium to pay by a date is the lapse warning's (lib/policies/lapse-warning.ts), not this.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { query } from "@/lib/db/client";
import { nameWords } from "@/lib/family/name-words";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { dayOf } from "@/lib/policies/policy-dates";
import { lapseWarningTitle, maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { normalizedIdentifier } from "@/lib/policies/document-name";

const GIVE = String.raw`(?:send|submit|provide|return|give|upload|mail|e-?mail|forward|complete|sign|reply\s+with|let\s+us\s+have)`;
/** The sentence asks this household for something to be sent: "please send ...", "you must submit ...", "we need your ...",
 * "the form must reach us". "We require all insurers", "we need to update" and "Dr Lim must be sent the report" do not. */
const ASK = new RegExp(String.raw`(?:^|,\s+|^could\s+you\s+|\bto\s+proceed,?\s+)(?:please|kindly)\s+(?:also\s+)?(?:${GIVE}\b|(?:ensure|make\s+sure)\b.*\breach(?:es)?\s+us\b)|^${GIVE}\s+us\b|\byou\s+(?:must|need\s+to|are\s+required\s+to|should)\s+${GIVE}\b|\bwe\s+(?:will\s+|still\s+|also\s+)*(?:need|require)\s+(?:(?:to\s+(?:see|have|receive)|sight\s+of)\s+)?(?:your|the|an?|these|this|copies|proof|certified|original|completed|signed)\b|^(?!claims?\b|all\b|any\b)(?:the|your|these|this|completed|signed|original)\b.*\b(?:must|should)\s+(?:reach\s+us|be\s+(?:sent|received|submitted|returned)(?!\s+(?:the|an?|your|our)\b))`, "i");
/** The day comes first or last: "You have until 31/01/2027 to send us ...", "Deadline to submit your claim documents:
 * 31/01/2027". Also "All claim documents should be submitted by ..." in a letter with a day printed (TE2 on #1476). */
const UNTIL = new RegExp(String.raw`^you\s+have\s+until\s+(?:the\s+)?${PRINTED_DATE}\s+to\s+${GIVE}\b`, "i");
const DEADLINE = new RegExp(String.raw`^(?:deadline|last\s+(?:day|date))\s+(?:to|for\s+you\s+to)\s+${GIVE}\b[^:]*(?::|\s+is)\s*${PRINTED_DATE}\.?$`, "i");
const ALL_PAPERS = /^all\s+(?:(?:the|your|claim|supporting|original|required)\s+)*(?:documents|papers|forms|receipts)\s+(?:must|should)\s+be\s+(?:sent|submitted|returned)\b/i;
/** "We need the following by 31/01/2027:", then a list of papers. */
const LIST_LEAD = new RegExp(String.raw`\b(?:the\s+following|these|(?:by|before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE})\b.*:$`, "i");
const BULLET = /^(?:[-*•·–▪●☐□]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)])\s+/i;
/** Between a lead line and its list, until the sentence is shown. */
const LISTED = "\u0002";
/** The household may ask for a decision to be looked at again, by a printed day: "You may ask us to review this decision by
 * 28/02/2027." (TE2 round 164 #3: said nowhere, and the right is lost once the day passes). A review of the policy, a price or
 * the insurer's own review is not this. */
const REVIEW = String.raw`(?:appeal(?:s|ing)?|(?:review|re-?consider|re-?assess|re-?examine|look\s+(?:again\s+)?at)(?:ation|ment|ing)?\b[^.]*\b(?:decision|claim|outcome|result|assessment)|(?:review|reconsideration|reassessment))`;
const MAY_ASK = new RegExp(String.raw`\byou\s+(?:may|can|could|must|should|need\s+to|have\s+(?:the|a)\s+right\s+to|are\s+entitled\s+to|have\s+until\s+.*\bto)\s+(?!not\b)(?:\w+\s+){0,2}(?:ask|request|apply|write|contact|appeal|lodge|submit|file|send|make|tell|let|seek)\b|^(?:to\s+appeal|if\s+you\s+(?:wish|want|would\s+like)\s+to\s+appeal,\s+we\s+must\s+receive|(?:the\s+)?(?:deadline|last\s+(?:day|date))\s+(?:to|for)\s+(?:an?\s+|your\s+)?appeal(?:s|ing)?\b|(?:(?:any|an|your|all)\s+)?(?:appeals?|requests?\s+for\s+(?:an?\s+)?(?:review|reconsideration|reassessment))\s+(?:must|should|has\s+to|have\s+to|needs?\s+to)\b)|\b(?:please|kindly)\s+(?:write|contact|appeal|submit|send|tell|let|ask|request|lodge)\b`, "i");
const REVIEW_OF = new RegExp(String.raw`\b${REVIEW}\b`, "i");
const A_DECISION = /\b(?:appeals?|decision|claim|outcome|result|assessment)\b/i;
const NOT_A_REVIEW = /\b(?:premiums?|cannot|can\s?not|may\s+not|no\s+longer|not\s+(?:be\s+)?(?:able|entitled)|survey|feedback|example|e\.g\.|sample|specimen|(?:policy|plan|cover(?:age)?|portfolio|needs|financial|annual|free)\s+review|(?:medical|health|dental|salary)\s+review|court\w*|charity|donat\w*|any\s+claims|claims\s+(?:for|made))\b/i;
/** It is a right to have a decision looked at again, not papers asked for so that the insurer can review the claim ("Please
 * send us the medical report so we can review your claim"), nor something to ask a doctor or an employer. */
const A_RIGHT = /\b(?:appeal\w*|you\s+(?:may|can|could|have\s+(?:the|a)\s+right|have\s+until|are\s+entitled)|(?:if|should)\s+you|(?:request|ask\s+for|apply\s+for|lodge|seek)\s+(?:an?\s+)?(?:\w+\s+)?(?:review|reconsideration|reassessment))\b/i;
const OF_ANOTHER = /\b(?:ask|tell|contact|write\s+to|let)\s+(?:your|the|a)\s+(?:\w+\s+)?(?:employer|doctor|clinic|hospital|agent|adviser|advisor|broker|bank)\b/i;
/** The day is not the household's to act by: the decision's own, the treatment's, or the insurer's answer. */
const NOT_ITS_DAY = new RegExp(String.raw`\b(?:decisions?|claims?|outcomes?|results?|assessments?|letters?)\s+(?:(?:that\s+)?(?:was|were|is|are)\s+)?(?:made|issued|taken|given|dated|sent|signed)\s+(?:to\s+you\s+|by\s+us\s+)?(?:by|before|on\s+or\s+before)\b|\b(?:we|you)\s*(?:['\u2019]ll|\s+will|\s+shall|\s+aim\s+to|\s+expect\s+to)\s+(?!lose\b|need\b|have\s+to\b)|\bwill\s+be\s+(?:\w+\s+)?(?:decided|answered|sent|reviewed|considered|completed|issued|given|made)\b`, "i");
const REVIEW_UNTIL = new RegExp(String.raw`\byou\s+have\s+until\s+(?:the\s+)?${PRINTED_DATE}\s+to\b`, "i");
const REVIEW_DAY = new RegExp(String.raw`^(?:the\s+)?(?:deadline|last\s+(?:day|date))\s+(?:to|for)\s+(?:an?\s+|your\s+)?appeal(?:s|ing)?\b[^:]*(?::|\s+is)\s*${PRINTED_DATE}`, "i");
/** "You may ask us to review this decision. Your request must reach us by 28/02/2027.": the day is in the next sentence. */
const THE_REQUEST = /^(?:to\s+do\s+so,?\s+)?(?:(?:your|the|this|any|such)\s+(?:(?:written|completed|signed|enclosed|review|appeal)\s+)*(?:requests?|appeals?|letter|form)\b.*\b(?:must|should|has\s+to|have\s+to|needs?\s+to)\s+(?:reach|arrive|be\s+(?:sent|received|submitted|made|lodged|returned))\b|(?:please\s+|kindly\s+|you\s+(?:must|should|need\s+to|have\s+to|can|may)\s+)(?:\w+\s+){0,2}(?:write|request|appeal|lodge|(?:send|submit|make|put)\b.*\b(?:requests?|appeals?|letter|writing))\b)|^to\s+do\s+so,?\s+(?:please\s+)?(?:write|send|contact|lodge|submit)\b/i;
/** A later letter about the review itself: it was asked for, or decided. */
const REVIEWED = /\b(?:received|considered|completed|concluded|finished|following|further\s+to|regarding|about|thank\s+you\s+for|outcome\s+of|result\s+of)\b(?!.*\bif\b)[^.]{0,30}\b(?:appeal|reconsideration|reassessment|request\s+(?:for\s+(?:an?\s+)?review|(?:that\s+we|(?:for\s+)?(?:us\s+)?to)\s+(?:review|reconsider|reassess))|review\s+of\s+(?:our|the|this|your)\s+(?:claim\s+)?decision)\b|\b(?:reviewed|reconsidered|reassessed)\s+(?:our|the|this)\s+(?:\w+\s+){0,2}decision\b|\breconsidered\s+your\s+claim\b|\b(?:you\s+)?asked\s+(?:us\s+)?(?:for|to)\s+(?:an?\s+)?(?:review|reconsider)\b|\b(?:your|the)\s+appeal\s+(?:has\s+(?:now\s+)?been|was|is)\s+(?:\w+\s+)?(?:received|successful|unsuccessful|accepted|allowed|upheld|dismissed|declined|rejected|closed|withdrawn)\b/i;

/** "Please tell us which bank account to use by 15 January 2027." (TE2 round 199 #2): a payout waits for it. A closed shape, so
 * an account to take a premium from is not this. */
const WHICH_ACCOUNT = new RegExp(String.raw`^(?:please|kindly)\s+(?:tell\s+us|let\s+us\s+know|confirm)\s+(?:which|what|the|your)\s+bank\s+account(?:\s+(?:to\s+(?:use|pay(?:\s+(?:it\s+|this\s+)?in(?:to)?)?)|we\s+should\s+(?:use|pay(?:\s+(?:it\s+|this\s+)?in(?:to)?)?)|you\s+(?:want|would\s+like)(?:\s+us)?\s+to\s+use|details|for\s+(?:this|the|your)\s+(?:payout|money)))*\s+(?:by|before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}[.!]?$`, "i");
/** The insurer cannot reach the household: "Please tell us your new address by 15 January 2027." (TE2 round 206 #2: a returned
 * letter is how a policy lapses unnoticed). Closed shapes that end with the day, so an offer, a survey or a condition is none. */
const BY_DAY = String.raw`(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}`;
const REACH_AT = String.raw`(?:(?:postal|mailing|home|residential|correspondence|e-?mail|contact)\s+)?(?:address|details|(?:(?:tele)?phone|mobile|contact)\s+numbers?)`;
const MY_ADDRESS = String.raw`(?:your|the)\s+(?:(?:new|current|correct|latest|up-to-date|updated)\s+){0,2}${REACH_AT}(?:\s+(?:and|or)\s+(?:your\s+)?${REACH_AT})?`;
const ASKING = String.raw`(?:(?:please|kindly)|you\s+(?:must|need\s+to|should))`;
const NEW_ADDRESS = new RegExp(String.raw`^${ASKING}\s+(?:(?:tell|give|send)\s+us|let\s+us\s+(?:know|have)|confirm|update|check|provide)\s+${MY_ADDRESS}(?:\s+(?:with|to)\s+us)?\s+${BY_DAY}[.!]?$`, "i");
const CALL_US = new RegExp(String.raw`^${ASKING}\s+(?:call|contact|phone|ring|write\s+to|get\s+in\s+touch\s+with)\s+us(?:\s+(?:on|at)\s+[\d\s+()-]{6,20})?\s+${BY_DAY}[.!]?$`, "i");
/** A bare "call us" is worth a day only where the letter says the insurer could not reach them. */
const NOT_REACHED = /^(?!.*\b(?:if|when|unless|offer|new\s+(?:plan|product|savings))\b).*\b(?:(?:could\s+not|cannot|can['\u2019]?t|were\s+(?:not\s+able|unable)\s+to|are\s+(?:not\s+able|unable)\s+to|have\s+(?:not\s+been\s+able|been\s+unable)\s+to|unable\s+to)\s+(?:deliver|reach|contact|get\s+in\s+touch\s+with)|(?:letters?|mail|post)\b[^.]{0,40}\b(?:was|were|has\s+been|have\s+been|came)\s+(?:returned|sent\s+back|back|undelivered))\b/i;
/** What happens otherwise: "..., or your payments will stop." (TE2 round 184 #1: missing that day stops the household's income,
 * and the word "payments" silenced the request). Only a whole consequence at the end of the sentence, never a day in it. */
const THEIR_MONEY = String.raw`(?:your|the|these|this)\s+(?:(?:monthly|weekly|regular|income|benefit|claim|disability|cover)\s+){0,2}(?:payments?|payouts?|benefits?|claims?)`;
/** "..., or payments will stop.": the same with no "your" (TE2 round 206 #1). */
const BARE_MONEY = String.raw`(?:(?:all|any|further|future|the)\s+){0,2}(?:(?:monthly|weekly|regular|income|benefit|claim|disability|cover)\s+){0,2}(?:payments?|payouts?|benefits)`;
const THEIR_POLICY = String.raw`(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)`;
const MAY = String.raw`(?:will|may|could|might)\s+(?:then\s+|also\s+)?(?:(?:have|need)\s+to\s+)?`;
const LOSS = String.raw`(?:(?:${THEIR_MONEY}|${BARE_MONEY}|${THEIR_POLICY})\s+${MAY}(?:stop|end|cease|lapse|be\s+(?:stopped|ended|suspended|paused|delayed|reduced|withheld|closed|declined|rejected|refused|cancell?ed|terminated))|we\s+${MAY}(?:(?:stop|suspend|pause|delay|reduce|withhold|close|decline|reject|refuse)\s+${THEIR_MONEY}|stop\s+paying(?:\s+(?:you|${THEIR_MONEY}))?|stop\s+${BARE_MONEY}|(?:cancel|end)\s+${THEIR_POLICY})|we\s+(?:cannot|can['\u2019]t|(?:will|may)\s+not\s+be\s+able\s+to|(?:will|may)\s+be\s+unable\s+to)\s+(?:pay|continue|process|assess|consider)\s+(?:you|${THEIR_MONEY}))`;
const OR_LOSE = new RegExp(String.raw`,?\s+(?:or(?:\s+else)?|otherwise),?\s+${LOSS}[.!]?$`, "i");
/** "If we do not receive your medical report by 15/01/2027, your payments will stop." and "Your payments will stop unless you
 * send us ... by 15/01/2027.": the same request, turned round. `ask` is what must come, with its day. */
const NOT_SENT = String.raw`(?:if\s+(?:we\s+(?:do\s+not|don['\u2019]t|have\s+not)\s+receive[d]?|you\s+(?:do\s+not|don['\u2019]t|have\s+not)\s+(?:send|submit|provide|return|sent|submitted|provided|returned))|unless\s+(?:we\s+(?:have\s+)?receive[d]?|you\s+(?:have\s+)?(?:send|submit|provide|return|sent|submitted|provided|returned)))`;
const LOST_IF = [new RegExp(String.raw`^${NOT_SENT}\s+(?<ask>[^,;:]{3,140}),\s+(?:then\s+)?${LOSS}[.!]?$`, "i"), new RegExp(String.raw`^${LOSS}\s+${NOT_SENT}\s+(?<ask>[^,;:]{3,140}?)[.!]?$`, "i")];
/** Something to do by a day or the cover is lost: "You need to take Biscuit for a yearly check by 28 February 2027 to keep the
 * cover." (TE2 round 210 #2). The sentence itself says the cover hangs on it. A premium to pay is Home's payment line. */
const THE_COVER = String.raw`(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,2}?(?:policy|plan|cover(?:age)?|insurance)`;
const TO_KEEP_COVER = String.raw`(?:to|so\s+that\s+you|if\s+you\s+want\s+to)\s+(?:keep|continue)\s+${THE_COVER}(?:\s+(?:going|in\s+force|valid|active|running|in\s+place))?`;
/** "Your car must be inspected by ..." too. */
const THE_THING = String.raw`(?:your|the)\s+(?:[\p{L}-]+\s+){0,2}[\p{L}-]+`;
const MUST_DO = String.raw`(?:(?:please|you\s+(?:must|need\s+to|should|(?:will\s+)?have\s+to))\s+(?!not\b)[^.;:]{3,140}?|${THE_THING}\s+(?:must|needs?\s+to|should|has\s+to|have\s+to)\s+(?!not\b)be\s+[^.;:]{3,120}?)`;
const KEEP_COVER = [String.raw`${MUST_DO}\s+${BY_DAY},?\s+${TO_KEEP_COVER}`, String.raw`${TO_KEEP_COVER},?\s+${MUST_DO}\s+${BY_DAY}`, String.raw`${MUST_DO}\s+${BY_DAY},?\s+(?:or(?:\s+else)?|otherwise),?\s+${THE_COVER}\s+(?:will|may|could)\s+(?:stop|end|cease|lapse|be\s+(?:stopped|ended|suspended|cancell?ed|terminated))`].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
const NOT_A_DUTY = /\b(?:pay\w*|premiums?|renew\w*|giro|amount|balance|arrears|top(?:ping)?[\s-]+up|settle|transfer|owe\w*|outstanding|overdue|buy|upgrade|switch|move\s+to|take\s+(?:out|up)|sign\s+up|join|choose|offer|voucher|example|sample|specimen|riders?|survey)\b|\b(?:please|to)\s+(?:do\s+not|don['\u2019]t|add)\b/iu;
/** The letter takes itself back: nothing in it is asked. "Please ignore this letter if you have sent it" still asks. */
const LETTER_TAKEN_BACK = /\bthis\s+letter\s+(?:was|has\s+been)\s+sent\s+(?:to\s+you\s+)?(?:in\s+error|by\s+mistake)\b|^(?!.*\bif\b).*\b(?:disregard|ignore)\s+this\s+letter\b/iu;
/** The same said in the sentence after: "If we do not receive it, Poppy Hale's cover will end on 28 February 2027." (TE2 round 209
 * #2). Quoted with the request, whole or not at all, and never a request of its own. */
const SOMEONES = String.raw`(?:your|the|this|his|her|their|(?:[\p{L}'\u2019-]+\s+){0,3}[\p{L}-]+['\u2019]s?)`;
const OR_THIS = new RegExp(String.raw`^(?:if\s+(?:we\s+(?:do\s+not|don['\u2019]t|have\s+not)\s+(?:receive[d]?|get|got|have)|you\s+(?:do\s+not|don['\u2019]t)\s+(?:send|submit|provide|return))(?:\s+(?:it|them|this|these|that|the\s+(?:documents?|papers?|forms?|letter)))?(?:\s+(?:to\s+us|by\s+then|by\s+that\s+(?:day|date)|in\s+time))*,|otherwise,?)\s+(?:then\s+)?(?:${LOSS}|(?:the\s+)?${SOMEONES}\s+(?:[\p{L}-]+\s+){0,2}?(?:cover(?:age)?|policy|plan|payments?|payouts?|benefits?|claim)\s+${MAY}(?:stop|end|cease|lapse|be\s+(?:stopped|ended|suspended|paused|delayed|reduced|closed|declined|cancell?ed|terminated)|not\s+(?:be\s+able\s+to\s+)?(?:start|begin|go\s+ahead)))(?:\s+(?:on|from|after)\s+(?:the\s+)?${PRINTED_DATE})?[.!]?$`, "iu");
const lostIf = (s: string): string | null => LOST_IF.map((re) => re.exec(s)?.groups?.ask).find((x) => x != null) ?? null;
/** A tax paper asked for to work out an income benefit. "Submit your tax return by ..." is to the tax office, not this. */
const TAX_PAPER = /\b(?:tax\s+(?:statements?|assessments?|records?|documents?|certificates?)|notices?\s+of\s+(?:tax\s+)?assessment|cop(?:y|ies)\s+of\s+your\s+(?:(?:latest|last|most\s+recent|income|signed)\s+)*tax\s+returns?)\b(?!\s+(?:to|with|for)\s+(?!us\b))/gi;
/** Asked for by the insurer: sent to "us", needed by "we", or simply sent. "Please submit your tax documents by ..." and "submit
 * this tax certificate by ..." (the insurer's own paper) are to the tax office (Critic). */
const TAX_TO_US = /\bus\b|\bwe\s+(?:(?:will|still|also)\s+)*(?:need|require)\b|^(?:please|kindly)\s+(?:also\s+)?(?:send|provide|upload|forward)\b/i;
const NOT_THEIR_OWN = /\b(?:this|these|enclosed|attached)\s+(?:\w+\s+){0,2}(?:tax\b|notices?\s+of\b)/i;
const taxPaperAsPaper = (s: string, toUs = TAX_TO_US.test(s)) => toUs && !NOT_THEIR_OWN.test(s) ? s.replace(TAX_PAPER, " statement ") : s;

/** "We need the final hospital bill before we can assess it. Please send it by 10/01/2027.": the paper is in one sentence and
 * the day in the next (TE2 round 174 #1). The first says it is needed and gives no day; the second only sends "it". */
const NEEDED = /^we\s+(?:(?:will|still|also)\s+)*(?:need|require|are\s+(?:still\s+)?waiting\s+for|have\s+not\s+(?:yet\s+)?received)\s+(?:(?:to\s+(?:see|have|receive)|sight\s+of)\s+)?(?:your|the|an?|these|this|copies|two|three|four|\d|some|more|further|additional|proof|certified|original|completed|signed)\b/i;
const SEND_IT = new RegExp(String.raw`^(?:(?:please|kindly)\s+(?:also\s+)?(?:send|submit|provide|return|upload|mail|e-?mail|forward|let\s+us\s+have)\s+(?:it|them|this|these|those)|you\s+(?:must|need\s+to|should)\s+(?:send|submit|provide|return|upload)\s+(?:it|them|this|these|those)|we\s+(?:need|must\s+(?:have|receive))\s+(?:it|them|this|these|those)|(?:it|they|this|these)\s+(?:must|should)\s+reach)(?:\s+(?:to\s+)?us)?\s+(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}\.?$`, "i");
/** What is asked for is a paper or details, not a payment. */
const PAPER = /\b(?:certificates?|documents?|papers|forms?|reports?|receipts?|bills|(?:hospital|medical|clinic|dental|itemi[sz]ed|doctor['\u2019]?s?)\s+bill|bill\s+from\s+(?:the|your)\s+(?:hospital|clinic|doctor|dentist|surgeon)|invoices?|bank\s+(?:account\s+)?details|cop(?:y|ies)|proof|evidence|statements?|questionnaires?|(?:doctor['\u2019]?s?['\u2019]?|medical|functional|disability|new|updated|latest)\s+(?:assessments?|letters?|notes?)|(?:(?:\w+['\u2019]s?|the|a)\s+)?(?:school|college|university|student|employer['\u2019]?s?|guardianship|bank)\s+letters?|letters?\s+from\s+(?:the|your|his|her|their|a)\s+(?:school|college|university|employer|doctor|hospital|clinic|bank)|court\s+orders?|(?:loan|mortgage|tenancy|rental|lease|sales?|purchase|sale\s+and\s+purchase|employment|guardianship|adoption|separation)\s+(?:agreements?|contracts?|deeds?)|summar(?:y|ies)|vouchers?|information|records|passport)\b/i;
/** An offer, a rule or a payment, not something this household was asked to send. */
const NOT_THIS = /\b(?:if|unless|in\s+case|should\s+you|whether|wish|would\s+like|want\s+to|prefer|optional|survey|feedback|premiums?|pay(?:ment)?s?|outstanding\s+(?:amount|balance|sum)|giro|example|e\.g\.|sample|specimen|illustrat\w*|discounts?|promotion\w*|prize|win|enjoy|switch|upgrade|renewal|opt[\s-]?(?:out|in)|for\s+an?\s+(?:full\s+)?refund|free[\s-]look|cooling[\s-]off|nominat\w*|cancel\w*|accountant|tax|any\s+claims?|claims\s+(?:for|arising|made)|all\s+claims?|do\s+not|no\s+longer|not\s+need)\b|\bto\s+(?:your|the|a)\s+(?:doctor|clinic|employer|agent|bank)\b/i;
/** Why it is asked for: "to keep the payments going" is the benefit's, never a payment the household owes (TE2 round 165 #6). */
const TO_KEEP_PAYING = /\b(?:to\s+(?:keep|continue)\s+(?:receiving\s+)?(?:the|your)|so\s+(?:that\s+)?(?:we\s+can\s+(?:continue|keep)\s+)?(?:the|your))\s+(?:(?:monthly|benefit|income|claim)\s+){0,2}(?:payments?|payouts?|benefits?)\b(?!\s+up\s+to\s+date)(?:\s+(?:going|coming|can\s+(?:go\s+on|continue)|continues?|go\s+on|do\s+not\s+stop))?/i;
/** What the insurer does with it, not a payment the household owes: "before we can pay your claim". A day right after it is the
 * insurer's to pay by, not the household's to send by (Critic). */
const TO_PAY_CLAIM = new RegExp(String.raw`\b(?:before|so(?:\s+that)?)\s+we\s+(?:can|are\s+able\s+to)\s+pay\s+(?:you|(?:your|the|this)\s+(?:\w+\s+)?claim)\b(?:\s+of\s+(?:[A-Z]{0,3}\$|[A-Z]{2,3}\s?)?\d[\d,.]*\d)?(?:\s+(?:by|before|on)\s+(?:the\s+)?${PRINTED_DATE})?`, "i");
const requestOf = (s: string, toUs?: boolean) => taxPaperAsPaper(s.replace(OR_LOSE, " ").replace(TO_KEEP_PAYING, " ").replace(TO_PAY_CLAIM, " "), toUs);
/** "Receipts for treatment before 31/01/2027": that day is the treatment's, not the day to send them by. */
const DAY_OF_CARE = /\b(?:treatments?|stay|admission|visits?|incurred|dated|issued|made|received|arising|expenses?|services?|care)\s+(?:on\s+or\s+)?before\b/i;
const BY = new RegExp(String.raw`\b(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}`, "gi");
/** A later letter about the same policy shows the papers came or the claim was decided. */
const ANSWERED = /\bwe\s+(?:have\s+)?(?:now\s+)?received\s+(?:all\s+)?(?:your|the)\s+(?:claim\s+)?(?:documents|papers|death\s+certificate|(?:claim\s+)?forms?)\b|\bno\s+further\s+(?:documents|papers|information)\b|\bclaim\s+(?:has\s+(?:now\s+)?been|is|was)\s+(?:now\s+)?(?:approved|accepted|settled|paid|declined|rejected|closed)\b|\bwe\s+(?:have\s+)?(?:now\s+)?(?:approved|accepted|settled|paid|declined|rejected)\s+(?:your|the|this)\s+(?:\w+\s+){0,2}claim\b|\bwe\s+(?:have\s+)?paid\s+(?:you\s+)?(?:[A-Z]{0,3}\$|[A-Z]{3}\s?)\d(?!.*\b(?:bonus|dividend|refund|interest|premium|coupon)\b)/i;
/** "We have received your hospital bill.": one paper. It answers only a request for that paper, never one for another ("medical
 * report"), nor the rest of a list, whose day still stands (Critic). Thanks for a query, a claim or patience about a bill is no word that
 * the bill came, and an interim bill is not the final one. */
const ONE_RECEIVED = /\b(?:we\s+(?:have\s+)?(?:now\s+)?received|thank\s+you\s+for(?:\s+sending(?:\s+us)?)?)\s+(?:your|the)\s+((?:(?!(?:for|about|regarding|concerning|on|over|with|interim|provisional|estimated|draft|partial)\b)[\w-]+\s+){0,3}(?:bills?|invoices?|summary|reports?)\b(?!\s+(?:claim|quer(?:y|ies)|enquir(?:y|ies)|request|question)s?\b)[^.;]*)/i;
const PAPER_NAMED = /(?:\b([\w-]+)\s+)?\b(certificate|document|paper|form|report|receipt|bill|invoice|detail|proof|evidence|statement|questionnaire|assessment|letter|note|summar(?=y|ies)|voucher|information|record|passport)(?:s|y|ies)?\b/gi;
const KIND_OF_PAPER = /^(?:medical|police|hospital|clinic|dental|discharge|doctor|accident|laboratory|lab|death|claim|specialist|repair|repairer|surveyor|x-ray|autopsy|toxicology)$/i;
const papersNamed = (t: string) => [...t.matchAll(PAPER_NAMED)].map((m) => ({ kind: KIND_OF_PAPER.test(m[1] ?? "") ? m[1].toLowerCase() : null, noun: m[2].toLowerCase() }));
function receivedAll(received: string, ask: string): boolean {
  const came = papersNamed(received), asked = papersNamed(ask);
  return asked.length > 0 && asked.every((a) => came.some((c) => c.noun === a.noun && (!a.kind || !c.kind || a.kind === c.kind)));
}
/** "We have updated your address." */
const ADDRESS_CHANGED = /\bwe\s+(?:have\s+)?(?:now\s+)?(?:updated|changed|received|recorded)\s+your\s+(?:new\s+)?(?:(?!e-?mail)\w+\s+)?(?:address|(?:contact|(?:tele)?phone|mobile)\s+(?:details|numbers?))\b|\byour\s+(?:new\s+)?(?:(?!e-?mail)\w+\s+)?(?:address|contact\s+details)\s+(?:has|have)\s+(?:now\s+)?been\s+(?:updated|changed|recorded)\b/i;
/** The same later letter says something is still to come. */
const STILL_NEEDED = /\b(?:still|also)\s+(?:need|require|waiting|awaiting|outstanding|missing|to\s+receive)\b|\b(?:remains?|are|is)\s+(?:still\s+)?outstanding\b|\bhave\s+not\s+(?:yet\s+)?received\b/i;

/** A choice the household loses once the day passes: "You can move to a plan with a lower premium if you write to us by 20 January
 * 2027." (TE2 round 201 #2). To another plan, or a lower premium or cover, by telling the insurer; never a sale of more. */
const MOVE_BY = new RegExp(String.raw`^you\s+(?:can|may)\s+(?:move|change|switch|transfer|downgrade)\s+(?:your\s+(?:plan|policy|cover)\s+)?to\s+(?:an?|another|any|the)\s+[^.;:\d]{3,90}?,?\s+(?:if\s+you\s+(?:write\s+to|tell|contact|call|let)\s+us(?:\s+know)?|by\s+(?:writing\s+to|telling|contacting|calling)\s+us)\s+(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}\.?$`, "i");
const NOT_A_MOVE = /\b(?:example|sample|specimen|riders?|higher|upgrade|add|offer|promotion\w*|voucher|gift|unless|except|cannot|not\s+(?:be\s+)?(?:able|allowed))\b/i;

/** A plan of one's own with no health questions, and the last day to ask for it: "You can buy your own plan without health questions
 * if you apply by 28 February 2027." (TE2 round 207 #4). Where the letter ends "your cover", its end already says the day. */
const NO_HEALTH = String.raw`(?:without|with\s+no)\s+(?:any\s+|new\s+|further\s+|answering\s+(?:any\s+)?)?(?:health|medical)\s+(?:questions?|checks?|check-?ups?|examinations?|exams?|tests?|underwriting)`;
const OWN_PLAN_BY = new RegExp(String.raw`^you\s+(?:can|may)\s+(?:buy|get|take\s+(?:up|out)|take|apply\s+for|(?:move|change|switch|convert)\s+(?:(?:your|the|this)\s+(?:[\p{L}-]+\s+){1,3})?(?:in)?to)\s+(?:your\s+own|an?\s+(?:new\s+)?(?:personal|individual)|a\s+new)\s+(?:[\p{L}-]+\s+){0,3}?(?:plan|policy|cover(?:age)?)(?:\s+of\s+your\s+own)?,?\s+(?:${NO_HEALTH},?\s+(?:if\s+you\s+apply\s+)?(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}|(?:if\s+you\s+apply\s+)?(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE},?\s+${NO_HEALTH})\.?$`, "iu");
/** Why a letter would say so: someone died or left, or a cover ends or runs only until a day. An advertisement says none of it. */
const COVER_CHANGED = /\b(?:died|passed\s+away|death|divorced?|resign\w*|retire[ds]?|retirement)\b|\b(?:left|leaving)\s+(?:your|the)\s+(?:job|company|employer)\b|\blast\s+day\s+(?:of|at)\s+(?:work|employment|service|cover)\b|\b(?:covered|insured)\b[^.]*\buntil\b|\bno\s+longer\s+(?:be\s+)?(?:covered|insured|eligible)\b|\b(?:cover(?:age)?|insurance|policy|plan|scheme)\b[^.]{0,60}\b(?:ends?|ended|ending|stops?|stopped|ceases?|ceased|terminated|cancell?ed|not\s+be\s+renewed)\b/iu;
const MY_COVER_ENDS = /\byour\s+(?:[\p{L}-]+\s+){0,3}?cover(?:age)?\b[^.]{0,80}\b(?:ends?|ended|stops?|stopped|ceases?|ceased|terminated|cancell?ed)\b|\byou\s+(?:are|were|will)\s+(?:no\s+longer|not)\s+(?:be\s+)?(?:covered|insured)\b/iu;

/** A plan that renews unless the household says no by a day: "It will renew by itself unless you tell us by 10 January 2027." (TE2
 * round 208 #2). The last day to stop it was on no page. */
const TELL = String.raw`(?:tell|inform|notify|contact|write\s+to|call|let)\s+us(?:\s+know)?(?:\s+(?:otherwise|not\s+to(?:\s+renew(?:\s+it)?)?|that\s+you\s+(?:do\s+not|don['\u2019]t)\s+(?:want|wish)(?:\s+(?:it|to\s+renew(?:\s+it)?))?|(?:if|that)\s+you\s+(?:want|wish)\s+to\s+(?:cancel|stop)(?:\s+it)?))?`;
const TOLD_BY = String.raw`(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}`;
const RENEWS_ITSELF = [String.raw`(?:it|(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,3}?(?:policy|plan|cover(?:age)?|insurance))\s+(?:will\s+(?:(?:automatically\s+)?(?:renew|be\s+renewed)|continue)|(?:automatically\s+)?renews|is\s+renewed)(?:\s+(?:by\s+itself|automatically|on\s+its\s+own|for\s+(?:another|one\s+more)\s+year))*(?:\s+on\s+(?:\d{1,2}\s+\p{L}{3,9}\s+\d{4}|\d{1,2}/\d{1,2}/\d{4}))?,?\s+unless\s+you\s+(?:${TELL}|(?:cancel|stop)(?:\s+(?:it|(?:the|your|this)\s+(?:policy|plan|cover(?:age)?|renewal)))?)\s+${TOLD_BY}`,
  String.raw`if\s+you\s+(?:do\s+not|don['\u2019]t)\s+(?:want|wish)\s+(?:to\s+renew(?:\s+(?:it|(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,3}?(?:policy|plan|cover(?:age)?|insurance)))?|(?:it|(?:your|the|this)\s+(?:policy|plan))\s+to\s+renew),?\s+(?:please\s+|you\s+(?:must|need\s+to|should)\s+)?(?:tell|inform|notify|contact|write\s+to|call|let)\s+us(?:\s+know)?\s+${TOLD_BY}`].map((s) => new RegExp(`^${s}\\.?$`, "iu"));
/** The letter says the plan is over, or that the household has already said no: there is nothing left to stop. */
const NOTHING_TO_STOP = /\byou\s+(?:have\s+)?(?:told|asked|informed|notified)\s+us\b[^.]*\b(?:cancel\w*|stop|end|not\s+(?:want\s+)?(?:to\s+)?(?:renew|continue))\b|\b(?:policy|plan|cover(?:age)?|insurance)\s+(?:(?:has|was)\s+(?:now\s+|already\s+)?(?:been\s+)?(?:cancell?ed|ended|lapsed|terminated)|(?:ended|lapsed)\b)|\bwe\s+(?:will\s+not|cannot|can['\u2019]t|are\s+(?:not\s+able|unable)\s+to)\s+(?:renew|offer)\b/iu;
/** "It" is the plan only where a line just above speaks of one: a magazine or a trial renews by itself too. */
const itIsThePlan = (said: string, above: string[]) => !/^it\b/i.test(said) || above.some((s) => /\b(?:policy|plan|cover(?:age)?|insurance|premiums?)\b/i.test(s));

/** What the insurer must be told by a day, when it is so: "Please tell us by 5 January 2027 if you have had an accident since 15
 * January 2026.", "Please let us know if anyone else drives the car by ..." (TE2 round 202 #2). Never a survey or an offer. */
const TELL_US = [new RegExp(String.raw`^(?:please|you\s+(?:must|need\s+to|should))\s+(?:tell|inform|notify|let)\s+us(?:\s+know)?\s+(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE},?\s+if\s+(?:you|your|any|anyone|there|the)\b[^.;?]{5,140}\.?$`, "i"),
  new RegExp(String.raw`^(?:please|you\s+(?:must|need\s+to|should))\s+(?:tell|inform|notify|let)\s+us(?:\s+know)?\s+if\s+(?:you|your|any|anyone|there|the)\b[^.;?\d]{5,140}\s(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}\.?$`, "i")];
TELL_US.push(new RegExp(String.raw`^if\s+(?:you|your|any|anyone|there|the)\b[^.;?]{5,140},\s*(?:please|you\s+(?:must|need\s+to|should))\s+(?:tell|inform|notify|let)\s+us(?:\s+know)?\s+(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}\.?$`, "i"));
const NOT_TOLD = /\b(?:interested|like\s+(?:to|a|us)|survey|feedback|appointment|newsletter|brochure|offers?|voucher|gift|quot\w*|questions?|help|example|sample|specimen|premiums?\s+(?:is|was|has)|paid|already)\b/i;

export type LetterAsk = { /** As printed. */ byText: string; sentence: string; /** The right to have a decision reviewed, not papers to send. */ review?: true;
  /** To be said whatever kind of notice prints it: a choice or a fact with its last day (MOVE_BY, TELL_US). */ notice?: true;
  /** It says "if you disagree" without saying with what: the letter turned a claim down. */ declined?: true };

/** "If you disagree, please write to us by 31/01/2027." in a letter that turns a claim down: the same right in other words
 * (TE2 round 170 #1). Only the household's own writing to the insurer, by the one day the sentence ends its request with. */
const DISAGREE = new RegExp(String.raw`^(?:if|should)\s+you\s+(?:disagree|do\s+not\s+agree|don['\u2019]t\s+agree|are\s+(?:not\s+(?:happy|satisfied)|unhappy|dissatisfied))(?:\s+with\s+(?:this|our|the)\s+(?:claim\s+)?(?:decision|outcome|result|assessment))?,?\s+(?:please\s+|kindly\s+|you\s+(?:may|can|must|should|need\s+to)\s+)(?:write|reply|appeal|tell|contact|let|e-?mail)\b[^.;?]*\b(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}\.?$`, "i");
const TURNED_DOWN = /\b(?:unable\s+to\s+(?:pay|accept|approve)|(?:cannot|can\s?not|will\s+not|won['\u2019]t)\s+(?:pay|accept|approve)|(?:declined?|rejected|turned\s+down|not\s+(?:payable|approved|accepted|successful)))\b/i;

/** One claim of the household's, not claims in general ("Claims hotline", "Claims for ... are not payable"). */
const THIS_CLAIM = /\b(?:your|this|the|[a-z]+['\u2019]s)\s+(?:\w+\s+)?claim\b|^(?:re\s*:?\s*)?(?:(?:hospital|medical|dental|travel|accident|outpatient|inpatient)\s+)?claim\b|\bclaim\s+(?:no|number|ref|reference|id)\b/i;
/** Something else an insurer turns down: an application, a request to change the policy, a reinstatement. */
const OTHER_REFUSAL = /\b(?:applications?|proposals?|requests?|reinstat\w*|riders?|increase|upgrade|renewals?)\b/i;
/** The letter is about a claim, and what it turns down is that claim. */
const claimTurnedDown = (all: readonly string[]) => all.some((s) => THIS_CLAIM.test(s)) && all.some((s) => TURNED_DOWN.test(s) && !/\b(?:if|premiums?|giro|card)\b|\bnot\s+(?:been\s+)?(?:declined|rejected|turned\s+down)\b/i.test(s) && (THIS_CLAIM.test(s) || (!OTHER_REFUSAL.test(s) && !/\bclaims\b/i.test(s))));

/** The last day of an insurer's approval of a treatment: "This approval covers up to S$18,000.00 and is valid until
 * 31/01/2027." (TE2 round 168 #3: said nowhere, and a stay after that day needs a new one). Only the day is said, never the
 * letter's amount. */
const APPROVAL = String.raw`(?:(?:pre-?\s?)?(?:approval|authori[sz]ation|certification)|letters?\s+of\s+guarantee|guarantee\s+letters?|LOG)`;
const VALID_UNTIL = String.raw`(?:valid(?:ity)?(?:\s+(?:period|from\s+(?:the\s+)?${PRINTED_DATE}))?\s*:?\s*(?:until|till|up\s+to|through|to)|(?:will\s+)?expir(?:es?|y)(?:\s+date)?\s*(?:on|:|is)?|ends\s+on|valid\s+for\s+\d+\s+days,?\s+(?:until|to)|valid\s+for\s+(?:admissions?|treatments?|use)\s+(?:until|till|up\s+to|on\s+or\s+before|before))\s*:?\s*(?:and\s+including\s+)?(?:the\s+)?${PRINTED_DATE}`;
const APPROVAL_UNTIL = new RegExp(String.raw`^(?:please\s+note\s+(?:that\s+)?)?(?:this|the|our|your)?\s*(?:\w+\s+)?${APPROVAL}\b(?:[^.;?]|\.\d){0,120}?\b${VALID_UNTIL}`, "i");
/** What else is approved or guaranteed by a day, or an approval that does not stand. */
const NOT_THIS_APPROVAL = /\b(?:no\s+longer|not|never|was|were|cannot|if|unless|once|example|e\.g\.|sample|specimen|quot\w*|offers?|applications?|proposal|underwriting|loans?|credit|rates?|premiums?|renewal|nominat\w*|giro|payment|withdrawn|cancelled|revoked|declined|rejected|previous|earlier|extended\s+from)\b/i;
const OF_TREATMENT = /\b(?:surger(?:y|ies)|surgical|operations?|procedures?|treatments?|admission|admitted|hospitali[sz]\w*|hospital|scans?|therapy|chemotherapy|day\s+surgery)\b/i;
const HAS_APPROVED = /\b(?:we\s+(?:have\s+|are\s+pleased\s+to\s+)?(?:pre-?\s?)?(?:approved?|authori[sz]ed?)|(?:has|have)\s+been\s+(?:pre-?\s?)?(?:approved|authori[sz]ed)|(?:is|are)\s+(?:pre-?\s?)?(?:approved|authori[sz]ed)|we\s+confirm\s+(?:our\s+|the\s+)?(?:pre-?\s?)?(?:approval|authori[sz]ation)|letters?\s+of\s+guarantee|guarantee\s+letter)\b/i;
/** Approved, but no treatment: an application, a plan change, a GIRO, a doctor, a claim (Critic). */
const APPROVED_ELSE = /\b(?:applications?|giro|debit|reinstat\w*|change|upgrade|polic(?:y|ies)|plan|waiver|exclusions?|panel|claims?|nominat\w*|loans?|(?:doctor|surgeon|clinic)\s+(?:has|have)\s+been|(?:has|have)\s+been\s+\w+\s+(?:as|for)\s+(?:an?\s+)?(?:panel|doctor))\b/i;
/** "Approved under your policy" says which policy pays, not what is approved. */
const underPolicy = (s: string) => s.replace(/\bunder\s+(?:(?:the|your|this)\s+)?(?:[\p{L}\d&'’-]+\s+){0,5}(?:policy|plan)\b(?:\s+(?:no\.?|number)\s*:?\s*[\w-]+)?/giu, " ");
/** "Procedure: Cataract surgery": what the letter is about, on its own line. */
const TREATMENT_LINE = /^(?:(?:proposed|planned|approved|type\s+of|name\s+of)\s+)?(?:procedure|treatment|surgery|operation|admission)\b[^:]{0,20}:\s*\S/i;
/** The day is another thing's in the same sentence: the policy's end, a card's, a request's. */
const DAY_OF_ANOTHER = /\b(?:polic(?:y|ies)|plan|your\s+cover(?:age)?|membership|card|requests?|doctor|lapsed?|suspended|subject\s+to)\b/i;
/** A later letter that changes or ends the approval. */
const APPROVAL_CHANGED = new RegExp(String.raw`\b${APPROVAL}\b[^.]{0,80}\b(?:withdrawn|cancel\w*|revoked?|replace[sd]?|extended|no\s+longer|ended|expired|used)\b|\b(?:withdraw\w*|cancel\w*|revoked?|replaces?|extend\w*)\b[^.]{0,60}\b${APPROVAL}\b`, "i");
/** Or says the approval is other than it was, the treatment is refused, or the policy has ended (Critic): then the earlier letter's
 * day no longer stands for sure. A second approval, for another treatment, leaves the first. */
const NO_LONGER_STANDS = new RegExp(String.raw`\b${APPROVAL}\b[^.]{0,80}\b(?:void|revised|amended|reduced|suspended|superseded|now)\b|\b(?:supersed\w*|revis\w*|amend\w*|reduc\w*|suspend\w*|new|updated)\b[^.]{0,40}\b${APPROVAL}\b|\b${APPROVAL}\b[^.]{0,20}\bsupersedes\b|\b(?:declined?|rejected|refused?|(?:can\s?not|unable\s+to|no\s+longer|not)\s+(?:be\s+)?(?:approved?|cover(?:ed)?|pay|payable))\b|\bpolicy\b[^.]{0,30}\b(?:lapsed|terminated|cancelled|ended)\b`, "i");

/** The one day, still ahead, until which a letter's approval of a treatment is valid, as printed; null when the letter
 * approves no treatment, or prints two different days (which one holds is not known). Pure. */
export function approvalUntil(pages: { page: number; text: string }[], today: number): string | null {
  const said = sentencesOf(pages).map((s) => s.replace(LISTED, ""));
  // The approving sentence names the treatment itself, or the letter prints it on its own line ("Procedure: ..."), or it is a
  // letter of guarantee, which is only ever for one.
  const forTreatment = (s: string) => OF_TREATMENT.test(s) || said.some((l) => TREATMENT_LINE.test(l)) || (/\bguarantee\b/i.test(s) && said.some((l) => OF_TREATMENT.test(l)));
  if (!said.map(underPolicy).some((s) => HAS_APPROVED.test(s) && !/\b(?:not|unable|cannot|if|once|when|until|unless)\b/i.test(s) && !APPROVED_ELSE.test(s) && forTreatment(s))) return null;
  const days = said.flatMap((s) => {
    const m = APPROVAL_UNTIL.exec(s);
    if (m && DAY_OF_ANOTHER.test(underPolicy(s))) return [];
    // "This approval is not a guarantee of payment and is valid until ..." still gives the day.
    if (!m || NOT_THIS_APPROVAL.test(s.replace(/\bnot\s+an?\s+(?:guarantee|confirmation|admission|promise)\s+(?:of|that)\s+(?:(?:final|full|the|your|claim)\s+)*\w+/gi, " "))) return [];
    const byText = m[m.length - 1], day = dayOf(byText);
    return [{ day, byText }];
  });
  if (!days.length || new Set(days.map((d) => d.day)).size !== 1 || days[0].day == null || days[0].day < today) return null;
  return days[0].byText;
}

/** Whether a later letter changes or ends an approval. Pure. */
export function letterChangesApproval(pages: { text: string }[]): boolean {
  return sentencesOf(pages).some((s) => APPROVAL_CHANGED.test(s) || NO_LONGER_STANDS.test(s.replace(/\bnot\s+an?\s+guarantee\b/gi, " ")));
}

/** A lead line ending in a colon with the papers listed under it, as one sentence: "We need the following by 31/01/2027:
 * Death certificate; Bank details". A marked list ("- ", "1.") is read whole, whatever each line names ("- NRIC"); without
 * marks, only lines that name a paper. Where the list goes on in a way that is not certain it ends in "…", so a paper is
 * never left out without saying so. With no paper in it, the lead says nothing alone. */
function withLists(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()), out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!LIST_LEAD.test(lines[i])) { out.push(lines[i]); continue; }
    const items: string[] = [];
    let j = i + 1, more = false;
    while (j < lines.length && !lines[j]) j++;
    const marked = BULLET.test(lines[j] ?? "");
    for (; j < lines.length; j++) {
      const line = lines[j];
      if (!line) { let k = j; while (k < lines.length && !lines[k]) k++; if (marked && BULLET.test(lines[k] ?? "")) { j = k - 1; continue; } break; }
      const item = line.replace(BULLET, "").replace(/[;,.]$/, "").replace(/[;,]?\s+and$/i, "");
      if (marked && BULLET.test(line)) { items.push(item); continue; }
      // A marked item that wraps goes on in lower case.
      if (marked && /^[a-z(]/.test(line) && items.length) { items[items.length - 1] += ` ${item}`; continue; }
      if (!marked && item.length <= 80 && PAPER.test(item) && !/[!?:]|\.\s/.test(item) && !/^(?:please|we|you|if)\b|\b(?:is|are|will|has|have|can)\b/i.test(item)) { items.push(item); continue; }
      // A sentence, a greeting or a page mark ends the list; another short line may be one more paper.
      more = !marked && !/[.!?:]$/.test(line) && line.length <= 60 && !/^(?:please|we|you|if|yours|thank|sincerely|regards|kind|best|page|this|for|the|our)\b/i.test(line);
      break;
    }
    if (!items.some((x) => PAPER.test(x))) { out.push(lines[i]); continue; }
    const kept: string[] = [];
    for (const item of items) { if (kept.length === 6 || `${lines[i]} ${[...kept, item].join("; ")}`.length > 210) { more = true; break; } kept.push(item); }
    if (!kept.length) { out.push(lines[i]); continue; }
    out.push(`${lines[i]}${LISTED} ${kept.join("; ")}${more ? "; …" : ""}`, "");
    i = j - 1;
  }
  return out.join("\n");
}

const sentencesOf = (pages: { text: string }[]) => pages.flatMap((p) => withLists(p.text).replace(/(?<!\n)\n(?=[ \t]*[a-z])/g, " ")
  // A request that wraps before a capital ("Please send us the Death Certificate and / Bank Details by ...") is one sentence.
  .replace(/(^|\n)([ \t]*(?:please|kindly)\b[^\n]*[^.!?:;\s])[ \t]*\n(?=[ \t]*\S)/gi, "$1$2 ").split(/\n|(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms|No)\.)\s+/))
  .map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The sentence, or it and the next, that gives the household the right to ask for a review, with its day. Pure. */
function reviewRight(said: string[], i: number): { sentence: string; dates: RegExpExecArray[]; two?: true } | null {
  const one = said[i], right = (s: string) => MAY_ASK.test(s) && REVIEW_OF.test(s) && A_DECISION.test(s) && A_RIGHT.test(s) && !NOT_A_REVIEW.test(s) && !OF_ANOTHER.test(s);
  // What is said up to the day: "You may appeal by 28/02/2027 and we will look at it again" is still the household's day.
  const theirs = (s: string, dates: RegExpExecArray[]) => { const last = dates[dates.length - 1], upTo = s.slice(0, last.index + last[0].length); return !NOT_ITS_DAY.test(upTo) && !DAY_OF_CARE.test(upTo.replace(/\bbe\s+received\b/gi, " ")); };
  if (one.includes(LISTED) || !right(one)) return null;
  const until = REVIEW_UNTIL.exec(one) ?? REVIEW_DAY.exec(one), own = until ? [until] : [...one.matchAll(BY)] as RegExpExecArray[];
  if (own.length) return theirs(one, own) ? { sentence: one, dates: own } : null;
  const next = said[i + 1];
  if (!next || next.includes(LISTED) || !THE_REQUEST.test(next) || NOT_A_REVIEW.test(next) || /\bclaim\s+form\b/i.test(next)) return null;
  const dates = [...next.matchAll(BY)] as RegExpExecArray[];
  return dates.length && theirs(next, dates) ? { sentence: `${one} ${next}`, dates, two: true } : null;
}

/** Whether a later letter is about the review itself: asked for, or decided. Pure. */
export function letterEndsReview(pages: { text: string }[]): boolean {
  return sentencesOf(pages).some((s) => REVIEWED.test(s) && !MAY_ASK.test(s));
}

/** The sentences of a letter that ask for papers by a printed date not yet passed, or say until when a decision may be
 * reviewed, each once, soonest first. Pure. */
export function letterAsksOf(pages: { page: number; text: string }[], today: number): LetterAsk[] {
  const out = new Map<string, LetterAsk & { day: number }>();
  const all = sentencesOf(pages);
  if (all.some((s) => LETTER_TAKEN_BACK.test(s))) return [];
  let quoted = -1;
  const orElse = (i: number, sentence: string) => { const next = all[i + 1]; if (!next || next.includes(LISTED) || !OR_THIS.test(next) || sentence.length + next.length > 280) return sentence; quoted = i + 1; return `${sentence} ${next}`; };
  for (const [i, said] of all.entries()) {
    if (i === quoted) continue; // already said with the sentence before it
    const disagree = DISAGREE.exec(said);
    if (disagree && said.length <= 220 && !NOT_A_REVIEW.test(said) && !OF_ANOTHER.test(said) && claimTurnedDown(all)) {
      const day = dayOf(disagree[1]);
      if (day != null && day >= today && [...said.matchAll(BY)].length === 1) out.set(said.toLowerCase(), { sentence: said, day, byText: disagree[1], review: true, declined: true });
      continue;
    }
    const move = NOT_A_MOVE.test(said) || said.length > 220 ? null : MOVE_BY.exec(said);
    if (move) { const day = dayOf(move[1]); if (day != null && day >= today) out.set(said.toLowerCase(), { sentence: said, day, byText: move[1], notice: true }); continue; }
    const renews = NOT_A_MOVE.test(said.replace(/\bunless\b/i, "")) || said.length > 220 || !itIsThePlan(said, all.slice(Math.max(0, i - 3), i)) || all.some((s) => NOTHING_TO_STOP.test(s)) ? null : RENEWS_ITSELF.map((re) => re.exec(said)).find(Boolean);
    if (renews) { const day = dayOf(renews[1]); if (day != null && day >= today) out.set(said.toLowerCase(), { sentence: said, day, byText: renews[1], notice: true }); continue; }
    const own = NOT_A_MOVE.test(said) || said.length > 220 || all.some((s) => MY_COVER_ENDS.test(s)) || !all.some((s) => s !== said && COVER_CHANGED.test(s)) ? null : OWN_PLAN_BY.exec(said);
    if (own) { const byText = own[1] ?? own[2], day = dayOf(byText); if (day != null && day >= today) out.set(said.toLowerCase(), { sentence: said, day, byText, notice: true }); continue; }
    const tell = NOT_TOLD.test(said) || said.length > 220 ? null : TELL_US.map((re) => re.exec(said)).find(Boolean);
    if (tell) { const day = dayOf(tell[1]); if (day != null && day >= today) out.set(said.toLowerCase(), { sentence: said, day, byText: tell[1], notice: true }); continue; }
    const duty = NOT_A_DUTY.test(said) || PAPER.test(said) || said.length > 220 ? null : KEEP_COVER.map((re) => re.exec(said)).find(Boolean);
    if (duty) { const day = dayOf(duty[1]); if (day != null && day >= today && [...said.matchAll(BY)].length === 1) out.set(said.toLowerCase(), { sentence: said, day, byText: duty[1], notice: true }); continue; }
    const review = reviewRight(all, i);
    if (review) {
      if (review.two) quoted = i + 1;
      const days = review.dates.flatMap((m) => { const day = dayOf(m[1]); return day == null ? [] : [{ day, byText: m[1] }]; });
      if (review.sentence.length <= 260 && days.length === review.dates.length && new Set(days.map((d) => d.day)).size === 1 && days[0].day >= today) out.set(review.sentence.toLowerCase(), { sentence: review.sentence, ...days[0], review: true });
      continue;
    }
    const send = all[i + 1] ? SEND_IT.exec(all[i + 1].replace(OR_LOSE, "")) : null;
    if (send && !said.includes(LISTED) && (NEEDED.test(said) || ASK.test(said)) && PAPER.test(said) && !NOT_THIS.test(requestOf(said)) && ![...said.matchAll(BY)].length) {
      const sentence = `${said} ${all[i + 1]}`, day = dayOf(send[1]);
      quoted = i + 1;
      if (sentence.length <= 260 && day != null && day >= today) out.set(sentence.toLowerCase(), { sentence: orElse(i + 1, sentence), day, byText: send[1] });
      continue;
    }
    // What rules a request out is looked for in the request, not in the papers listed ("Premium receipts").
    const sentence = said.replace(LISTED, ""), lost = said.includes(LISTED) ? null : lostIf(said), request = requestOf(lost ?? said.split(LISTED)[0], lost ? true : undefined);
    const reach = sentence.length > 220 || said.includes(LISTED) ? null : NEW_ADDRESS.exec(sentence.replace(OR_LOSE, "")) ?? (all.some((s) => NOT_REACHED.test(s)) ? CALL_US.exec(sentence.replace(OR_LOSE, "")) : null);
    if (reach) { const day = dayOf(reach[1]); if (day != null && day >= today) out.set(sentence.toLowerCase(), { sentence, day, byText: reach[1] }); continue; }
    const account = WHICH_ACCOUNT.exec(sentence);
    if (account) { const day = dayOf(account[1]); if (day != null && day >= today && !all.some((s) => /\b(?:premiums?|giro|debit)\b/i.test(s))) out.set(sentence.toLowerCase(), { sentence, day, byText: account[1] }); continue; }
    const first = UNTIL.exec(sentence) ?? DEADLINE.exec(sentence), allPapers = ALL_PAPERS.test(sentence);
    if (sentence.length > 220 || !(first || allPapers || lost || ASK.test(sentence)) || !PAPER.test(lost ? request : taxPaperAsPaper(sentence)) || NOT_THIS.test(allPapers ? request.replace(/^all\s+(?:your\s+)?claim\s/i, "") : request) || DAY_OF_CARE.test(request)) continue;
    const dates = (first ? [first] : [...request.matchAll(BY)]).flatMap((m) => { const day = dayOf(m[1]); return day == null ? [] : [{ day, byText: m[1] }]; });
    // Two different dates in one sentence: which one to act by is not known.
    if (!dates.length || new Set(dates.map((d) => d.day)).size > 1 || dates[0].day < today) continue;
    out.set(sentence.toLowerCase(), { sentence: said.includes(LISTED) ? sentence : orElse(i, sentence), ...dates[0] });
  }
  return [...out.values()].sort((a, b) => a.day - b.day).map(({ day: _day, ...a }) => a);
}

/** Whether a letter says the papers were received or the claim was decided; `ask`: the request's own sentence, for a letter
 * that says one paper came. Pure. */
export function letterAnswersAsk(pages: { page: number; text: string }[], ask?: string): boolean {
  const said = sentencesOf(pages).map((s) => s.replace(LISTED, "")), fact = (s: string) => !/\b(?:if|once|when|after|until|unless|before)\b/i.test(s);
  if (said.some((s) => STILL_NEEDED.test(s))) return false;
  // Their address: answered only by a letter that says it was changed, never by one about papers or a claim.
  if (ask && (NEW_ADDRESS.test(ask.replace(OR_LOSE, "")) || CALL_US.test(ask.replace(OR_LOSE, "")))) return said.some((s) => ADDRESS_CHANGED.test(s) && fact(s));
  if (said.some((s) => ANSWERED.test(s) && fact(s))) return true;
  const came = said.flatMap((s) => { const m = fact(s) ? ONE_RECEIVED.exec(s) : null; return m ? [m[1]] : []; });
  return !!ask && came.length > 0 && receivedAll(came.join("; "), ask);
}

export type LetterAskDoc = { documentId: string; title: string | null; sentence: string; byText: string; /** An approval's last day: only the day is said. */ approval?: true; /** LetterAsk.declined. */ declined?: true; /** The family member the letter greets, when not the person shown. */ to?: string };

/** The other family member a letter greets by whole name ("Dear Felix Quek,"), so a letter on a shared policy is not read as
 * the person shown's own (TE2 round 178 #2). Null when it greets this person or anyone
 * else beside them ("Dear Nadia and Omar Haddad"), or no one known. Pure. */
export function letterGreets(pages: { text: string }[], familyMemberId: string, family: readonly { id: string; display_name: string }[]): string | null {
  const greeting = /^[ \t]*dear[ \t]+([^\n]{2,80}?)[ \t]*,?[ \t]*$/imu.exec(pages[0]?.text ?? "")?.[1];
  const key = (n: string) => nameWords(n).sort().join(" ");
  const met = greeting && !/\s(?:and|&)\s|[,/]/i.test(greeting) ? family.filter((f) => key(f.display_name) && key(greeting) === key(f.display_name)) : [];
  return met.length === 1 && met[0].id !== familyMemberId ? met[0].display_name : null;
}

/** The person's own letters (linked to them, or carrying the number of a policy of theirs) that ask for papers by a date
 * still ahead. One that another current letter of the same policy, printed on a later day, answers is left out. */
export async function letterAsksFor(accountId: string, familyMemberId: string, today: number): Promise<LetterAskDoc[]> {
  const own = await noticesAbout(accountId, familyMemberId, ["insurer_letter", "claim_decision"], null),
    // A renewal notice's own days are Policy dates'; only what must be told, or may be chosen, by a day is read here.
    renewals = await noticesAbout(accountId, familyMemberId, ["renewal_statement"], "(tell|inform|notify|let)[[:space:]]+us|write[[:space:]]+to[[:space:]]+us|(writing|calling)"), letters = [...own, ...renewals];
  const family = letters.length ? (await query<{ id: string; display_name: string }>(`SELECT f.id::text AS id,f.display_name FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId])).rows : [];
  const seen = new Set<string>();
  return letters.flatMap((d) => {
    const renewal = renewals.includes(d), found = letterAsksOf(d.pages, today).filter((a) => !renewal || a.notice);
    const approved = renewal ? null : approvalUntil(d.pages, today);
    if (!found.length && !approved) return [];
    const number = normalizedIdentifier(d.policy_number);
    const later = number && d.day != null ? letters.filter((o) => o.id !== d.id && normalizedIdentifier(o.policy_number) === number && maybeSameInsurer(o.insurer, d.insurer) && o.day != null && o.day > d.day!) : [];
    // A later decision on another claim does not end the right to have this one reviewed: only a letter about the review does.
    const answered = (a: LetterAsk) => later.some((o) => letterAnswersAsk(o.pages, a.sentence)), reviewed = later.some((o) => letterEndsReview(o.pages));
    const asks = found.filter((a) => !(a.review ? reviewed : answered(a)));
    const title = lapseWarningTitle(d), to = letterGreets(d.pages, familyMemberId, family);
    const until: LetterAskDoc[] = approved && !later.some((o) => letterAnswersAsk(o.pages) || letterChangesApproval(o.pages)) && !seen.has(`${number}|approval|${approved}`)
      ? [{ documentId: d.id, title, sentence: "", byText: approved, approval: true }] : [];
    if (until.length) seen.add(`${number}|approval|${approved}`);
    // The same letter uploaded twice asks once.
    return [...until, ...asks.filter((a) => { const k = `${number}|${a.sentence.toLowerCase()}`; return !seen.has(k) && !!seen.add(k); }).map(({ review: _review, notice: _notice, ...a }) => ({ documentId: d.id, title, ...a, ...(to ? { to } : {}) }))];
  });
}
