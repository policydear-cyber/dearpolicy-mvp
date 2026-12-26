/** A cover term a policy prints in words instead of an end date: "Cover: whole life", "Policy term: Whole of life",
 * "Coverage period: lifetime" (TE2 round 74 #3: a whole-life plan was told "End date not printed … a schedule or renewal
 * notice that prints the date would show it here", though no such date exists). Only a labelled term on its own line is
 * read; a product name or wording that merely mentions whole life is never one. Pure; imports nothing, so pages can use it. */
const LABEL = String.raw`(?:cover(?:age)?|policy|insurance)\s*(?:term|period|duration)|cover(?:age)?|term`;
const LIFE = String.raw`whole[\s-]+(?:of[\s-]+)?life|lifetime|for\s+life`;
const TERM_LINE = new RegExp(String.raw`^\s*(?:${LABEL})\s*[:\-–]\s*(?:${LIFE})\s*\.?\s*$`, "im");

/** The same said as a whole sentence of its own: "Cover is for life", "Your cover is for life.", "This policy covers you for
 * life." (TE2 round 165 #4). Never one with more to it ("for life or until age 85", "for life insurance claims"). */
const FOR_LIFE_SENTENCE = /^\s*(?:(?:your|the|this)\s+)?(?:(?:policy|plan|insurance)\s+)?(?:(?:cover(?:age)?|policy|plan|insurance)\s+(?:is|lasts|continues|runs)|(?:policy|plan|insurance)\s+(?:covers|protects|insures)\s+(?:you|the\s+(?:life\s+)?(?:insured|assured)))\s+(?:for\s+(?:the\s+(?:whole|rest)\s+of\s+(?:your\s+|the\s+(?:insured|assured)['\u2019]s\s+)?)?life(?:time)?|throughout\s+(?:your|the)\s+life(?:time)?)\s*\.?\s*$/i;
/** An end, a yearly period or another plan on any of the policy's pages: "Expiry: 01/05/2045", "Coverage until age 85", "This
 * policy is renewable each year". A premium's own end is none. */
const NOT_FOR_LIFE = /\bexpir(?:y|es?|ing)\b|\bcover(?:age)?\s+(?:end|to|until|till|up\s+to|ceases?|stops?|ends?|term|period)\b|\bcover(?:age)?\b[^.\n]{0,30}\b(?:to|until|till)\s+(?:age\s+)?\d|\bperiod\s+of\s+(?:insurance|cover)|\brenew(?:s|able|ed)\b|\b(?:compare|plan\s+[ab]\b|term\s+cover)/i;
const endsSomeDay = (text: string) => OTHER_PLAN.test(text) || text.split(/\n|(?<=[.!?;])\s+/).some((s) => NOT_FOR_LIFE.test(s) && !/\bpremiums?\b/i.test(s));
/** The line before may say whose cover it is: a rider's, never the policy's. */
const saysForLife = (text: string) => text.split(/\n|(?<=[.!?;])\s+/).filter((s) => s.trim()).some((s, i, all) => FOR_LIFE_SENTENCE.test(s) && !/\b(?:riders?|supplementary|add-?ons?)\b/i.test(all[i - 1] ?? ""));

/** "MediShield Life covers you for life." (TE2 round 191 #4): the plan's own name, printed on a line of its own on the same
 * page, in place of "This policy". Only the policy's own name: a benefit's heading ("Hospital Income covers you for life.") says
 * nothing of the policy (Critic). Such a plan is renewed every year for life, so a sentence that only says it was renewed
 * from a day is no end; any other end on its pages still is. */
const NAMED_FOR_LIFE = /^\s*(\p{Lu}[\p{L}\p{N}'\u2019&+-]*(?:\s+[\p{L}\p{N}'\u2019&+-]+){0,5})\s+(?:covers|protects|insures)\s+(?:you|the\s+(?:life\s+)?(?:insured|assured))\s+for\s+life\s*\.?\s*$/u;
const RENEWED_FROM = /\b(?:is|was|has\s+been)\s+renewed\s+(?:from|on)\s+[\w\s,/-]{4,20}\.?\s*$/i;
const namedForLife = (text: string, own: string) => text.split(/\n|(?<=[.!?;])\s+/).some((s, i, all) => { const name = NAMED_FOR_LIFE.exec(s)?.[1].trim().toLowerCase();
  return !!name && name === own && !/\b(?:riders?|supplementary|add-?ons?)\b/i.test(`${all[i - 1] ?? ""} ${name}`) && text.split("\n").some((l) => l.trim().toLowerCase() === name); });
const withoutRenewed = (text: string) => text.split(/\n|(?<=[.!?;])\s+/).filter((s) => !RENEWED_FROM.test(s)).join("\n");

/** Its own type, labelled on its own line ("Policy type: Whole life", "Plan type: Whole Life Insurance"). */
const TYPE_LINE = /^\s*(?:type\s+of\s+(?:policy|plan|insurance|cover)|(?:basic\s+)?(?:policy|plan|product|insurance|cover)\s+type)\s*[:\-–]\s*whole[\s-]+(?:of[\s-]+)?life(?:\s+(?:insurance|assurance|policy|plan|cover))?\s*\.?\s*$/im;
/** Pages that name another kind of plan (a guide to several, a term plan's own schedule) or print an end to the cover: which
 * plan the whole life words are about isn't known, or the cover is not for life. */
const OTHER_TYPE = /^[^\S\n]*(?:type\s+of\s+(?:policy|plan|insurance|cover)|(?:basic\s+)?(?:policy|plan|product|insurance|cover)\s+type)\s*[:\-\u2013\t][^\n]*\b(?:term|endowment|annuity|savings)\b/im;
const OTHER_PLAN = /\b(?:term|endowment)\s+(?:life|insurance|assurance|policy|plan|to\s+(?:age\s+)?\d{2}|\d{2})\b|^\s*(?:term|endowment)\s*$|\b(?:cover(?:age)?|policy|plan|insurance)\s+(?:ends?|expires?|ceases?|terminates?)\s+(?:at|on|when)\b|\b(?:expiry|maturity|cessation|end)\s+(?:date|age)\b/im;
/** The policy's own premium payable for life ("Yearly premium: $1,042.00 payable for life"), never a rider's or on a condition. */
const PREMIUM_FOR_LIFE = /\bpremiums?\b(?:[^.\n]|\.\d){0,60}?\bpayable\s+(?:for\s+(?:the\s+whole\s+of\s+)?life(?!\s*(?:insurance|assurance|cover|policy|plan|insured|assured|of|or|to)\b)|throughout\s+(?:your|the)\s+life(?:time)?\b)/i;
const NOT_ITS_PREMIUM = /\b(?:riders?|supplementary|add-?ons?|waive\w*|waiver|if|unless|until|while|whilst|may|can|could|option(?:al)?|not|no\s+longer|limited)\b/i;
/** A line that speaks of some other whole life plan, or of choosing one, is no name of this one. */
const NOT_ITS_NAME = /\b(?:not|no|riders?|convert\w*|conversion|attach\w*|exchang\w*|switch\w*|options?|may|can|could|if|other|another|any|or|unlike|than|available)\b/i;
/** A document that names itself whole life, pays on death and has its premium payable for life: an old policy with no "term"
 * line of its own was told "End date not printed", with advice to find a paper that prints one (TE2 round 163 #4). All three
 * in one page: a term or a savings plan never has the last. */
export function wholeLifeByPremium(text: string): boolean {
  if (OTHER_PLAN.test(text)) return false;
  return text.split("\n").some((l) => l.trim().length <= 80 && /\bwhole[\s-]+(?:of[\s-]+)?life\b/i.test(l) && !NOT_ITS_NAME.test(l)) && /\bpayable\s+(?:on|upon)\s+(?:your\s+)?death\b|(?<!\bno\s+)\bdeath\s+benefit\b/i.test(text)
    && text.split(/\n|(?<=[.!?;])\s+/).some((s) => PREMIUM_FOR_LIFE.test(s) && !NOT_ITS_PREMIUM.test(s));
}

/** A benefit the policy prints as paid for the rest of a life: "Benefit payable for life while the disability lasts",
 * "Pays a monthly income for life", "lifetime income", "for as long as the annuitant lives" (TE2 rounds 90 #3 and 95: a
 * long-term care supplement and an income annuity were grouped under "End date not printed"). Said as printed ("Pays for
 * life"), never as a date (coordinator, 23 Dec). Never a premium payable for life, nor "life insurance", "life cover" and the
 * like after "for life". */
const PAYS = String.raw`\b(?:benefits?|income|payouts?|annuit(?:y|ies)|payments?|pays?|paid|payable)\b`;
const FOR_LIFE = String.raw`\bfor\s+(?:the\s+rest\s+of\s+(?:your|his|her|their|the\s+[\w-]+(?:['’]s)?)\s+)?life(?:time)?(?![-\w])(?!\s*(?:insurance|assurance|cover|policy|plan|insured|assured|stage|event|of|or|to|only)\b)`;
const PAYS_FOR_LIFE = new RegExp(String.raw`${PAYS}[^.\n]{0,40}?${FOR_LIFE}|\blifetime\s+(?:income|annuity|payouts?|monthly\s+income)\b|${PAYS}[^.\n]{0,40}?\bfor\s+as\s+long\s+as\s+(?:you|he|she|they|the\s+(?:life\s+)?(?:insured|assured|annuitant))\s+(?:live|lives|is\s+alive|remains?\s+alive)\b`, "i");
// Never a conditional or limited one either: "once TPD is admitted", "or until age 65, whichever is earlier", "if the policy
// is surrendered", "can apply for the proceeds to be paid as income for life", "available under a separate product"
// (Critic on PR 1236).
const NOT_PAYS = /\b(?:premiums?|contributions?|if|once|upon|when|after|unless|whichever|until|separate|available|apply|can|could|may|option(?:al)?|choose|elect\w*|surrender\w*|not|never|no\s+longer)\b/i;
const BARE_LABEL = /^\s*[\w\s()/-]{0,40}[:\-\u2013]\s*(?:for\s+life|lifetime)\s*\.?\s*$/i;
/** The sentence with every printed date blanked ("1 May 2024", "May 1, 2024", "May 2024"). Kept here, not imported: this
 * file imports nothing, so pages can use it. */
function withoutDates(sentence: string): string {
  return sentence.replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?may\b\.?(?:,?\s*\d{2,4})?|\bmay\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{2,4})?\b|\bmay\s+\d{4}\b/gi, " ");
}
function paysForLife(text: string): boolean {
  for (const sentence of String(text ?? "").replace(/[^\S\n]+/g, " ").split(/\n|(?<=[.!?;])\s+/)) {
    // A bare label ("Benefit duration: for life", "Benefit period: Lifetime") is a health plan's limit period as often as a
    // benefit paid for life: only a sentence that says it pays is read.
    // A printed date's month is never a word of the sentence ("payable for life from 1 May 2024" is no "may"; TE2 on PR 1236).
    if (PAYS_FOR_LIFE.test(sentence) && !NOT_PAYS.test(withoutDates(sentence)) && !BARE_LABEL.test(sentence)) return true;
  }
  return false;
}
/** "Whole life" when a page prints the policy's term as whole life (or lifetime); else "Pays for life" when it prints a
 * benefit paid for life (paysForLife); else null. */
export function printedLifetimeTerm(texts: string[], policyName?: string | null): LifetimeTerm | null {
  const own = (policyName ?? "").trim().toLowerCase();
  const pages = texts.map((t) => String(t ?? ""));
  if (pages.some((t) => TERM_LINE.test(t)) || (!pages.some((t) => OTHER_TYPE.test(t)) && pages.some((t) => TYPE_LINE.test(t) || (saysForLife(t) && !pages.some(endsSomeDay)) || (namedForLife(t, own) && !pages.map(withoutRenewed).some(endsSomeDay)) || wholeLifeByPremium(t)))) return "Whole life";
  return texts.some(paysForLife) ? "Pays for life" : null;
}
export type LifetimeTerm = "Whole life" | "Pays for life";

/** Cover printed as lasting one school year: "Cover is for the school year", "Cover lasts for one academic year." As a whole
 * sentence; "Cover is for the school year only" too. Never one with more to it. Pure. */
const SCHOOL_YEAR = /^\s*(?:(?:your|the|this|all)\s+)?(?:(?:policy|plan|insurance)\s+)?(?:cover(?:age)?|policy|plan|insurance)\s+(?:is|lasts|runs|is\s+provided|is\s+valid)\s+(?:only\s+)?for\s+(?:the|one|this|the\s+current)\s+(?:\d{4}(?:\/\d{2,4})?\s+)?(?:school|academic)\s+(?:year|term)(?:\s+only)?\s*\.?\s*$/i;
export const forSchoolYear = (text: string): boolean => text.split(/\n|(?<=[.!?;])\s+/).some((s) => SCHOOL_YEAR.test(s));

/** A yearly renewal day printed without a year: "renews yearly on 1 August", "Renewal date: 1 August each year", "renewable
 * annually on the 1st of August" (TE2 round 84 #2: a critical illness schedule was told "End date not printed" and sent to
 * find a paper that prints the date). Said as printed ("Renews each year on 1 Aug"), never turned into a year's end date.
 * A day with a year after it is a date, read elsewhere; two different days on the policy's pages say nothing. */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const DAY = String.raw`(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}\.?(?!\s*,?\s*\d{2,4})(?![a-z])`;
const EVERY_YEAR = String.raw`(?:yearly|annually|each\s+year|every\s+year|every\s+12\s+months)`;
const RENEWS = String.raw`(?:renew(?:s|ed|able)?|renewal(?:\s+date)?)`;
/** What renews must be the policy: a "Renewal date:" label, a sentence starting with the renew word, or one whose subject
 * is the policy, plan or cover. A limit, deductible, discount, wallet, dependant's cover or rider renewing yearly is not the
 * policy renewing (Critic #1213: "Your annual limit renews each year on 1 January" was shown as the policy's renewal). */
const NOT_THE_POLICY = /\b(?:limits?|sub-?limits?|deductibles?|excess(?:es)?|discounts?|ncd|bonus(?:es)?|balances?|allowances?|wallets?|benefits?|premiums?|rates?|dependa\w*|riders?|claims?|points?|credits?|entitlements?)\b/i;
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const YEARLY_BEFORE = new RegExp(String.raw`\b${RENEWS}\b[^.\n]{0,25}?\b${EVERY_YEAR}\b[^.\n\d]{0,12}?\bon\s+${DAY}`, "gi");
const YEARLY_AFTER = new RegExp(String.raw`\b${RENEWS}\b(?:\s+on|\s*[:\-–])\s*${DAY}[^.\n\d]{0,12}?\b${EVERY_YEAR}\b`, "gi");
export function printedYearlyRenewal(texts: string[]): string | null {
  const days = new Set<string>();
  for (const t of texts) for (const re of [YEARLY_BEFORE, YEARLY_AFTER]) for (const m of String(t ?? "").matchAll(re)) {
    const text = String(t ?? "");
    const start = Math.max(text.lastIndexOf(".", m.index!) , text.lastIndexOf("\n", m.index!)) + 1;
    const before = text.slice(start, m.index!).trim();
    const sentence = text.slice(start, m.index! + m[0].length);
    if (NOT_THE_POLICY.test(sentence)) continue;
    if (before && !/\b(?:policy|plan|cover|coverage|insurance|contract|certificate|this|it)\b/i.test(before)) continue;
    const d = Number(m[1]), mon = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mon >= 0 && d >= 1 && d <= DAYS_IN[mon]) days.add(`${d} ${m[2].slice(0, 1).toUpperCase()}${MONTHS[mon].slice(1)}`);
  }
  return days.size === 1 ? `Renews each year on ${[...days][0]}` : null;
}
