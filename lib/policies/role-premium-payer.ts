/** A group certificate that prices each covered role on its own line ("Employee premium: paid by the employer" over "Spouse
 * premium: S$612.00 a year, deducted from salary") says the employer pays the employee's own premium, even though the
 * document as a whole names a second payer (premiumPayer then says nothing; TE2 round 116 #2: the employee's plan sat under
 * "Not counted in the total" as if a premium were missing).
 *
 * The employer pays THIS person's premium only when:
 * - one line, and only one line, prices the employee's (member's, staff's) own premium, and it says plainly that the employer
 *   or company pays it in full, with nothing after the payer (no "except", "until", "partly", figure or second clause);
 * - the document prints this person as that employee ("Employee: Jason Lim", "Insured Member: Jason Lim", "Jason Lim (employee)"),
 *   by their whole name;
 * - no one else is printed as the employee.
 * Another role's line (a spouse's or child's premium, its figure or salary deduction) is that person's and never decides
 * the employee's. Pure; any insurer, any names. */
const ROLE = String.raw`(?:employee|member|staff|principal\s+member|main\s+member)`;
const ROLE_PREMIUM_LINE = new RegExp(String.raw`^[^\S\n]*(?:the[^\S\n]+)?(${ROLE})(?:['’]s)?[^\S\n]+(?:own[^\S\n]+)?premium\b`, "i");
const ROLE_EMPLOYER_LINE = new RegExp(String.raw`^[^\S\n]*(?:the[^\S\n]+)?${ROLE}(?:['’]s)?[^\S\n]+(?:own[^\S\n]+)?premium[^\S\n]*(?:[:\-\u2013]|[^\S\n]+is)[^\S\n]*(?:(?:fully|entirely|wholly)[^\S\n]+)?(?:paid|borne|funded)[^\S\n]+(?:in[^\S\n]+full[^\S\n]+|fully[^\S\n]+)?by[^\S\n]+(?:the[^\S\n]+|your[^\S\n]+)?(?:employer|company)[^\S\n]*\.?[^\S\n]*$`, "i");
const HEDGED_EMPLOYER = /\b(?:employer|company)\b[^\n]{0,80}?\b(?:pays?|paid|bears?|borne|funds?|funded|covers?)\b|\b(?:pays?|paid|borne|funded)\b[^\n]{0,40}?\bby\s+(?:the\s+|your\s+)?(?:employer|company)\b/i;
const EMPLOYER_HEDGE_WORD = /\b(?:only|first|until|till|probation\w*|subject|during|unless|except|partly|partially|part|portion|share[sd]?|when|if|while|provided|years?|months?|not|half|percent|per\s+cent|up\s+to|caps?|capped|maximum|max)\b|\d\s*%/i;
const ROLE_LABEL = new RegExp(String.raw`(?:^|\n|\t| {2})[^\S\n\t]*(?:insured[^\S\n\t]+)?(${ROLE})(?:[^\S\n\t]+name)?[^\S\n\t]*[:\-\u2013]?[^\S\n\t]*(\p{Lu}[^\t\n]{1,80})`, "giu");
/** A relationship printed with an entry ("Amy Lim (Spouse)", "Relationship to employee: Spouse" on the next line) says that
 * entry is a dependant, not the employee (Critic, PR 1296). */
const DEPENDANT_WORD = /\b(?:spouse|wife|husband|partner|child(?:ren)?|son|daughter|depend[ae]nts?|relationship)\b/i;

const ROLE_LABEL_START = new RegExp(String.raw`^[^\S\n]*(?:insured[^\S\n]+)?${ROLE}(?:[^\S\n]+name)?[^\S\n]*[:\-\u2013]`, "iu");
const ROLE_AFTER_NAME = new RegExp(String.raw`(?:^|\n|\t| {2})[^\S\n]*(\p{Lu}[^()\t\n:]{1,60}?)[^\S\n]*\((?:the[^\S\n]+)?(${ROLE})\)`, "giu");
/** The role a label or a priced line names: an "Employee premium" line is matched only by an employee (or staff) entry, a
 * "Member premium" line only by a member entry, so an "Insured Member: <name>" entry, which can be any family member, never
 * stands in for the employee (Critic, PR 1296). */
