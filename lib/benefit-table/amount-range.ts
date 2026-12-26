/**
 * An amount printed as a range: "Surgery: S$500 - S$5,000", "between S$500 and S$5,000". The dash and "between" forms were taken for two
 * plans' figures, and the whole benefit was hidden (TE2 round 209). The row now
 * keeps its printed words. No figure is read from them, since which end is this household's can't always be told (Critic on #1609).
 *
 * The line is one closed shape (Critic on #1609): the benefit's own name, the two ends, then only a unit or what the amount depends on.
 * A dash also stands for an empty column between two plans or people, so it needs a colon after the name or those closing words, and no
 * table heading on the page that names two plans, people or ages. Pure.
 */
import { anyMoneyFigures } from "@/lib/format/currency";

const LEAD = /^\s*(?:(?:we|this\s+(?:plan|policy|benefit))\s+(?:will\s+)?pays?\s+)?(?:from\s+|between\s+)?$/i;
const UNIT = String.raw`(?:\s*(?:per|a|an|each|every)\s+(?:policy\s+|insured\s+|calendar\s+)?(?:day|night|week|month|year|person|visit|trip|claim|accident|illness|operation|procedure|surgery|treatment|event|item|tooth))`;
const DEPENDS = String.raw`(?:\s*[,(]?\s*(?:depending\s+on|based\s+on|according\s+to|subject\s+to)\s+(?:the\s+|how\s+)[\p{L}\s'\u2019-]{3,70}\)?)`;
const TAIL = new RegExp(`^${UNIT}?${DEPENDS}?\\s*[.;]?\\s*$`, "iu"), CLOSES = new RegExp(`${UNIT}|${DEPENDS}`, "iu");
/** What the amount depends on, where that is which plan or person the household has. */
const WHICH = /\b(?:plans?|options?|tiers?|class|age|years?|person|member|chosen|chose|choose|selected|cover(?:age)?)\b/i;
/** Not something the policy pays, whatever the figures. */
const NOT_PAID = /\b(?:co-?\s?pay(?:ments?)?|co-?insurance|deductibles?|excess|premiums?|fees?|charges?|costs?|loans?)\b/i;
/** The page's amounts are by plan: "The amount depends on the plan you chose", "Your plan: S$500". */
const BY_PLAN = /\b(?:plan|option|level|tier|class)\s+(?:(?:that\s+)?you\s+(?:have\s+)?(?:chosen?|picked|selected|bought)|chosen|selected)\b|\byour\s+(?:plan|option|level|tier|class)\s*:/i;
const COLUMN = /\bplans?\s+[\p{Lu}\d]\w*|\b(?:option|tier|class|level|year|age|ages)\s+[\p{Lu}\d]\w*|\b(?:basic|standard|classic|essential|extra|plus|enhanced|premier|premium|top|bronze|silver|gold|platinum|diamond|deluxe|elite|adults?|child(?:ren)?|spouse|self|employee)\b/giu;
const close = (t: string) => t.replace(/\s+/g, " ").trim();
const plain = (t: string) => close(t).toLowerCase();

/** The range `value` is one end of, on this benefit's own line of the page, with its words as printed. `people`: everyone the document
 * or the household names. */
export function amountRange(quote: string, benefit: string, page: string, value: number, people: readonly string[] = []): { low: number; high: number; words: string } | null {
  if (NOT_PAID.test(benefit)) return null;
  const at = (line: string) => {
    const text = line.replace(/^\s*(?:\d{1,2}[.)]|[\u2022*-])\s+/, "").trim();
    if (!plain(text).startsWith(plain(benefit)) || !plain(benefit)) return null;
    // The name as the line prints it, its spaces included.
    let i = 0, n = 0; const want = plain(benefit).replace(/ /g, "").length;
    while (n < want) if (/\S/.test(text[i++])) n++;
    const rest = text.slice(i), colon = /^\s*:/.test(rest), own = rest.replace(/^\s*:/, "");
    const figures = anyMoneyFigures(own).map((f) => ({ ...f, end: f.index + own.slice(f.index, f.index + f.length).replace(/[,.\s]+$/, "").length }));
    if (figures.length !== 2) return null;
    const [a, b] = figures, lead = own.slice(0, a.index), gap = own.slice(a.end, b.index), tail = own.slice(b.end), sign = (f: typeof a) => /^[^\d]*/.exec(own.slice(f.index, f.end))![0].trim().toUpperCase();
    if (!(a.value < b.value) || !sign(a) || sign(a) !== sign(b) || !LEAD.test(lead) || !TAIL.test(tail) || WHICH.test(DEPENDS_ON.exec(tail)?.[0] ?? "")) return null;
    const joined = /\bbetween\s+$/i.test(lead) ? /^ and $/i.test(gap) : /^ to $/i.test(gap) || (/^ ?[-\u2013\u2014] ?$/.test(gap) && !/\bbetween\b/i.test(lead));
    if (!joined || !(colon || CLOSES.test(tail) || lead.trim()) || ![a.value, b.value].some((v) => Math.abs(v - value) < 0.005)) return null;
    return { low: a.value, high: b.value, words: close(own).replace(/[.;]$/, "") };
  };
  const lines = page.split("\n"), wanted = quote.split("\n").map(plain).filter(Boolean);
  const printed = lines.filter((l) => wanted.some((w) => w.length > 5 && plain(l).includes(w)) && anyMoneyFigures(l).length > 0), ranges = printed.map(at);
  if (!ranges.length || ranges.some((r) => !r) || new Set(ranges.map((r) => `${r!.low} ${r!.high}`)).size > 1) return null;
  if (BY_PLAN.test(page) || lines.some((l) => !anyMoneyFigures(l).length && !/[.!?]\s*$/.test(l) && columns(l, people) > 1)) return null;
  return ranges[0];
}
const DEPENDS_ON = new RegExp(DEPENDS, "iu");
/** How many plans, people, ages or years a heading line names. */
function columns(line: string, people: readonly string[]): number {
  const t = plain(line), names = new Set(people.map(plain).filter((n) => n.length > 2 && ` ${t.replace(/[^\p{L}\s'-]/gu, " ").replace(/\s+/g, " ")} `.includes(` ${n} `)));
  return Math.max(names.size, new Set([...line.matchAll(COLUMN)].map((m) => plain(m[0]))).size);
}
