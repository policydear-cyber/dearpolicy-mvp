/**
 * An insurer's letter that changes a policy's excess, limit or cover from a printed day: "Your excess will change from S$600
 * to S$900 each claim from 10/03/2027." It was said nowhere (TE2 round 169). The letter is quoted whole on that policy's
 * card, as a coming premium is on Premiums; the schedule's figures stay as printed and nothing is worked out.
 *
 * The latest letter that speaks of these terms is the one read; one that can't be read stops an earlier one. A schedule
 * that starts on or after the day already prints the change.
 *
 * A letter that adds an exclusion is quoted the same way (TE2 round 171: "We will not pay for death caused by scuba diving"
 * was said nowhere), whatever the schedule's start. None is ever dropped: a later letter about it is quoted beside it.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { isPaperTypeName, normalizedIdentifier } from "@/lib/policies/document-name";
import { isNoticeHeading, maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterBody, letterSentences } from "@/lib/policies/letter-body";
import { letterIsFor } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const DATE = PRINTED_DATE.replace(/^\(/, "(?<day>"), AMOUNT = String.raw`(?:(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)\d[\d,]*(?:\.\d{1,2})?|\d{1,3}(?:\.\d+)?\s?%|\d{1,3}(?:\.\d+)?\s+times\s+(?:your|the)\s+(?:\p{L}+\s+){0,3}(?:salary|pay|wages?|earnings))`;
const TERM = String.raw`(?:excess|deductible|co-?payment|co-?insurance|(?:sum\s+(?:assured|insured))|limit|cover(?:age)?|benefit)`;
const SUBJECT = String.raw`(?:your|the)\s+(?:(?!premium)[\p{L}-]+\s+){0,3}${TERM}(?:\s+(?:for|on|under)\s+(?:this|your|the)\s+(?:policy|plan))?`;
const EACH = String.raw`(?:\s+(?:(?:for\s+)?(?:each|every|per|an?)\s+(?:claim|year|policy\s+year|day|month|visit|accident|event)))?`;
const CHANGES = String.raw`will\s+(?:be\s+(?:changed|increased|raised|reduced|lowered|revised)|change|increase|rise|go\s+up|go\s+down|decrease|fall|reduce)(?:\s+from\s+${AMOUNT}${EACH})?\s+to\s+${AMOUNT}${EACH}|will\s+be\s+${AMOUNT}${EACH}|(?:is|are)\s+(?:being\s+)?(?:chang(?:ing|ed)|increas(?:ing|ed)|rais(?:ing|ed)|rising|going\s+(?:up|down)|decreas(?:ing|ed)|reduc(?:ing|ed)|lowered|revised)(?:\s+from\s+${AMOUNT}${EACH})?\s+to\s+${AMOUNT}${EACH}|has\s+(?:been\s+)?(?:changed|increased|raised|reduced|decreased|lowered|revised|gone\s+(?:up|down))(?:\s+from\s+${AMOUNT}${EACH})?\s+to\s+${AMOUNT}${EACH}`;
/** The same said of the insurer: "We are raising your excess from S$500 to S$1,000 from 01/02/2027." (TE2 round 178). */
const WE_CHANGE = String.raw`we\s+(?:(?:are|will\s+be)\s+(?:changing|increasing|raising|reducing|lowering|decreasing|revising)|will\s+(?:change|increase|raise|reduce|lower|decrease|revise)|have\s+(?:changed|increased|raised|reduced|lowered|decreased|revised))\s+${SUBJECT}(?:\s+from\s+${AMOUNT}${EACH})?\s+to\s+${AMOUNT}${EACH}`;
const FROM = String.raw`(?:from|with\s+effect\s+from|starting(?:\s+(?:from|on))?|as\s+from|on)\s+(?:the\s+)?${DATE}`;
/** "As you asked, the death benefit is reduced from S$120,000 to S$100,000 from 1 December 2026." (TE2 round 194). */
const ASKED = String.raw`(?:(?:as\s+(?:you\s+(?:have\s+)?|per\s+your\s+)?(?:asked|requested|request|instructed|instructions?)|(?:at|following|further\s+to|in\s+line\s+with|based\s+on)\s+your\s+(?:recent\s+)?(?:request|instructions?))(?:\s+(?:of|dated|on)\s+(?:the\s+)?${PRINTED_DATE})?,?\s+)?`;
/** "From 1 June 2027 you will pay 20% of every vet bill." (TE2 round 210 #4): a share the household did not pay before. */
const SHARE = String.raw`(?![^.]*\b(?:premium|instalment|loan|contribution|subscription|salary|wages|pay\s+packet|price|(?:monthly|yearly|annual)\s+cost|cost\s+of\s+(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,2}?(?:cover|policy|plan|insurance)|admin\w*|on\s+the\s+(?:[\p{L}-]+\s+){1,3}plan)\b)(?![^.]*\b(?:premium|instalment|loan|contribution|subscription)s\b)you\s+(?:(?:will|must|shall)\s+(?:have\s+to\s+)?|have\s+to\s+|need\s+to\s+)?pay\s+(?:the\s+first\s+)?${AMOUNT}\s+(?:of|towards)\s+(?:every|each|all|any|the|your)\s+[^.;\d]{3,80}?`;
const SHAPES = [String.raw`${FROM},?\s+${SHARE}`, String.raw`${SHARE}\s+${FROM}`, String.raw`${SUBJECT}\s+(?:${CHANGES})\s+${FROM}`, String.raw`${FROM},?\s+${SUBJECT}\s+(?:${CHANGES})`, String.raw`${WE_CHANGE}\s+${FROM}`, String.raw`${FROM},?\s+${WE_CHANGE}`].map((s) => new RegExp(`^${ASKED}${s}[.!]?$`, "iu"));
/** A choice, a condition or a letter taken back is no plain change. */
const NOT_PLAIN = /\b(?:if|unless|once|provided|subject\s+to|accept\w*|agree\w*|choose|option\w*|propos\w*|quotation|quote|estimat\w*|illustrat\w*|for\s+example|may|would|could|in\s+error|by\s+mistake|disregard|ignore|withdrawn|draft|will\s+not|riders?)\b/iu;
const ABOUT = new RegExp(String.raw`\b(?:${TERM}s?|terms|cancel\w*|terminat\w*|surrender\w*|laps\w*|ended|decided\s+not|in\s+error|by\s+mistake|disregard|ignore)\b|${SHARE}`, "iu");
/** "New excess from 10/03/2027: S$1,200": a later figure for a term, though on a labelled row. */
const TERM_LABEL = new RegExp(String.raw`^(?:(?:your|the|new|revised|annual|yearly|overall)\s+){0,3}(?:excess|deductible|co-?payment|co-?insurance|limit)\b[^:]{0,40}:`, "iu");

