import { printedDay } from "./dates";
/** Whether a document is an amendment that sets a policy's sum insured to a new figure ("the sum insured is increased to
 * S$200,000 with effect from 1 January 2026"), so the figure it prints replaces the one on the policy's earlier schedule
 * (new-household score round 43 #1: an endorsement's cover and the schedule's old cover showed as two covers). Pure.
 *
 * All of: a page's heading (its first lines) calls the document an endorsement, alteration or amendment; a sentence sets the sum insured or assured
 * "to" a figure (increased, reduced, revised, changed, amended or altered to); and nothing says the figure is added on top
 * (additional, extra, top-up, supplementary, "in addition to"), which is a second cover, never a replacement. */
const AMENDING = /\b(?:endorsement|alteration|amendment)s?\b/i;
// A figure's own decimal point ends no sentence ("from S$100,000.00 to").
const WORD = String.raw`(?:[^.\n]|\.\d)`;
const CHANGED = String.raw`(?:increased|decreased|reduced|raised|lowered|revised|changed|amended|altered)`;
const SET_TO = new RegExp(String.raw`\bsum\s+(?:insured|assured)\b${WORD}{0,60}?\b${CHANGED}\s+(?:from\s+${WORD}{0,40}?\s+)?to\b`, "i");
/** A figure and what may follow it: the end of the sentence, or the day the change starts. "to 150% of", "to S$150,000 if
 * death is by accident" and "to S$150,000 from age 60" are no plain new sum. */
const MONEY = String.raw`(?:(?:[A-Z]{1,3}\$|\$|£|€|₹|RM|[A-Z]{3})\s?)?(\d[\d,]*(?:\.\d{1,2})?)(?![\d,%]|\.\d)`;
const DAY = String.raw`(?:(?:with\s+)?effect(?:ive)?(?:\s+(?:from|on|date))?|from|on|as\s+(?:from|of)|starting(?:\s+(?:from|on))?)\s*:?\s*(?:the\s+)?(?:\d{1,2}(?:st|nd|rd|th)?[\s/.-]+(?:\d{1,2}|[A-Z][a-z]{2,8})[\s,/.-]+\d{2,4}|\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4})`;
const END = String.raw`(?:\s*,?\s*(?:${DAY}))?\s*(?:\.(?!\d)|;|$)`;
const FROM = String.raw`(?:\s+from\s+${MONEY.replace("(\\d", "(?<from>\\d")})?`;
const TO = MONEY.replace("(\\d", "(?<to>\\d");
/** The whole cover's sum in the other words an endorsement prints as a line or sentence of its own. */
const WHOLE_SUM = [
  String.raw`^\s*(?:the\s+|your\s+)?(?:cover(?:age)?\s+amount|amount\s+of\s+cover(?:age)?)\s+(?:(?:is|are|was|has\s+been|will\s+be)\s+)?(?:now\s+)?${CHANGED}${FROM}\s+to\s+${TO}${END}`,
  String.raw`^\s*(?:new|revised)\s+(?:basic\s+)?sum\s+(?:insured|assured)\s*[:\t]\s*${TO}${END}`,
  String.raw`^\s*(?:basic\s+)?sum\s+(?:insured|assured)\s*[:\t]\s*${TO}\s*\((?:previously|formerly|was|changed\s+from|increased\s+from|reduced\s+from)\s*:?\s*${MONEY.replace("(\\d", "(?:\\d")}\)\s*\.?\s*$`,
].map((s) => new RegExp(s, "gi"));
/** The death benefit alone, in a sentence of its own. An accidental death benefit, or another person's, opens otherwise. */
const DEATH_SUM = [
  String.raw`(?:^|[.;]\s+)(?:(?<lead>${DAY})\s*,\s*)?(?:the\s+|your\s+)?(?:basic\s+)?(?:death\s+(?:benefit|cover(?:age)?)|(?:amount\s+of\s+)?life\s+cover(?:age)?)\s+(?:(?:is|was|has\s+been|will\s+be)\s+)?(?:now\s+)?${CHANGED}${FROM}\s+to\s+${TO}${END}`,
  String.raw`(?:^|[.;]\s+)we\s+have\s+${CHANGED}\s+(?:the|your)\s+(?:death\s+(?:benefit|cover(?:age)?)|life\s+cover(?:age)?)${FROM}\s+to\s+${TO}${END}`,
].map((s) => new RegExp(s, "gi"));
/** A line that stands apart from the one under it: it ends in a stop, prints "Label: value", or is a heading of two or more
 * capitalised words. Any other line ("Accidental", "The following", "For your spouse the") may run on into the next. */
