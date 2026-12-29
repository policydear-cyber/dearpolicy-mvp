/**
 * A with-profits policy's yearly statement prints what it would pay on death with its bonuses ("Death benefit including
 * bonuses: S$83,250.00"), while Coverage showed only the schedule's sum with no word of it (TE2 round 163 #2). The line is
 * quoted on the policy's death cover, with the day it is as at. The cover's own figure and every total stay as they are.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterIsFor } from "@/lib/policies/letter-person";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\s?(?<sum>\d[\d,]*(?:\.\d{1,2})?)`;
const DAY = PRINTED_DATE.replace(/^\(/, "(?<date>");
const PAYS = String.raw`(?:(?:total|current)\s+)?(?:death\s+(?:benefit|cover|claim\s+value)|(?:amount|sum|benefit)\s+payable\s+on\s+death|(?:basic\s+)?sum\s+(?:assured|insured))`;
const BONUSES = String.raw`(?:including|inclusive\s+of|with|plus|and)\s+(?:(?:all|your|the|any|attaching|accumulated|accrued|declared|vested|reversionary|guaranteed)\s+)*bonus(?:es)?(?:\s+(?:to\s+date|added|declared))*`;
const AS_AT = String.raw`\s*[,(]?\s*(?:as\s+)?(?:at|of|on)\s+(?:the\s+)?`;
const IS_NOW = String.raw`,?\s*\b(?:(?:is|now\s+stands\s+at|stands\s+at)(?:\s+now)?|(?:has\s+)?(?:now\s+)?(?:gone\s+up|increased|risen)\s+to)`;
/** The whole line: what is paid on death with the bonuses, and one figure. "Projected", a rate or a condition leaves it out. */
const LINE = new RegExp(String.raw`^(?:(?:your|the)\s+)?${PAYS}\s*[,(]?\s*${BONUSES}\)?(?:${AS_AT}${DAY}\)?)?\s*(?::|\s-|\t|\||${IS_NOW})?\s*${MONEY}(?:${AS_AT}${DAY.replace("<date>", "<after>")}\)?)?\.?$`, "iu");
/** The whole of what is paid on death, with no word of bonuses on its own line ("Total payable on death at 31/10/2026:
 * S$48,420"; TE2 round 191 #7): said only when the statement's own lines add up to it, the sum assured plus the bonuses. */
const TOTAL_LINE = new RegExp(String.raw`^(?:total\s+(?:(?:amount|sum|benefit)\s+)?payable\s+(?:on|upon)\s+death|total\s+death\s+benefit)(?:${AS_AT}${DAY}\)?)?\s*(?::|\s-|\bis|\t|\|)?\s*${MONEY}(?:${AS_AT}${DAY.replace("<date>", "<after>")}\)?)?\.?$`, "iu");
const SUM_LINE = new RegExp(String.raw`^(?:basic\s+|your\s+)?sum\s+(?:assured|insured)(?:\s+on\s+death)?\s*(?::|\s-|\bis|\t|\|)?\s*${MONEY}\.?$`, "iu");
const BONUS_LINE = new RegExp(String.raw`^(?:(?:total|your|the|all|accumulated|accrued|attaching|declared|vested|reversionary|special|guaranteed)\s+)*bonus(?:es)?(?:\s+(?:added|declared|to\s+date|so\s+far|accumulated|attaching))*(?:${AS_AT}${DAY}\)?)?\s*(?::|\s-|\bis|\bare|\t|\|)?\s*${MONEY}\.?$`, "iu");
const figureOf = (line: string, shape: RegExp) => { const n = Number(shape.exec(line)?.groups?.sum?.replace(/,/g, "")); return n > 0 ? n : null; };
/** The sum assured and every bonus the page prints add up to `total`. */
function addsUp(lines: string[], total: number): boolean {
  const sums = new Set(lines.flatMap((l) => figureOf(l, SUM_LINE) ?? [])), bonuses = lines.flatMap((l) => figureOf(l, BONUS_LINE) ?? []);
  return sums.size === 1 && bonuses.length > 0 && Math.abs([...sums][0] + bonuses.reduce((a, b) => a + b, 0) - total) < 0.005;
}
const AS_AT_DAY = new RegExp(String.raw`\bas\s+(?:at|of|on)\s+(?:the\s+)?${PRINTED_DATE}`, "gi"), DATED = new RegExp(String.raw`\b(?:at|of|on)\s+(?:the\s+)?${PRINTED_DATE}`, "i");
/** A figure that may never be paid, or one for another day ("at maturity", "at age 65"), said by the lines above it. */
const NOT_TODAY = /\b(?:project\w*|illustrat\w*|estimat\w*|assum\w*|for\s+example|scenario|forecast|at\s+(?:maturity|age)|if|quotation|proposal|not\s+guaranteed\s+to)\b/i;
/** A line above that gives the figure to another person ("For your spouse"), or heads a made-up one ("Example"). */
const NOT_THEIRS = /^for\s+(?:your|the)\s+(?:spouse|wife|husband|partner|son|daughter|child(?:ren)?)\b|^(?:worked\s+)?example\s*:?$/i;
/** What takes from the figure or makes it less than a fact, wherever the letter says it: "Less policy loan: S$20,000.00",
 * "These figures are projected …", "payable only if you keep the policy until 2040" (Critic on #1503). "Future bonuses are
 * not guaranteed" is about other bonuses. */
