/** What the household pays of a claim itself, where the document prints it on a line of its own and the reading kept no word of it: "Excess on
 * tools: S$500", "You pay 25% of hospital bills above S$15,000." stood on no page beside the full limit (TE2 rounds 202 and 203). Quoted
 * whole on the cover's card, never worked out or taken off an amount. Closed shapes only, and nothing where whose it is, which benefit's, or
 * what limits it can't be told: another person, a neighbouring line, any other line that speaks of it (Critic on #1631). Pure; any insurer. */
import { anyMoneyFigures } from "@/lib/format/currency";

const flat = (s: string | null | undefined) => (s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, " ").replace(/\.(?!\d)/g, "").trim();
const MONEY = String.raw`(?:[A-Z]{2,3}\s?|[A-Z]{0,3}\p{Sc}\s?)(?!0+(?:\.0+)?\b)\d[\d,]*(?:\.\d{1,2})?`, SHARE = String.raw`(?!0+(?:\.0+)?\s?%)\d{1,2}(?:\.\d+)?\s?%`;
const NAME = String.raw`(?:(?:policy|annual|yearly|basic|standard|compulsory|your|the)\s+)*(?:excess|deductible|co-?\s?payment)`;
const EACH = String.raw`(?:,?\s+(?:(?:for|on|of)\s+)?(?:a|an|each|every|per|any\s+one)\s+(?:and\s+every\s+)?(?:claim|accident|event|loss|visit|stay|policy\s+year|year|illness|admission|incident))`;
const THING = String.raw`(?:\s+(?:on|for)\s+(?!(?:each|every|per|any|an?|the)\b)\p{L}[\p{L} '’-]{2,40}?)`;
/** What a share is of: a bill or claim, never a salary, premium or loan. */
const BILL = String.raw`(?:(?:each|every|any|your|the|all)\s+)?(?:(?:hospital|medical|clinic|specialist|outpatient|inpatient|dental|surgical|surgery|treatment|repair|vet|ward|eligible)\s+){0,3}(?:bills?|claims?|charges|expenses|costs?|stays?)`;
const SHAPES = [
  // "Excess on tools: S$500 each claim", "Co-payment for scans: 10% of the bill".
  new RegExp(String.raw`^${NAME}${THING}${EACH}?\s*:\s*(?:${MONEY}|${SHARE}(?:\s+of\s+${BILL})?)${EACH}?$`, "iu"),
  // "You pay the first S$3,000 of hospital bills each year", "Each insured person pays the first S$3,000 …".
  new RegExp(String.raw`^(?:you|(?:the|each|every)\s+insured(?:\s+person)?)\s+(?:(?:must|will|have\s+to)\s+)?pays?\s+(?:the\s+first\s+${MONEY}|${SHARE})\s+of\s+${BILL}(?:\s+(?:above|over|after\s+the\s+first)\s+${MONEY})?${EACH}?$`, "iu"),
];
/** The line says itself which part it is about: "on tools", "of hospital bills"; "of each bill" does not. */
const NAMES_PART = new RegExp(String.raw`^${NAME}${THING}|\bof\s+(?:(?:each|every|any|your|the|all)\s+)?(?:hospital|medical|clinic|specialist|outpatient|inpatient|dental|surgical|surgery|repair|vet)\b`, "iu");
const EACH_PERSON = /^(?:each|every)\s+insured/i;
/** Words that make it someone else's share, no share, or one that depends on something. */
const NOT_THIS = /\b(?:waiv\w*|refund\w*|reimburs\w*|rent(?:al|ed)?|hired?|we|insurer|not|no|nil|if|unless|until|only|optional|premiums?|protect\w*|buy\s*back|previous|earlier|former|old|other|another|tax|relief|loan|drivers?|child(?:ren)?|spouse|aged?|under|over\s+\d+s?)\b/iu;
/** A document that may print another plan's, rider's or option's share. */
const MORE_THAN_ONE = /^(?:(?:plan|option|tier|class)\s+[a-z\d]{1,3}\b|.*\b(?:riders?|optional|not\s+selected|not\s+taken|examples?|illustration)\b)/iu;
/** Any word on what the household pays of a claim. */
const SPEAKS = /\b(?:excess(?:es)?|deductibles?|co-?\s?pay\w*|co-?\s?insur\w*|waive\w*|(?:you|insured(?:\s+person)?|member)\s+(?:\w+\s+)?pays?\s+(?:the\s+first|\d)|pays?\s+nothing|(?:whole|full|entire)\s+(?:bill|claim|cost)|your\s+(?:own\s+)?(?:share|part|portion))\b/iu;
/** A line that says which part follows is no heading for these: "What you pay", "Your share". */
const OWN_HEADING = /^(?:what\s+you\s+pay(?:\s+(?:yourself|first))?|your\s+share|(?:excess|deductible|co-?payment)(?:es|s)?)\s*:?$/iu;
/** Rows a share may stand between: a benefit with its limit, and the document's own particulars. */
const LIMIT_ROW = new RegExp(String.raw`^(?!(?:limit|maximum|annual|yearly|overall|sum|from|age|for|if|in|at|(?:public|private|panel|non)[\s-]\p{L}*\s?(?:hospitals?|wards?|clinics?|doctors?|panel)|children|child|spouse)\b)\p{L}[\p{L} &/'’,()-]{2,60}\s*[:\t]\s*(?:up\s+to\s+)?${MONEY}(?:\s+\p{L}[\p{L} ,-]{0,40})?\.?$`, "iu");
const DATE = String.raw`(?:from\s+)?\d{1,4}(?:[ ./-]\p{L}{3,9}[ ./-]|[./-]\d{1,2}[./-])\d{1,4}`;
const PARTICULAR = new RegExp(String.raw`^(?:policy\s*(?:number|no\.?|holder|owner)|(?:insured|life\s+(?:insured|assured))(?:\s+persons?)?|insurer)\s*[:\t]\s*\S|^(?:policy\s+(?:period|start|end)|period(?:\s+of\s+(?:insurance|cover))?|cover(?:\s+(?:starts|ends|period))?|(?:start|end|renewal|expiry|effective)\s+date|date)\s*[:\t]\s*${DATE}(?:\s*(?:to|-|\u2013)\s*${DATE})?$|^(?:(?:monthly|yearly|annual)\s+)?premiums?\b[^:\t]*[:\t]?\s*${MONEY}(?:\s+(?:a|per|each)\s+\p{L}+)?\.?$`, "iu");
/** A whole sentence about who or what is covered and for how long, which can't change a share beside it: "This plan is guaranteed renewable for
 * life.", "A child is covered until age 21.", "Work done outside Singapore is not covered." Never one that points back ("This does not apply …"). */
