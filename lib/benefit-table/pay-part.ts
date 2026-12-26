/** What the household pays of a claim itself, where the document prints it on a line of its own and the reading kept no word of it: "Excess on
 * tools: S$500", "You pay 25% of hospital bills above S$15,000." stood on no page beside the full limit (TE2 rounds 202 and 203). Quoted
 * whole on the cover's card, never worked out or taken off an amount. Closed shapes only, and nothing where the document prints more than one
 * plan, rider or answer, or where whose or which benefit's it is can't be told. Pure; any insurer. */
import { anyMoneyFigures } from "@/lib/format/currency";

const flat = (s: string | null | undefined) => (s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, " ").replace(/\.(?!\d)/g, "").trim();
const MONEY = String.raw`(?:[A-Z]{2,3}\s?|[A-Z]{0,3}\p{Sc}\s?)\d[\d,]*(?:\.\d{1,2})?`, SHARE = String.raw`\d{1,2}(?:\.\d+)?\s?%`;
const NAME = String.raw`(?:(?:policy|annual|yearly|basic|standard|compulsory|voluntary|your|the|claims?)\s+)*(?:excess|deductible|co-?\s?payment|co-?\s?insurance)`;
const EACH = String.raw`(?:,?\s+(?:(?:for|on|of)\s+)?(?:a|an|each|every|per|any\s+one)\s+(?:and\s+every\s+)?(?:claim|accident|event|loss|visit|stay|policy\s+year|year|illness|admission|incident))`;
const THING = String.raw`(?:\s+(?:on|for)\s+(?!(?:each|every|per|rent|hire)\b)\p{L}[\p{L} ,'’-]{2,50}?)`;
const SHAPES = [
  // "Excess: S$500", "Excess on tools: S$500 each claim", "Co-insurance: 10%".
  new RegExp(String.raw`^${NAME}${THING}?${EACH}?\s*:\s*(?:${MONEY}|${SHARE}(?:\s+of\s+\p{L}[\p{L} ,'’-]{2,50})?)${EACH}?$`, "iu"),
  // "You pay the first S$3,000 of hospital bills each year", "Each insured person pays the first S$3,000 …".
  new RegExp(String.raw`^(?:you|(?:the|each|every)\s+insured(?:\s+person)?)\s+(?:(?:must|will|have\s+to)\s+)?pays?\s+(?:the\s+first\s+${MONEY}|${SHARE})\s+(?:of|on)\s+\p{L}[\p{L} ,'’-]{2,60}?(?:\s+(?:above|over|after\s+the\s+first)\s+${MONEY})?${EACH}?$`, "iu"),
];
/** Words that make it someone else's share, no share, or one that depends on something. */
const NOT_THIS = /\b(?:waiv\w*|refund\w*|reimburs\w*|rent(?:al|ed)?|hired?|we|insurer|not|no|nil|if|unless|until|only|optional|premiums?|protect\w*|buy\s*back)\b/iu;
/** A document that may print another plan's, rider's or option's share. */
const MORE_THAN_ONE = /^(?:(?:plan|option|tier|class)\s+[a-z\d]{1,3}\b|.*\b(?:riders?|optional|not\s+selected|not\s+taken|examples?|illustration)\b)/iu;
/** A line that says which part follows is no heading for these: "What you pay", "Your share". */
const OWN_HEADING = /^(?:what\s+you\s+pay(?:\s+(?:yourself|first))?|your\s+share|(?:excess|deductible|co-?payment)(?:es|s)?)\s*:?$/iu;
/** A row or sentence of its own above the line, so not the heading of a part. */
const standsAlone = (l: string) => !l || OWN_HEADING.test(l) || /[.!]$/.test(l) || /\d/.test(l) || /^[\p{L} /&'’()-]{2,50}:\s*\S/u.test(l);

export function payPartLines(pages: readonly { text: string }[], people: readonly string[]): string[] {
  const all = pages.map((p) => String(p.text ?? "").normalize("NFKC").split("\n").map((l) => l.replace(/ +/g, " ").trim()));
  if (all.flat().some((l) => MORE_THAN_ONE.test(l))) return [];
  const names = new Set(people.flatMap((p) => flat(p).split(" ")).filter((w) => w.length > 1)), found = new Map<string, Set<string>>();
  for (const lines of all) for (let i = 0; i < lines.length; i++) {
    const line = lines[i], said = line.replace(/[.\s]+$/, ""), next = lines[i + 1] ?? "";
    if (!SHAPES.some((re) => re.test(said)) || NOT_THIS.test(said) || flat(said).split(" ").some((w) => names.has(w))) continue;
    // A line that goes on below, or stands under a part's heading, says more than it prints.
    if (/^[\p{Ll}(]/u.test(next) || !standsAlone(lines[i - 1] ?? "")) return [];
    const label = flat(said.replace(new RegExp(`${MONEY}|${SHARE}`, "giu"), " "));
    found.set(label, (found.get(label) ?? new Set()).add(said));
  }
  // The same share printed with two answers: which one holds isn't known.
  return [...found.values()].flatMap((x) => (x.size === 1 ? [...x] : []));
}

type Row = { benefit: string; conditions: readonly string[]; besideAmount?: string; source: { excerpt: string } };
/** The lines no row of the card already says, in its own words or by the same figure under an own share's name. */
export function payPartUnsaid(lines: readonly string[], rows: readonly Row[]): string[] {
  const OWN = /\b(?:excess|deductible|co-?\s?pay\w*|co-?\s?insurance|you\s+(?:\w+\s+)?pay|insured\s+(?:person\s+)?pays)\b/i;
  const says = rows.flatMap((r) => [r.source.excerpt, r.besideAmount ?? "", ...r.conditions, ...(OWN.test(r.benefit) ? [r.benefit] : [])]).filter(Boolean);
  const figures = (t: string) => [...anyMoneyFigures(t).map((f) => String(f.value)), ...[...t.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].map((m) => `${Number(m[1])}%`)];
  return lines.filter((l) => !says.some((s) => ` ${flat(s)} `.includes(` ${flat(l)} `) || (OWN.test(s) && figures(l).every((f) => figures(s).includes(f)))));
}
export const payPartWords = (lines: readonly string[]) => `You pay part of a claim yourself. The document says ${lines.map((l) => `“${l}.”`).join(" ")}`;