/** The whole letter where it gives one day for its changes, or null. Pure. */
export function termsLetterOf(pages: { text: string }[]): { words: string[]; from: number } | null {
  const body = letterBody(pages);
  if (!body || body.some((s) => NOT_PLAIN.test(s))) return null;
  const days = new Set(body.flatMap((s) => { const d = dayOf(SHAPES.map((re) => re.exec(s)?.groups?.day).find(Boolean)); return d == null ? [] : [d]; }));
  return days.size === 1 ? { words: body, from: [...days][0] } : null;
}

const EXCLUSION = String.raw`(?:(?:an?|the|this|these|two|three|new|further|additional|following|special|permanent|temporary)\s+){0,3}exclusions?(?:\s+(?:for|of|on)\s+[^.]{2,80}?)?`, POLICY = String.raw`(?:(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,4}(?:policy|plan|cover|rider)|policy\s+(?:number\s+|no\.?\s+)?[A-Z0-9][A-Z0-9/-]{4,})`;
const FROM_DAY = String.raw`(?:from|with\s+effect\s+from)\s+(?:the\s+)?${PRINTED_DATE}`;
/** What an office stops doing is no exclusion: "we will no longer pay for paper statements". */
const NO_COVER = String.raw`(?:the\s+)?(?:cost\s+of\s+)?(?:paper|printed|posted|posting|postage|statements?|letters?|cheques?|bank|card)\b`;
const ADDS = [
  String.raw`we\s+(?:have\s+|will\s+|are\s+)?(?:now\s+)?(?:add(?:ed|ing)?|appl(?:ied|y|ying)|attach(?:ed|ing)?|plac(?:ed|e|ing)|includ(?:ed|e|ing)|put)\s+${EXCLUSION}\s+(?:to|on|in|under)\s+${POLICY}`,
  String.raw`${EXCLUSION}\s+(?:has|have|will|was|were)\s+(?:now\s+)?(?:been\s+|be\s+)?(?:added|applied|attached|placed|included|put)\s+(?:to|on|in|under)\s+${POLICY}`,
  String.raw`${EXCLUSION}\s+(?:now\s+appl(?:y|ies)|will\s+apply)\s+(?:to|on|under)\s+${POLICY}`,
  String.raw`${POLICY}\s+(?:now\s+(?:has|carries|includes|contains)|(?:has\s+been|is|was)\s+(?:amended|changed|updated|endorsed)\s+(?:to\s+(?:add|include)|with))\s+${EXCLUSION}`,
  String.raw`we\s+(?:have\s+)?(?:now\s+)?excluded\s+[^.]{2,100}?\s+from\s+${POLICY}`,
  String.raw`${FROM_DAY},?\s+(?:${POLICY}\s+will|we\s+will)\s+(?:not|no\s+longer)\s+(?:cover|pay\s+for)\s+(?!${NO_COVER})`,
  String.raw`(?:${POLICY}|we)\s+will\s+not\s+(?:cover|pay\s+for)\s+(?!${NO_COVER})[^.]{2,120}?\s+${FROM_DAY}`,
  String.raw`${POLICY}\s+(?:now\s+excludes(?!\s+(?:nothing|no)\b)|(?:is|will\s+be)\s+(?:now\s+)?subject\s+to\s+(?:a|an|the|this)\s+(?:new\s+)?exclusion)\s+`,
  String.raw`[^.]{2,100}?\s+(?:is|are|will\s+be)\s+(?:now\s+)?excluded\s+from\s+${POLICY}`,
  String.raw`we\s+(?:have\s+)?accepted\s+your\s+(?:application|proposal)\s+with\s+${EXCLUSION}`,
  String.raw`your\s+(?:application|proposal)\s+(?:has\s+been|is|was)\s+(?:accepted|approved)\s+with\s+${EXCLUSION}`,
  String.raw`(?:${POLICY}|we)\s+(?:will\s+)?no\s+longer\s+(?:covers?|pays?\s+for)\s+(?!${NO_COVER})`,
].map((x) => new RegExp(String.raw`^(?:${FROM_DAY},?\s+)?${x}`, "iu"));
/** "We have accepted your application with a change.": the letter then says in its own words what is left out ("Claims for asthma are not
 * covered."), which alone could be a refused claim (TE2 round 212: said on no page beside the full sum). */
