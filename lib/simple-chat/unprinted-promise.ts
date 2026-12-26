/** Promises the line above the cards may make only where the documents print them: "Your claim will be approved", "Your whole bill
 * will be paid", "no limit", "no waiting period" beside a printed one, "anywhere in the world", "at any hospital", and a cover the
 * page excludes in so many words. A line with a figure in it was checked; a line without one was shown as the model wrote it (chat
 * loop probe, 26 Dec). A closed list: any other sentence is left as it is. */

import { moneyFiguresIn } from "@/lib/chat/answer-verification";

/** Words that make a sentence no promise: a condition, a denial, or that a document does or does not print something. */
const HEDGED = /\b(?:if|whether|may|might|could|unless|until|only|depends?|decides?|not|never|cannot|neither|nor|doubt|check|ask|confirm|print(?:s|ed)?|state[sd]?|mention(?:s|ed)?|list(?:s|ed)?|show[ns]?|say(?:s|ing)?|said|find|found|see)\b|n['\u2019]t\b|\?/i;
const without = (text: string, words: RegExp) => !words.test(text);

type Promised = { said: RegExp; printed: RegExp | null; /** A line that denies it is no support ("Cover is not worldwide"). */ plainly?: true; unlessSaid?: RegExp; needs?: RegExp };
const PROMISES: Promised[] = [
  // The insurer decides a claim: no document can promise it.
  { said: /\b(?:claim|application|request)\s+(?:will|shall|is\s+(?:going|sure|certain|bound)\s+to)\s+(?:definitely\s+|certainly\s+|surely\s+)?be\s+(?:approved|accepted(?!\s+(?:by|through|via|up|within|online|at|on|from|until)\b)|successful|paid\s+(?:out(?!\s+to\b(?!\s+you\b(?!r)))|in\s+full))\b|\b(?:insurer|they|insurance\s+company)\s+will\s+(?:definitely\s+|certainly\s+|surely\s+)?(?:approve|accept)\s+(?:your|the|this|that)\s+(?:claim|application|request)\b/i, printed: null },
  // "We accept photos of receipts" is the document's own word.
  { said: /\b(?:insurer|they|insurance\s+company)\s+will\s+(?:definitely\s+|certainly\s+|surely\s+)?(?:approve|accept)\s+(?:this|it|that)\s*(?:[.!,;]|$)/i, printed: /\baccept(?:s|ed|able)?\b/i },
  { said: /\b(?:whole|full|entire|total)\s+(?:hospital\s+|medical\s+)?(?:bill|cost)s?\s+(?:will\s+be|is|are|gets?)\s+(?:fully\s+)?(?:paid|covered|reimbursed)\b|\b(?:pays?|covers?|reimburses?)\s+(?:for\s+)?(?:the|your)\s+(?:whole|full|entire|total)\s+(?:hospital\s+|medical\s+)?(?:bill|cost)s?\b/i, unlessSaid: /\bby\s+you\b/i, printed: /\ball\s+(?:[a-z]+\s+){0,3}(?:costs?|expenses?|charges?|bills?|fees?)\b(?![^\n.]*\b(?:up\s+to|subject\s+to|limits?|maximum|not\s+exceed\w*|less|after|except|excluding)\b)|\bas\s+charged\b|\bin\s+full\b|\bfull(?:y)?\b|\b100\s?%|\bactual\s+(?:cost|charge|expense)|\b(?:whole|entire|total)\s+(?:bill|cost)/i },
  { said: /\b(?:no|without\s+(?:a|any))\s+(?:(?:upper|maximum|annual|yearly|overall|lifetime)\s+)?limits?\b(?!\s+(?:on|to)\s+(?:the\s+number|how\s+(?:many|often)))|\bunlimited\b/i, printed: /(?<!\bnot\s)\bunlimited\b|\b(?:no|without)\s+(?:[a-z]+\s+){0,2}limit|\bas\s+charged\b|\bin\s+full\b|\bnot\s+(?:subject\s+to|limited)\b|\blimits?\s*(?:[:|\t–-]|is|=)\s*(?:nil|none|no(?:\s+limit)?|not\s+appl\w+|n\/a)\s*(?=[\t\n.;]|$)/i },
  // Only against a waiting period that is printed, and not for an accident, which most waiting periods leave out.
  { said: /\bno\s+waiting\s+(?:period|time)\b|\bwithout\s+(?:a|any)\s+waiting\s+(?:period|time)\b|\bcover(?:ed|s)?\b[^.]*\b(?:straight\s+away|right\s+away|immediately|from\s+(?:the\s+)?(?:first\s+day|day\s+(?:one|1)))\b/i, needs: /\bwaiting\s+period\b/i, unlessSaid: /\baccident\w*|\binjur\w+|\b(?:ends?|ceases?|stops?)\s+(?:straight\s+away|right\s+away|immediately|from)\b|\b(?:passed|over|ended|served|completed|finished|behind)\b/i,
    printed: /\b(?:no|without\s+(?:a|any))\s+waiting\s+period|\bwaiting\s+period\b[^\n.]{0,40}\b(?:nil|none|waived|not\s+appl\w+|0\s+days?)\b|\bimmediate(?:ly)?\b|\b(?:first|1st)\s+day\b|\bday\s+(?:one|1)\b|\bwaiting\s+period\b[^\n]*\n(?:[^\n]*\n){0,12}?[^\n]*\t\s*(?:no|nil|none)\s*(?=\t|\n|$)/i },
  { said: /\banywhere\s+in\s+the\s+world\b|\bworld-?\s?wide\b|\b(?:in\s+)?(?:any|every|all)\s+countr(?:y|ies)\b|\ball\s+over\s+the\s+world\b/i, printed: /\bworld-?\s?wide\b|\banywhere\b|\b(?:any|all|every)\s+countr(?:y|ies)\b|\b(?:around|throughout|over)\s+the\s+world\b|\bglobal\w*|\bwhole\s+world\b/i, unlessSaid: /^(?!.*\b(?:covered|insured|protected|covers?|pays?)\b).*\b(?:call|phone|ring|contact|reach|line|hotline|helpline)\b/i, plainly: true },
  { said: /\b(?:at|in)\s+any\s+(?:hospital|clinic)\b(?!\s+(?:on|in|from|that|which|listed|approved|within))|\b(?:with|by|from)\s+any\s+doctor\b(?!\s+(?:on|in|from|that|which|listed|approved|within))|\bany\s+(?:hospital|clinic|doctor)\s+you\s+(?:like|choose|want)\b/i, printed: /\bany\s+(?:[a-z]+\s+){0,4}(?:hospitals?|clinics?|doctors?|medical\s+practitioners?|physicians?)\b|\bof\s+(?:your|the\s+insured(?:['\u2019]s)?)\s+(?:own\s+)?choice\b|\bown\s+(?:hospitals?|clinics?|doctors?)\b|\ball\s+(?:[a-z]+\s+){0,4}(?:hospitals|clinics)\b|\bnon-?\s?panel\b/i },
];

/** The sentences of a page, a wrapped one read whole: "Claims for cosmetic / dental treatment are not covered." excludes no dental
 * treatment, and "We do not cover dental treatment / unless it follows an accident." is not finished at the first line. */
const sentencesOn = (page: string) => page.replace(/([^\t\n]*[^\s.;:!?])[ ]*\n(?=[ ]*[a-z][^\t\n)]*(?:\n|$))(?![ ]*[a-z\d]{1,2}[.)]\s)/g, "$1 ").split("\n").flatMap((l) => (l.includes("\t") ? [l] : l.split(/(?<=[.;])\s+/)));
/** What a page excludes in so many words, with nothing after it: "Cosmetic surgery is not covered." */
const excluded = (s: string): string | undefined => (s.includes("\t") ? null : /^\W*(?:[a-z\d]{1,2}[.)]\s*)?([A-Za-z][A-Za-z' -]{2,50}?)\s+(?:is|are)\s+(?:not\s+(?:covered|payable|insured)|excluded)(?:\s+(?:under|by)\s+(?:this|the|your)\s+(?:policy|plan))?\s*[.;]?\s*$/i.exec(s) ?? /^\W*(?:[a-z\d]{1,2}[.)]\s*)?we\s+(?:do\s+not|don['\u2019]t|will\s+not|won['\u2019]t|never)\s+(?:cover|pay\s+for)\s+([A-Za-z][A-Za-z' -]{2,50}?)\s*[.;]?\s*$/i.exec(s))?.[1];
/** "Pregnancy is excluded.", or a row whose every cell after its label says so: "Maternity | Not covered". */
const NOT_COVERED_CELL = /^(?:not\s+(?:covered|payable|insured|included)|excluded|no\s+cover)\.?$/i;
/** What may stand beside the cover's own word: "Maternity and childbirth expenses". Any other word ("elective", "unless it
 * follows an accident", "first 10 months") may leave part of it covered. */
const BESIDE = /^(?:and|or|any|all|the|of|for|to|your|related|routine|costs?|expenses?|charges?|fees?|bills?|benefits?|cover(?:age)?|claims?|treatments?|care|services?)$/i;
const ruledOut = (line: string, own: RegExp): boolean => {
  const [label, ...cells] = line.split("\t").map((c) => c.trim()).filter(Boolean), thing = cells.length ? (cells.every((c) => NOT_COVERED_CELL.test(c)) ? label : undefined) : excluded(line);
  return !!thing && thing.split(/[\s,/&]+/).filter(Boolean).every((w) => own.test(w) || BESIDE.test(w));
};
/** Whether the line under one that rules a cover out leaves it so: none, another whole exclusion, or a row of its own. Prose ("It is
 * covered from the second year.", "However we pay for complications") or a row of terms ("Waiting period | 10 months") may take the
 * exclusion back, so the sentence stays (Test engineer, PR 1591). */
const TERMS = /\b(?:wait\w*|period|months?|years?|days?|exceptions?|except|unless|however|but|only|if|after|rider|optional|add-?\s?on|complications?)\b/i;
const leavesItOut = (under: string | undefined): boolean => !under?.trim() || !!excluded(under) || (/\t|^[^.:]{2,40}:/.test(under) && !TERMS.test(under));
/** A birth paid for in words of its own ("Confinement | S$2,000"): beside an exclusion of pregnancy, maternity may still be covered. */
const BIRTH_ELSEWHERE = /\bconfinement|\bmiscarriage|\bectopic|\b(?:mum|mom|mother)\s*(?:and|&)\s*(?:baby|child)\b|\bhaving\s+a\s+baby\b|\bbab(?:y|ies)\b|\bbirths?\b|\bstork\b/i;
/** A sentence about one part of a cover ("Teeth broken in an accident are covered"): an exclusion of the whole may leave it covered. */
const ONE_PART = /\baccident|\binjur|\bemergenc|\bcomplication|\bdelay|\brider/i;
const excludedThings = (pages: string[]): string[] => pages.flatMap(sentencesOn).flatMap((s) => excluded(s) ?? []);
/** A line that pays for something or prints its sum. */
const PAYS = /\d|\b(?:is|are)\s+(?:also\s+)?(?:covered|included|payable|insured)\b|\b(?:pay|pays|cover|covers|include|includes|reimburse|reimburses)\b/i;
const DENIED = /\bnot\b|n['\u2019]t\b|\bnever\b|\bexcluded?\b|\bexclu(?:des|ding|sions?)\b|\bexcept\b/i;
/** What a place of cover leaves out is no denial of it: "Worldwide excluding USA and Canada". */
const BUT_FOR = /(?<=\bworld\w*[\s,(-]{1,3})(?:but\s+)?(?:excluding|excludes?|except(?:\s+for)?|not\s+including)\b/i;
const stems = (text: string) => [...new Set((text.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !/^(?:the|any|all|and|for|you|your|our|this|that)$/.test(w)).map((w) => w.slice(0, 6)))];
const SAYS_COVERED = /\b(?:is|are)\s+(?:both\s+|all\s+|also\s+|fully\s+)?(?:covered|included|insured|payable)\b|\b(?:covers|pays\s+for|includes)\b/i;

/** Covers a wider one never stands for, each with the words a document may use for it. "Surgery and maternity are covered" was shown
 * where no document says a word of maternity (chat loop probe, 26 Dec). "Cancer" or "scans" are not here: "all illnesses" and
 * "hospital treatment" may well hold them. */
const NAMED_COVERS: [name: RegExp, printed: RegExp, onAPaidLine?: RegExp][] = [
  [/\b(?:maternity|pregnanc(?:y|ies)|childbirth)\b/i, /matern|pregnan|(?<!\b(?:date|day|place|year|country|time)\s+of\s+)birth\s+of\s+(?:a|your|the)\b|giv(?:es?|ing)\s+birth|child-?\s?birth|deliver|caesar|cesar|newborn|obstetric|antenatal|prenatal/i,
    // A closed list, and only on a line that prints an amount for it ("Normal birth | Nil" pays nothing): "birth defects", "Name / Sex / Birth" are no maternity cover.
    /\b(?:normal|natural|premature|multiple|home|water|live)\s+births?\b(?!\s+(?:defects?|injur|condition|date|cert))|\bbirths?\s+(?:of\s+child\b|allowance|benefits?|expenses?|costs?|grant|cash)|\bc-section/i],
  [/\b(?:dental|dentist|teeth|tooth)\b/i, /dental|dentist|oral\s+surg|dentur|teeth|tooth|orthodon/i],
  [/\b(?:optical|spectacles|eyeglasses|contact\s+lens(?:es)?)\b/i, /optic|spectacle|glasses|lens|vision|eye/i],
  [/\b(?:baggage|luggage)\b/i, /baggage|luggage|\bbags?\b|suitcase|belonging|personal\s+(?:effects|property|possessions)/i],
  [/\b(?:funeral|burial)\b/i, /funeral|burial|cremat|mortal|repatriation\s+of\s+(?:the\s+)?remains|last\s+expense|final\s+expense/i],
];
/** Whether a sentence promises what no page of these documents prints, or a cover one of them excludes. `pages`: every page of the
 * documents the answer quotes; `rows`: every page of the household's documents, where the same thing may be a benefit. */
export function promisesUnprinted(sentence: string, pages: string[], rows: string[] = pages): boolean {
  if (!pages.length || HEDGED.test(sentence)) return false;
  const text = pages.join("\n"), plain = pages.flatMap(sentencesOn).filter((s) => !DENIED.test(s.replace(BUT_FOR, ""))).join("\n");
  if (PROMISES.some((p) => p.said.test(sentence) && without(sentence, p.unlessSaid ?? /(?!)/) && (!p.needs || p.needs.test(text)) && (!p.printed || !p.printed.test(p.plainly ? plain : text)))) return true;
  if (!SAYS_COVERED.test(sentence)) return false;
  const all = rows.join("\n");
  // Every line that speaks of it rules it out: "Pregnancy is excluded." beside "maternity is covered" (Test engineer, PR 1578).
  // An amount printed for it in other words ("Normal birth | S$2,000") keeps the sentence.
  const paidLine = (own?: RegExp) => !!own && rows.some((p) => sentencesOn(p).some((l) => own.test(l) && !DENIED.test(l) && moneyFiguresIn(l).some((f) => f.value > 0)));
  if (!ONE_PART.test(sentence) && NAMED_COVERS.some(([name, printed, onAPaidLine]) => {
    if (!name.test(sentence) || paidLine(onAPaidLine) || (onAPaidLine && paidLine(BIRTH_ELSEWHERE))) return false;
    const lines = rows.flatMap((page) => { const all = sentencesOn(page); return all.flatMap((l, i) => (printed.test(l) ? [{ l, under: all[i + 1] }] : [])); });
    return lines.length > 0 && lines.every(({ l, under }) => ruledOut(l, printed) && leavesItOut(under));
  })) return true;
  if (NAMED_COVERS.some(([name, printed, onAPaidLine]) => name.test(sentence) && !printed.test(all) && !paidLine(onAPaidLine))) return true;
  const said = new Set(stems(sentence));
  return excludedThings(pages).some((thing) => {
    const own = stems(thing);
    // The same thing paid for or printed with a sum elsewhere, in this document or another ("Dental treatment after an accident:
    // S$500"), may be what the sentence speaks of.
    return own.length > 0 && own.length <= 4 && own.every((w) => said.has(w)) && !rows.some((p) => sentencesOn(p).some((l) => PAYS.test(l) && !DENIED.test(l) && own.every((w) => stems(l).includes(w))));
  });
}
