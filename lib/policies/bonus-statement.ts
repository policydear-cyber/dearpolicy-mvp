/**
 * A with-profits policy's yearly statement prints what it would pay on death with its bonuses ("Death benefit including
 * bonuses: S$83,250.00"), while Coverage showed only the schedule's sum with no word of it (TE2 round 163 #2). The line is
 * quoted on the policy's death cover, with the day it is as at. The cover's own figure and every total stay as they are.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { printsAnotherInsured } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\s?(?<sum>\d[\d,]*(?:\.\d{1,2})?)`;
const DAY = PRINTED_DATE.replace(/^\(/, "(?<date>");
const PAYS = String.raw`(?:(?:total|current)\s+)?(?:death\s+(?:benefit|cover|claim\s+value)|(?:amount|sum|benefit)\s+payable\s+on\s+death|(?:basic\s+)?sum\s+(?:assured|insured))`;
const BONUSES = String.raw`(?:including|inclusive\s+of|with|plus|and)\s+(?:(?:all|your|the|any|attaching|accumulated|accrued|declared|vested|reversionary|guaranteed)\s+)*bonus(?:es)?(?:\s+(?:to\s+date|added|declared))*`;
const AS_AT = String.raw`\s*[,(]?\s*as\s+(?:at|of|on)\s+(?:the\s+)?`;
/** The whole line: what is paid on death with the bonuses, and one figure. "Projected", a rate or a condition leaves it out. */
const LINE = new RegExp(String.raw`^${PAYS}\s*[,(]?\s*${BONUSES}\)?(?:${AS_AT}${DAY}\)?)?\s*(?::|\s-|\bis|\t|\|)?\s*${MONEY}(?:${AS_AT}${DAY.replace("<date>", "<after>")}\)?)?\.?$`, "iu");
const AS_AT_DAY = new RegExp(String.raw`\bas\s+(?:at|of|on)\s+(?:the\s+)?${PRINTED_DATE}`, "gi");
/** A figure that may never be paid, or one for another day ("at maturity", "at age 65"), said by the lines above it. */
const NOT_TODAY = /\b(?:project\w*|illustrat\w*|estimat\w*|assum\w*|for\s+example|scenario|forecast|at\s+(?:maturity|age)|if|quotation|proposal|not\s+guaranteed\s+to)\b/i;

export type BonusLine = { sentence: string; amount: number; /** The day the figure is as at, when one is printed. */ day: number | null };

/** The one death benefit with bonuses a statement prints, or null: two different ones, or a projection, say nothing. Pure. */
export function bonusLineOf(pages: { page: number; text: string }[]): BonusLine | null {
  const found = new Map<number, BonusLine>();
  const days = new Set(pages.flatMap((p) => [...p.text.replace(/\s+/g, " ").matchAll(AS_AT_DAY)].flatMap((m) => dayOf(m[1]) ?? [])));
  for (const p of pages) {
    const lines = p.text.split("\n").map((l) => l.replace(/ +/g, " ").trim()).filter(Boolean);
    lines.forEach((line, i) => {
      const g = LINE.exec(line)?.groups, amount = Number(g?.sum?.replace(/,/g, ""));
      if (!g || !(amount > 0) || [...lines.slice(0, 5), ...lines.slice(Math.max(0, i - 3), i)].some((l) => NOT_TODAY.test(l))) return;
      const own = dayOf(g.date ?? g.after);
      found.set(amount, { sentence: line.replace(/\s+/g, " "), amount, day: own ?? (days.size === 1 ? [...days][0] : null) });
    });
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

type Cover = { coverKey: string; cover: string; product: string; policyNumber: string | null; riderOf?: string | null; sumInsured: number | null; notInForce?: string | null; source: { documentId: string } };
/** A cover that pays the policy's sum on death, by its own label. */
const PAYS_ON_DEATH = (c: Cover) => ["Death", "Savings"].includes(normalizeCoverageCategory(c.cover)) || /\bwith[\s-]?profits\b/i.test(c.cover);

/** What a bonus statement says, by cover key, for one person's covers. The latest statement of a policy is the one said. Not
 * said where the policy has no one death cover here, or the cover already shows that sum or a higher one. `insurerOf`: the
 * insurer each document prints, since a number alone can be another insurer's. */
export async function bonusStatements(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>): Promise<Map<string, string>> {
  const out = new Map<string, string>(), latest = new Map<string, number>();
  const covers = person.covers.filter((c) => c.policyNumber && c.sumInsured != null && !c.riderOf && !c.notInForce && PAYS_ON_DEATH(c));
  if (!covers.length) return out;
  for (const d of await noticesAbout(accountId, person.id, ["insurer_letter", "other", "annual_statement"], "bonus")) {
    const number = normalizedIdentifier(d.policy_number), said = bonusLineOf(d.pages);
    if (!said || !number || number.length < 5 || printsAnotherInsured(d.pages, person.name)) continue;
    const own = covers.filter((c) => normalizedIdentifier(c.policyNumber) === number && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer));
    const day = said.day ?? d.day ?? -1;
    if (own.length !== 1 || own[0].source.documentId === d.id || said.amount <= own[0].sumInsured! || day < (latest.get(own[0].coverKey) ?? -1)) continue;
    latest.set(own[0].coverKey, day);
    const words = /\bas\s+(?:at|of|on)\b/i.test(said.sentence) || said.day == null ? "" : `, as at ${dayText(said.day)}`;
    out.set(own[0].coverKey, `The insurer’s statement${d.day == null ? "" : ` of ${dayText(d.day)}`} says: “${said.sentence}”${words}.`);
  }
  return out;
}