const CHANGED = String.raw`(?:with|on|subject\s+to|but\s+with)\s+(?:(?:an?|one|two|three|some|the|this|these|following)\s+){0,2}(?:(?:special|changed|revised|modified|different|new|amended|non-standard|additional|further)\s+)?(?:changes?|terms|conditions?|restrictions?|limitations?)`;
const ACCEPTED = new RegExp(String.raw`^(?:we(?:[’']ve|\s+have|\s+can(?:\s+only)?|\s+are\s+(?:pleased|able|happy)\s+to)?\s+(?:now\s+)?(?:accept(?:ed)?|approved?)\s+your\s+(?:application|proposal)(?:\s+for\s+[^.]{2,60}?)?|your\s+(?:application|proposal)(?:\s+for\s+[^.]{2,60}?)?\s+(?:has\s+(?:now\s+)?been|is|was)\s+(?:accepted|approved)|we\s+(?:can|are\s+able\s+to)\s+(?:only\s+)?offer\s+you\s+(?:(?:this|the)\s+)?(?:cover|plan|policy)),?\s+${CHANGED}\b`, "iu");
const NOT = String.raw`(?:(?:is|are|will)\s+(?:not|no\s+longer)|isn[’']t|aren[’']t|won[’']t)`, WONT = String.raw`(?:(?:will|does|do|can)\s*not|won[’']t|doesn[’']t|don[’']t|can[’']t|no\s+longer)`;
const LEAVES_OUT = [
  String.raw`[^.]{2,120}?\s${NOT}\s+(?:be\s+)?covered\b`, String.raw`[^.]{2,120}?\s(?:is|are|will\s+be)\s+excluded\b`,
  String.raw`(?:any\s+|all\s+|no\s+)?(?:claims?|benefits?|deaths?|illness(?:es)?|treatments?)\s(?:[^.]{2,100}?\s)?(?:${NOT}\s+(?:be\s+)?|(?<=^no\s[^.]{0,100})(?:is|are|will\s+be)\s+)(?:payable|paid)\b`,
  String.raw`(?:we|(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,4}(?:policy|plan|cover|rider))\s+${WONT}\s+(?:covers?|includes?|pays?\s+(?:for|any\s+claims?|claims?))\s`,
  String.raw`there\s+is\s+no\s+cover\s+for\s`, String.raw`not\s+covered\s*:`,
].map((x) => new RegExp(`^${x}`, "iu"));
/** What a policy costs or how it is run, and nothing left out at all, is no exclusion (Critic on #1638). */
const NOT_LEFT_OUT = /\b(?:premiums?|payments?|interest|fees?|charges?|tax(?:es)?|gst|loans?|commissions?|bonus(?:es)?|refunds?|gifts?|vouchers?|change\s+of\s+address|(?:in|by)\s+this\s+(?:letter|notice)|from\s+this\s+offer|(?:medical|health)\s+(?:checks?|reports?|examinations?)|nothing)\b|\bno\s+(?:\p{L}+\s+){1,3}(?:is|are)\s+excluded\b|^(?:please|if|you\s+(?:can|may))\b|\b(?:claim|request)\s+(?:of|dated|number|no\.?)\b/iu;
/** What the exclusion goes on to say is no part of it: "Asthma is not covered unless you pay an extra premium." */
const itself = (s: string) => { const head = s.split(/,?\s+(?:unless|until|even)\b|,\s+(?:and|but|while|so)\b/iu)[0]; return LEAVES_OUT.some((re) => re.test(head)) ? head : s; };
const leavesOut = (s: string) => LEAVES_OUT.some((re) => re.test(s)) && !NOT_LEFT_OUT.test(itself(s)) && !new RegExp(String.raw`^${NO_COVER}`, "iu").test(s);
/** A later letter that may take an exclusion off, or an earlier letter back: it is quoted too, never read as an answer. */
const SPEAKS_OF_EXCLUSION = /\bexclu(?:sions?|ded?|des)\b|\b(?:covered?|cover\s+you)\b[^.]{0,80}\bagain\b|\bnow\s+(?:covered\b|covers?\b|pays?\s+for\b)|\b(?:in\s+error|by\s+mistake|disregard|ignore)\b/iu;

