/**
 * A loan taken against a policy, as the insurer's letter says: "You have a policy loan of S$3,000.00 on this policy. … Any
 * payout will be reduced by the loan and the interest." Coverage listed that policy's maturity and death benefits with no
 * word of it (TE2 round 167 #2). The letter is quoted on the policy's cover; nothing is taken off any figure.
 *
 * Whole sentences of a closed shape only. The latest letter about the loan is the one read: where it says the loan is
 * repaid, or cannot be read, nothing is said.
 */
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterBody, letterSentences } from "@/lib/policies/letter-body";
import { letterIsFor } from "@/lib/policies/letter-person";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayText } from "@/lib/policies/policy-dates";

const DAY = PRINTED_DATE.replace(/^\(/, "(?:"), MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)(?<sum>\d[\d,]*(?:\.\d{1,2})?)`;
const ON_IT = String.raw`(?:\s+(?:on|against|under|from)\s+(?:this|your|the)\s+(?:policy|plan))?`, AS_AT = String.raw`(?:,?\s+(?:as\s+(?:at|of|on)|on)\s+${DAY})?`;
const OWES = [
  String.raw`(?:you\s+have|there\s+is|you\s+owe)\s+(?:a|an)\s+(?:outstanding\s+)?policy\s+loan\s+(?:balance\s+)?of\s+${MONEY}(?:\s+outstanding)?${ON_IT}${AS_AT}`,
  String.raw`(?:you\s+have|there\s+is|you\s+owe)\s+a\s+loan\s+of\s+${MONEY}\s+(?:on|against|under|from)\s+(?:this|your|the)\s+(?:policy|plan)${AS_AT}`,
  String.raw`(?:your|the)\s+(?:outstanding\s+)?policy\s+loan(?:\s+(?:balance|outstanding|amount))?\s+(?:is|stands\s+at)\s+${MONEY}${AS_AT}`,
  String.raw`(?:outstanding\s+)?(?:policy\s+loan(?:\s+(?:balance|outstanding|owed))?|loan\s+(?:balance|outstanding|owed))(?:\s*\(?(?:as\s+(?:at|of|on)|on)\s+${DAY}\)?)?\s*:\s*${MONEY}${AS_AT}`,
  // "You owe S$6,250.00 on your policy loan.", "The amount owed on your policy loan is S$6,250.00 as at …" (TE2 round 197).
  String.raw`you\s+(?:now\s+|still\s+)?owe\s+${MONEY}\s+on\s+(?:this|your|the)\s+policy\s+loan${AS_AT}`,
  String.raw`(?:the\s+)?(?:total\s+)?(?:amount|balance)\s+(?:owed|owing|outstanding|due)?\s*(?:on|of)\s+(?:this|your|the)\s+policy\s+loan\s+(?:is|was)\s+${MONEY}${AS_AT}`,
].map((s) => new RegExp(`^${s}[.]?$`, "iu"));
const ON_POLICY = /\bpolicy\s+loan\b|\bloan\b.*\b(?:policy|plan)\b/iu;
const OTHER_LOAN = /\b(?:home|mortgage|housing|hdb|property|car|vehicle|motor|study|student|education|bank|business|personal|renovation)\s+loans?\b|\bmortgage\b/iu;
/** Paid back, wrong, or only an offer. */
const NOT_OWED = /\b(?:now\s+(?:zero|nil)|(?:has|have|had)\s+(?:now\s+)?been\s+(?:fully\s+)?(?:repaid|settled|cleared|paid)|(?:fully|now)\s+(?:repaid|settled|paid)|(?:was|is|were)\s+(?:now\s+)?(?:fully\s+)?(?:repaid|closed|settled|cleared|written\s+off)|written\s+off|(?:is|are|if|once|when)\b[^.]*\bapproved|no\s+(?:policy\s+)?loan|no\s+longer|nothing\s+(?:is\s+)?ow(?:ed|ing)|in\s+error|by\s+mistake|disregard|quotation|illustrat\w*|for\s+example|not\s+(?:yet\s+)?(?:been\s+)?(?:approved|paid\s+out))\b|\b(?:may|can|could)\s+(?:borrow|take|apply)\b/iu;

/** The letter that says what is owed, whole, or null. Two different loans say nothing. Pure. */
export function policyLoanOf(pages: { text: string }[]): string[] | null {
  const said = pages.flatMap((p) => letterSentences(p.text));
  if (said.some((s) => NOT_OWED.test(s))) return null;
  const owes = said.flatMap((s) => { const sum = OWES.map((re) => re.exec(s)?.groups?.sum).find(Boolean); return sum && Number(sum.replace(/,/g, "")) > 0 ? [{ s, sum: Number(sum.replace(/,/g, "")) }] : []; });
  if (new Set(owes.map((o) => o.sum)).size !== 1) return null;
  // "Loan balance on 1 December 2026: S$300,000.00" names no policy: read only in a letter that speaks of a loan on the policy, and
  // never beside a home or car loan. A sentence that says "policy loan" stands by itself (Critic on #1602).
  if (!owes.some((o) => ON_POLICY.test(o.s)) && (said.some((s) => OTHER_LOAN.test(s)) || !said.some((s) => ON_POLICY.test(s)))) return null;
  // The whole letter is quoted, so no term of the loan is dropped ("If you do not pay, your cover will end on 31/12/2026.").
  const body = letterBody(pages);
  return body?.includes(owes[0].s) ? body : null;
}

type Cover = { coverKey: string; policyNumber: string | null; riderOf?: string | null; notInForce?: string | null; source: { documentId: string } };
/** What the latest letter about a loan on a policy says, by cover key, for one person's own covers (never a rider's card). */
export async function policyLoanNotes(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string> = new Set()): Promise<Map<string, string>> {
  const out = new Map<string, string>(), covers = person.covers.filter((c) => !c.notInForce && !c.riderOf && (normalizedIdentifier(c.policyNumber) ?? "").length >= 5);
  if (!covers.length) return out;
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "other", "annual_statement"], "loan"))
    // A letter with no printed day can be the latest, so it is read as such.
    .filter((d) => letterIsFor(d.pages, person.name, shared.has(normalizedIdentifier(d.policy_number) ?? ""))).sort((a, b) => (b.day ?? Infinity) === (a.day ?? Infinity) ? 0 : (b.day ?? Infinity) - (a.day ?? Infinity));
  for (const c of covers) {
    const latest = letters.find((d) => normalizedIdentifier(d.policy_number) === normalizedIdentifier(c.policyNumber) && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer));
    const said = latest ? policyLoanOf(latest.pages) : null;
    if (said) out.set(c.coverKey, `The insurer’s letter${latest!.day == null ? "" : ` of ${dayText(latest!.day)}`} says: ${said.map((s) => `“${s.replace(/[.]$/, "")}.”`).join(" ")}`);
  }
  return out;
}
