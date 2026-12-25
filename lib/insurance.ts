export const COVERAGE_CATEGORIES = [
  "Hospitalisation",
  "Hospital Cash",
  "Death",
  "Critical Illness",
  "Early Critical Illness",
  "Total Permanent Disability",
  "Personal Accident",
  "Disability Income",
  "Outpatient",
  "Long-term Care",
  "Travel",
  "Home",
  "Motor",
  "Savings",
  "Investment",
] as const;

/** Words that make a label something other than a kind of benefit: a premium, a waiver, the person's own share, a fee, an
 * exclusion, a value or a total (Critic on PR 1314: "Waiver of Premium", "Deductible", "Exclusions",
 * "Cash Value", "Not covered" must never become a Covered card). */
const NOT_A_BENEFIT_KIND = new Set(["premium", "premiums", "waiver", "waived", "deductible", "deductibles", "excess", "co", "copay", "copayment", "payment",
  "fee", "fees", "charge", "charges", "exclusion", "exclusions", "excluded", "waiting", "surrender", "refund", "return", "discount", "ncd", "not", "no",
  "total", "totals", "value", "values", "bonus", "bonuses", "term", "period", "unknown", "na", "n", "a", "other", "others", "none", "nil", "tax", "gst", "loan"]);
/** Words that name no kind of benefit by themselves ("Benefits", "Cover", "Rider Benefit", "Sum Assured"). */
const GENERIC_BENEFIT_WORD = new Set(["benefit", "benefits", "cover", "covers", "coverage", "insurance", "insured", "assured", "assurance", "policy", "policies",
  "plan", "plans", "rider", "riders", "claim", "claims", "sum", "sums", "cash", "amount", "basic", "main", "additional", "optional", "supplementary", "the", "of", "and", "for"]);
/** Cover kinds a person's confirmed lines name that Home's list does not ("Maternity", "Annuity", "Dental"): each gets its own
 * card, in the order first seen. Allow-list: a label in letters (an apostrophe, "&", "/" or "-" allowed, up to 60
 * characters) with no word that makes it a premium, fee, share, exclusion, value or total, and at least one word of four
 * or more letters that names a kind ("Death of Life Insured's Spouse"); never "Other", "Benefits" or "Sum Assured". */
