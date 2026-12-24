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

/** Cover kinds a person's confirmed lines name that Home's list does not ("Maternity", "Annuity"): each gets its own card,
 * in the order first seen. Only a kind written in letters; "Other" (a line with no kind) is never one. */
export function unlistedCoverKinds(categories: string[]): string[] {
  const listed = new Set<string>(COVERAGE_CATEGORIES);
  return [...new Set(categories.map((c) => c.trim()))].filter((c) => !listed.has(c) && c !== "Other" && /^[A-Za-z][A-Za-z &'’/-]{1,40}$/.test(c));
}

export function normalizePersonName(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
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
