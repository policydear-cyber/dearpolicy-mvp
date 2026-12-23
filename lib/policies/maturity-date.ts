/** Whether a policy's last printed date is its maturity: the page prints that same date under a maturity label ("Maturity
 * Date: 1 July 2034", "Date of maturity", "Matures on", "Maturity Benefit: S$60,000 on 1 July 2034"). An endowment or a
 * savings plan then matures on that day, which Home and Life stages say, never only "Cover until" (TE2 round 98 #2). A
 * maturity label that is conditional, past-tense of another plan, or names a different date is not taken. Pure. */
import { printedDateMatches } from "@/lib/documents/evidence";

/** The label right before the date: "Maturity Date:", "Date of maturity", "matures on", or a maturity benefit's figure then
 * "on" ("Maturity Benefit: S$60,000 on"). Nothing else may stand between the label and the date (Critic on PR 1243: "No
 * maturity value. Cover ends 1 July 2034" was read as a maturity). */
const MATURITY_LABEL = /\b(?:(?:maturity|matured?)(?:\s+(?:date|day))?|date\s+of\s+maturity|matures?(?:\s+on)?|maturity\s+(?:benefit|value|payout|amount|sum)\s*[:\-\u2013]?\s*(?:S\$|SGD|\$|US\$)?\s*\d[\d,]*(?:\.\d{1,2})?\s+(?:on|at))\s*[:\-\u2013]?\s*(?:on\s*)?$/i;
/** A sentence that only explains maturity, or says there is none, not this plan's own date. */
const NOT_THIS_PLAN = /\b(?:if|when|unless|before|early|surrender|example|illustrat\w*|may|would|could|no|nil|not|without|zero|n\/a|none)\b/i;

export function printedMaturityOn(texts: string[], iso: string | null | undefined): boolean {
  if (!iso) return false;
  for (const text of texts) {
    const lines = String(text ?? "").split("\n");
    for (const [i, line] of lines.entries()) {
      for (const d of printedDateMatches(line)) {
        if (d.iso !== iso) continue;
        // The label before the date on its line, or on the line above when the date starts its own line.
        // Only the sentence the date is in (an earlier sentence on the line never leads).
        const lead = (line.slice(0, d.index).trim() ? line.slice(Math.max(0, d.index - 80), d.index) : (lines[i - 1] ?? "")).split(/[.;!?](?=\s)/).pop() ?? "";
        // A maturity figure of zero is none ("Maturity benefit S$0 on <date>"; Critic LOW).
        if (MATURITY_LABEL.test(lead) && !NOT_THIS_PLAN.test(lead) && !/(?<![\d,.])0(?:\.0+)?\s+(?:on|at)\s*$/i.test(lead)) return true;
      }
    }
  }
  return false;
}
