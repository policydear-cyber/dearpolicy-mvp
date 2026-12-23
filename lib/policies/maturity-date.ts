/** Whether a policy's last printed date is its maturity: the page prints that same date under a maturity label ("Maturity
 * Date: 1 July 2034", "Date of maturity", "Matures on", "Maturity Benefit: S$60,000 on 1 July 2034"). An endowment or a
 * savings plan then matures on that day, which Home and Life stages say, never only "Cover until" (TE2 round 98 #2). A
 * maturity label that is conditional, past-tense of another plan, or names a different date is not taken. Pure. */
import { printedDateMatches } from "@/lib/documents/evidence";

const MATURITY_LABEL = /\b(?:maturity(?:\s+(?:date|benefit|value|payout|amount|sum))?|date\s+of\s+maturity|matures?(?:\s+on)?)\b[^\n]{0,60}$/i;
/** A sentence that only explains maturity, not this plan's own date. */
const NOT_THIS_PLAN = /\b(?:if|when|unless|before|early|surrender|example|illustrat\w*|may|would|could)\b/i;

export function printedMaturityOn(texts: string[], iso: string | null | undefined): boolean {
  if (!iso) return false;
  for (const text of texts) {
    const lines = String(text ?? "").split("\n");
    for (const [i, line] of lines.entries()) {
      for (const d of printedDateMatches(line)) {
        if (d.iso !== iso) continue;
        // The label before the date on its line, or on the line above when the date starts its own line.
        const lead = line.slice(0, d.index).trim() ? line.slice(Math.max(0, d.index - 80), d.index) : (lines[i - 1] ?? "");
        if (MATURITY_LABEL.test(lead) && !NOT_THIS_PLAN.test(lead)) return true;
      }
    }
  }
  return false;
}
