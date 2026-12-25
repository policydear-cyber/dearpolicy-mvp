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
import { letterIsFor } from "@/lib/policies/letter-person";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayText } from "@/lib/policies/policy-dates";

const DAY = PRINTED_DATE.replace(/^\(/, "(?:"), MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)(?<sum>\d[\d,]*(?:\.\d{1,2})?)`;
const ON_IT = String.raw`(?:\s+(?:on|against|under|from)\s+(?:this|your|the)\s+(?:policy|plan))?`, AS_AT = String.raw`(?:,?\s+as\s+(?:at|of|on)\s+${DAY})?`;
const OWES = [
  String.raw`(?:you\s+have|there\s+is|you\s+owe)\s+(?:a|an)\s+(?:outstanding\s+)?policy\s+loan\s+(?:balance\s+)?of\s+${MONEY}(?:\s+outstanding)?${ON_IT}${AS_AT}`,
  String.raw`(?:you\s+have|there\s+is|you\s+owe)\s+a\s+loan\s+of\s+${MONEY}\s+(?:on|against|under|from)\s+(?:this|your|the)\s+(?:policy|plan)${AS_AT}`,
  String.raw`(?:your|the)\s+(?:outstanding\s+)?policy\s+loan(?:\s+(?:balance|outstanding|amount))?\s+(?:is|stands\s+at)\s+${MONEY}${AS_AT}`,
  String.raw`(?:outstanding\s+)?policy\s+loan(?:\s+(?:balance|outstanding|owed))?(?:\s*\(?as\s+(?:at|of|on)\s+${DAY}\)?)?\s*:\s*${MONEY}${AS_AT}`,
].map((s) => new RegExp(`^${s}[.]?$`, "iu"));
const LOAN = String.raw`(?:the|this|your|any)\s+(?:outstanding\s+)?(?:policy\s+)?loan(?:\s+(?:balance|amount))?(?:,?\s+(?:and|plus|with|including)\s+(?:(?:the|any|its|all)\s+)?(?:unpaid\s+|accrued\s+|outstanding\s+)?interest)?(?:\s+(?:owed|still\s+owed|outstanding))?`;
const PAYOUT = String.raw`(?:any|the|all|your)\s+(?:payouts?|claims?|benefits?|(?:policy|claim)\s+(?:proceeds|payouts?|payments?)|proceeds|amount\s+(?:we\s+pay|payable)|death\s+benefit|maturity\s+benefit)(?:\s+(?:from|under|on)\s+(?:this|your|the)\s+(?:policy|plan))?`;
const REDUCES = [String.raw`${PAYOUT}\s+(?:will\s+be|is|are)\s+reduced\s+by\s+${LOAN}`, String.raw`(?:we\s+will\s+(?:deduct|take)\s+${LOAN}|${LOAN}\s+will\s+be\s+(?:deducted|taken))\s+(?:off\s+|from\s+)${PAYOUT}`].map((s) => new RegExp(`^${s}[.]?$`, "iu"));
/** Paid back, wrong, or only an offer. */
const NOT_OWED = /\b(?:(?:has|have|had)\s+(?:now\s+)?been\s+(?:fully\s+)?(?:repaid|settled|cleared|paid)|(?:fully|now)\s+(?:repaid|settled|paid)|no\s+(?:policy\s+)?loan|no\s+longer|nothing\s+(?:is\s+)?ow(?:ed|ing)|in\s+error|by\s+mistake|disregard|quotation|illustrat\w*|for\s+example|not\s+(?:yet\s+)?(?:been\s+)?(?:approved|paid\s+out))\b|\b(?:may|can|could)\s+(?:borrow|take|apply)\b/iu;
const ABOUT_IT = /\b(?:loans?|interest|repay\w*|owed|payouts?|laps\w*)\b/iu, NOTHING_OWED_ON_IT = /\b(?:any\s+questions?|please\s+(?:call|contact)|call\s+us|contact\s+us)\b/iu;
const sentencesOf = (text: string) => text.replace(/(?<!\n)\n(?=[ \t]*(?:\p{Ll}|\p{Sc}|[A-Z]{1,3}\p{Sc}\d|\d))/gu, " ").split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The sentences that say what is owed and that a payout is less for it, or null. Two different loans say nothing. Pure. */
export function policyLoanOf(pages: { text: string }[]): string[] | null {
  const said = pages.flatMap((p) => sentencesOf(p.text));
  if (said.some((s) => NOT_OWED.test(s))) return null;
  const owes = said.flatMap((s) => { const sum = OWES.map((re) => re.exec(s)?.groups?.sum).find(Boolean); return sum && Number(sum.replace(/,/g, "")) > 0 ? [{ s, sum: Number(sum.replace(/,/g, "")) }] : []; });
  if (new Set(owes.map((o) => o.sum)).size !== 1) return null;
  // Every other sentence about the loan is quoted with it, so no term of it is dropped.
  const from = said.findIndex((s) => /^dear\b/i.test(s)) + 1, about = said.slice(from).filter((s) => s !== owes[0].s && !(owes.some((o) => o.s === s)) && ABOUT_IT.test(s) && !NOTHING_OWED_ON_IT.test(s) && (/[.!]$/.test(s) || REDUCES.some((re) => re.test(s))));
  return about.length > 4 ? null : [owes[0].s, ...about];
}

type Cover = { coverKey: string; policyNumber: string | null; riderOf?: string | null; notInForce?: string | null; source: { documentId: string } };
/** What the latest letter about a loan on a policy says, by cover key, for one person's own covers (never a rider's card). */
export async function policyLoanNotes(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string> = new Set()): Promise<Map<string, string>> {
  const out = new Map<string, string>(), covers = person.covers.filter((c) => !c.notInForce && !c.riderOf && (normalizedIdentifier(c.policyNumber) ?? "").length >= 5);
  if (!covers.length) return out;
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "other", "annual_statement"], "policy loan|loan[^.]{0,40}(this|your|the) (policy|plan)"))
    // A letter with no printed day can be the latest, so it is read as such.
    .filter((d) => letterIsFor(d.pages, person.name, shared.has(normalizedIdentifier(d.policy_number) ?? ""))).sort((a, b) => (b.day ?? Infinity) === (a.day ?? Infinity) ? 0 : (b.day ?? Infinity) - (a.day ?? Infinity));
  for (const c of covers) {
    const latest = letters.find((d) => normalizedIdentifier(d.policy_number) === normalizedIdentifier(c.policyNumber) && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer));
    const said = latest ? policyLoanOf(latest.pages) : null;
    if (said) out.set(c.coverKey, `The insurer’s letter${latest!.day == null ? "" : ` of ${dayText(latest!.day)}`} says: ${said.map((s) => `“${s.replace(/[.]$/, "")}.”`).join(" ")}`);
  }
  return out;
}
