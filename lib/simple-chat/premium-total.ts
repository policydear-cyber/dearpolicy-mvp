/** A question that asks what the household pays a year ("each year", "per year", "annual", "in total") and is answered
 * with premium cards gets each person's yearly total as the Payments page counts it: the same computation
 * (lib/policies/counted-premiums.ts), so chat and Payments never give two answers. Live 15 Dec: "How much do we pay in
 * premiums each year?" got eleven premium cards, many monthly, and the words "they are not added into a yearly total",
 * while Payments showed S$4,520.16 and S$7,190.88 a year. The server adds; the model never does. */
import type { AnswerStatement } from "@/components/answer-cards";
import { formatMoney } from "@/lib/format/currency";
import type { CountedPremiums } from "@/lib/policies/counted-premiums";
import type { ClaimPerson } from "@/lib/claims/person";

/** The question asks for a figure over a year, or a total. */
export const ASKS_YEARLY = /\b(?:per|a|each|every)\s+(?:year|annum)\b|\byearly\b|\bannual(?:ly)?\b|\bp\.a\.|\btotal\b|\baltogether\b|\bin\s+all\b|\badd(?:ed)?\s+(?:it\s+|them\s+|these\s+)?up\b/i;

export const YEARLY_TOTAL_ID = "premium-yearly-total";

/** The yearly-total cards for the people whose premium cards the answer shows, in the order they first appear. `count`
 * gives a person's premiums as Payments counts them (null when it cannot be read: then no card for that person). A total
 * is given only in one stated currency and above zero; whatever the total leaves out is said under it, in Payments' words. */
export async function yearlyPremiumStatements(statements: readonly AnswerStatement[], message: string, family: readonly ClaimPerson[],
  sameName: (a: string, b: string) => boolean, count: (member: ClaimPerson) => Promise<CountedPremiums | null>): Promise<AnswerStatement[]> {
  if (!ASKS_YEARLY.test(message)) return [];
  const charged = statements.filter((s) => s.amount && (s as { charged?: true }).charged && s.personName);
  const people = [...new Set(charged.map((s) => s.personName!))];
  const out: AnswerStatement[] = [];
  for (const name of people) {
    const member = family.find((f) => sameName(f.display_name, name));
    if (!member) continue;
    const counted = await count(member).catch(() => null);
    if (!counted || counted.annual == null || !counted.currency || !(counted.annual > 0)) continue;
    const text = "Total premiums a year, as counted on the Payments page.";
    const notes = [counted.note, counted.oneOff.length ? `One-off premiums (${[...new Set(counted.oneOff.map((i) => i.product_name ?? i.insurer ?? "one policy"))].join(", ")}) are not in it.` : null].filter((x): x is string => !!x);
    out.push({
      id: `${YEARLY_TOTAL_ID}-${out.length + 1}`, kind: "calculation", text, fullText: text, personName: name,
      amount: { text: formatMoney(Math.round(counted.annual * 100) / 100, counted.currency), currencyResolved: true, illustration: false },
      basis: notes.join(" ") || null, conditions: [], asOf: null, source: null, group: null, charged: true,
    } as AnswerStatement);
  }
  return out;
}
