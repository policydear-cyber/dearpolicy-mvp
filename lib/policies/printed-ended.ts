/**
 * Whether an insurer's page states, as a fact, that the policy itself has ended or matured: "The policy has now ended.",
 * "Your plan matured on 1 March 2016.", "The maturity payout of S$38,450.00 was paid to you on 01/03/2016." (TE2 round 107
 * #2: an endowment whose maturity letter says it ended stayed "Death: Covered" on Home and asked "Renewed?").
 *
 * Every policy stays in force until something on file says otherwise (DC, 31 Oct): a printed end date alone never ends
 * it. This is that something, printed by the insurer, as the household's "I didn't renew it" is the household's word. So:
 * - only a sentence whose subject is this/the/your policy, plan or contract, as a fact ("has ended", "has matured",
 *   "matured on"), never a future or a condition ("will end", "If the policy has matured…", "Upon maturity…");
 * - or the policy's maturity payout, benefit or value printed as paid ("was paid", "has been credited");
 * - never a rider's, benefit's or add-on's end, and never on a page that also says the policy remains in force, cover
 *   continues, or it was reinstated.
 * Pure; no I/O. The sentences found are returned as printed, so a card can quote them.
 */
export type PrintedEnd = { sentences: string[]; matured: boolean };

const ENDED = /\b(?:this|the|your)\s+(?:policy|plan|contract)\s+(?:has\s+(?:now\s+)?(?:been\s+)?|had\s+|was\s+|is\s+now\s+)?(?:ended|matured|fully\s+matured)\b/i;
const PAID = /\b(?:(?:the|your)\s+)?maturity\s+(?:payout|pay-?out|benefit|value|proceeds|amount|sum|claim)\b(?:[^.;]|\.(?=\d)){0,80}?\b(?:was|were|has\s+been|have\s+been)\s+(?:paid|credited|disbursed|settled)\b/i;
const CONDITIONAL = /\b(?:if|when|whenever|once|should|unless|upon|until|in\s+the\s+event|will|would|shall|may|might|can|could|expected)\b/i;
const PART = /\b(?:riders?|supplementary|add-?on|optional\s+benefits?|additional\s+benefits?)\b/i;
const STILL_ON = /\b(?:remains?|continues?|stays?|is\s+still)\s+in\s+force\b|\bcover\s+(?:continues|remains)\b|\b(?:was|has\s+been|is\s+now)\s+reinstated\b|\breinstated\s+with\s+effect\b/i;
/** "no cover continues", "cover will not continue": the policy ended, said the other way round. */
const NO_COVER_ON = /\bno\s+(?:further\s+)?cover\s+continues\b/i;

export function printedPolicyEnd(pages: { page: number; text: string }[]): PrintedEnd | null {
  const flat = pages.map((p) => p.text.replace(/\s+/g, " "));
  if (flat.some((t) => STILL_ON.test(t.replace(NO_COVER_ON, "")))) return null;
  // A page headed for a rider or an add-on is about that part, whatever its sentence calls it.
  const heading = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  if (heading.some((l) => PART.test(l))) return null;
  // Lines are cut apart (a heading or a "Policy No.:" line is never part of a sentence), except a line wrapped mid-sentence.
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const found: string[] = [];
  let matured = false;
  for (const sentence of sentences) {
    const m = ENDED.exec(sentence) ?? PAID.exec(sentence);
    if (!m) continue;
    const before = sentence.slice(0, m.index).trim();
    // The policy (or its maturity payout) is the subject: nothing before it but a lead-in ending in "that", a comma or a
    // colon ("We are pleased to confirm that…", "Dear Mr Lim,"). "Your son's plan under this policy has ended" is not it.
    if (before && !/(?:\bthat|[,:])$/i.test(before)) continue;
    if (CONDITIONAL.test(sentence) || PART.test(sentence)) continue;
    if (sentence.length > 240) continue;
    found.push(sentence);
    if (/matur/i.test(m[0])) matured = true;
  }
  return found.length ? { sentences: [...new Set(found)], matured } : null;
}

/** For SQL: pages worth reading with printedPolicyEnd (a cheap first pass; the rule above decides). */
export const PRINTED_END_SQL = "(policy|plan|contract)[[:space:]]+(has[[:space:]]+|had[[:space:]]+|was[[:space:]]+|is[[:space:]]+now[[:space:]]+)?(now[[:space:]]+)?(been[[:space:]]+)?(fully[[:space:]]+)?(ended|matured)|maturity[[:space:]]+(payout|pay-?out|benefit|value|proceeds|amount|sum|claim)";
