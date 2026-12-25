/**
 * What is left of a policy's yearly limit after a claim, as the insurer's letter says: "Your remaining annual limit is
 * S$241,800.00 until 28/02/2027." Coverage said "Up to S$250,000 a year" and nothing else (TE2 round 168). The letter is
 * quoted whole on that policy's card; the limit stays as the schedule prints it and nothing is worked out.
 *
 * It holds for one policy year only: the letter must fall in the period its cover prints, a printed last day must not have
 * passed, and it must be the latest letter about the policy: any later one may have used some of it.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterBody } from "@/lib/policies/letter-body";
import { letterIsFor } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const DATE = PRINTED_DATE.replace(/^\(/, "(?<until>"), MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)\d[\d,]*(?:\.\d{1,2})?`;
const YEARLY = String.raw`(?:annual|yearly|overall(?:\s+annual)?|policy[\s-]year)`, YEAR = String.raw`(?:\s+(?:for|in|of)\s+(?:this|the|your)\s+(?:current\s+)?policy\s+year|\s+this\s+(?:policy\s+)?year)`;
/** One benefit's own limit: "You have S$3,380.00 left for vet fees until 14/03/2027." (TE2 round 180). The letter is quoted
 * whole, so it says which. Never money still to be paid, nor a limit that runs for life. */
const NAMED = String.raw`(?:(?!(?:lifetime|premiums?|payments?|pay|loans?|instal\w*|arrears|settlement|credit|card|you|missed|reminder|cooling|grace|notice|the|your|a)\b)[\p{L}&/-]+\s+){1,5}`,
  ONLY_NAMED = String.raw`(?:(?!(?:lifetime|premiums?|payments?|pay|loans?|instal\w*|arrears|settlement|credit|card|you|missed|reminder|cooling|grace|notice|the|your|a|until|till|to|if)\b)[\p{L}&/-]+)(?:\s+(?!(?:until|till|up|to|for|in|of|if|lifetime)\b)[\p{L}&/-]+){0,4}`;
const LAST = String.raw`(?:,?\s+(?:until|till|up\s+to|to)\s+(?:the\s+)?${DATE})?`;
const LEFT = [
  String.raw`(?:your|the)\s+remaining\s+${YEARLY}\s+limit${YEAR}?\s+(?:is|is\s+now)\s+${MONEY}${YEAR}?${LAST}`,
  String.raw`(?:your|the)\s+remaining\s+limit${YEAR}\s+(?:is|is\s+now)\s+${MONEY}${LAST}`,
  String.raw`(?:you\s+(?:now\s+)?have|there\s+is)\s+${MONEY}\s+(?:left|remaining)\s+(?:of|on|in|under)\s+your\s+${YEARLY}\s+limit${YEAR}?${LAST}`,
  String.raw`${MONEY}\s+(?:of|on)\s+your\s+${YEARLY}\s+limit\s+(?:is\s+left|remains)${YEAR}?${LAST}`,
  String.raw`(?:remaining|balance)\s+${YEARLY}\s+limit${YEAR}?\s*:\s*${MONEY}${LAST}`,
  String.raw`(?:your|the)\s+remaining\s+${NAMED}limit${YEAR}?\s+(?:is|is\s+now)\s+${MONEY}${YEAR}?${LAST}`,
  String.raw`(?:your|the)\s+remaining\s+limit\s+for\s+${NAMED}(?:is|is\s+now)\s+${MONEY}${YEAR}?${LAST}`,
  String.raw`(?:you\s+(?:now\s+|still\s+)?have|there\s+is)\s+${MONEY}\s+(?:left|remaining)\s+(?:for|of|on|in|under)\s+(?:your\s+|the\s+)?${NAMED}limit${YEAR}?${LAST}`,
  String.raw`(?:you\s+(?:now\s+|still\s+)?have|there\s+is)\s+${MONEY}\s+(?:left|remaining)\s+for\s+(?:your\s+)?${ONLY_NAMED}${YEAR}?${LAST}`,
  String.raw`you\s+have\s+(?:now\s+)?used\s+${MONEY}\s+of\s+(?:your|the)\s+${MONEY}\s+(?:${NAMED})?limit(?:\s+this\s+(?:policy\s+)?year|${YEAR})?${LAST}`,
  String.raw`you\s+(?:now\s+|still\s+)?have\s+(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:${NAMED})?(?:visits?|sessions?|treatments?|consultations?)|(?!(?:working|calendar|business|full|more|free)\b)${NAMED}days?)\s+(?:left|remaining)(?:\s+this\s+(?:policy\s+)?year|${YEAR})?${LAST}`,
].map((s) => new RegExp(`^${s}[.]?$`, "iu"));
/** Not yet a fact, or taken back. */
const NOT_A_FACT = /\b(?:if|unless|once|estimat\w*|would|may|pending|proposed|for\s+example|illustrat\w*|in\s+error|by\s+mistake|disregard|ignore|appeal\w*|riders?)\b/iu;

/** The whole letter where one sentence says what is left of the yearly limit, with that limit's last day if printed. Pure. */
export function limitLeftOf(pages: { text: string }[]): { words: string[]; until: number | null } | null {
  const body = letterBody(pages);
  if (!body || body.some((s) => NOT_A_FACT.test(s))) return null;
  const left = body.flatMap((s) => { const m = LEFT.map((re) => re.exec(s)).find(Boolean); return m ? [dayOf(m.groups?.until)] : []; });
  // Two limits in one letter are both in the quote; two last days leave unknown when it is over.
  return left.length && new Set(left).size === 1 ? { words: body, until: left[0] } : null;
}