const TAKES_FROM_IT = /\b(?:less|loans?|deduct\w*|reduc\w*|minus|owed|only\s+(?:if|when|payable)|payable\s+only|illustrat\w*|(?:this|these|the\s+above|above|figures?|amounts?|values?)\b[^.\n]*\b(?:project\w*|estimat\w*|not\s+guaranteed|may\s+(?:change|be\s+lower|differ)|draft|error)|(?:this|these|the\s+above)\b[^.\n]*\b(?:provided|if))\b/iu;
/** "No policy loan is outstanding.", "Policy loan: Nil": nothing is taken off. */
const NO_LOAN = /^(?:(?:there\s+is|you\s+have)\s+)?no\s+(?:outstanding\s+)?(?:policy\s+)?loans?(?:\s+(?:is|are)?\s*(?:outstanding|owed|on\s+(?:this|your)\s+policy))?[.]?$|^(?:outstanding\s+)?(?:policy\s+)?loans?(?:\s+(?:balance|outstanding))?\s*:\s*(?:nil|none|(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?)?0(?:\.0+)?)$/iu;

/** The line just above or below puts the figure in another year: a heading alone ("In 2040", "By 2040, on current rates:", "Policy anniversary
 * 2040", "Last year's figures"), or a sentence about the figure ("This is what you would get in 2040."). A sentence about a bonus, the next
 * statement or the policy's end is not one (Critic). */
const LATER_YEAR = /\b(20\d{2}|2[1-9]\d{2})\b/gu, OTHER_TIME = /\bcurrent\s+(?:bonus\s+)?rates?\b|\blast\s+year\b/iu;
const HEADING = /^(?:(?:by|in|at|from|on|year|policy\s+(?:year|anniversary)|anniversary|(?:values?|figures?|amounts?|position|benefits?)\s+(?:for|in|at|on|as\s+at)|last\s+year['\u2019]?s?|on\s+(?:our\s+)?current)\b[^.]{0,50}|\d{4})\s*:?$/iu;
const ABOUT_IT = /^(?:this|these|that|the\s+(?:above|figure|amount))\b|\bwould\s+(?:get|be|receive|pay)\b/iu;
const anotherTime = (l: string | undefined, year: number) => !!l && (HEADING.test(l) || ABOUT_IT.test(l)) && !/^(?:this|these)\s+bonus/iu.test(l) && (OTHER_TIME.test(l) || /\bwould\s+(?:get|be|receive|pay)\b/iu.test(l) || [...l.matchAll(LATER_YEAR)].some((m) => Number(m[1]) > year));

export type BonusLine = { sentence: string; amount: number; /** The day the figure is as at, when one is printed. */ day: number | null };

/** The one death benefit with bonuses a statement prints, or null: two different ones, or a projection, say nothing. Pure. */
export function bonusLineOf(pages: { page: number; text: string }[], today = singaporeDay(new Date())): BonusLine | null {
  const found = new Map<number, BonusLine>(), year = new Date(today * 86_400_000).getUTCFullYear();
  if (pages.some((p) => p.text.split(/\n/).some((l) => TAKES_FROM_IT.test(l) && !NO_LOAN.test(l) && !LINE.test(l.trim()) && !TOTAL_LINE.test(l.trim())))) return null;
  const days = new Set(pages.flatMap((p) => [...p.text.replace(/\s+/g, " ").matchAll(AS_AT_DAY)].flatMap((m) => dayOf(m[1]) ?? [])));
  for (const p of pages) {
    const lines = p.text.split("\n").map((l) => l.replace(/ +/g, " ").trim()).filter(Boolean);
    lines.forEach((line, i) => {
      const total = TOTAL_LINE.exec(line)?.groups, g = LINE.exec(line)?.groups ?? (total && addsUp(lines, Number(total.sum.replace(/,/g, ""))) ? total : undefined), amount = Number(g?.sum?.replace(/,/g, ""));
      if (!g || !(amount > 0) || [...lines.slice(0, 5), ...lines.slice(Math.max(0, i - 3), i)].some((l) => NOT_TODAY.test(l) || NOT_THEIRS.test(l))) return;
      const own = dayOf(g.date ?? g.after);
      if ((own ?? 0) > today || anotherTime(lines[i - 1], year) || anotherTime(lines[i + 1], year)) return;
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
export async function bonusStatements(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string> = new Set()): Promise<Map<string, string>> {
  const out = new Map<string, string>(), latest = new Map<string, number>();
  const covers = person.covers.filter((c) => c.policyNumber && c.sumInsured != null && !c.riderOf && !c.notInForce && PAYS_ON_DEATH(c));
  if (!covers.length) return out;
  for (const d of await noticesAbout(accountId, person.id, ["insurer_letter", "other", "annual_statement"], "bonus")) {
    const number = normalizedIdentifier(d.policy_number), said = bonusLineOf(d.pages);
    if (!said || !number || number.length < 5 || !letterIsFor(d.pages, person.name, shared.has(number))) continue;
    const own = covers.filter((c) => normalizedIdentifier(c.policyNumber) === number && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer));
    const day = said.day ?? d.day ?? -1;
    if (own.length !== 1 || own[0].source.documentId === d.id || said.amount <= own[0].sumInsured! || day < (latest.get(own[0].coverKey) ?? -1)) continue;
    latest.set(own[0].coverKey, day);
    const words = DATED.test(said.sentence) || said.day == null ? "" : `, as at ${dayText(said.day)}`;
    out.set(own[0].coverKey, `The insurer’s statement${d.day == null ? "" : ` of ${dayText(d.day)}`} says: “${said.sentence}”${words}${/[.]$/.test(said.sentence) && !words ? "" : "."}`);
  }
  return out;
}
