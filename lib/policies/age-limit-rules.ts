/** The age at which a policy itself says a person's cover on it stops: "A child is covered until the policy anniversary
 * after the child's 25th birthday." (TE2 round 156 #5: a yearly scheme's certificate showed a child of 24 only "Until 31 Mar
 * 2027", as if it would simply renew.) Quoted whole, as printed, so no condition of it is lost and no date is worked out.
 *
 * Only a sentence about cover on the policy ending, never an age to join, a premium, a rider or one benefit; one age in it;
 * and one such sentence for that person in the policy's own documents (two different ones: nothing is said). A sentence
 * about a child is said only of a child; one about anyone else, never of a child. */
export type AgeLimit = { sentence: string; age: number; child: boolean };

const AGE = String.raw`(?:\bage[sd]?\s+(?:of\s+)?(\d{2,3})\b(?!\s*(?:-|–|to\s+\d))|\b(\d{2,3})(?:st|nd|rd|th)\s+birthday\b)`;
const CHILD_WORD = String.raw`(?:(?:an?|each|any|every|your|the)\s+)?(?:(?:insured|covered|eligible|unmarried|dependent|dependant)\s+){0,2}(?:child(?:ren)?|dependants?|dependents?)`;
const ENDS = String.raw`(?:(?:will\s+)?(?:ends?|ceases?|stops?|terminates?|expires?))`;
const COVER = String.raw`(?:insurance\s+)?cover(?:age)?`;
/** The sentence's opening: what is covered until then, or whose cover ends. Anything else before the verb is not read. */
const CHILD_LIMIT = new RegExp(String.raw`^(?:${CHILD_WORD}\s+(?:is|are|will\s+be|can\s+be|may\s+be|remains?)\s+covered\s+(?:only\s+)?(?:until|till|up\s+to)\b|${COVER}\s+(?:for|of)\s+${CHILD_WORD}\s+${ENDS}\b|${CHILD_WORD}(?:['’]s?)?\s+${COVER}\s+${ENDS}\b)`, "i");
const ADULT_LIMIT = new RegExp(String.raw`^(?:(?:the|this|your|all)\s+)?${COVER}\s+(?:under\s+this\s+policy\s+)?${ENDS}\b`, "i");
/** Said of something other than cover on the whole policy, or of joining it. */
const OTHER = /\b(?:premiums?|riders?|benefits?|waiver|sum\s+(?:assured|insured)|reduc\w*|halv\w*|entry|enrol\w*|join\w*|apply|application|except|spouse|parents?)\b/i;

/** A page's sentences, a wrapped line joined to the one it continues. */
function sentencesOf(text: string): string[] {
  return text.replace(/\r/g, "").split(/\n(?=\s*(?:\p{Lu}|[•\-–*\d]))/u).flatMap((block) => block.replace(/\s+/g, " ").split(/(?<=[.;])\s+/))
    .map((s) => s.replace(/^[\s•\-–*]+/, "").trim()).filter(Boolean);
}

/** The age limits a document's pages print. Pure. */
export function printedAgeLimits(pages: readonly string[]): AgeLimit[] {
  const out = new Map<string, AgeLimit>();
  for (const s of pages.flatMap(sentencesOf)) {
    if (s.length > 220 || !/\.$/.test(s) || OTHER.test(s)) continue;
    const child = CHILD_LIMIT.test(s);
    if (!child && !ADULT_LIMIT.test(s)) continue;
    const ages = [...s.matchAll(new RegExp(AGE, "gi"))].map((m) => Number(m[1] ?? m[2]));
    if (new Set(ages).size !== 1 || (s.match(/\d+/g) ?? []).length !== ages.length) continue;
    if (child ? ages[0] < 15 || ages[0] > 30 : ages[0] < 50 || ages[0] > 120) continue;
    out.set(s.toLowerCase(), { sentence: s, age: ages[0], child });
  }
  return [...out.values()];
}

/** Children of the household, by the relationship Family stores. */
const CHILD_RELATION = /^(?:child|son|daughter|step-?child|step-?son|step-?daughter|grandchild|grandson|granddaughter)$/i;

/** The one limit still ahead of this person, or null. With no age on record nothing is said: it may already be behind them. */
export function ageLimitFor(limits: readonly AgeLimit[], person: { relationship: string | null; age: number | null }): AgeLimit | null {
  if (person.age == null) return null;
  const child = CHILD_RELATION.test((person.relationship ?? "").trim());
  const mine = limits.filter((l) => l.child === child);
  // At 25, "until the anniversary after the child's 25th birthday" still lies ahead for up to a year.
  return mine.length === 1 && person.age <= mine[0].age ? mine[0] : null;
}
