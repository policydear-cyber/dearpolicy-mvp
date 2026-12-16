/**
 * Whether a document prints that the policy itself lapsed, with no later reinstatement and no word that it is still in
 * force (TE2 round 37 #1 and #3). One rule for Premiums (the premium is left out of the total) and Coverage (the cover's
 * card says it may no longer be in force):
 * - printedStatus finds a lapse the document states ("This policy lapsed on 1 March 2026 due to non-payment");
 * - the sentence must name this/the/your policy, plan, contract or cover as what lapsed, never a rider, benefit,
 *   supplementary or add-on ("Rider lapsed on 1 May 2026. The basic plan remains in force." is not the policy lapsing);
 * - no page may say the policy remains in force, and a reinstatement printed on or after the lapse date overrides it.
 * Pure; no I/O.
 */
import { printedReinstatement, printedStatus } from "@/lib/chat/policy-status";

const POLICY_LAPSED = /\b(?:this|the|your)\s+(?:policy|plan|contract|cover(?:age)?)\s+(?:has\s+)?lapsed\b/i;
const STILL_IN_FORCE = /\b(?:remains?|continues?|stays?|is\s+still)\s+in\s+force\b/i;
const PART_OF_POLICY = /\b(?:riders?|benefits?|supplementary|add-?on)\b/i;

/** The status a cover of such a document carries (TableRow.notInForce), as a schedule's status column would print it. */
export const LAPSED_STATUS = "Lapsed";

export type PrintedLapse = { date: string | null; printed: string | null; page: number | null };

export function printedPolicyLapse(pages: { page: number; text: string }[]): PrintedLapse | null {
  if (!pages.length) return null;
  const status = printedStatus(pages, null, "9999-12-31");
  if (status.state !== "lapsed") return null;
  // The sentence that says what lapsed, cut at line breaks as well as sentence ends: the words of a heading or benefit row
  // on the lines above ("Inpatient Hospital Benefit") are not part of it.
  const sentences = pages.flatMap((p) => p.text.split(/\n|(?<=[.!?])\s+/)).filter((x) => /\blapsed\b/i.test(x));
  if (!sentences.some((x) => POLICY_LAPSED.test(x) && !PART_OF_POLICY.test(x))) return null;
  if (pages.some((p) => STILL_IN_FORCE.test(p.text))) return null;
  const back = printedReinstatement(pages);
  if (back && status.date && back.iso >= status.date) return null;
  return { date: status.date, printed: status.printed, page: status.page };
}