const STANDS_APART = (line: string) => !line || /^Dear\s[^:\t.]{1,60},$/.test(line) || /^(?:change|alteration|amendment|increase)s?\s+(?:of|to|in)\s+(?:your\s+)?(?:policy\s+)?(?:benefits?|cover(?:age)?|sum\s+(?:insured|assured)|policy)$/i.test(line) || /[.;:!?]$/.test(line) || /^[^:\t]{2,60}[:\t]\s*\S/.test(line) || (/^\p{Lu}[\p{L}\d'&.-]*(?:\s+(?:\p{Lu}[\p{L}\d'&.-]*|\d+|of|and|the|&))+$/u.test(line) && !/\b(?:accident\w*|spouse\S*|wife\S*|husband\S*|child\S*|children\S*|partner\S*|dependants?\S*|your|the|of|for)$/i.test(line));
/** Words that go on from a sentence: a condition, another person or a time, on the same line or the next. */
const GOES_ON = /^\s*(?:\p{Ll}|\(|(?:This|These|It|If|For|Until|Only|Provided|Subject|But|Except|Where|When|Unless|Once|Until|No|Neither|Not|The\s+(?:increase|change|new))\b)/u;
/** A new premium stated on its own. What comes after it can still be a condition ("This change applies only once it is
 * paid."), so it is stepped over, never the end of the check (Critic on #1571). */
const NEW_PREMIUM = /^\s*The\s+new\s+(?:(?:annual|yearly|monthly|total)\s+)?premium\s+(?:is|will\s+be)\s+(?:[A-Z]{0,3}\p{Sc}|[A-Z]{2,3}\s?)\s?\d(?:[\d,]|\.\d)*(?:\s+(?:a|per)\s+(?:year|month))?\s*(?:\.(?!\d)|$)\s*/u;
/** "Page 1 of 2", between a sentence and what goes on from it. */
const PAGE_FOOTER = /^\W*page\s+\d+(?:\s*(?:of|\/)\s*\d+)?\W*$/i;
export type NewSum = { to: number; from: number | null; on: string | null };
const figure = (n: string | undefined) => (n == null ? null : Number(n.replace(/,/g, "")));
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** The day at the end of "with effect from January 15, 2027", "15-Jan-2027" or "15 January 27", as printed when
 * printedDay reads it, else as 2027-01-15; null when it is no day. */
function startDay(on: string): string | null {
  const printed = /(?:\d.*|[A-Z][a-z]{2,8}\s+\d.*)$/s.exec(on)?.[0] ?? "";
  if (printedDay(printed) != null) return printed;
  const word = /(\d{1,2})(?:st|nd|rd|th)?[\s/.-]+([A-Za-z]{3,9})[\s,/.-]+(\d{4}|\d{2})$/.exec(on), first = /([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(on), plain = /(\d{1,2})[\s/.-]+(\d{1,2})[\s/.-]+(\d{4}|\d{2})$/.exec(on);
  const month = (w: string) => { const l = w.toLowerCase(); return MONTHS.findIndex((x) => x === l || x.slice(0, 3) === l || (l === "sept" && x === "september")) + 1; };
  const [d, m, y] = first ? [first[2], month(first[1]), first[3]] : word ? [word[1], month(word[2]), word[3]] : plain ? [plain[1], Number(plain[2]), plain[3]] : [null, 0, ""];
  const text = d && m ? `${y.length === 2 ? "20" + y : y}-${String(m).padStart(2, "0")}-${d.padStart(2, "0")}` : "";
  return printedDay(text) == null ? null : text;
}
/** The new sums a text states in one of these shapes, each read with the lines around it: a line break never hides whose
 * benefit it is or what it depends on (Critic on #1560). A sum that "will be" changed needs the day it starts. */
function newSums(text: string, shapes: RegExp[]): NewSum[] {
  const lines = text.split("\n").map((l) => l.trim());
  return lines.flatMap((line, i) => shapes.flatMap((shape) => [...line.matchAll(shape)].flatMap((m) => {
    const start = m[0].search(/[^.;\s]/), rest = line.slice(m.index + m[0].length).trim().replace(NEW_PREMIUM, "");
    const next = lines.slice(i + 1).map((l) => (PAGE_FOOTER.test(l) ? "" : l.replace(NEW_PREMIUM, ""))).find(Boolean) ?? "";
    if (m.index + start === 0 && !STANDS_APART(lines[i - 1] ?? "")) return [];
    if (GOES_ON.test(rest) || (!rest && GOES_ON.test(next))) return [];
    const on = new RegExp(DAY, "i").exec(m[0])?.[0] ?? null;
    if (/\bwill\s+be\b/i.test(m[0]) && !on) return [];
    // A start day printed but not read is never taken as past: the change is left alone and both sums stay (Critic on #1560).
    const day = on ? startDay(on) : null;
    if (on && !day) return [];
    return [{ to: figure(m.groups!.to)!, from: figure(m.groups!.from), on: day }];
  })));
}
// Words adding to the cover anywhere (additional, extra, top-up, supplementary, in addition to): never a replacement, unless
// the word is followed straight by a charge ("an additional premium of S$300 is payable" goes with a raised sum; TE2 #1000).
// Fails closed: any other use keeps both covers (Critic #1000).
const ADDED = /\b(?:additional|extra|top[\s-]?up|supplementary|in\s+addition\s+to)\b(?!\s+(?:annual\s+|yearly\s+|monthly\s+)?(?:premiums?|charges?|fees?|levy|levies|loading|payments?|contributions?|stamp\s+duty)\b)/i;

/** The text of a document that calls itself an amendment and adds nothing on top, else null. */
function amendmentText(pages: { text: string }[]): string | null {
  const text = pages.map((p) => p.text ?? "").join("\n");
  // The document names itself an endorsement in its heading (a page's first lines), not in passing ("Endorsements: none"
  // beside an indexation clause; Critic #1000).
  const heading = pages.some((p) => (p.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6).some((l) => AMENDING.test(l) && !/:\s*(?:none|nil|n\/a|-)\s*$/i.test(l)));
  // Any words adding to the sum or cover: never a replacement.
  return heading && !ADDED.test(text) ? text : null;
}
/** What has a sum of its own beside the policy's: "The sum insured for your accidental death rider", "your spouse's sum insured". */
const OWN_SUM = /\b(rider|accident|spouse|wife|husband|child)/gi;
/** The rest of a sentence on its line, a sentence that goes on about the change just made, and a printed day. */
const SENTENCE = /^(?:[^.;]|[.;](?=\S))*/, ABOUT_IT = /^(?:(?:this|the)\s+(?:change|increase|reduction|alteration|amendment|new\s+sum)|(?:this|it)\s+(?:only\s+)?(?:takes?\s+effect|appl(?:y|ies)|starts|begins|is\s+effective|will\s+(?:take\s+effect|apply|start|begin))|effective|with\s+effect|start(?:s|ing)?)\b/i;
/** What stands before a day that is an end, never the start of the change: "from 1 March 2026 to 28 February 2099". */
const BEFORE_END = /\b(?:to|until|till|through|by|before|end(?:s|ing)?(?:\s+on)?|expir(?:es|ing|y)(?:\s+(?:on|date))?)\s*:?\s*(?:the\s+)?$/i;
const DATE_LIKE = /\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?[\s/.-]+(?:\d{1,2}|[A-Z][a-z]{2,8})[\s,/.-]+(?:\d{4}|\d{2})(?!\d)|[A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4}/g;
export type WholeSum = Pick<NewSum, "from" | "on"> & { of?: string[] };
/** Whether the changed sum is this cover's: a rider's is a rider cover's, an accident's one named so, and a spouse's nobody's here. */
export const changesSumOf = (w: WholeSum, c: { cover?: string | null; product?: string | null; riderOf?: string | null }): boolean => (w.of ?? []).every((x) => {
  const name = `${c.cover ?? ""} ${c.product ?? ""}`;
  return x === "rider" ? !!c.riderOf || /\brider/i.test(name) : x === "accident" && /\baccident/i.test(name); });
/** The sum and the start day an amendment of the policy's whole sum insured prints, each null when it prints none; null when it
 * is no such amendment (Critic on #1586: two of these were one cover's only when the later one starts from the earlier's sum). */
export function wholeSumChange(pages: { text: string }[]): WholeSum | null {
  const text = amendmentText(pages);
  if (text == null) return null;
  const plain = newSums(text, WHOLE_SUM), lines = text.split("\n").map((l) => l.trim());
  const said = lines.flatMap((line, i) => [...line.matchAll(new RegExp(SET_TO.source, "gi"))].flatMap((m) => {
    // The whole sentence, over a line break too, and a next one about this change: "With effect from 1 March 2099, the sum insured is …",
    // "… to S$150,000" / "for accidental death only", "This change starts on 1 March 2099." (Critic on #1586).
    const above = lines[i - 1] ?? "", before = `${STANDS_APART(above) ? "" : above} ${line.slice(0, m.index)}`.split(/[.;]\s/).pop()!;
    const tail = line.slice(m.index + m[0].length), next = lines.slice(i + 1).find(Boolean) ?? "";
    const own = SENTENCE.exec(tail)?.[0] ?? "", more = tail.slice(own.length).replace(/^[.;\s]+/, "") || next;
    const after = own.length === tail.length && /^(?:\p{Ll}|\()/u.test(next) ? `${own} ${SENTENCE.exec(next)?.[0] ?? ""}` : own, about = ABOUT_IT.test(more) ? SENTENCE.exec(more)?.[0] ?? "" : "";
    if (/\b(?:only|if|unless|until|provided|once|when|while)\b/i.test(`${after} ${about}`)) return [];
    // A start day printed but not read is never taken as past, and "will be" needs one.
    const words = `${before} ${after} ${about}`, days = [...words.matchAll(DATE_LIKE)].filter((d) => !BEFORE_END.test(words.slice(0, d.index))).map((d) => startDay(d[0]));
    if (days.some((d) => !d) || (!days.length && /\bwill\s+be\b/i.test(m[0]))) return [];
    const last = (days as string[]).sort((a, b) => printedDay(a)! - printedDay(b)!).pop() ?? null;
    return [{ from: figure(new RegExp(String.raw`\bfrom\s+${MONEY}`, "i").exec(m[0])?.[1]), on: last, of: [...new Set([...`${before} ${m[0]} ${after}`.matchAll(OWN_SUM)].map((x) => x[1].toLowerCase()))] }];
  }));
  const all: WholeSum[] = [...plain, ...said], own = all.filter((x) => !x.of?.length), use = own.length ? own : all, of = use[0]?.of ?? [];
  return use.length ? { from: use.find((x) => x.from != null)?.from ?? null, on: use.find((x) => x.on)?.on ?? null, ...(of.length ? { of } : {}) } : null;
}
export const setsSumInsured = (pages: { text: string }[]): boolean => wholeSumChange(pages) != null;

/** The new death benefit an amendment sets ("Death benefit is increased from S$100,000 to S$150,000"; TE2 round 189 #1: both
 * sums showed as two covers of one policy), or null. Only the death benefit changes: the policy's other benefits stay as
 * their schedule prints them. Two different sums say nothing of whose each is. */
export function setsDeathBenefit(pages: { text: string }[]): NewSum | null {
  const text = amendmentText(pages);
  const sums = text == null ? [] : newSums(text, DEATH_SUM);
  return new Set(sums.map((x) => x.to)).size === 1 ? { ...sums[0], from: sums.find((x) => x.from != null)?.from ?? null, on: sums.find((x) => x.on)?.on ?? null } : null;
}
