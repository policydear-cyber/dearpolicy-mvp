/** The age at which a policy itself says a person's cover on it stops: "A child is covered until the policy anniversary
 * after the child's 25th birthday." (TE2 round 156 #5: a yearly scheme's certificate showed a child of 24 only "Until 31 Mar
 * 2027", as if it would simply renew.) Quoted whole, as printed, so no condition of it is lost and no date is worked out.
 *
 * Only a sentence about cover on the policy ending, never an age to join, a premium, a rider or one benefit; one age in it;
 * and one such sentence for that person in the policy's own documents (two different ones: nothing is said). A sentence
 * about a child is said only of a child; one about anyone else, never of a child. */
export type AgeLimit = { sentence: string; age: number; child: boolean; /** It ends on that birthday itself, with no condition and no anniversary after it. */ onBirthday?: true };
/** Somewhere on the paper a child who studies or serves may stay longer: then the birthday alone settles nothing. */
const STUDIES = /\b(?:full[\s-]?time|students?|stud(?:y|ies|ying)|education|university|college|national\s+service|disab(?:led|ility)\s+child)\b/i;
/** "ends on the child's 21st birthday.": the whole of the sentence from its verb on. */
export const ON_THE_BIRTHDAY = /\b(?:(?:ends?|ceases?|stops?|terminates?|expires?)\s+on|covered\s+(?:only\s+)?(?:until|till|up\s+to))\s+(?:the|their|his|her|its|your)\s+(?:child(?:ren)?['\u2019]?s?['\u2019]?\s+)?\d{2}(?:st|nd|rd|th)\s+birthday\s*\.$/i;

const AGE = String.raw`(?:\bage[sd]?\s+(?:of\s+)?(\d{2,3})\b(?!\s*(?:-|–|to\s+\d))|\b(\d{2,3})(?:st|nd|rd|th)\s+birthday\b)`;
const CHILD_WORD = String.raw`(?:(?:an?|each|any|every|your|the)\s+)?(?:(?:insured|covered|eligible|unmarried|dependent|dependant)\s+){0,2}(?:child(?:ren)?|dependants?|dependents?)`;
const ENDS = String.raw`(?:(?:will\s+)?(?:ends?|ceases?|stops?|terminates?|expires?))`;
const COVER = String.raw`(?:insurance\s+)?cover(?:age)?`;
/** The sentence's opening: what is covered until then, or whose cover ends. Anything else before the verb is not read. */
const CHILD_LIMIT = new RegExp(String.raw`^(?:${CHILD_WORD}\s+(?:is|are|will\s+be|can\s+be|may\s+be|remains?)\s+covered\s+(?:only\s+)?(?:until|till|up\s+to)\b|${COVER}\s+(?:for|of)\s+${CHILD_WORD}\s+${ENDS}\b|${CHILD_WORD}(?:['’]s?)?\s+${COVER}\s+${ENDS}\b)`, "i");
const ADULT_LIMIT = new RegExp(String.raw`^(?:(?:the|this|your|all)\s+)?${COVER}\s+(?:(?:under|on)\s+(?:this|the|your)\s+(?:group\s+)?(?:policy|plan|scheme|certificate)\s+)?${ENDS}\b`, "i");
/** An adult's sentence says that it is the whole policy's cover, or stands under a title that does. */
const WHOLE_COVER = /\b(?:under|on)\s+(?:this|the|your)\s+(?:group\s+)?(?:policy|plan|scheme|certificate)\b|\bemploye[er]s?\b|\bemployment\b/i;
/** All that may stand between the opening and the age: when, on whose birthday. "for smokers", "the youngest child" is a part of
 * the people or the cover. */