/** What a letter says where it adds an exclusion: the whole letter, or no words where it is too long to quote, since what is
 * left out may be that it is an offer or was sent in error. Null for a paper that greets no one: a wording lists exclusions
 * too. Pure. */
export function exclusionLetterOf(pages: { text: string }[]): { words: string[] | null } | null {
  const all = letterSentences(pages.map((p) => p.text).join("\n\n")), adds = all.find((s) => ADDS.some((re) => re.test(s))) ?? (all.some((s) => ACCEPTED.test(s)) ? all.find(leavesOut) : undefined);
  if (!adds || !all.some((s) => /^dear\b/iu.test(s))) return null;
  const body = letterBody(pages, 8);
  return { words: body?.includes(adds) ? body : null };
}

type Letter = { id: string; day: number | null; pages: { text: string }[] };
const of = (day: number | null) => (day == null ? "" : ` of ${dayText(day)}`);
const says = (d: Letter, words: string[]) => `The insurer’s letter${of(d.day)} says: “${words.join(" ")}”`;

/** What one policy's letters (newest first) say of its terms: the change of terms still standing, every letter that adds an
 * exclusion, and any later one that speaks of exclusions. Which exclusion a later letter means is often not known, so none
 * is dropped, and a later letter that is not quoted is always named: a quote is never given as the last word. Pure. */
export function policyLetterNotes(letters: readonly Letter[], start: number | null): string[] {
  const quoted = new Map<string, string>();
  const latest = letters.find((d) => speaksOfTerms(d)), said = latest ? termsLetterOf(latest.pages) : null;
  if (said && (start == null || start < said.from)) quoted.set(latest!.id, says(latest!, said.words));
  const added = letters.map((d) => exclusionLetterOf(d.pages)), last = added.reduce((at, x, i) => (x ? i : at), -1);
  letters.slice(0, last + 1).forEach((d, i) => {
    const text = letterSentences(d.pages.map((p) => p.text).join("\n\n")), body = added[i] ? added[i]!.words : letterBody(d.pages, 8);
    if (added[i] && !body) quoted.set(d.id, `The insurer’s letter${of(d.day)} speaks of an exclusion on this policy. Read the whole letter on the Documents page.`);
    else if (body?.length && (added[i] || text.some((s) => SPEAKS_OF_EXCLUSION.test(s)))) quoted.set(d.id, says(d, body));
  });
  if (!quoted.size) return [];
  const oldest = letters.reduce((at, d, i) => (quoted.has(d.id) ? i : at), -1), later = letters.slice(0, oldest).filter((d) => !quoted.has(d.id)), dated = later.find((d) => d.day != null);
  const more = !later.length ? [] : [later.length === 1 ? `${dated ? `A later letter, of ${dayText(dated.day!)},` : "Another letter"} is also on file. Read it on the Documents page.`
    : `${later.length} ${later.every((d) => d.day != null) ? "later" : "other"} letters are also on file${dated ? `, the last of ${dayText(dated.day!)}` : ""}. Read them on the Documents page.`];
  return [...letters.flatMap((d) => quoted.get(d.id) ?? []), ...more];
}
const speaksOfTerms = (d: Letter) => d.pages.some((p) => p.text.split("\n").some((l) => ABOUT.test(l) && (TERM_LABEL.test(l.trim()) || !/^(?:dear\b|[^:]{2,40}:)/iu.test(l.trim()))));