const ABOUT_COVER = /^(?!(?:It|They|These|Those|Neither|Both|Not|Only|Except|This\s+(?!plan|policy|cover\b)|The\s+(?:above|following|excess|deductible))\b)\p{Lu}[\p{L}\d ,'’-]{3,80}?\s(?:(?:is|are)\s+(?:not\s+)?covered(?:\s+(?:until|up\s+to|from)\s+age\s+\d{1,3})?|is\s+guaranteed\s+renewable(?:\s+for\s+life)?)\.$/u;
/** Who the document insures, by its own line. */
const INSURED = /^(?:names?\s+of\s+)?(?:the\s+)?(?:insured|lives\s+(?:insured|assured)|life\s+(?:insured|assured))(?:\s+(?:persons?|members?|names?))?\s*[:\t]\s*(.+)$/iu;

/** Every line that prints one, whole. A share that names no part ("Excess: S$500") is never quoted: nothing on the page proves which benefit
 * it belongs to (Critic on #1631). */
export function payPartLines(pages: readonly { text: string }[], people: readonly string[]): string[] {
  // One run of lines over the pages: a heading at the foot of a page still heads the next one.
  const lines = pages.flatMap((p) => String(p.text ?? "").normalize("NFKC").split("\n")).map((l) => l.replace(/ +/g, " ").trim()).filter(Boolean);
  if (lines.some((l) => MORE_THAN_ONE.test(l))) return [];
  const whole = (l: string) => l.replace(/[.\s]+$/, ""), share = (l: string) => SHAPES.some((re) => re.test(whole(l))) && !NOT_THIS.test(whole(l));
  const several = new Set(people.map(flat).filter(Boolean)).size > 1, names = new Set(people.flatMap((p) => flat(p).split(" ")).filter((w) => w.length > 1));
  const shares = lines.filter(share); if (!shares.length) return [];
  // Any other line on it may limit it ("The deductible is waived in a public hospital ward."), and it isn't known which.
  if (lines.some((l) => SPEAKS.test(l) && !share(l) && !OWN_HEADING.test(l))) return [];
  // The share's own figure on another line that is no limit of its own: "The S$3,500 is not charged at a public hospital."
  const plain = (l: string | undefined) => l === undefined || share(l) || LIMIT_ROW.test(l) || PARTICULAR.test(l) || ABOUT_COVER.test(l), sums = new Set(shares.flatMap((l) => anyMoneyFigures(l).map((f) => f.value)));
  if (lines.some((l) => !plain(l) && anyMoneyFigures(l).some((f) => sums.has(f.value)))) return [];
  // Someone the reading missed: the share may be theirs.
  if (lines.some((l) => (INSURED.exec(l)?.[1].match(/\p{Lu}[\p{L}'’-]+/gu) ?? []).some((w) => !/^(?:Mrs?|Ms|Miss|Mdm|Madam|Dr|And)$/i.test(w) && flat(w).split(" ").some((x) => x.length > 1 && !names.has(x))))) return [];
  if (shares.some((l) => (several && !EACH_PERSON.test(l)) || !NAMES_PART.test(whole(l)) || flat(l).split(" ").some((w) => names.has(w)))) return [];
  // Only between rows of closed kinds: a heading, a condition or a line that goes on says more than the share prints.
  for (let i = 0; i < lines.length; i++) if (share(lines[i]) && !((plain(lines[i - 1]) || OWN_HEADING.test(lines[i - 1])) && plain(lines[i + 1]))) return [];
  const found = new Map<string, Set<string>>();
  for (const l of shares) { const label = flat(whole(l).replace(new RegExp(`${MONEY}|${SHARE}`, "giu"), " ")); found.set(label, (found.get(label) ?? new Set()).add(whole(l))); }
  // The same share printed with two answers: which one holds isn't known.
  return [...found.values()].some((x) => x.size > 1) ? [] : [...found.values()].flatMap((x) => [...x]);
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