const WHEN_WORDS = /^(?:\s|(?:on|at|when|once|the|an?|your|their|his|her|you|they|he|she|insured|person|person['\u2019]?s|life|assured|assured['\u2019]?s|child|child['\u2019]?s|dependant|dependant['\u2019]?s|dependent|dependent['\u2019]?s|reach|reaches|turns?|attains?|policy|renewal|anniversary|date|day|end|year|month|first|next|last|immediately|following|after|before|of|in|which|nearest|birthday|or|employee|employment|leaves?|ceases?|with|company|employer)\b)*$/i;
/** After the age, only its unit or a condition said in full; "for dental treatment", "in Plan B", "of the policyholder" is not
 * everyone's cover on the whole policy. */
const TAIL = /^(?:\s+(?:years?(?:\s+(?:old|of\s+age))?|birthday))?(?:,?\s+(?:if|while|provided|as\s+long\s+as|unless)\s[^,;]*)?\s*\.$/i;
/** A title above the sentence says what it is about: only these are about the policy as a whole ("Dental cover for children",
 * "Personal accident" are about one benefit, and the quote would lose that). */
export const WHOLE_TITLE = /^(?:\d+(?:\.\d+)*\.?\s*)?(?:(?:who|when|how\s+long)\b.{0,40}\b(?:cover(?:ed|age)?|insured|policy)\b.{0,20}|(?:age\s+limits?|eligib\w+|dependants?|dependents?|(?:insured\s+)?children|your\s+(?:children|dependants?)|(?:end|ending|termination|duration|term|period)\s+of\s+(?:cover(?:age)?|insurance|(?:the\s+|your\s+)?policy)|termination|general(?:\s+(?:conditions|provisions|terms))?|(?:important\s+)?notes?|important(?:\s+information)?|(?:terms(?:\s+(?:and|&)\s+conditions)?)|conditions|certificate(?:\s+of\s+insurance)?|policy\s+(?:schedule|conditions)))\s*:?$/i;
/** The kind of insurance in a page's own heading: "Health" under "Policy Schedule" or right above "Policy number:" names the whole
 * policy, not a section of it (TE2 on PR 1611). "Dental", "Accident" stay a section's. */
const KIND_HEADING = /^(?:health|medical|hospital(?:\s+and\s+surgical)?|family)(?:\s+(?:insurance|plan|policy|cover))?$/i;
const PAPER_TITLE = /^(?:your\s+)?(?:policy|insurance|cover(?:age)?)?\s*(?:schedule|certificate)(?:\s+of\s+insurance)?$/i, POLICY_NO = /^(?:policy|certificate)\s+(?:no|number)\b/i;
/** Said of something other than cover on the whole policy, or of joining it. */
const OTHER = /\b(?:premiums?|riders?|benefits?|waiver|sum\s+(?:assured|insured)|reduc\w*|halv\w*|entry|enrol\w*|join\w*|apply|application|except|spouse|parents?)\b/i;

/** A page's sentences, a wrapped line joined to the one it continues. */
export function sentencesOf(text: string): string[] {
  return text.replace(/\r/g, "").split(/\n(?=\s*(?:\p{Lu}|[•\-–*\d]))/u).flatMap((block) => block.replace(/\s+/g, " ").split(/(?<=[.;])\s+/))
    .map((s) => s.replace(/^[\s•\-–*]+/, "").trim()).filter(Boolean);
}

export const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The age limits a document's pages print (`insurer` is passed over as a title like `product`). `product` is the document's own stored name: printed at the top of
 * every page it says nothing about the section that runs on from the page before, so it is passed over as a title. Pure. */
export function printedAgeLimits(pages: readonly string[], product: string | null = null, insurer: string | null = null): AgeLimit[] {
  const own = [plain(product ?? ""), plain(insurer ?? "")].filter((x) => x.length >= 5);
  const out = new Map<string, AgeLimit>(), studies = pages.some((t) => STUDIES.test(t));
  for (const page of pages) for (const [at, s] of sentencesOf(page).entries()) {
    if (s.length > 220 || !/\.$/.test(s) || OTHER.test(s)) continue;
    const child = CHILD_LIMIT.test(s);
    if (!child && !ADULT_LIMIT.test(s)) continue;
    const ages = [...s.matchAll(new RegExp(AGE, "gi"))].map((m) => Number(m[1] ?? m[2]));
    const opening = (child ? CHILD_LIMIT : ADULT_LIMIT).exec(s)![0].length, named = [...s.matchAll(new RegExp(AGE, "gi"))];
    if (!named.length || !WHEN_WORDS.test(s.slice(opening, named[0].index)) || !TAIL.test(s.slice(named[0].index! + named[0][0].length))) continue;
    // The nearest title above, past other sentences and "Label: value" lines.
    const all = sentencesOf(page), heading = (i: number) => KIND_HEADING.test(all[i]) && (PAPER_TITLE.test(all[i - 1] ?? "") || POLICY_NO.test(all[i + 1] ?? ""));
    const title = all.slice(0, at).filter((_, i) => !heading(i)).reverse().find((t) => !/[.;]$/.test(t) && !/:\s*\S/.test(t) && !/\t/.test(t) && !own.includes(plain(t)));
    if (title ? !WHOLE_TITLE.test(title) : !child && !WHOLE_COVER.test(s)) continue;
    if (new Set(ages).size !== 1 || (s.match(/\d+/g) ?? []).length !== ages.length) continue;
    if (child ? ages[0] < 15 || ages[0] > 30 : ages[0] < 50 || ages[0] > 120) continue;
    out.set(s.toLowerCase(), { sentence: s, age: ages[0], child, ...(child && !studies && ON_THE_BIRTHDAY.test(s) ? { onBirthday: true as const } : {}) });
  }
  return [...out.values()];
}

/** Children of the household, by the relationship Family stores. */
export const CHILD_RELATION = /^(?:child|son|daughter|step-?child|step-?son|step-?daughter|grandchild|grandson|granddaughter)$/i;

/** The one limit still ahead of this person, or null. With no age on record nothing is said: it may already be behind them. */
export function ageLimitFor(limits: readonly AgeLimit[], person: { relationship: string | null; age: number | null }): AgeLimit | null {
  if (person.age == null) return null;
  const child = CHILD_RELATION.test((person.relationship ?? "").trim());
  const mine = limits.filter((l) => l.child === child);
  // At 25, "until the anniversary after the child's 25th birthday" still lies ahead for up to a year.
  return mine.length === 1 && person.age <= mine[0].age ? mine[0] : null;
}