/** The newest letter of one policy (newest first) that adds an exclusion, and whether that still stands on its own: a longer
 * letter, or a later one that speaks of exclusions, may take it back, so then it only "speaks of" one. Pure. */
export function exclusionAdded(letters: readonly Letter[]): { day: number | null; adds: boolean } | null {
  const at = letters.findIndex((d) => exclusionLetterOf(d.pages));
  if (at < 0) return null;
  const later = letters.slice(0, at).some((d) => letterSentences(d.pages.map((p) => p.text).join("\n\n")).some((s) => SPEAKS_OF_EXCLUSION.test(s)));
  // An acceptance on changed terms may still be an offer, and says so in too many ways: Home only says that it speaks of one.
  const adds = letterSentences(letters[at].pages.map((p) => p.text).join("\n\n")).some((s) => ADDS.some((re) => re.test(s)) && !/\b(?:accepted|approved)\b/iu.test(s));
  return { day: letters[at].day, adds: !later && adds && !!exclusionLetterOf(letters[at].pages)!.words };
}
/** Home's line for it: which policy, and that Coverage has the letter's words (DC 16 Dec: nothing more). Pure. */
export const exclusionLine = (title: string | null, x: { day: number | null; adds: boolean }) =>
  `The insurer’s letter${of(x.day)} ${x.adds ? "adds an exclusion to" : "speaks of an exclusion on"} ${title ?? "a policy"}.`;

type Cover = { product?: string | null; coverKey: string; policyNumber: string | null; riderOf?: string | null; notInForce?: string | null; startDate: string | null; source: { documentId: string } };
/** What the latest letter about a policy's terms says, by cover key: once for each policy, on its first card. */
export async function termsLetters(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const { cover, start, letters } of await lettersByPolicy(accountId, person, insurerOf, shared)) {
    const notes = policyLetterNotes(letters, start);
    if (notes.length) out.set(cover.coverKey, notes.join("\n"));
  }
  return out;
}

/** The person's policies with a letter that adds an exclusion, for Home, where the card says "Covered" with no such word:
 * the same letters Coverage quotes. */
export async function exclusionLines(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string>, titleOf: (documentId: string) => string | null): Promise<string[]> {
  return [...new Set((await lettersByPolicy(accountId, person, insurerOf, shared)).flatMap(({ cover, letters }) => {
    const x = exclusionAdded(letters);
    return x ? [exclusionLine(coverTitle(cover.product) ?? titleOf(cover.source.documentId), x)] : [];
  }))];
}

/** The policy as its cover names it: one paper can list several (Critic on #1536). Never only a kind of paper. */
const coverTitle = (product: string | null | undefined) => { const n = product?.trim(); return n && !isPaperTypeName(n) && !isNoticeHeading(n) ? n : null; };
/** Each policy's letters, newest first, on its first card. */
async function lettersByPolicy<C extends Cover>(accountId: string, person: { id: string; name: string; covers: C[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string>): Promise<{ cover: C; start: number | null; letters: Letter[] }[]> {
  const out: { cover: C; start: number | null; letters: Letter[] }[] = [], covers = person.covers.filter((c) => !c.notInForce && !c.riderOf && (normalizedIdentifier(c.policyNumber) ?? "").length >= 5);
  if (!covers.length) return out;
  // Every letter about the policy, whatever it says: a later one may matter in words no pattern knows.
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "renewal_statement", "other"], null, 40))
    .filter((d) => letterIsFor(d.pages, person.name, shared.has(normalizedIdentifier(d.policy_number) ?? "")))
    .sort((a, b) => (b.day ?? Infinity) === (a.day ?? Infinity) ? 0 : (b.day ?? Infinity) - (a.day ?? Infinity));
  const done = new Set<string>();
  for (const c of covers) {
    const number = normalizedIdentifier(c.policyNumber)!, start = dayOf(c.startDate?.slice(0, 10));
    if (done.has(number)) continue;
    done.add(number);
    out.push({ cover: c, start, letters: letters.filter((d) => normalizedIdentifier(d.policy_number) === number && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer)) });
  }
  return out;
}
