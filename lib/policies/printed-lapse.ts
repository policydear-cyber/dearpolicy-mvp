/**
 * Whether a document prints that the policy itself lapsed, with no later reinstatement and no word that it is still in
 * force (TE2 round 37 #1 and #3). One rule for Premiums (the premium is left out of the total) and Coverage (the cover's
 * card says it may no longer be in force):
 * - printedStatus finds a lapse the document states ("This policy lapsed on 1 March 2026 due to non-payment");
 * - the sentence must say this/the/your policy lapsed on the date found, as a fact, not a condition ("If the policy
 *   lapsed…"), and its subject is the policy, plan, contract or cover, never a rider, benefit, supplementary or add-on ("Rider lapsed on 1 May 2026. The basic plan remains in force." is not the policy lapsing);
 * - no page may say the policy remains in force, and a reinstatement printed on or after the lapse date overrides it;
 * - in a file that prints several policy numbers, the lapse is only the policy whose number its page prints (lapseIsFor).
 * Pure; no I/O.
 */
import { printedReinstatement, printedStatus } from "@/lib/chat/policy-status";
import { normalizedIdentifier } from "@/lib/policies/document-name";

const POLICY_LAPSED = /\b(?:this|the|your)\s+(?:policy|plan|contract|cover(?:age)?)\s+(?:has\s+)?lapsed\b/i;
const STILL_IN_FORCE = /\b(?:remains?|continues?|stays?|is\s+still)\s+in\s+force\b/i;
const PART_OF_POLICY = /\b(?:riders?|benefits?|supplementary|add-?on)\b/i;
const PART_AFTER = /\b(?:in\s+respect\s+of|for|as\s+(?:regards|to)|only|in\s+relation\s+to)\s+(?:(?:the|its|your|this|any|each)\s+)?(?:(?!and\b)[\w'-]+\s+){0,3}?(?:riders?|benefits?|supplementary|add-?on)\b/i;
const CONDITIONAL = /\b(?:if|when|whenever|once|should|unless|in\s+the\s+event)\b/i;

/** The status a cover of such a document carries (TableRow.notInForce), as a schedule's status column would print it. */
export const LAPSED_STATUS = "Lapsed";

/** `policyNumber`: set when the document prints more than one policy number (an annual statement listing several
 * policies): the one number printed on the page of the lapse sentence, normalised. The lapse is then that policy's only. */
/** The status a cover of such a document carries (TableRow.notInForce): the words its document prints, "lapsed on
 * 1 March 2026", so the card quotes what is printed. */
export const lapsedStatus = (lapse: PrintedLapse) => lapse.printed ? `lapsed on ${lapse.printed}` : "lapsed";

export type PrintedLapse = { date: string | null; printed: string | null; page: number | null; policyNumber: string | null;
  /** The text of the page that prints the lapse, for telling whose it is (lapseIsFor). */ pageText: string };

const POLICY_NUMBER = /\b(?:policy|contract|certificate|plan|membership|member)\s*(?:no\.?|number|num\.?|#)\s*[:.]?\s*([A-Z0-9][A-Z0-9\-\/]{2,})/gi;
const numbersIn = (text: string) => new Set([...text.matchAll(POLICY_NUMBER)].map((m) => normalizedIdentifier(m[1])).filter((n): n is string => !!n));

/** Whether a lapse found by printedPolicyLapse is this record's or cover's: always, in a document of one policy; in a
 * document of several, only for the policy number printed beside the lapse (TE2 #965: a two-policy file). */
export function lapseIsFor(lapse: PrintedLapse | null, policyNumber: string | null | undefined, documentNumbers: (string | null | undefined)[] = []): boolean {
  if (!lapse) return false;
  const own = normalizedIdentifier(policyNumber ?? "");
  if (lapse.policyNumber) return own === lapse.policyNumber;
  // Whatever the label ("Contract no.", "Certificate No."): when the document's own records or covers carry more than one
  // policy number, the lapse is this one's only when its number, and no other of them, is printed on the lapse's page
  // (TE2 #965). Otherwise whose it is is not known: nothing is said to have lapsed.
  const numbers = new Set([own, ...documentNumbers.map((n) => normalizedIdentifier(n ?? ""))].filter((n) => n.length >= 3));
  if (numbers.size <= 1) return true;
  const page = normalizedIdentifier(lapse.pageText);
  const printed = [...numbers].filter((n) => page.includes(n));
  return !!own && printed.length === 1 && printed[0] === own;
}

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
  // A file of several policies: the lapse belongs to the one number printed on its page; when that page prints none or
  // several, whose it is is not known and nothing is said to have lapsed.
  const home = pages.find((p) => said.test(p.text.replace(/\n(?=[ \t]*[a-z])/g, " ")));
  const all = new Set(pages.flatMap((p) => [...numbersIn(p.text)]));
  if (all.size <= 1) return { date: status.date, printed: status.printed, page: status.page, policyNumber: null, pageText: home?.text ?? "" };
  const here = home ? [...numbersIn(home.text)] : [];
  if (here.length !== 1) return null;
  return { date: status.date, printed: status.printed, page: status.page, policyNumber: here[0], pageText: home?.text ?? "" };
}