export function unlistedCoverKinds(categories: string[]): string[] {
  const listed = new Set<string>(COVERAGE_CATEGORIES);
  return [...new Set(categories.map((c) => c.trim()))].filter((c) => {
    if (listed.has(c) || !/^[A-Za-z][A-Za-z &'’/-]{1,59}$/.test(c)) return false;
    const words = c.toLowerCase().replace(/['’]s\b/g, "").split(/[^a-z]+/).filter(Boolean);
    return !words.some((w) => NOT_A_BENEFIT_KIND.has(w)) && words.some((w) => w.length >= 4 && !GENERIC_BENEFIT_WORD.has(w));
  });
}

/** The kinds of plan Home has no tile for, by the words documents print for each. */
const UNLISTED_PLAN_KINDS = [/\b(?:maternity|pregnan\w*|childbirth)\b/i, /\bdental\b/i, /\b(?:vision|optical)\b/i, /\b(?:annuit(?:y|ies)|pension|retirement)\b/i];
/** Whether an unlisted cover kind is the policy's own kind, as its document types the policy: "Pregnancy Complications" on
 * a policy typed "Maternity". Such a line keeps its own card even when the policy also has a listed tile, or Home would name
 * a maternity plan only by its hospital cash (TE2 round 150 #2). Only these kinds of plan: the type is free text, so any
 * other shared word ("Trip" Cancellation on a "Single Trip Travel" plan, "Life" Event Option on "Term Life") would stand a
 * part of a listed tile as a cover of its own (Critic on #1431). */
export function isPolicyOwnKind(category: string, policyType: string | null | undefined): boolean {
  return !!policyType && UNLISTED_PLAN_KINDS.some((kind) => kind.test(category) && kind.test(policyType));
}

/** Home's tile for a whole policy of one kind, by the type its document gives it: "Travel", "Annual travel insurance",
 * "Private motor car", "Home contents". A travel or car policy whose lines are named only by its benefits ("Overseas medical
 * expenses", "Own damage") was carded under one of them while Travel stood under the gaps (TE2 rounds 163 and 164 #2). Only
 * a type that is nothing but that kind: "Travel and Personal Accident" or "Travel agent liability" gives none, and neither
 * does "Home Protection", which pays off a home loan on death (Critic). */
const PLAN_WORD = String.raw`(?:insurance|assurance|policy|plan|cover(?:age)?)`;
const PLAN_TILES: [RegExp, string][] = [
  [new RegExp(String.raw`^(?:(?:annual|single[- ]trip|multi[- ]trip|family|individual|personal|group|overseas|international)\s+)*travel(?:\s+(?:annual|single[- ]trip|multi[- ]trip|protection|${PLAN_WORD}))*$`, "i"), "Travel"],
  [new RegExp(String.raw`^(?:(?:private|personal|comprehensive)\s+)*(?:motor|car|motor\s?cycle|automobile)(?:\s+(?:car|vehicle|cycle|${PLAN_WORD}))*$`, "i"), "Motor"],
  [new RegExp(String.raw`^(?:home|household|homeowners?)(?:\s+(?:and\s+)?(?:contents?|${PLAN_WORD}))*$`, "i"), "Home"],
];
export function planTileOf(policyType: string | null | undefined): string | null {
  const type = (policyType ?? "").replace(/\s+/g, " ").trim();
  return PLAN_TILES.find(([re]) => re.test(type))?.[1] ?? null;
}

/** Letters that carry no separate accent mark to take off, written as documents print them without accents. */
const PLAIN_LETTER: Record<string, string> = { "đ": "d", "ð": "d", "ø": "o", "ł": "l", "ß": "ss", "æ": "ae", "œ": "oe", "þ": "th", "ı": "i" };

/** A person's name as its words, lower-cased and sorted, for comparing two printings of it. An accented letter is the
 * letter under the accent, because insurers print "JOSE GARCIA" for José García. Before, every accented letter became a
 * space: "José García" was "a garc jos", so it never matched "Jose Garcia", "Trần Thị Hằng" and "Trần Thị Hồng" were both
 * "h n ng th tr" (two people read as one), and a name in another script was empty and matched no one, itself included.
 * A plain a-z name comes out exactly as before. */
export function normalizePersonName(value: string) {
  return value
    .normalize("NFKD")
    // Only an accent on a Latin, Greek or Cyrillic letter is taken off. The marks of other scripts (the vowel signs of
    // Devanagari or Thai, Arabic marks) are part of the name: without them "राम" and "रमा" were one name (Critic).
    .replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu, "$1")
    .toLowerCase()
    .replace(/[đðøłßæœþı]/g, (letter) => PLAIN_LETTER[letter] ?? letter)
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

/** Whether two printings of a name carry different accents on the same word: "Thu" and "Thư", "Hạnh" and "Hành" are
 * different names that print alike once their accents are taken off. A word accented on one side only is the usual
 * unaccented printing ("JOSE GARCIA" for "José García") only when that whole side is printed without any accent. Beside
 * accented words of its own, a plain word is plain on purpose: in "Nguyễn Thị Lan" the "Lan" is not "Lân" (Test engineer
 * on #1372: such a name was linked, as an exact match, to the profile of someone else). */
export function nameAccentsConflict(a: string, b: string): boolean {
  const read = (value: string) => {
    const words = new Map<string, Set<string>>();
    let accents = false;
    for (const word of value.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)) {
      const plain = normalizePersonName(word);
      if (!plain) continue;
      if (plain.normalize("NFC") !== word) accents = true;
      words.set(plain, (words.get(plain) ?? new Set()).add(word));
    }
    return { words, accents };
  };
  const ra = read(a), rb = read(b);
  // A side with no accent anywhere says nothing about accents.
  if (!ra.accents || !rb.accents) return false;
  for (const [plain, forms] of ra.words) {
    const other = rb.words.get(plain);
    if (other && ![...forms].some((form) => other.has(form))) return true;
  }
  return false;
}

/** Two printed names that are one person's: written the same once case and spacing are set aside, or the same name once
 * accents are off with no accent of one contradicting the other. Used to pick a person among those one document names:
 * "Nguyễn Thị Thu" and "Nguyễn Thị Thư" on one schedule are two people, each with her own cover (Test engineer on #1372). */
export function samePrintedPerson(a: string, b: string): boolean {
  return normalizePersonName(a) === normalizePersonName(b) && !nameAccentsConflict(a, b);
}
/** A printed name as it is written: case, spacing and word order set aside, accents kept. */
export function nameAsWritten(value: string): string {
  return value.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).sort().join(" ");
}

/** A cover line's category, from the reader's category and the line's own printed words (its evidence and notes, never
 * the product's name): a benefit the line itself ties to an accident ("Accident medical expenses: up to S$3,000 per
 * accident", "Outpatient treatment following an accident", "Dental treatment due to accident") is personal accident
 * cover, never Outpatient, which Home reads as GP and clinic visits for illness (TE2 round 110 #1 and on #1289). Where the
 * care is given (a clinic, a GP, A&E) does not change that; any word of illness does ("for illness or accident",
 * "injury or disease"), and a line with no accident tie keeps the reader's category (Critic on #1289: a real outpatient
 * benefit, or a plan merely named "Accident...", is never moved). "Accident and emergency" names a department, not a tie. */
const ACCIDENT_TIED = /\bper\s+accident\b|\baccident(?:al)?\s+medical\b|\b(?:resulting\s+from|caused\s+by|arising\s+(?:out\s+)?(?:of|from)|due\s+to|following)\s+(?:an?\s+|the\s+)?(?:accident(?:al)?(?:\s+injur(?:y|ies))?|injur(?:y|ies))\b/i;
const A_AND_E = /\baccident\s*(?:and|&)\s*emergency\b/gi;
const ILLNESS = /\b(?:illness(?:es)?|sickness|sick|disease|medical\s+conditions?|ailments?|maternity|pregnan\w*|mental|psychiatr\w*|vaccin\w*|screening|health\s+checks?)\b/i;
/** The accident joined to another cause ("injury or flu", "an accident or infection", "flu or injury"): the line may pay for
 * that cause too, so it stays where the reader put it (Critic on #1289; fail-safe: the line is still shown, under Outpatient). */
const OTHER_CAUSE = /\b(?:accident(?:al)?(?:\s+injur(?:y|ies))?|injur(?:y|ies))\s*(?:or|and|\/|&)\s*(?!(?:an?\s+|the\s+)?(?:accident|injur))\w|\b(?!(?:accident|injur|an?|the)\b)\w+\s*(?:or|\/)\s*(?:an?\s+|the\s+)?(?:accident|injur)/i;
export function lineCoverageCategory(category: string, ...lineTexts: (string | null | undefined)[]) {
  const c = normalizeCoverageCategory(category);
  if (c !== "Outpatient") return c;
  const t = lineTexts.filter(Boolean).join(" ").replace(A_AND_E, "A&E");
  return ACCIDENT_TIED.test(t) && !ILLNESS.test(t) && !OTHER_CAUSE.test(t) ? "Personal Accident" : c;
}
/** An outpatient line that names nothing but one treatment ("Outpatient kidney dialysis", "Outpatient cancer treatment") is
 * that treatment's cover: Home's Outpatient card reads as GP, clinic and specialist visits, and offered "Can I claim for a GP
 * visit?" for it (TE2 round 183). The line's whole label must be the treatment; any other word ("consultations", "including")
 * leaves it Outpatient. Only for what Home and Coverage show: the stored category, which claims read, stays. */
const DIALYSIS = /\b(?:(?:kidney|renal|peritoneal)\s+)?(?:ha?emo[\s-]?)?dialysis\b/gi;
const CANCER_CARE = /\b(?:cancer(?:\s+drugs?)?(?:\s+(?:treatments?|therap(?:y|ies)))?|chemo[\s-]?therapy|radio[\s-]?therapy|radiation\s+therapy|immuno[\s-]?therapy)\b/gi;
const TREATMENT_FILL = /\b(?:out-?\s?patient|treatments?|benefits?|cover|for|and|or|of|the|limit|as\s+charged)\b/gi;
const AMOUNT_WORDS = /\b(?:up\s+to|max(?:imum)?|we\s+pay|per|an?|each|every|(?:policy\s+)?(?:month|year)(?:['’]s)?|monthly|annual(?:ly)?|yearly)\b/gi;
const AMOUNT = /(?:[A-Z]{0,3}\p{Sc}|\b[A-Z]{2,3}\s)?\s?\d[\d,]*(?:\.\d+)?/gu;
/** Outpatient cover beside the treatment ("Outpatient, kidney dialysis"), not the treatment's own word. */
const OUTPATIENT_TOO = /\bout-?\s?patient\b\s*(?:[,;/&+]|and\b|or\b)/i;
export const TREATMENT_KINDS = ["Kidney dialysis", "Cancer treatment", "Kidney dialysis and cancer treatment"];
export function outpatientTreatment(...lineTexts: (string | null | undefined)[]): string | null {
  for (const text of lineTexts) {
    const whole = (text ?? "").trim(), label = whole.split(/[:\t|\n\d]|\p{Sc}|\s[-\u2013\u2014]\s/u)[0];
    // Or the whole of a line with one amount: "Up to S$3,000 a month for outpatient cancer treatment".
    for (const words of [label, (whole.match(AMOUNT) ?? []).length === 1 ? whole.replace(AMOUNT, " ") : ""]) {
      const said = words.replace(AMOUNT_WORDS, " ");
      const dialysis = said.search(DIALYSIS) >= 0, cancer = said.search(CANCER_CARE) >= 0;
      if (!dialysis && !cancer || OUTPATIENT_TOO.test(said) || /\p{L}/u.test(said.replace(DIALYSIS, " ").replace(CANCER_CARE, " ").replace(TREATMENT_FILL, " "))) continue;
      return dialysis && cancer ? TREATMENT_KINDS[2] : dialysis ? TREATMENT_KINDS[0] : TREATMENT_KINDS[1];
    }
  }
  return null;
}
/** The category Home and Coverage show a stored line under. */
export const shownCategory = (category: string, ...lineTexts: (string | null | undefined)[]) =>
  normalizeCoverageCategory(category) === "Outpatient" ? outpatientTreatment(...lineTexts) ?? category : category;
export function normalizeCoverageCategory(value: string) {
  const v = value.toLowerCase();
  if (/hospital.*cash|daily.*hospital.*cash|cash.*hospital/.test(v)) return "Hospital Cash";
  if (/hospital|medical shield|integrated shield/.test(v)) return "Hospitalisation";
  if (/early.*critical|critical.*early|living care plus/.test(v)) return "Early Critical Illness";
  if (/critical|living care/.test(v)) return "Critical Illness";
  if (/total.*permanent|\btpd\b/.test(v)) return "Total Permanent Disability";
  if (/personal accident|accident/.test(v)) return "Personal Accident";
  if (/disability income/.test(v)) return "Disability Income";
  if (/outpatient/.test(v)) return "Outpatient";
  if (/careshield|long.?term care/.test(v)) return "Long-term Care";
  if (/travel/.test(v)) return "Travel";
  if (/home|contents/.test(v)) return "Home";
  // "car" as a word: "Care", "ElderCare" or "Life Care Plus" is never motor cover.
  if (/motor|\bcars?\b|\b(?:private|commercial|goods) vehicles?\b/.test(v)) return "Motor";
  if (/investment|\bilp\b/.test(v)) return "Investment";
  if (/saving|endowment/.test(v)) return "Savings";
  if (/death|term life|whole life|joint life|group term life/.test(v)) return "Death";
  // A cover filed under its plan's kind ("Life", "Life Assurance", "Basic Life Cover", "Term Assurance") pays on death: off
  // the extraction's list, it was kept as "Life" and never counted, so a person's death cover showed as not covered (TE2
  // round 49 #2). Only a label that is nothing but the life kind: "Life Care", "Lifetime" or "PRUlife" stay as they are.
  if (/^(?:(?:basic|group|term|personal) )?life(?: (?:cover|coverage|insurance|assurance|benefit|sum (?:assured|insured)))?$|^term (?:assurance|insurance)$/.test(v.trim())) return "Death";
  return value.trim() || "Other";
}

export function annualisePremium(amount: number, frequency?: string | null) {
  const f = (frequency ?? "").toLowerCase();
  // "Bulanan" is Malay for monthly and "Tahunan" for yearly (Critic R263).
  if (/fortnight/.test(f)) return amount * 26;
  if (/month|bulanan/.test(f)) return amount * 12;
  if (/quarter/.test(f)) return amount * 4;
  if (/semi|half.?year|6 month/.test(f)) return amount * 2;
  if (/week/.test(f)) return amount * 52;
  if (/year|annual/.test(f)) return amount;
  return amount;
}

export function monthlyEquivalent(amount: number, frequency?: string | null) {
  return annualisePremium(amount, frequency) / 12;
}