/** An income claim paid at less than the policy's own benefit: "We will pay you S$3,200.00 a month ... This is 80% of your monthly
 * income benefit because you still earn part of your income." Coverage gave the schedule's S$4,000 a month and nothing else
 * (TE2 round 184). The schedule's sum stays; the letter is quoted whole. It says what is paid, as a fact, and that it is less. */
const EACH = String.raw`(?:a|per|each|every)\s+(?:month|week)`, TO = DATE.replace("until", "to");
const INCOME = String.raw`(?:(?:full|usual|maximum)\s+)?(?:(?:monthly|weekly)\s+)?(?:(?:disability|income|disability\s+income|income\s+protection)\s+)?benefit`;
const PAYS = new RegExp(String.raw`^(?:from\s+${PRINTED_DATE},?\s+)?we\s+(?:will\s+(?:now\s+)?(?:pay|continue\s+(?:to\s+pay|paying))|are\s+(?:now\s+)?paying|have\s+started\s+(?:to\s+pay|paying))\s+you\s+${MONEY}\s+${EACH}\b(?:[^.]|\.(?=\d))*?(?:\s(?:until|to)\s+${TO})?\s*[.]?$`, "iu");
const LESS = [
  String.raw`(?:this|it|that)\s+is\s+(?<share>\d{1,2}(?:\.\d+)?)\s?%\s+of\s+your\s+${INCOME}(?:\s+(?:because|as|since)\b[^.]*)?`,
  String.raw`(?:this|it|that)\s+is\s+(?:less|lower)\s+than\s+your\s+${INCOME}(?:\s+(?:because|as|since)\b[^.]*)?`,
  String.raw`(?:your|the)\s+${INCOME}\s+(?:is|has\s+been)\s+(?:now\s+)?reduced\s+(?:from\s+${MONEY}(?:\s+${EACH})?\s+)?to\s+${MONEY}(?:\s+${EACH})?(?:\s+(?:because|as|since)\b[^.]*)?`,
].map((s) => new RegExp(`^${s}[.]?$`, "iu"));
const TAKEN_BACK = /\b(?:estimat\w*|pending|proposed|for\s+example|illustrat\w*|in\s+error|by\s+mistake|disregard|ignore|appeal\w*|riders?|declin\w*|no\s+longer|(?:have|has)\s+(?:stopped|ended))\b/iu;
export function incomePaidLessOf(pages: { text: string }[]): { words: string[]; until: number | null } | null {
  const body = letterBody(pages, 7);
  if (!body || body.some((s) => TAKEN_BACK.test(s))) return null;
  const pays = body.map((s) => PAYS.exec(s)).filter((m) => m != null);
  return pays.length === 1 && body.some((s) => LESS.some((re) => re.test(s))) ? { words: body, until: dayOf(pays[0].groups?.to) } : null;
}

type Cover = { coverKey: string; policyNumber: string | null; riderOf?: string | null; notInForce?: string | null; startDate: string | null; endDate: string | null; source: { documentId: string } };
/** What the latest claim letter says is left of the year's limit, by cover key, for one person's own covers. Said only where
 * the policy is one card, since which of two the limit belongs to is not known. */
export async function limitLeftNotes(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string>, today: number): Promise<Map<string, string>> {
  const out = new Map<string, string>(), covers = person.covers.filter((c) => !c.notInForce && !c.riderOf && (normalizedIdentifier(c.policyNumber) ?? "").length >= 5);
  if (!covers.length) return out;
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "other", "renewal_statement", "claim_decision", "claim_receipt"], null, 40))
    // A letter with no printed day can't be placed in a policy year, and may be the latest: it stops an earlier one.
    .filter((d) => letterIsFor(d.pages, person.name, shared.has(normalizedIdentifier(d.policy_number) ?? ""))).sort((a, b) => (b.day ?? Infinity) === (a.day ?? Infinity) ? 0 : (b.day ?? Infinity) - (a.day ?? Infinity));
  for (const c of covers) {
    const number = normalizedIdentifier(c.policyNumber);
    if (covers.filter((x) => normalizedIdentifier(x.policyNumber) === number).length !== 1) continue;
    const latest = letters.find((d) => normalizedIdentifier(d.policy_number) === number && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer));
    const income = latest?.day != null && latest.day <= today ? incomePaidLessOf(latest.pages) : null;
    if (income) {
      const from = dayOf(c.startDate?.slice(0, 10)), to = dayOf(c.endDate?.slice(0, 10));
      if (!(income.until != null && income.until < today) && !(from != null && latest!.day! < from) && !(to != null && to < today)) out.set(c.coverKey, `The insurer’s letter of ${dayText(latest!.day!)} says: “${income.words.join(" ")}”`);
      continue;
    }
    const said = latest?.day != null ? limitLeftOf(latest.pages) : null, from = dayOf(c.startDate?.slice(0, 10)), to = dayOf(c.endDate?.slice(0, 10));
    if (!said || latest!.day! > today || (said.until != null && said.until < today)) continue;
    // One policy year: the cover's own printed period, no longer than a year, holds both the letter and today.
    const inYear = from != null && to != null && to - from <= 366 && latest!.day! >= from && latest!.day! <= to && today <= to;
    if (!inYear && !(said.until != null && said.until - latest!.day! <= 366 && (from == null || latest!.day! >= from))) continue;
    out.set(c.coverKey, `The insurer’s letter of ${dayText(latest!.day!)} says: “${said.words.join(" ")}”`);
  }
  return out;
}
