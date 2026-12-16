/**
 * Whether a document prints that the policy itself lapsed, with no later reinstatement and no word that it is still in
 * force (TE2 round 37 #1 and #3). One rule for Premiums (the premium is left out of the total) and Coverage (the cover's
 * card says it may no longer be in force):
 * - printedStatus finds a lapse the document states ("This policy lapsed on 1 March 2026 due to non-payment");
 * - the sentence must say this/the/your policy lapsed on the date found, as a fact, not a condition ("If the policy
 *   lapsed…"), and its subject is the policy, plan, contract or cover, never a rider, benefit, supplementary or add-on ("Rider lapsed on 1 May 2026. The basic plan remains in force." is not the policy lapsing);
 * - no page may say the policy remains in force, and a reinstatement printed on or after the lapse date overrides it.
 * Pure; no I/O.
 */
import { printedReinstatement, printedStatus } from "@/lib/chat/policy-status";

const POLICY_LAPSED = /\b(?:this|the|your)\s+(?:policy|plan|contract|cover(?:age)?)\s+(?:has\s+)?lapsed\b/i;
const STILL_IN_FORCE = /\b(?:remains?|continues?|stays?|is\s+still)\s+in\s+force\b/i;
const PART_OF_POLICY = /\b(?:riders?|benefits?|supplementary|add-?on)\b/i;
const PART_AFTER = /\b(?:in\s+respect\s+of|for|as\s+regards|only|in\s+relation\s+to)\s+(?:(?:the|its|your|this|any|each)\s+)?(?:[\w'-]+\s+){0,2}?(?:riders?|benefits?|supplementary|add-?on)\b/i;
const CONDITIONAL = /\b(?:if|when|whenever|once|should|unless|in\s+the\s+event)\b/i;

/** The status a cover of such a document carries (TableRow.notInForce), as a schedule's status column would print it. */
export const LAPSED_STATUS = "Lapsed";

export type PrintedLapse = { date: string | null; printed: string | null; page: number | null };

export function printedPolicyLapse(pages: { page: number; text: string }[]): PrintedLapse | null {
  if (!pages.length) return null;
  const status = printedStatus(pages, null, "9999-12-31");
  if (status.state !== "lapsed") return null;
  // The sentence that says the policy itself lapsed on the date printedStatus found ("This policy lapsed on 1 March
  // 2026"): its subject is this/the/your policy, plan, contract or cover, never a rider, benefit, supplementary or add-on,
  // and it is no condition of the terms ("If the policy lapsed on ... you must reapply"; Critic #965/#969). Lines are cut
  // apart, except a line wrapped mid-sentence (the next line starts in lower case), so a heading or benefit row above it
  // ("Inpatient Hospital Benefit") is never part of it.
  if (!status.printed) return null;
  const said = new RegExp(POLICY_LAPSED.source + String.raw`\s+on\s+` + status.printed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, String.raw`\s+`), "i");
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/));
  const stated = sentences.find((x) => said.test(x));
  // What lapsed is said before "lapsed", or after it as "in respect of / for / only" a rider or benefit; "...and all
  // benefits ceased" after it is the lapse's effect, not what lapsed (TE2 #965).
  if (!stated) return null;
  const at = stated.search(said), before = stated.slice(0, at), after = stated.slice(at + stated.match(said)![0].length);
  if (PART_OF_POLICY.test(before) || PART_AFTER.test(after) || CONDITIONAL.test(before)) return null;
  if (pages.some((p) => STILL_IN_FORCE.test(p.text))) return null;
  const back = printedReinstatement(pages);
  if (back && status.date && back.iso >= status.date) return null;
  return { date: status.date, printed: status.printed, page: status.page };
}
