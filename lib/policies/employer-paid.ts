/**
 * Does a document say the employer pays its premium? A group certificate often prints "Premium is paid by the employer."
 * Payments then has no premium to count, and asking the household to upload a schedule or receipt asks for paper that
 * does not exist (TE2 round 36, item 2). Only a plain statement counts:
 * - a sentence naming the premium (or contribution) as paid, borne, funded or payable by the employer, or "employer-paid";
 * - never one that says "not", "if", "unless", "except", "partly", "share", or speaks of a dependant, spouse or child,
 *   whose premium a group scheme often leaves to the employee;
 * - never a document that anywhere says a premium is paid by the employee, member, insured or "you", deducted from a
 *   salary, or names an employee contribution: who pays is then not one plain answer.
 * Unsure is false, and Payments says what it said before. Pure: no imports, no amounts.
 */
const PREMIUM = /\b(?:premiums?|contributions?)\b/i;
const BY_EMPLOYER = /\b(?:paid|borne|funded|payable|met)\s+(?:(?:in\s+full|fully|wholly|entirely)\s+)?by\s+(?:the\s+|your\s+|its\s+)?(?:employer|company)\b|\bemployer[\s-]+(?:paid|funded)\b|\bnon[\s-]?contributory\b/i;
const HEDGE = /\b(?:not|no|never|if|unless|except|excluding|partly|partially|part|share|shared|portion|balance|dependants?|dependents?|spouses?|child(?:ren)?|famil(?:y|ies)|optional|voluntary|top[\s-]?up)\b|n['’]t\b/i;
const OTHER_PAYER = /\b(?:paid|borne|funded|payable)\s+(?:(?:in\s+full|fully|wholly|entirely|partly|partially)\s+)?by\s+(?:the\s+|your\s+)?(?:employees?|members?|insured|staff|you|policyholder)\b|\bdeducted\s+from\s+(?:your\s+|the\s+)?(?:salary|pay|wages?)\b|\b(?:employee|member)['’]?s?\s+contributions?\b|\bco[\s-]?(?:payment\s+of\s+)?premiums?\b|\byou\s+pay\b/i;

/** The sentences of a page: split at full stops, semicolons and line ends. */
const sentences = (text: string) => text.split(/(?<=[.;!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** True when the pages say plainly, and only, that the employer pays the premium. */
export function employerPaysPremium(pages: readonly string[]): boolean {
  const all = pages.flatMap(sentences);
  if (all.some((s) => OTHER_PAYER.test(s))) return false;
  return all.some((s) => PREMIUM.test(s) && BY_EMPLOYER.test(s) && !HEDGE.test(s));
}
