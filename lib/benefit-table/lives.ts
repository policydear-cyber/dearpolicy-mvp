/** Who a page is about: whether it prints a person's name, and whether it may name a life other than theirs. Shared by
 * the benefit table's checks (a premium is used only on a page about one life) and the simple chat's checks (a sum insured
 * is read as a person's own only on such a page). Pure. */
import { nameAccentsConflict, normalizePersonName } from "@/lib/insurance";
import { generationOf, GENERATION_MARK } from "@/lib/family/name-words";
import { MONEY_SIGN } from "@/lib/format/currency";

/** The page without another generation's name, and whether it had one: "John Smith Jr" is not John Smith, nor "John Smith
 * Sr" John Smith Jr, so neither says the page is about him. This person's own name is left as they write it. Written in the name's own order or family name first ("Smith, John Jr", "Smith Jr, John"). */
function withoutOtherGeneration(person: string, pageText: string): { text: string; other: boolean } {
  if (!/(?<![\p{L}])(?:jr|jnr|junior|sr|snr|senior|ii|iii|iv|second|2nd|third|3rd)(?![\p{L}])/iu.test(pageText)) return { text: pageText, other: false };
  const own = generationOf(person), words = (own?.without ?? person).split(/[^\p{L}\p{M}\p{N}'\u2019-]+/u).filter(Boolean);
  if (words.length < 2) return { text: pageText, other: false };
  const mark = GENERATION_MARK + "(?![\\p{L}\\p{M}\\p{N}])\\.?", ends = "(?=[ \\t]*(?:$|[,();/|&]|\\d)|\\t|[ ]+[-\\u2013\\u2014][ ])";
  const gap = "[ .,(]+", escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const orders = escaped.map((_, i) => [...escaped.slice(i), ...escaped.slice(0, i)]);
  const names = [...orders.map((o) => o.join(gap) + gap + mark + ends), ...orders.slice(1).map((o) => o.slice(0, -1).join(gap) + gap + mark + "[ ]*,[ ]*" + o[o.length - 1])];
  let other = false;
  const text = pageText.replace(new RegExp(`(?<![\\p{L}\\p{M}])(?:${names.join("|")})`, "gimu"), (found) => {
    const theirs = generationOf(found.replace(/\s+/g, " "))?.mark;
    // His own mark, however the page writes it ("Junior" for a "Jr"), reads as he writes it.
    if (!theirs || theirs === own?.mark) return theirs ? person : found;
    other = true;
    return " ";
  });
  return { text, other };
}

export function nameOnPage(person: string, page0: string) {
  const pageText = withoutOtherGeneration(person, page0).text;
  const words = normalizePersonName(person).split(" ").filter((w) => w.length > 1);
  const page = ` ${normalizePersonName(pageText.replace(/,/g, " "))} `;
  if (!words.length || !words.every((w) => page.includes(` ${w} `))) return false;
  // Accents the page prints on this name are part of it: a page printing "Nguyễn Thị Thư" is not about "Nguyễn Thị Thu"
  // (Test engineer on #1372: the sister's sum and premium were kept for her). A page or a profile printed without any
  // accent on these words says nothing, and matches as before.
  const written = (text: string) => text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1);
  const mine = written(person);
  if (mine.every((w) => normalizePersonName(w) === w)) return true;
  const plain = new Set(words), onPage = new Set(written(pageText).filter((w) => plain.has(normalizePersonName(w))));
  if ([...onPage].every((w) => normalizePersonName(w) === w)) return true;
  return mine.every((w) => onPage.has(w));
}

/** Whether a page may name a life other than this person: another household member's name anywhere on it, a word for
 * another insured person (spouse, child, dependant, covered members), a second or joint life, or a life line naming someone
 * else. Fail-safe: a premium on such a page may be the other life's, so it is not used, even when it is in fact this
 * person's (TE #97). A line naming a thing that is insured ("Insured home: Blk 123 Example Road", "Insured vehicle: …") names
 * no life, only when the thing is the label's last word ("Insured vehicle driver: Bo Tan" still names one; Critic on #679) (fresh review round 2: a home schedule's premium was withheld for its address line). */
const LIFE_LINE = /\b(?:(?:joint\s+)?life\s+(?:assured|insured)|assured|insured(?:\s+person)?|policy\s*holder|proposer|owner)\b(?!\s+(?:home|house|property|premises|address|location|building|contents|vehicle|car|motorcycle|items?|articles?|risk|trip|journey|destination|sum|amount|value|period)[ \t]*[:\t])[^:\t\n/]{0,20}[:\t][ \t]*:?[ \t]*([^\t\n]+)/gi;
const HEADER_WORD = /^(?:premiums?|sum|benefits?|cessation|commencement|date|term|plan|amount|policy|basic|rider|insured|assured)$/;
const OTHER_INSURED = /\b(?:spouses?|wife|husband|child(?:ren)?|sons?|daughters?|dependa?ents?|covered\s+(?:members?|persons?)|insured\s+members?|family\s+members?)\b|\b(?:life\s+(?:assured|insured)|insured(?:\s+person)?|assured)\s*(?:\(?\s*(?:2|3|ii|iii|two)\s*\)?)(?![\d.])|\bsecond\s+(?:life|insured)\b|\bjoint\s+life\b/i;
const FIGURE_AFTER_LABEL = new RegExp(String.raw`${MONEY_SIGN}\s?\d[\d,]*(?:\.\d+)?`, "gi");
/** The person's name as a document linked to them prints it: a household's "John Smith" whose own document names only "John
 * Smith Jr" is that John Smith, since the household linked it to him. Never when the document prints the plain name too
 * (father and son), more than one mark, or when another member's name carries a mark. */
export function printedAs(person: string, documentText: string, people: string[]): string {
  if (generationOf(person) || people.some((name) => generationOf(name)) || nameOnPage(person, documentText)) return person;
  const marked = ["Jr", "Sr", "II", "III", "IV"].map((mark) => `${person} ${mark}`).filter((name) => nameOnPage(name, documentText));
  return marked.length === 1 ? marked[0] : person;
}

export function otherLife(pageText: string, person: string, people: string[]): boolean {
  if (OTHER_INSURED.test(pageText)) return true;
  const own = normalizePersonName(person).split(" ").filter((w) => w.length > 1);
  // A name with another mark is another life: the son "John Smith Jr" on a page read for John Smith, his father.
  const mark = generationOf(person)?.mark;
  const otherGeneration = (name: string) => { const theirs = generationOf(name)?.mark; return !!theirs && theirs !== mark; };
  const same = (name: string) => { if (otherGeneration(name)) return false; const n = normalizePersonName(name.replace(/,/g, " ")).split(" ").filter((w) => w.length > 1); return !nameAccentsConflict(name, person) && (n.every((w) => own.includes(w)) || own.every((w) => n.includes(w))); };
  if (people.some((name) => !same(name) && nameOnPage(name, pageText))) return true;
  return [...pageText.matchAll(LIFE_LINE)].some((m) => {
    // A figure is not a name: "Sum Insured\tRM 250,000" names no one, as "Sum Insured\tS$250,000" does not (parity test, 25 Oct).
    const line = withoutOtherGeneration(person, m[1]);
    if (line.other || otherGeneration(m[1])) return true;
    const named = normalizePersonName(line.text.replace(FIGURE_AFTER_LABEL, " ").replace(/,/g, " ")).split(" ").filter((w) => w.length > 1 && /^[a-z]+$/.test(w));
    // A table header ("Assured/ Premium Cessation …") is column titles, not a name.
    if (named.some((w) => HEADER_WORD.test(w))) return false;
    return named.length > 0 && !named.every((w) => own.includes(w)) && !own.every((w) => named.includes(w));
  });
}