const roleKind = (r: string) => (/member/i.test(r) ? "member" : "employee");
/** A detail line under an entry that ties it to a dependant ("Relationship: Wife", "Category: Dependant", "Spouse of Jason"). */
/** Another person's entry ("Spouse: Michelle Lim", "Michelle Lim (spouse): up to S$40,000"): it ends this entry's details. */
const OTHER_ENTRY = /^[^\S\n]*(?:(?:spouse|wife|husband|partner|child|son|daughter|depend[ae]nts?)(?:[^\S\n]+name)?[^\S\n]*[:\-\u2013][^\S\n]*\p{L}|\p{Lu}[^()\t\n:]{1,60}?[^\S\n]*\((?:the[^\S\n]+)?(?:spouse|wife|husband|partner|child|son|daughter|depend[ae]nts?|employee|member|staff)\))/iu;
const words = (s: string) => s.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}'’]+/u).filter(Boolean);
const TITLE = /^(?:mr|mrs|ms|miss|mdm|madam|dr|mx)$/;

/** The people a document prints as the employee: the words after the label, titles dropped. */
function printedAsRole(text: string, kind: string): string[][] | null {
  const out: string[][] = [];
  for (const m of text.matchAll(ROLE_LABEL)) {
    if (roleKind(m[1]) !== kind) continue;
    // A relationship in the entry or on one of its next three detail lines: a dependant printed as the member, so who the
    // employee is is unclear. Another person's entry ("Spouse: Michelle Lim") or a premium line ends the entry's details.
    if (DEPENDANT_WORD.test(m[2])) return null;
    for (const line of text.slice((m.index ?? 0) + m[0].length).split("\n").slice(1, 4)) {
      if (OTHER_ENTRY.test(line) || /\bpremium\b/i.test(line) || ROLE_LABEL_START.test(line)) break;
      if (DEPENDANT_WORD.test(line)) return null;
    }
    const value = words(m[2].split(/\s[-–—|]\s|[,;(|\t]| {2}/)[0]);
    while (value.length > 2 && TITLE.test(value[0])) value.shift();
    if (value.length >= 2 && value[0] !== "premium") out.push(value);
  }
  // "Jason Teo Kai Wen (employee): up to S$40,000" (TE2 on PR 1296).
  for (const m of text.matchAll(ROLE_AFTER_NAME)) {
    if (roleKind(m[2]) !== kind) continue;
    const value = words(m[1]);
    while (value.length > 2 && TITLE.test(value[0])) value.shift();
    if (value.length >= 2) out.push(value);
  }
  return out;
}

/** "employer" when the document says the employer pays this person's own premium as their role's line, by the rules above. */
export function rolePremiumPayer(text: string, personNames: string[]): "employer" | null {
  const lines = String(text ?? "").split(/\n+/);
  const priced = lines.filter((l) => ROLE_PREMIUM_LINE.test(l));
  if (priced.length !== 1 || !ROLE_EMPLOYER_LINE.test(priced[0])) return null;
  // A condition written on another line ("The employer pays the employee premium for the first year only") is a
  // qualifier on that line: nothing is said (Critic LOW, PR 1296).
  if (lines.some((l) => l !== priced[0] && HEDGED_EMPLOYER.test(l) && EMPLOYER_HEDGE_WORD.test(l))) return null;
  const printed = printedAsRole(String(text ?? ""), roleKind(ROLE_PREMIUM_LINE.exec(priced[0])?.[1] ?? ""));
  if (!printed) return null;
  const named = (names: string[]) => names.map(words).filter((n) => n.length >= 2)
    .some((n) => printed.some((v) => v.length >= n.length && n.every((w, i) => v[i] === w) && (v.length === n.length || /^(?:nric|id|no|number|staff|member)$/.test(v[n.length]))));
  if (!named(personNames)) return null;
  // One employee only: a second person printed as the employee may be the one the line is about.
  if (new Set(printed.map((v) => v.join(" "))).size > 1) return null;
  return "employer";
}
