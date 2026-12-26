/** The server's checks on the simple chat's answer, before anything is shown. Pure: it reads only the household's
 * library (lib/simple-chat/library.ts) and the model's JSON (lib/simple-chat/prompt.ts).
 *
 * 1. Sources come from the stored pages, never from the model's own page numbers: each quote is found in the stored
 *    page text, and the document and page shown are where it was found (Evidence Reviewer, 20 Oct 2026: the baseline
 *    cited the wrist row as page 12 when it is on page 13).
 * 2. Amounts appear only on cards the server builds: a currency-signed figure printed in the quote, or a percentage the
 *    quote prints of the sum its own table heading prints on that page, or a "% of Sum Insured" row worked out on the
 *    person's own printed sum insured for that same cover (both shown as illustrations). A figure with no sign counts only
 *    on a page that declares one currency for its figures (a policy schedule). A stay length the household wrote is worked
 *    out on a daily benefit's quoted start day and cap. A quote that cannot be found drops its amount or fact; a point
 *    about a file itself is stated from the library's own record instead.
 * 3. The model's own sentences carry no money at all (Critic round 39): any sentence of the bottom line, a card's text, a
 *    condition, a next step or the question that states money is left out. So nothing it writes can add amounts together
 *    or give a range (release-set C2), however it is worded. Phone, policy and code numbers the documents print, and file
 *    names, are not money.
 * 4. Alternatives are drawn as either/or only when they come from one document for one person; amounts from different
 *    documents are always separate cards.
 * 5. A condition is kept only when its own quoted words are printed in the same section of the statement's document, or,
 *    for a certificate line, in any document's section for that cover (release-set B1: a condition from one document must
 *    not be put on another document's row).
 * 6. At most one question back (release-set B2, B5): only the first question in "question" is kept, and questions written
 *    anywhere else are left out. */
import type { ChatAnswer, ChatCitation, ChatQuestion } from "@/types";
import type { AnswerStatement, StructuredAnswer } from "@/components/answer-cards";
import { promisesUnprinted } from "@/lib/simple-chat/unprinted-promise";
import { AGE_ROW, coversInMillions, coverInMillions, LETTER_MEANS_ELSE, moneyFiguresIn, ONLY_A_PRICE, sentencesOf, type StatedFigure } from "@/lib/chat/answer-verification";
import { MONEY_SIGN } from "@/lib/format/currency";
import { GENERIC_DISCLAIMER } from "@/lib/chat/generic-disclaimer";
import { keepsCapIn, noteMultiple, timesWords } from "@/lib/benefit-table/multiplier";
import { childCase, childLimitIn, childLimitNotes, childShareAllowed, householdLife, personStatus, provenAdult, printedLife, withoutChildLimit } from "@/lib/benefit-table/child-limit";
import { documentId, failureAdvice, offersTryAgain, onHold, onHoldWords, pageList, readInPart, sentence, stillReading, unreadable, type Household, type HouseholdDocument } from "./library";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";
import type { ModelAnswer, ModelStatement } from "./prompt";
import { nameOnPage, otherLife, printedAs } from "@/lib/benefit-table/lives";
import { PERSONAL_AUTHORITY_ROLES } from "@/lib/documents/intelligence";
import { HOUSEHOLD_CURRENCY_NOTE, householdCurrencyPages } from "@/lib/documents/household-currency";
import { documentCardTitle } from "@/lib/policies/document-name";
import { COVER_NOTE, COVER_NOTE_ID, coverNotePattern, isCoverNote, isOldCoverNote } from "@/lib/chat/cover-note";
import { GENERIC_QUESTION_WHY } from "./plain";
import { lineLabel, shareOfBill } from "@/lib/coverage/benefit-sum-line";
import { SAID_MONEY_HEAD, SAID_PLAN_COLUMN, saidHead, saidMoneyHead, SAID_COST_HEAD, SAID_COUNT_WORD, saidLabelBracketsPlain, SAID_NOT_MONEY_COLUMN, SAID_APPLIES, SAID_NEVER_MONEY_LABEL, saidLabelPrices } from "@/lib/documents/priced-label";

export const LEFT_OUT_AMOUNT = "I left out an amount I couldn’t find printed in your documents.";
export const LEFT_OUT_FACT = "I left out a point I couldn’t find in your documents.";
/** Said when the model gave points and none passed the checks, so a bottom line that introduces them ("here is each adult's
 * list") never stands alone (stress run 23 Oct, S070). */
export const NOTHING_SHOWN = "I couldn’t match the points behind this answer to words in your documents, so none are shown. Please ask again, or open the documents on the Documents page.";
export const NO_ANSWER = "I couldn’t put together an answer from your documents. Please ask again, or ask about one benefit at a time.";
export const ALTERNATIVES_NOTE = "These are alternatives under one benefit in the same document, not a total.";
export const DISCLAIMER = GENERIC_DISCLAIMER;

// ------------------------------------------------------------------ finding a quote in the stored pages
/** An ordinal's letters right after its number ("11th", "2nd", "1ST"), not followed by another letter. A page's text layer
 * often lifts them out as a superscript onto a line of their own ("th" above, "the 11\tday onwards" here), while a reader
 * copies the line as it reads ("the 11th day onwards"): live 17 Nov, a hospital cash row's quote was "not found" and the
 * row left the table. So the letters never count, on the page or in the quote. */
const ORDINAL_AT = (s: string, i: number) => /^(?:st|nd|rd|th)(?![a-z])/i.test(s.slice(i + 1, i + 4));
/** Text for matching: case, spacing, quote marks, dashes and an ordinal's letters do not count. `at[i]` is where character
 * i came from. */
function squash(s: string): { text: string; at: Int32Array } {
  // Characters are joined once and positions kept in a typed array: a cached page then holds a flat string and 4 bytes a
  // character, not a rope and a boxed array (Critic R445 M1).
  const chars: string[] = []; const at = new Int32Array(s.length); let n = 0;
  for (let i = 0; i < s.length; i++) {
    // Plain ASCII, nearly every character of a page, is decided by its code without a pattern test (Benefits load):
    // the same result as the general path below, which every other character still takes.
    const code = s.charCodeAt(i);
    if (code < 128) {
      if (code === 32 || (code >= 9 && code <= 13)) continue;
      chars.push(code === 96 ? "'" : code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : s[i]); at[n++] = i;
      // The letters go; a number after them stays apart from this one ("1st 30 days" is never "130 days"; Critic #528).
      if (code >= 48 && code <= 57 && ORDINAL_AT(s, i)) { i += 2; if (/^\s*\d/.test(s.slice(i + 1, i + 8))) { chars.push("~"); at[n++] = i; } }
      continue;
    }
    let c = s[i];
    if (/\s/.test(c)) continue;
    if (/[“”„"]/.test(c)) c = "\"";
    else if (/[‘’‚`´]/.test(c)) c = "'";
    else if (/[‐‑‒–—―−]/.test(c)) c = "-";
    chars.push(c.toLowerCase()); at[n++] = i;
  }
  return { text: chars.join(""), at: at.slice(0, n) };
}
/** A stored page's squashed text, made once: every quote of a household is looked for on every page, so squashing the
 * page again for each quote made the Benefits page take seconds on a large library. The page text is the key, so an
 * edited or re-read page is squashed afresh; the cache is emptied once it holds about 8 million characters. */
const squashedPages = new Map<string, { text: string; at: Int32Array }>();
let squashedChars = 0;
function squashPage(s: string): { text: string; at: Int32Array } {
  const hit = squashedPages.get(s);
  if (hit) return hit;
  if (squashedChars + s.length > 8_000_000) { squashedPages.clear(); squashedChars = 0; }
  const sq = squash(s);
  squashedPages.set(s, sq); squashedChars += s.length;
  return sq;
}
const fragmentsOf = (quote: string) => quote.split(/\s*(?:\.{3}|…)\s*/).map((f) => squash(f).text).filter((f) => f.length >= 4);

/** Where a quote was found: the document, the stored page, the stored words, and where on the page they start. */
export type Found = { docIndex: number; page: number; excerpt: string; offset: number; end?: number };

/** Where the quote is printed: every fragment on one page, in order. The model's document is tried first, then the rest. */
export function locateQuote(household: Household, quote: string, preferred: number | null): Found | null {
  // The library is sent with < and > escaped (library.ts); a quote copied from it is read back unescaped.
  const frags = fragmentsOf(quote.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  if (!frags.length) return null;
  const order = household.documents.map((_, i) => i);
  if (preferred != null && preferred >= 0 && preferred < order.length) order.sort((a, b) => (a === preferred ? -1 : b === preferred ? 1 : a - b));
  for (const di of order) {
    // Text of a file the app could not read is never sent to the model, so nothing may be quoted from it.
    if (unreadable(household.documents[di])) continue;
    for (const page of household.documents[di].pages) {
      const sq = squashPage(page.text);
      let from = 0, start = -1, end = -1, ok = true;
      for (const f of frags) {
        const i = sq.text.indexOf(f, from);
        if (i < 0) { ok = false; break; }
        if (start < 0) start = i;
        end = i + f.length; from = end;
      }
      if (!ok) continue;
      const excerpt = page.text.slice(sq.at[start], sq.at[end - 1] + 1).replace(/[ \t]+/g, " ").trim();
      return { docIndex: di, page: page.page, excerpt: excerpt.length > 700 ? excerpt.slice(0, 700) + "…" : excerpt, offset: sq.at[start], end: sq.at[end - 1] + 1 };
    }
  }
  return null;
}

const wordsOf = (s: string) => s.toLowerCase().match(/[a-z]+|\d[\d,]*(?:\.\d+)?/g) ?? [];
/** A table row the page's text split over two lines in a different order ("Mobility aid upon Accidental Total & Up to
 * S$10,000" / "Permanent Disablement*", release-set H7): every word and figure of the quote on one line and the next,
 * on one page, the second line only the label's end: no figure (so the quote's figures are on the first line), no tab, and not the start of another row (a bullet, number or letter), so a label is never paired with the
 * next row's figure (R60-1). The excerpt is those two lines as stored. A quote of fewer than four words, or two places
 * that fit, gives none. */
function acrossTwoLines(household: Household, quote: string): Found | null {
  const want = wordsOf(quote.replace(/\s*(?:\.{3}|…)\s*/g, " "));
  if (want.length < 4) return null;
  const hits: Found[] = [];
  household.documents.forEach((d, di) => {
    if (unreadable(d)) return;
    for (const p of d.pages) {
      const lines = p.text.split("\n");
      let at = 0;
      for (let i = 0; i + 1 < lines.length; i++) {
        const start = at; at += lines[i].length + 1;
        const have = new Set(wordsOf(`${lines[i]} ${lines[i + 1]}`));
        const next = lines[i + 1];
        if (/\d|\t/.test(next) || /^\s*(?:[-•*·]|\(?[A-Za-z0-9]{1,3}[.,)])\s/.test(next) || !next.trim()) continue;
        if (want.every((w) => have.has(w)) && !want.every((w) => new Set(wordsOf(lines[i])).has(w)))
          hits.push({ docIndex: di, page: p.page, excerpt: `${lines[i].trim()} ${lines[i + 1].trim()}`.replace(/[ \t]+/g, " "), offset: start + (lines[i].length - lines[i].trimStart().length) });
      }
    }
  });
  return hits.length === 1 ? hits[0] : null;
}

// ------------------------------------------------------------------ amounts
const CENT = (n: number) => Math.round(n * 100);
const sameValue = (a: number, b: number) => CENT(a) === CENT(b);
/** Every number printed in a text (money or not), as values. */
const numbersIn = (text: string) => [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ""))).filter(Number.isFinite);

type Currency = { sign: string; resolved: boolean };
const SIGN: Record<string, string> = { SGD: "S$", USD: "US$", MYR: "RM", HKD: "HK$", AUD: "A$", EUR: "€", GBP: "£", JPY: "¥", "$": "$" };
/** The currency of an amount, resolved only when the words it rests on print that currency, when a bare "$" stands in
 * a document that names Singapore dollars and no other currency anywhere in it (a Singapore scheme's benefit summary
 * prints "S$" in one table and "$250" in the next), or when it stands on a page that declares one currency for every
 * figure on it (pageCurrency: a policy schedule's "Insured Amount : $100,000.00  Currency : Singapore Dollar", in a long
 * pack whose fund pages name other currencies). The benefit table reads the same page declaration (check.ts). */
function currencyOf(amountText: string, evidence: string, doc?: HouseholdDocument, page?: number): Currency {
  const f = moneyFiguresIn(amountText)[0];
  const printed = moneyFiguresIn(evidence).map((x) => x.currency);
  const named = /\bSGD\b|S\$|Singapore dollars?/i.test(evidence) ? "SGD" : null;
  if (f && f.currency !== "$") return { sign: SIGN[f.currency] ?? f.currency, resolved: printed.includes(f.currency) || named === f.currency };
  if (printed.includes("SGD") || (named && !printed.some((c) => c !== "$" && c !== "SGD"))) return { sign: "S$", resolved: true };
  if (doc && !printed.some((c) => c !== "$") && documentCurrency(doc) === "SGD") return { sign: "S$", resolved: true };
  const declared = doc && page != null && !printed.some((c) => c !== "$") ? pageCurrency(doc.pages.find((p) => p.page === page)?.text ?? "") : null;
  if (declared && SIGN[declared]) return { sign: SIGN[declared], resolved: true };
  return { sign: "$", resolved: false };
}
const docCurrencies = new WeakMap<HouseholdDocument, string | null>();
/** Anything in a document that may be another currency (Critic R124-1): "dollars" not after "Singapore" ("U.S. dollars",
 * "Canadian dollars"), a currency code other than SGD beside a number ("USD 500", "500 RMB"), a sign with letters before
 * "$" other than S$, SG$ or SGD$ ("NT$", "HK$"), another currency sign, a currency's name, or a foreign-currency clause. Codes are
 * matched from the currency list, in capitals, so a scheme's own abbreviations ("GPA 600", "GTL") never count. */
const OTHER_CODES = "USD|EUR|GBP|JPY|CNY|RMB|HKD|AUD|NZD|CAD|CHF|MYR|IDR|THB|INR|PHP|KRW|TWD|NTD|VND|AED|SAR|QAR|BND|MOP|SEK|NOK|DKK|ZAR|BRL|MXN|RUB|TRY|ILS|LKR|PKR|BDT|MMK|KHR|LAK";
const OTHER_CODE = new RegExp(String.raw`(?<![A-Z])(?:${OTHER_CODES})(?![A-Z])`);
const OTHER_WORDS = new RegExp([
  String.raw`(?<!singapore\s)\bdollars?\b`,
  String.raw`(?<![a-z])(?!s\$|sg\$|sgd\$)[a-z]{1,3}\$`,
  String.raw`[€£¥₹฿₩₱₫₺₽₪]|\brs\.?\s?\d`,
  String.raw`\b(?:euros?|pounds?\s+sterling|yen|yuan|renminbi|rupees?|rupiah|baht|ringgit|pesos?|won(?!['’]t)|francs?|dirhams?|riyals?)\b`,
  String.raw`\bforeign\s+currenc|\bexchange\s+rates?\b`,
].join("|"), "i");
/** Wording that speaks of an amount in no particular currency: "the dollar amount", "a dollar limit", "paid dollar for
 * dollar" (AIA schedule: "impose limits on the dollar amount"). Taken out before OTHER_WORDS looks for another currency's
 * "dollars"; only after a plain determiner or a paying verb, so "the US dollar amount" still counts. */
const NO_PARTICULAR_DOLLAR = /\b(?:the|a|any|each|this|that|such|same|total|maximum)\s+dollar(?:[\s-]+(?:amounts?|values?|limits?|figures?|terms)\b|[\s-]+for[\s-]+dollar\b)|\b(?:paid|payable|reduced|reimbursed|offset|matched)\s+(?:on\s+a\s+)?dollar[\s-]for[\s-]dollar\b/gi;
/** A sentence that, or whose neighbour, also names a place, a currency, money or funds may mean that place's dollar ("the
 * dollar amount in US currency", "a dollar limit of 500 Canadian", "The dollar amount is shown below. All amounts are in US
 * currency.", TE pr203 XN1-XN5 and XQ5-XQ7, Critic R392 L1): its wording keeps counting as maybe another currency.
 * Short forms ("US", "U.S.", "HK", "NZ", "NT") count in capitals only, so "payable to us" is not a place. */
const DOLLAR_PLACE_WORD = /\b(?:currenc(?:y|ies)|funds|mone(?:y|ys|ies)|countr(?:y|ies)|states|nation\w*|territor\w*|local|foreign|overseas|abroad|exchange|convert\w*|american|australian|aussie|canadian|hong\s*kong|new\s+zealand|kiwi|brunei\w*|taiwan\w*|fiji\w*|jamaica\w*|bahamian|bahamas|barbad\w*|belize\w*|bermud\w*|cayman|caribbean|liberian?|namibian?|guyan\w*|surinam\w*|trinidad\w*|tobago|zimbabwe\w*|solomon|tuval\w*|kiribati|ecuador\w*|salvador\w*|panama\w*|timor\w*|micronesia\w*|marshall|palau\w*)\b/i;
const DOLLAR_PLACE_CAPS = /(?<![A-Za-z])(?:U\.?S\.?(?:A\.?)?|HK|NZ|NT)(?![A-Za-z])/;
/** The text with NO_PARTICULAR_DOLLAR wording taken out, sentence by sentence, only from sentences that, with the sentence
 * before and the one after, name no place, currency, money or funds. A sentence ends at ".", "!", "?" or ";" before a space
 * or line break, or at a blank line; a single line break does not end one, since PDF text wraps mid-sentence ("impose
 * limits on the\ndollar amount"). A dollar named only by a place off the list ("Guam") is a known limit. */
function withoutPlainDollarWording(t: string): string {
  const sentences = t.split(/(?<=[.!?;])\s+|\n[ \t]*\n/);
  const placed = sentences.map((sentence) => DOLLAR_PLACE_WORD.test(sentence) || DOLLAR_PLACE_CAPS.test(sentence));
  return sentences
    .map((sentence, i) => (placed[i - 1] || placed[i] || placed[i + 1] ? sentence : sentence.replace(NO_PARTICULAR_DOLLAR, " ")))
    .join("\n");
}
/** "SGD" when a document's pages name Singapore dollars ("S$", "SGD", "Singapore dollars") and nothing in them may be
 * another currency; otherwise null. A bare "$" in such a document is a Singapore dollar. */
const noCurrencyDocs = new WeakMap<HouseholdDocument, boolean>();
/** Every figure printed as an amount, by its shape: thousands groups ("100,000.00", "150.000") or two decimals ("181.44"). */
const AMOUNT_SHAPED = /(?<![\d.,])(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+[.,]\d{2})(?![\d.,]*\d)/g;
/** Every other whole number ("Kr 150", "Fr. 150", "150 dong"). */
const WHOLE = /(?<![\d.,])\d+(?![\d.,]*\d)/g;
/** Short words that may stand, spaced, before a whole number without being its currency ("No 199002477", "the 10"). */
const NOT_A_CURRENCY = /^(?:no|nos|age|p|pg|of|to|and|or|x|at|on|in|by|per|for|the|day|row|tel|fax|blk|lot|unit|mr|ms|dr|apt|st|ave|rd)$/i;
/** A currency's name after a whole number ("150 dong"), beyond the names OTHER_WORDS already counts. */
const CURRENCY_NAME_AFTER = /^[ \u00a0](?:dong|taka|kyat|kip|riel|rupees?|rupiah|baht|yuan|yen|won|ringgit|pesos?|euros?|pounds?|dollars?|francs?|kron[aeo]r?|lira|lire|rand|dirhams?|riyals?|rials?|dinars?|shillings?|zlot(?:y|ys|e)|forints?|lei|leu|reais?|real|rubles?|roubles?|naira|cedis?|patacas?|kina|tala|pa['’]?anga|vatu|nakfa|birr|manat|som|tenge|lari|dram|hryvnias?|denars?|levs?|leva|marks?|guilders?|florins?|afghanis?|ouguiyas?|ariary|kwacha|kwanza|loti|maloti|emalangeni|pula|dalasi|leones?|gourdes?|quetzal(?:es)?|lempiras?|c[oó]rdobas?|col[oó]n(?:es)?|balboas?|bol[ií]vares?|bolivianos?|guaran[ií]es?|soles?|sol)(?![\p{L}])/iu;
/** Whether no page of a document prints any currency, decided allow-list style (Critic #460): no currency sign anywhere,
 * no currency code or name, no currency field, and no figure with letters or a symbol straight beside it ("rm 150.00",
 * "Php 150.00", "P150.00", "150.00 baht", "Kr 150", "150 dong"): only figures standing alone in their cells, as a schedule
 * of plain figures prints them. Any doubt counts as a currency printed, so the figure stays unresolved as before. */
export function printsNoCurrency(doc: HouseholdDocument): boolean {
  if (noCurrencyDocs.has(doc)) return noCurrencyDocs.get(doc)!;
  const t = doc.pages.map((p) => p.text ?? "").join("\n").normalize("NFKC");
  const around = (m: RegExpMatchArray) => [t.slice(Math.max(0, m.index! - 12), m.index!), t.slice(m.index! + m[0].length, m.index! + m[0].length + 24)];
  // A figure printed as an amount must stand alone: any letter or symbol straight before or after it (one space, or a
  // full stop and one space, apart) may be its currency ("rm 150.00", "P150.00", "150.00 baht", "US 150.00").
  const amountBeside = [...t.matchAll(AMOUNT_SHAPED)].some((m) => {
    const [before, after] = around(m);
    return /[\p{L}\p{Sc}]\.?[ \u00a0]?$/u.test(before) || /^[ \u00a0]?[\p{L}\p{Sc}]/u.test(after);
  });
  // A whole number may sit beside words that are not money (an address, "EJ7", "year 2"): only a short word spaced before
  // it ("Kr 150", "Fr. 150", "zł 150") or a currency's name after it ("150 dong") counts.
  const wholeBeside = [...t.matchAll(WHOLE)].some((m) => {
    const [before, after] = around(m);
    const short = before.match(/(?<!\p{L})(\p{L}{1,3})\.?[ \u00a0]$/u)?.[1];
    return (!!short && !NOT_A_CURRENCY.test(short)) || /\p{Sc}[ \u00a0]?$/u.test(before) || CURRENCY_NAME_AFTER.test(after);
  });
  const none = !/[$\p{Sc}]|\bSGD\b|Singapore\s+dollars?|\bcurrency\b/iu.test(t) && !OTHER_CODE.test(t) && !OTHER_CODE.test(t.toUpperCase())
    && !OTHER_WORDS.test(withoutPlainDollarWording(t)) && moneyFiguresIn(t).length === 0 && doc.pages.every((p) => pageCurrency(p.text ?? "") == null)
    && !amountBeside && !wholeBeside;
  noCurrencyDocs.set(doc, none);
  return none;
}
export function documentCurrency(doc: HouseholdDocument): string | null {
  if (docCurrencies.has(doc)) return docCurrencies.get(doc)!;
  const t = doc.pages.map((p) => p.text ?? "").join("\n").normalize("NFKC");
  const sgd = /\bSGD\b|(?<![A-Za-z])S\$|Singapore\s+dollars?/i.test(t);
  const other = OTHER_CODE.test(t) || OTHER_WORDS.test(withoutPlainDollarWording(t)) || moneyFiguresIn(t).some((x) => x.currency !== "$" && x.currency !== "SGD");
  const found = sgd && !other ? "SGD" : null;
  docCurrencies.set(doc, found);
  return found;
}
/** The one currency a page declares for every figure on it (release-set A2, A3, A6: a policy schedule prints "Death Benefit
 * 5,000.00" under a "Currency : Singapore Dollar" field, with no sign on any figure): a currency field ("Currency : SGD",
 * "Policy Currency	Singapore Dollars", or a schedule's ": Singapore Dollar" value beside its "Currency" label) or "All
 * amounts are in Singapore dollars". Null when the page declares none, or more than one (a list of currency options). */
// A name or its code, and the sign a declaration may print as its value ("Singapore Dollar (SGD)", "S$", "Ringgit
// Malaysia", "RM": TE pr191 F1, F2). The sign counts only as a declared value: a bare "RM" in prose ("Please contact your
// RM", "Form RM-2") names no currency (Critic R359 M1).
const CURRENCY_NAMES: [string, string, string?][] = [["SGD", String.raw`singapore\s+dollars?|SGD`, String.raw`(?<![A-Za-z])S\$`], ["USD", String.raw`(?:us|united\s+states)\s+dollars?|USD`, String.raw`US\$`], ["MYR", String.raw`ringgit(?:\s+malaysia)?|MYR`, String.raw`(?<![A-Za-z])RM(?![A-Za-z])`], ["HKD", String.raw`hong\s+kong\s+dollars?|HKD`], ["AUD", String.raw`australian\s+dollars?|AUD`], ["EUR", String.raw`euros?|EUR`], ["GBP", String.raw`pounds?\s+sterling|GBP`]];
// Case-blind, so a lowercase "us$20" still names another currency (TE pr191 low).
const OTHER_SIGNS: Record<string, RegExp> = { USD: /US\$/i, HKD: /HK\$/i, AUD: /(?<![A-Z])A\$/i, MYR: /RM\s?\d/, EUR: /€/, GBP: /£/, JPY: /¥/, SGD: /(?<![A-Z])S\$/i };
// A second currency field with a qualifier ("Currency of rider : RM", "Rider currency\tRM") names that currency by its
// sign alone, with no figure after it.
const QUALIFIED_FIELD_SIGN = /\bcurrency\b[^\n:\t]{0,40}[:\t][ \t:]*(US\$|HK\$|A\$|S\$|RM|€|£|¥)(?![A-Za-z])/gi;
const SIGN_CODE: Record<string, string> = { "US$": "USD", "HK$": "HKD", "A$": "AUD", "S$": "SGD", RM: "MYR", "€": "EUR", "£": "GBP", "¥": "JPY" };
export function pageCurrency(pageText: string): string | null {
  const t = pageText ?? "";
  const said = new Set<string>();
  for (const [code, name, sign] of CURRENCY_NAMES) {
    // The name may carry its code or sign in brackets: "Singapore Dollar (SGD)", "Ringgit Malaysia (RM)".
    const named = String.raw`(?:${name}${sign ? `|${sign}` : ""})(?:[ ]*\((?:[A-Z]{2,3}|[A-Z]{0,2}\$)\))?`;
    const field = new RegExp(String.raw`(?:^|\t)[ ]*(?:policy\s+|contract\s+)?(?:currency)[ \t]*:?[ \t]*${named}[ ]*(?:\t|$)`, "im");
    const value = new RegExp(String.raw`^[ \t]*:[ \t]*${named}[ ]*$`, "im");
    const all = new RegExp(String.raw`\ball\s+amounts\s+(?:are|quoted\s+are|shown\s+are)\s+in\s+(?:${name})\b`, "i");
    if (field.test(t) || all.test(t) || (value.test(t) && /(?:^|\t)[ ]*(?:currency)[ ]*(?:\t|$)/im.test(t))) said.add(code);
    // A page listing the currencies a policy can be in ("Six currency options are available: SGD, USD, ...") declares none.
    if (new RegExp(String.raw`currency\s+options|currencies\s+are\s+available`, "i").test(t)) return null;
  }
  if (said.size !== 1) return null;
  const code = [...said][0];
  // "All amounts are in Singapore dollars unless stated otherwise", or any figure or name of another currency on the page
  // (a row "(in US$)"): the page does not settle a figure's currency (R59-5).
  if (/\bunless\s+(?:otherwise\s+)?(?:stated|specified|shown|indicated)\b/i.test(t)) return null;
  if (moneyFiguresIn(t).some((f) => f.currency !== "$" && f.currency !== code)) return null;
  // Whole words only: "fraudulent" and "audit" hold "AUD" and "Europe" holds "euro", and each hid every plain amount on its
  // page (chat loop probe, 25 Dec).
  if (CURRENCY_NAMES.some(([other, name]) => other !== code && new RegExp(String.raw`(?<![A-Za-z])(?:${name})s?(?![A-Za-z])`, "i").test(t))) return null;
  // Nor glued to another word, a code or a scale: "ringgits", "USDollars", "eurozone", "LimitUSD", "USDSGD", "EURm", "TEUR".
  if (/(?<![A-Za-z])euro(?:zone|dollars?)/i.test(t) && code !== "EUR") return null;
  if (/(?<![A-Za-z])US\s?dollars?(?![A-Za-z])/i.test(t) && code !== "USD") return null;
  // A word in capitals that only begins with a code is set aside: "TRAVEL IN EUROPE" hid every plain amount (chat loop, 25 Dec).
  const printed = t.replace(/(?<![A-Za-z])(?:EUROPE|EUROPA|EUREKA|AUDITS|AUDIOS|AUDREY|MYRTLE|MYRIAD)(?![A-Za-z])/g, " ");
  if (CURRENCY_NAMES.some(([other]) => other !== code && new RegExp(String.raw`(?:(?<![A-Za-z])(?:[TKM]|[A-Z]{3})?|[a-z])${other}(?![A-Za-z])|(?<![A-Za-z])${other}(?:[a-z]{1,2}|[A-Z]{3}|[KM])(?![A-Za-z])`).test(printed))) return null;
  // Another currency's sign anywhere on the page; the declared currency's own sign is its figures ("Currency : US$").
  if (Object.entries(OTHER_SIGNS).some(([other, re]) => other !== code && re.test(t))) return null;
  for (const m of t.matchAll(QUALIFIED_FIELD_SIGN)) if (SIGN_CODE[m[1].toUpperCase()] !== code) return null;
  return code;
}
/** The currency a table's own heading prints on a line of its own ("(S$)", "(SGD$)", "(SGD)") above the quoted figure, on
 * a page that otherwise passes the same tests as a declared page (Outpatient Medicare's "Local Emergency Outpatient
 * Treatment for Illness	100" under "Benefits Limits Per Visit ... (S$)"). Null when there is none above the figure. */
/** Whether a row itself names a currency other than the one its page or table declares: "Overseas limit (RM)	5,000",
 * "Overseas limit	5,000 baht", "Limit CAD	5,000", "Limit (local currency)	5,000" under "(S$)" or "Currency : SGD" (TE
 * pr1370 P2: each was shown as S$5,000). Such a row's plain figure never takes the declared currency: what the row names
 * wins, and where the figure does not carry it as a sign the chat can read, the amount is left out, not converted.
 * The declared currency's own names and signs are set aside first ("Limit (S$)", "in Singapore dollars"). A code counts in
 * capitals only, from the currency list; a name from the closed lists, or any currency's name straight after a figure
 * ("5,000 dong"); "pounds" only as a unit (in brackets, after "in" or after a figure), so a street in a cover's name is
 * not a currency. A letter sign ("NT$") is read by OTHER_WORDS. */
const ROW_CURRENCY_SIGN = /(?<![A-Za-z])(?:RM|Rp)(?![A-Za-z-])/;
const ROW_CURRENCY_WORD = /\b(?:sterling|rupiah|baht|ringgit|renminbi|yuan|yen|rupees?|pesos?|euros?|francs?|dirhams?|riyals?)\b|\((?:[^()]*\s)?pounds?\)|\bin\s+pounds?\b|(?:\bin\s+(?:the\s+|a\s+|an\s+)?|\(\s*)(?:local|foreign|other|another|different|home|original|respective|overseas)\s+currenc|\bcurrenc(?:y|ies)\s+of\b(?!\s+(?:the|this|your)\s+(?:policy|plan|contract|certificate|schedule)\b)/i;
/** A currency code, or a currency's name that is also a word or a family name, counts only where it stands as the row's
 * unit: in the amount's cell or beside the figure, after "in", or alone in a bracket that does not abbreviate the words
 * before it. "Coronary artery disease (CAD)", "Congestive heart failure (CHF) benefit", "CAD benefit", "Room (RM) and
 * board", "Yen Ling Clinic" and "Top dollar plan" are names of covers: 27 of 60 plain S$ rows were left out (Test
 * engineer, PR 1406). */
/** The rest of the currency names, only where a unit stands: after "in", alone in a bracket, or after a
 * comma or dash, with nothing or "per year" after it in its cell ("Limit in rand", "Overseas limit (Vietnamese dong)", "Limit in Danish kroner (per year)"). Each was shown as S$.
 * Names that are words of their own ("colon", "marks", "real", "sole") are left out, and so is "dollars". */
const UNIT_NAMES = String.raw`(?:rand|dong|taka|kyat|riel|kron[aeo]r?|korun[ay]?|lira|dirhams?|rials?|dinars?|shillings?|zlot(?:y|ys|e)|forints?|rubles?|roubles?|naira|cedis?|patacas?|tenge|hryvnias?|leva|guilders?|afghanis?|kwacha|dalasi)`;
const UNIT_OF = String.raw`(?:south\s+african|vietnamese|bangladeshi|burmese|myanmar|cambodian|(?:south\s+)?korean|danish|norwegian|swedish|icelandic|czech|turkish|uae|emirati|moroccan|qatari|saudi|omani|iranian|yemeni|kuwaiti|bahraini|jordanian|iraqi|tunisian|kenyan|ugandan|tanzanian|polish|hungarian|russian|belarusian|nigerian|ghanaian|maca[nu]ese|macau|kazakh|ukrainian|bulgarian|zambian|malawian|gambian)`;
const UNIT_AFTER = String.raw`\s*(?=$|[\t\n(),;:|]|per\b)`, UNIT_BEFORE = String.raw`(?:\bin\s+|\(\s*(?:in\s+)?|,\s*|\s[-\u2013\u2014]\s+)(?:the\s+)?`;
// A capital may be a person's or a clinic's name ("Insured child (Tran Van Dong)", "Dr Lim, Dr Rand"), so it counts only
// after "in", alone in its bracket or after its country; a bare "won" is read by UNIT_ONLY.
const ROW_CURRENCY_UNITS = [new RegExp(String.raw`${UNIT_BEFORE}(?:[A-Za-z]+\s+){0,2}${UNIT_NAMES}${UNIT_AFTER}`, "m"), new RegExp(String.raw`(?:\bin\s+(?:the\s+)?(?:[a-z]+\s+)?|\(\s*)${UNIT_NAMES}${UNIT_AFTER}`, "im"),
  new RegExp(String.raw`${UNIT_BEFORE}${UNIT_OF}\s+${UNIT_NAMES}${UNIT_AFTER}`, "im"),
  // Signs that are letters: "(kr)", "in zł", "Rs 5,000", "R 500".
  /(?:\(\s*(?:in\s+)?|\bin\s+|\t\s*)(?:kr|zł|Rs\.?|Ksh|Tk)\s*(?=\)|\t|$|[\n,;.]|\d)|\t(?:R|Rand)\s?\d{1,3}(?:,\d{3}|\d)/m];
const UNIT_ONLY = new RegExp(String.raw`(?<![A-Za-z])(?:${OTHER_CODES}|RM|Rp)(?![A-Za-z-])|\b(?:[Ww]on|[Yy]en|[Yy]uan|[Ff]rancs?|[Ss]terling|[Dd]ollar)\b`, "g");
function unitPlaced(t: string, at: number, token: string): boolean {
  const before = t.slice(0, at), after = t.slice(at + token.length);
  // Past the label's own cell, or after a figure, it is with the amount ("500 per week, RM"); so is one straight before a figure.
  if (before.includes("\t") || /\d/.test(before) || /^[ \t\u00a0]*\(?\d/.test(after)) return true;
  if (/\bin[ \u00a0]+(?:[A-Za-z]+[ \u00a0]+){0,2}$/i.test(before)) return true;
  const open = /\([ \u00a0]*(?:in[ \u00a0]+)?(?:[A-Za-z]+[ \u00a0]+){0,2}$/i.exec(before);
  if (!open || !/^[ \u00a0]*\)/.test(after)) return false;
  // "(CAD)" after "Coronary artery disease" and "(RM)" after "Room" abbreviate the words before them.
  const words = before.slice(0, open.index).split(/[^A-Za-z]+/).filter(Boolean), letters = token.toUpperCase();
  const initials = words.slice(-letters.length).map((w) => w[0].toUpperCase()).join("");
  const last = (words[words.length - 1] ?? "").toUpperCase();
  let i = 0;
  for (const ch of last) if (ch === letters[i]) i++;
  return !(open[0].trim() === "(" && (initials === letters || (last[0] === letters[0] && i === letters.length)));
}
function rowNamesOtherCurrency(row: string, declared: string | null): boolean {
  const own = CURRENCY_NAMES.find(([code]) => code === declared);
  const named = own ? row.replace(new RegExp(`${own[1]}${own[2] ? `|${own[2]}` : ""}`, "gi"), " ") : row;
  // "Loss of money (including foreign currency)" names what is lost, not what the limit is printed in: a foreign
  // currency counts only as the row's unit ("in foreign currency", "(local currency)"), which ROW_CURRENCY_WORD reads.
  const t = named.replace(/\bforeign\s+currenc(?:y|ies)\b/gi, (m, at: number, all: string) => (/(?:\bin\s+(?:the\s+|a\s+|an\s+)?|\(\s*)$/i.test(all.slice(0, at)) ? m : " "))
    .replace(UNIT_ONLY, (m, at: number, all: string) => (unitPlaced(all, at, m) ? m : " ".repeat(m.length)));
  return OTHER_CODE.test(t) || OTHER_WORDS.test(withoutPlainDollarWording(t)) || ROW_CURRENCY_SIGN.test(t) || ROW_CURRENCY_WORD.test(t) || ROW_CURRENCY_UNITS.some((unit) => unit.test(t))
    || [...t.matchAll(WHOLE), ...t.matchAll(AMOUNT_SHAPED)].some((m) => CURRENCY_NAME_AFTER.test(t.slice(m.index! + m[0].length)));
}
/** Whether a line names the page's own currency. */
function namesCurrency(line: string, declared: string): boolean {
  const own = CURRENCY_NAMES.find(([code]) => code === declared);
  return Boolean(own) && new RegExp(`${own![1]}${own![2] ? `|${own![2]}` : ""}`, "i").test(line);
}
/** A sentence that gives figures of the page their currency: "All overseas benefits are in THB", "Amounts shown are in RM".
 * The currency comes straight after "in", so "Benefits are payable in Thailand, where baht is used" is none. */
const FIGURES_IN = /^\W*(?:notes?\W+)?(?:\d+[.)]\s*)?(?:all\s+|the\s+)*((?:[a-z]+\s+){0,3}?)(?:benefits?|amounts?|limits?|figures?|sums?\s+(?:insured|assured)|covers?)\s+(?:(?:above|below|here|shown|stated|given|in\s+this\s+[a-z]+)\s+)*(?:(?:are|is)\s+)?(?:all\s+)?(?:(?:shown|stated|expressed|quoted|given|listed|printed|payable|paid)\s+)?(in\s+[^.,;]*)/i;
/** What a marked note may say to give a unit: "in yen", "RM", "amounts shown in Thai baht". */
const UNIT_NOTE = /^\W*(?:(?:this\s+|the\s+|all\s+)?(?:amounts?|limits?|figures?|sums?|benefits?|payable|paid|shown|stated|expressed|quoted|is|are|cover)\s+){0,4}(?:in\s+)?(?:[a-z$]+\s*){1,3}\W*$/i;
/** A currency by its everyday name, alone on a title or after its dash ("Thai Baht", "Overseas benefits - Thai Baht"). "Baht
 * Assurance" is a name. */
const CURRENCY_TAIL = /(?:^|[-\u2013\u2014:,]\s*)(?:in\s+)?((?:thai|malaysian|indonesian|japanese|chinese|korean|indian|philippine|vietnamese|swiss|us|u\.s\.|hong\s+kong|australian|singapore)\s+)?(baht|ringgit|rupiah|yen|yuan|won|rupees?|pesos?|dong|francs?|euros?|dollars?)\s*$/i;
/** "Limit for Mr Won", "Cover for Baht": a heading that says whose the figures are, not what they are in. */
const PERSON_FOR = /\bfor\s+(?:(?:[Mm][Rr][Ss]?|[Mm][Ss]|[Mm][Dd][Mm]|[Mm]iss|MISS|[Dd][Rr])\.?\s+[A-Za-z]+|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/g;
/** The code a title ends in ("Overseas benefits THB"). None after a rider's, a plan's or a person's own field ("Rider: CAD",
 * "Adviser code: THB"), nor letters that also shorten a cover or a name ("CAD", "PHP"): those count only in a bracket. */
const titleCode = (line: string) => (/\b(?:rider|code|plan|insurer|adviser|agent|name|ref(?:erence)?)\b/i.test(line) ? "" : /(?:^|[\s\u2013\u2014:,-])((?!CAD|CHF|MOP|INR|AED|PHP)[A-Z]{2,3})\s*$/.exec(line)?.[1] ?? "");
/** Whether the table a row sits in is headed in another currency than the page's own: its column ("Amount (THB)"), the title
 * above it ("Overseas benefits (RM)"), the mark on its label ("Sum insured*", "* in THB"), or a sentence about these figures.
 * Under "Currency: SGD" each came out as S$ (chat loop probe, 25 Dec). The nearest line that names a currency decides. */
function tableNamesOtherCurrency(pageText: string, start: number, rows: string, value: number, declared: string, notesOnly = false): boolean {
  const lines = pageText.split("\n"), at = pageText.slice(0, start).split("\n").length - 1;
  const row = (rows.split("\n").find((l) => numbersIn(l).some((n) => sameValue(n, value))) ?? rows).split("\t").map((c) => c.trim());
  const label = row[0] ?? "", own = (l: string) => namesCurrency(l, declared);
  // A line that holds only a code ("Currency: THB", "* RM") says it as "(in RM)" does.
  const alone = (l: string) => /^(?:[*\u2020\u2021^#]+|\[[a-z\d]\]|\([a-z\d]\))?\s*(?:currency\b\s*[:\t-]?\s*)?\(?\s*([A-Z]{2,3}|Rp|Rs)\s*\)?$/i.exec(l.trim())?.[1];
  const other = (l: string) => rowNamesOtherCurrency(l.replace(PERSON_FOR, " "), declared) || (alone(l) ? rowNamesOtherCurrency(`(in ${alone(l)})`, declared) : false);
  const column = row.findIndex((c, i) => i > 0 && numbersIn(c).some((n) => sameValue(n, value)));
  let titles = "", above: boolean | null = null, header = false, plain = 0, settledTo = -1;
  for (let i = at - 1; i >= 0 && above === null && !notesOnly; i--) {
    const line = lines[i], cells = line.split("\t").map((c) => c.trim());
    if (!line.trim()) continue;
    if (cells.length > 1) {
      // A row of units alone ("	THB") belongs to the heading under it.
      if (header && !cells.every((c) => !c || other(`(${c})`))) {
        // So does one that also names the first column ("Benefits | (RM) | (RM)" over "Plan A | Plan B").
        if (cells.length === row.length && column > 0 && !/\d/.test(cells.slice(1).join(" ")) && other(cells[column])) above = true;
        break;
      }
      // A row of figures is a neighbour, not a heading.
      if (/\d/.test(cells.slice(1).join(" "))) continue;
      const cell = cells.length === row.length && column > 0 ? cells[column] : line;
      if ((other(cell) || other(`(${cell})`)) && !(cell === line && own(line))) above = true;
      else if (own(cell)) above = false;
      else if (saidMoneyHead(cells[cells.length - 1]) || cells.length > 2) header = true;
      else continue;
      plain = 0;
      continue;
    }
    // A short line is a title; a sentence over the table is read with the notes, and a footnote ("* in yen") belongs to the
    // table above it.
    if (header && ++plain > 2) break;
    if (line.length > 90 || /[.;]\s*$/.test(line) || /^\s*\d+[.)]?\s+in\b/i.test(line)) continue;
    const footnote = /^\s*(?:[*\u2020\u2021^#]+|\[[a-z\d]\]|\([a-z\d]\))(.*)$/i.exec(line)?.[1];
    if (footnote !== undefined && (/^\s*[*\u2020\u2021^#]/.test(line) || (UNIT_NOTE.test(footnote) && /^\W*(?:in|amounts?|shown|payable)\b|^\W*\w+\W*$/i.test(footnote)))) continue;
    titles += ` ${line}`;
    // "Plan: Rupee Shield", "Pound Road Clinic": a name is not a currency; a title gives one in brackets, after "in" or a
    // dash, or alone.
    // The page's own currency field ("Currency: SGD") settles only what stands above it, not a note under the table.
    if (own(line)) { above = false; if (/^\W*(?:policy\s+)?currency\b/i.test(line)) settledTo = i; }
    else if ((other(line) && /[([]|\bin\b|currency\b/i.test(line)) || other(`(${titleCode(line)})`)
      || other(`(in ${CURRENCY_TAIL.exec(line)?.slice(1).join("").trim() ?? ""})`)) above = true;
  }
  if (above) return true;
  const settled = (line: number) => notesOnly || above === false && (settledTo < 0 || line < settledTo);
  const mark = /([*\u2020\u2021^#]+|\[[a-z\d]\]|\([a-z\d]\)|(?<=\s)(?<!\b(?:tier|plan|section|class|level|option|part|item|type|zone|area|group|year|phase|stage)\s)\d)\s*$/i.exec(label)?.[1] ?? /([*\u2020\u2021^#]+|\[[a-z\d]\]|\([a-z\d]\))\s*$/i.exec(row[column] ?? "")?.[1];
  return lines.some((printed, n) => {
    // "* RM, not S$" says RM.
    const line = printed.replace(/,?\s+not\s+(?:in\s+)?\S+\W*$/i, "");
    if (line.includes("\t") && !mark || !other(line)) return false;
    const note = mark && line.trim().startsWith(mark) ? line.trim().slice(mark.length) : "";
    // Only a note that gives a unit ("* in yen", "(1) RM"), not one about bills or claims ("[a] Bills in RM are converted").
    if (note && !/^[\w*\u2020\u2021^#]/.test(note) && UNIT_NOTE.test(note) && !own(note)) return true;
    // A marked note speaks only of the rows that carry its mark.
    if (own(line) || /^\s*[*\u2020\u2021^#]/.test(line)) return false;
    if (settled(n)) return false;
    const about = FIGURES_IN.exec(line);
    if (!about || !other(about[2])) return false;
    const kinds = about[1].toLowerCase().split(/\s+/).filter((w) => w && !/^(?:these|such|other|and|of|shown|printed|stated|benefit|cover|policy|plan)$/.test(w));
    return !kinds.length || kinds.some((w) => `${label} ${titles}`.toLowerCase().includes(w));
  });
}
/** The count and money words of the count-label rule (R59-6), and a bracket that holds only a unit. */
const COUNT_LABEL_WORD = /\b(?:units?|rates?|age|ages|years?|points?|factors?|percent(?:age)?|days?|months?|weeks?|times|ratio|count|number|no\.?|plans?|co-?insurance|sessions?|visits?|claims|stays?|admissions?|nights?|period|term|survival|waiting)\b/gi;
const MONEY_LABEL_WORD = /\b(?:premium|instalment|benefit|sum|amount|fee|cost|charge|payable|assured|insured|co-?payment|deductible|excess)\b/gi;
/** Words that make a small figure on a "per day" row money. "Ward", "room", "payments" and "instalments" are not among them:
 * "Ward class per day 1" and "Payments per month 12" count (review of PR 1434). */
const SMALL_MONEY_WORD = /\b(?:premiums?|benefits?|sum|amounts?|fees?|costs?|charges?|payable|payouts?|compensation|assured|insured|co-?payments?|deductibles?|excess|income|allowances?|cash|pension|annuity|board|transport|delay|subsid(?:y|ies)|reimbursements?|rental|hire|accommodation)\b/i;
/** Words that make one money from 15 up: "Limit per day 20" and "Companion bed per night 20" are sums, "Limit per day 6" and
 * "Companion bed per night 1" may be counts (Test engineer, PR 1434 retest). */
const SMALL_MONEY_FROM_15 = /\b(?:(?:sub-?)?limit|maximum|max|cover|bed|recuperation|quarantine|outpatient|hospital|icu|hospitali[sz]ation|childcare|medicines?|medication)\b/i;
/** Things a "per day" row may count. */
const COUNTED_THING = /\b(?:hours?|hrs?|minutes?|mins?|times|tablets?|doses?|meals?|km|kilomet(?:re|er)s?|miles?|class|type|beds|sharing|persons?|people|consultations?|treatments|staff|nurses?|grams?)\b/i;
/** Whether a label is headed by a thing one counts, whatever money word follows it: "Days of benefit 90", "Number of claims
 * payable 2", "Persons insured 3", "Maximum age insured 75", "Benefit: days 90", "Co-payment % 10". Each was shown as S$ under a
 * table's own "(S$)" line. Only for a small whole figure; people, trips and units only where they are said to be "insured" or
 * "covered" and there are fewer than 100 of them ("Children	500" and "Children covered	5,000" are sums). */
const TIMES_COUNTED = "(?:days|nights|weeks|months|years|hours|minutes|visits|sessions|consultations|treatments|admissions|stays|claims|times|tablets|doses|age|number|no\\.?)";
const THINGS_COUNTED = "(?:persons|people|adults|children|dependants|dependents|members|trips|units|items|vehicles|pets|beds)";
/** Whole labels that count people or cars, measure a place or number a policy, whatever the size of the figure and with or
 * without a comma: "Workers insured	3,000", "Floor area	1,200" and "Group policy	7,001" were shown as S$ (Test engineer, PR 1479). */
const NEVER_A_SUM = /^(?:total\s+)?(?:lives|persons|people|members|employees|workers|staff|students|pupils|passengers|drivers|vehicles|rooms|seats|cardholders)\s+(?:insured|covered|assured|enrolled)$|^(?:total\s+)?(?:lives|headcount)$|^(?:(?:land|floor|property|building|built-?up|insured|gross\s+floor|unit|house)\s+)?(?:area|size)(?:\s+insured)?(?:\s*\((?:sq\.?\s*(?:ft|feet|m|metres?)|sqft|sqm|m2|m²)\.?\))?$|^(?:group|master)\s+policy$/i;
function headedByCount(label: string, value: number, printed: string): boolean {
  if (NEVER_A_SUM.test(label.trim()) && /^[\d,]+$/.test(printed)) return true;
  if (value >= 1000 || !/^\d+$/.test(printed)) return false;
  if (value <= 100 && /%/.test(label)) return true;
  const head = saidHead(label).replace(/\s+(?:payable|covered|insured|allowed|included|claimable)$/i, ""), said = head !== saidHead(label);
  return new RegExp(String.raw`(?:^|\s)${TIMES_COUNTED}$`, "i").test(head) || /:\s*(?:no\.?\s+of\s+|number\s+of\s+)?(?:days|nights|weeks|months|visits|sessions)$/i.test(label.trim())
    || (said && value < 100 && new RegExp(String.raw`(?:^|\s)${THINGS_COUNTED}$`, "i").test(head));
}
const UNIT_BRACKET = /\(\s*(?:in\s+|no\.?\s+of\s+|number\s+of\s+)?(?:days?|weeks?|months?|mths?|years?|yrs?|nights?|visits?|units?|%|percent(?:age)?|times|sessions?|points?)\s*\)/i;
/** The whole labels whose bare whole figure is a sum. A closed list, never "any label but a count": "Workers insured	3000",
 * "Group policy	7001", "Land size	5000" and "Vehicles insured	150" each came out as S$ (Test engineer, PR 1479).
 * At any size: a cost, what the household pays, or cash by the day or the week. */
const EVERY = String.raw`(?:\s+(?:per|each|a)\s+(?:day|night|week|month|quarter|year|visit|trip|claim|accident|event|consultation|session|person))?`;
const BARE_COST = new RegExp(String.raw`^(?:(?:(?:ambulance|consultation|specialist|doctor(?:['\u2019]s)?|gp|surgeon(?:['\u2019]s)?|anaesthetist(?:['\u2019]s)?|registration|admission|admin(?:istration)?|policy|service|surgical|theatre|room|ward|outpatient|emergency|dental|physiotherapy|medical\s+report)\s+)?(?:fees?|charges?)|(?:medical|dental|funeral|burial|repatriation|evacuation|travel|legal|hospital|surgical|outpatient|overseas\s+medical|emergency\s+medical)\s+expenses|(?:(?:policy|annual|overseas|claims?|compulsory|voluntary|own\s+damage|windscreen|standard|basic|additional|theft)\s+)?(?:excess|deductible)|(?:annual|yearly|half-?yearly|quarterly|monthly|total|first|single|basic)\s+premium|(?:daily|weekly)\s+(?:(?:hospital(?:isation)?|accident|recovery|convalescence|icu)\s+)?(?:cash|income|allowance)|(?:(?:hospital(?:isation)?|recovery|convalescence|icu)\s+)?(?:cash|income|allowance)(?:\s+benefit)?(?=\s+(?:per|each|a)\s+(?:day|night|week)$))${EVERY}$`, "i");
/** Above 100, the sum insured itself; from 1,000, a cover by its own name or the limit for the year or the policy. */
const BARE_SUM_INSURED = /^(?:(?:basic|total|personal\s+accident)\s+)?(?:sum\s+(?:insured|assured)|lump\s+sum(?:\s+benefit)?)$/i;
const BARE_COVER = /^(?:(?:accidental\s+)?death|(?:total\s+(?:and|&)\s+permanent\s+|total\s+|permanent\s+)?disab(?:ility|lement)|tpd|terminal\s+illness|critical\s+illness|cancer|personal\s+accident|personal\s+liability|surgical|surgery|medical|hospital(?:isation)?|dental|maternity|funeral|fracture|burns?|outpatient|maturity|monthly(?=\s+benefit$)|baggage|luggage|(?:emergency\s+)?(?:medical\s+)?evacuation|repatriation|trip\s+(?:cancellation|curtailment|interruption))(?:\s+benefit)?(?:\s+per\s+(?:adult|child|person))?$|^(?:annual|yearly|overall|lifetime|policy)\s+(?:benefit\s+)?limit(?:\s+per\s+(?:policy\s+)?year)?$/i;
/** Under a column that says "Amount" ("Daily benefit	60" under "Limit" may be days), and a premium under "Premium" too. */
const BARE_PREMIUM = /^(?:(?:annual|yearly|monthly|quarterly|basic|total|rider|hospital|gross|net)\s+)?premium(?:\s+per\s+(?:month|quarter|year))?$/i;
const BARE_IN_AMOUNT = /^(?:benefit\s+amount|daily\s+(?:hospital(?:isation)?\s+|cash\s+)?benefit|(?:taxi|ambulance|transport)\s+fares?(?:\s+per\s+trip)?|(?:medicine|medication|doctor|gp|specialist|dental|dentist|clinic|physiotherapy|outpatient)\s+(?:per\s+visit\s+limit|limit\s+per\s+visit))$/i;
const AMOUNT_COLUMN = /^(?:benefit\s+)?amounts?(?:\s+(?:payable|insured))?$/i;
/** Words on a line of the page that say its plain figures may be something else ("one unit is S$1,000", "expressed in days",
 * "Amounts are per S$1,000 sum insured", "shown as a percentage"). */
const FIGURES_ELSE = /%|\b(?:units?|percent(?:ages?)?|per\s+cent|expressed|numbers?\s+of|(?:in\s+|no\.?\s+of\s+)?(?:days|weeks|months|years|hours|visits)\s*\)|(?:in|no\.?\s+of)\s+(?:days|weeks|months|years|hours|visits)|multiples?|fractions?\s+of|(?<!\ball\s+)times(?!\s+(?:a|per|each|every|in)\b)|first\s+\d+\s+(?:days|weeks|months|years|hours|visits)|per\s+(?:S?\$|SGD)\s*[\d,]+)|(?:^|\t)\s*(?:(?:(?:max(?:imum|\.)?\s+)?(?:days|weeks|months|years|hours|visits)|points|time|1\s*:\s*1,?000)\s*(?=\t\D*$|$)|of\s+(?:the\s+)?sum\s+(?:insured|assured)\b)/i;
/** More of these, which a row may also say of its own figure alone ("Time excess	7 days", "Limit	3 x monthly salary", "Rate	2.50
 * per 1,000"): there they say nothing of the other rows. */
const FIGURES_ELSE_HERE = /(?:\bx|×)\s+(?:(?:basic|last|drawn|monthly|annual|yearly|gross)\s+)*(?:salary|salaries|earnings|pay|wages?|income)\b|\b(?:shares?\s+of|time\s+(?:excess|deductible)|per\s+(?:1,?000|thousand|mille))\b/i;
const saysFiguresElse = (line: string) => FIGURES_ELSE.test(line) || (FIGURES_ELSE_HERE.test(line) && !(line.includes("\t") && /\d/.test(line.split("\t").slice(1).join(" ").replace(/\bper\s+1,?000\b/gi, " "))));
/** The same said of the figures themselves in a sentence on another page of the document ("Sum insured is shown as a multiple
 * of monthly salary."). Only a sentence about the figures: a "%" or a number of days elsewhere in a policy is ordinary. */
const FIGURES_NOTE = /\b(?:benefits?|sums?\s+(?:insured|assured)|amounts?|limits?|figures?|deductibles?|excess(?:es)?|values?)\s+(?:\w+\s+){0,3}?(?:is|are)\s+(?:(?:shown|expressed|stated|given|quoted|printed|listed)\s+)?(?:as\s+|in\s+|by\s+|per\s+)?(?:an?\s+|the\s+)?(?:\d+\s*(?=x\b|×|times\b))?(?:percent(?:ages?)?|per\s+cent|multiples?|shares?|x|×|1,?000|units?|times|thousands|hundreds|number\s+of|days|weeks|months|years|hours|visits)\b/i;
/** A share by its own name says nothing about the other figures of the page: "Co-payment	10%", "GST of 9%", "a 10% co-insurance". */
const SHARE_NAME = String.raw`(?:co-?\s?pay(?:ment)?|co-?\s?insurance|gst|no[\s-]claims?\s+(?:discount|bonus))`;
const SHARE_SAID = new RegExp(String.raw`\b${SHARE_NAME}\s*(?:\t|:|of|at|is|\()?\s*\d{1,3}(?:\.\d+)?\s*%(?!\s+of\b)|(?<![\d.])\d{1,3}(?:\.\d+)?\s*%\s+${SHARE_NAME}\b`, "gi");
/** Whether a sentence about this very row gives its number a unit that is not money: "Deductible	20" beside "The deductible is
 * 20% of each claim". The same number elsewhere ("Pre-hospital treatment	90 days" beside "Hospital cash per day	90") is a
 * coincidence, so the sentence must name what the row names (Test engineer, PR 1495). */
const COMMON_LABEL_WORD = /^(?:hospital(?:isation)?|medical|benefits?|cover(?:age)?|per|day|daily|night|week|weekly|month|monthly|year|yearly|annual|visit|trip|claim|accident|person|total|basic|policy|limit|amount|sum|insured|assured|fees?|charges?|expenses|personal|overseas|the|and|for|each|adult|child)$/i;
function givenAUnit(text: string, value: number, label: string): boolean {
  const names = label.split(/[^A-Za-z]+/).filter((w) => w.length > 2 && !COMMON_LABEL_WORD.test(w));
  // A sum by the day ("Hospital cash per day	90") is still one where a sentence says it is paid for 90 days; "within 30 days"
  // is when to claim, never a size.
  const daily = /\b(?:per|a|each)\s+(?:day|night)\b|\bdaily\b/i.test(label);
  // A label of common words alone ("Medical benefit") must be named whole.
  const whole = label.replace(/\s+per\s+.*$/i, "").trim().toLowerCase();
  if (!names.length && whole.split(/\s+/).length < 2) return false;
  const unit = new RegExp(String.raw`(?<!\b(?:within|after|every)\s+)(?<![\d.,$])${value}(?:\s*%|(?:\s+|-)(?:(?:consecutive|calendar|working)\s+)?(?:${daily ? "" : "days?|nights?|"}weeks?|months?|years?|hours?|visits?|times|per\s*cent|units?)\b)`, "i");
  return text.split(/\n|[.;](?=\s|$)/).some((line) => unit.test(line) && (names.length ? names : [whole.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")]).some((w) => new RegExp(String.raw`(?<![A-Za-z-])${w}(?:e?s)?\b`, "i").test(line)));
}
/** Whether a row of a page that declares its currency ("Currency: SGD", "All amounts are in Singapore dollars") prices a bare
 * whole figure: "Hospital cash per day	90" and "Sum insured	5000" were left out as "not printed". Only a row of a label and
 * that one figure, under a column headed by a money word, whose whole label is on the lists above, on a page that prints no
 * scale and no line about units, shares or another currency. */
function bareRowPrices(pageText: string, row: string, value: number, declared: string): boolean {
  const cells = row.split("\t").map((c) => c.trim());
  // A leading zero is a code, and 1900 to 2099 a year.
  if (cells.length !== 2 || !/^[1-9]\d{0,6}$/.test(cells[1]) || /^(?:19|20)\d\d$/.test(cells[1]) || Number(cells[1]) !== value || SAID_SCALE.test(pageText)) return false;
  const lines = pageText.split("\n"), at = lines.findIndex((l) => l.trim() === row.trim());
  if (at < 0 || lines.filter((l) => l.trim() === row.trim()).length > 1) return false;
  // A row of cells says it as well as a line does ("Section B	Amounts in RM", "One unit	S$1,000", "Deductible type	Days").
  if (lines.some((l) => rowNamesOtherCurrency(l, declared) || saysFiguresElse(l.replace(SHARE_SAID, " ")))) return false;
  // The column's heading: the nearest row of cells above that holds no figure, with only plain rows of the same table between.
  for (let i = at - 1; i >= 0; i--) {
    const above = lines[i].split("\t").map((c) => c.trim());
    if (above.length !== 2) return false;
    if (/^(?:S?\$|SGD)?\s*\d[\d,.]*$/.test(above[1]) || NO_COVER_CELL.test(above[1])) continue;
    if (!saidMoneyHead(above[1]) || SAID_NOT_MONEY_COLUMN.test(above[1].replace(SAID_APPLIES, " "))) return false;
    // Under "Limit" or "Cover" a deductible of 3 or a daily cash of 365 may be days; under "Amount" or "Sum insured" it is a sum.
    const sums = /^(?:(?:benefit\s+)?amounts?(?:\s+(?:payable|insured|assured))?|sums?\s+(?:insured|assured)|fees?|charges?)$/i.test(above[1]);
    return (BARE_COST.test(cells[0]) && (sums || (value >= 20 && ![180, 365, 366, 730].includes(value)))) || (value > 100 && BARE_SUM_INSURED.test(cells[0])) || (value >= 1000 && BARE_COVER.test(cells[0])) || (AMOUNT_COLUMN.test(above[1]) && BARE_IN_AMOUNT.test(cells[0]))
      || (AMOUNT_COLUMN.test(above[1]) && value > 180 && value !== 365 && /^(?:daily\s+)?room\s+(?:and|&)\s+board(?:\s+per\s+day)?$/i.test(cells[0]))
      || (/^(?:amounts?|premiums?)$/i.test(above[1]) && BARE_PREMIUM.test(cells[0]));
  }
  return false;
}
function tableCurrency(pageText: string, offset: number): string | null {
  return moneyTable(pageText, offset) ? pageCurrency(`${pageText}\nCurrency\t: SGD`) : null;
}
/** The "(S$)" table a row sits in (R68-1, R68-3): the heading line is above the row, and nothing between them ends the
 * table: another unit heading ("(Days)", "(%)", "(Visits)") or a line of prose (a sentence, or a long line). `perVisit`
 * is whether the heading's own lines just above it say "Limit(s) Per Visit" (or claim, incident, event, admission). */
function moneyTable(pageText: string, offset: number): { perVisit: boolean; plans: number } | null {
  const lines = (pageText ?? "").slice(0, offset).split("\n");
  lines.pop();
  let table: { perVisit: boolean; plans: number } | null = null;
  lines.forEach((l, i) => {
    if (/^[ \t]*\((?:S\$|SGD\$?|SG\$)\)[ \t]*$/.test(l)) {
      const head = lines.slice(Math.max(0, i - 3), i).join(" ");
      // The plan columns the heading names ("Plan A	Plan B"): a row with one figure per plan column is priced per plan (R72-1).
      table = { perVisit: /\blimits?\s+per\s+(?:visit|claim|incident|event|admission)\b/i.test(head), plans: new Set([...head.matchAll(/\bPlan\s+([A-Z0-9])\b/g)].map((m) => m[1])).size };
      return;
    }
    if (/^[ \t]*\([^)]{1,15}\)[ \t]*$/.test(l) || /\((?:days?|%|months?|years?|weeks?|times|visits?|sessions?)\)/i.test(l) || l.trim().length > 90 || /[.:]\s*$/.test(l)) table = null;
  });
  return table;
}
/** The table a row sits in when a line above it says in words which currency its figures are in ("SCHEDULE OF BENEFITS
 * (amounts in S$, for each insured person)", "Amounts are in Singapore dollars."): the benefit table reads the same words
 * (check.ts declaredCurrency), so a plan table of plain figures that Coverage shows in that currency is not left out of an
 * answer as "not printed". Held to the same tests as a declared page (pageCurrency: no other currency anywhere on the
 * page, no "unless otherwise stated"), and to the table itself, by allow-lists (Test engineer on PR 1370): the words are on a
 * line above the row, never a cell, and say nothing after the currency but whom each amount is for; only the rest of
 * their own bracket stands before the first row; the table's heading row names every value column as money or as a plan;
 * the table ends at any line that is not a row of cells, at a second heading row, and at a row naming a unit; no scale
 * is printed anywhere on the page. `plans` is how many plan columns the heading row names, when every value column is a
 * plan ("Plan A	Plan B	Child Plan"); 0 otherwise, so a count beside a limit is never read as money (R72-1). */
const SAID_CURRENCY = new RegExp(String.raw`\b(?:amounts?|figures?|limits?|sums?)(?:\s+(?:insured|assured|below|above|here|all|are|is|shown|stated|expressed|quoted|given))*\s+in\s+(?:${CURRENCY_NAMES.map(([code, name, sign]) => `(?<${code}>${name}${sign ? `|${sign}` : ""})`).join("|")})(?![A-Za-z])`, "i");
/** A scale anywhere on a page ("in thousands", "S$'000", "(k)", "x 1,000", "in hundreds", "multiple of salary"): a plain
 * figure there may not be a whole amount. */
const SAID_SCALE = /\bthousands?\b|['’‘`]\s?000\b|\b000s\b|\$\s?000\b|\bmillions?\b|\bin\s+k\b|\$\s?k\b|\bmn\b|\bm(?:il)?ns?\b|\bmil\b|\$\s?m\b|\(\s*[km]\s*\)|\bx\s?1,?000\b|\bhundreds?\b|\bmultiples?\s+of\b|\bin\s+multiples\b/i;
const SAID_VALUE_CELL = /^\s*(?:(?:up\s+to|max(?:imum)?\.?(?:\s+of)?|limited\s+to|not\s+exceeding)\s+)?(?:[A-Z]{0,3}\$|RM|€|£|¥)?\s?\d/i;
/** Words that stop a line from stating one currency: a denial, a choice of currencies or a hedge ("Not all amounts are
 * in S$", "unless otherwise stated"). */
const SAID_UNSETTLED = /\b(?:not|no\s+longer|never|or|equivalent|elected|unless|otherwise|except|save)\b|n't\b/i;
/** All that may follow the currency in the words: nothing, its own sign again, or whom each amount is for ("in S$)",
 * "in Singapore dollars (S$).", "in S$, for each insured person", "in S$ per policy year"). Anything else may change what
 * the words say ("S$ (000)", "S$000", "US$ or RM equivalent", "S$, subject to conversion", "sums in USD policies"). */
const SAID_FOR_WHOM = String.raw`(?:insured|assured|person|persons|member|members|life|adult|child|policy|year|accident)`;
const SAID_TAIL = new RegExp(String.raw`^(?:\s*\((?:S\$|SGD)\))?(?:(?:,|\s+[-–])?\s+(?:for\s+each|per|each)(?:\s+${SAID_FOR_WHOM})*){0,2}\s*[).]{0,2}\s*$`, "i");
const SAID_WRAPPED = new RegExp(String.raw`^\s*(?:${SAID_FOR_WHOM}\s*)*\)\s*$`, "i");
const SAID_OTHER_CODE = /\((?:[^()\n]*[\s,])?(?:RM|Rp|MYR|USD|JPY|THB|IDR|HKD|AUD|EUR|GBP|CNY|RMB|INR|PHP|VND|KRW|TWD|NZD|CAD|CHF)\)/;
/** A plan column's cell that says the plan has no such cover. */
const NO_COVER_CELL = /^(?:not\s+applicable|not\s+covered|not\s+available|n\/?a|nil|none|[-–—])$/i;
/** A cell that prints an amount with the period it is paid for after it ("500 per week, up to 52 weeks"). */
const PERIOD_CELL = /^(?:up\s+to\s+)?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)\s+(?:per|a|each)\s+(?:day|week|month|year)\b/i;
/** A row label that names money paid by time, never a count of visits or days. */
/** A cell that is only a length of time. */
const TIME_COUNT_CELL = /^(?:up\s+to\s+|max(?:imum)?\.?\s+(?:of\s+)?)?\d{1,3}\s+(?:days?|weeks?|months?|years?)$/i;
const PAID_BY_TIME = /\b(?:income|allowance|cash|pension|annuity)(?:\s+benefit)?(?=\s*$|\s*[(,:-]|\s+(?:while|whilst|during|for|if|when|per|in|on|after)\b)/i;
function saidCurrencyTable(pageText: string, offset: number): { code: string; plans: number; worded: boolean } | null {
  const lines = (pageText ?? "").slice(0, offset).split("\n");
  lines.pop();
  let table: { code: string; plans: number; headed: boolean; open: boolean } | null = null, worded = false;
  for (const l of lines) {
    const tabbed = l.includes("\t");
    const m = tabbed ? null : SAID_CURRENCY.exec(l);
    if (m) {
      const code = Object.entries(m.groups ?? {}).find(([, v]) => v != null)?.[0];
      const open = (l.match(/\(/g) ?? []).length > (l.match(/\)/g) ?? []).length;
      // The words state the currency only when they end there, or go on to say only whom each amount is for.
      const tail = l.slice(m.index + m[0].length);
      const plain = (SAID_TAIL.test(tail) || (open && SAID_TAIL.test(`${tail} person)`))) && !SAID_UNSETTLED.test(l);
      table = code && plain ? { code, plans: 0, headed: false, open } : null;
      worded = false;
      continue;
    }
    if (!table) continue;
    // Between the words and the table's first row of cells, only the rest of the words' own bracket may stand ("(amounts
    // in S$, for each insured" / "person)"): any other line is another table's title or prose ("FUND HOLDINGS", "Waiting
    // periods in days"), and the words do not reach past it. Once the table has its first row of cells, any line that is
    // not a row of cells ends it ("PREMIUM RATES", a blank line).
    if (!tabbed) {
      if (!l.trim() && !table.headed) continue;
      table = !table.headed && table.open && SAID_WRAPPED.test(l) ? { ...table, open: false } : null;
      continue;
    }
    // A row that names a unit ends it wherever it is ("Rate per 1,000", "Units", "Points", "%"): figures past it may not
    // be whole amounts of money.
    // So does a cell that is only a scale ("000", "S$000").
    if (/\bunits?\b|\brates?\b|\bper\s+1,000\b|\bpoints?\b|%/i.test(l) || l.split("\t").some((c) => /^\W*(?:[A-Z]{0,3}\$)?\s?0{3}s?\W*$/.test(c))) { table = null; continue; }
    const values = l.split("\t").slice(1).map((c) => c.trim()).filter(Boolean);
    // "Panel GP visit	Fully covered	Fully covered" is a row of the table, not a heading. Past one, only a row whose label
    // names a sum is read (`worded`).
    if (table.headed && values.length && !rowNamesOtherCurrency(l, table.code) && values.every((c) => WORDS_VALUE.test(c) || NO_COVER_CELL.test(c))) { worded = true; continue; }
    const heading = !values.some((c) => SAID_VALUE_CELL.test(c));
    // A row of cells with no figure in any value cell is a heading row: past the table's own, it starts another table
    // ("Age band	Loading", "Fund	Holding"), whatever its columns are called, and the words do not reach it. A value
    // cell of the table's own rows starts with its figure, after at most a currency sign or a limit word ("up to 1,000",
    // "S$500", "200 per week"): a cell that starts with words is a heading's, even with a digit in it ("Loading 2026").
    if (table.headed && heading) { table = null; continue; }
    if (!table.headed) {
      // The table's own heading row: every value column must be named as money or as a plan ("Amount", "Sum insured",
      // "Plan B"). A column named anything else ("Expiry age", "Hours", "Shares", "Class"), or no named column at all
      // ("FUND VALUE" in a cell of its own), holds figures that may not be money, so the words head nothing.
      if (heading && !(values.length && values.every((c) => SAID_PLAN_COLUMN.test(c) || (saidMoneyHead(c) && !SAID_NOT_MONEY_COLUMN.test(c.replace(SAID_APPLIES, " ")))))) { table = null; continue; }
      table = { ...table, headed: true, plans: heading && values.length > 1 && values.every((c) => /\bplan\b/i.test(c) && !/\d{2}/.test(c)) ? values.length : 0 };
    }
  }
  // A bracket the words opened and never closed is not a heading read whole; a scale anywhere on the page (a footnote
  // under the table, "* Figures are in thousands") means its plain figures may not be whole amounts.
  // Nor when a bracket anywhere on the page names another currency by its code ("Overseas limit (RM)"), which the page's
  // own currency test reads only beside a figure.
  if (!table || table.open || SAID_SCALE.test(pageText) || SAID_OTHER_CODE.test(pageText)) return null;
  return pageCurrency(`${pageText}\nCurrency\t: ${table.code}`) === table.code ? { code: table.code, plans: table.plans, worded } : null;
}
/** The currencies a column's heading may name, each by its code, sign or full name. A bare "$" names none: it is kept as
 * printed, and the figure under it reads as one printed "$5,000" does. */
const COLUMN_CURRENCY: [string, string][] = [["SGD", String.raw`S\$|SGD|singapore\s+dollars?`], ["MYR", String.raw`RM|MYR|ringgit(?:\s+malaysia)?|malaysian\s+ringgit`], ["USD", String.raw`US\$|USD|(?:us|united\s+states)\s+dollars?`],
  ["HKD", String.raw`HK\$|HKD|hong\s+kong\s+dollars?`], ["AUD", String.raw`AUD|A\$|australian\s+dollars?`], ["EUR", String.raw`\u20ac|EUR|euros?`], ["GBP", String.raw`\u00a3|GBP|pounds?\s+sterling`], ["THB", String.raw`THB|thai\s+baht`], ["$", String.raw`\$`]];
/** The one currency a heading cell gives its column, and the heading without it: "Sum insured (S$)", "Limit S$", "Amount in
 * RM", "S$" alone. Null for none, for two, or where anything else stands with it ("S$ or US$", "S$'000", "S$ per unit"). */
function columnCurrency(cell: string): { code: string; head: string } | null {
  for (const [code, names] of COLUMN_CURRENCY) {
    const m = new RegExp(String.raw`^(.*?)\s*(?:[(\[]\s*(?:in\s+)?(?:${names})\s*[)\]]|(?:^|[\s,/\u2013-])(?:in\s+)?(?:${names}))(?:\s+(?:per|each)\s+(?:insured\s+)?(?:person|adult|child|member|life|year|policy|policy\s+year|visit|day|week|month|trip|claim|accident))?\s*[*\u2020\u2021^#]*$`, "i").exec(cell.trim())
      ?? new RegExp(String.raw`^(?:${names})\s+((?:sum|amount|limit|benefit|cover|premium)[a-z ]*)$`, "i").exec(cell.trim());
    if (m) return COLUMN_CURRENCY.some(([, other]) => new RegExp(String.raw`(?<![A-Za-z])(?:${other})(?![A-Za-z])`, "i").test(m[1])) ? null : { code, head: m[1].trim() };
  }
  return null;
}
/** What a heading that prints a currency may still count: "Units (S$)", "Rate per 1,000 (S$)", "Amount per unit (S$)", "Loading %". */
const NOT_THE_SUM = /\b(?:units?|rates?|factors?|points?|index|prices?|nav|per\s+(?:1,?000|thousand|mille|hundred|100)|or|and\/or|equivalent|days?|nights?|weeks?|visits?|sessions?|times|no\.|numbers?|ages?|multiples?)\b|%|['\u2019]?000\b/i;
/** A subheading inside a table of cover ("Section B", "Medical expenses", "Personal accident benefits"). Any other line starts
 * something else ("FUND HOLDINGS", "Policy details"). */
const COVER_SUBHEADING = /^(?:(?:section|part)\s+[a-z\d]{1,3}\b.*|(?:[a-z&,'/-]+\s+){0,5}(?:benefits?|cover(?:age)?|expenses|accident|liability|treatment|care|inpatient|outpatient|in-?patient|out-?patient|hospitali[sz]ation|death|disability|illness|riders?|dental|maternity|travel|surgical|medical|optional))$/i;
/** A label that identifies a thing, whatever column its figure stands in. */
const IDENTIFIES = /\b(?:class|code|certificate|reference|ref|id|no\.?|number|postal|(?<!\bmobile\s)phone|fax|year|plan|grade|level|tier)\s*$/i;
/** A value cell in words that belongs to a row of the table, not to a heading ("As charged", "Included"). */
const WORDS_VALUE = /^(?:as\s+charged|fully?\s+covered|full\s+cover|covered|included|unlimited|yes|no|nil|none|n\/?a|not\s+(?:applicable|covered|available|included)|[-\u2013\u2014])$/i;
/** A cell that prints a sum written as an amount with how far or how often it applies, and nothing else: "Up to 5,000", "5,000
 * per policy year", "5,000 per visit, 20,000 per year", "5,000*". */
const SUM_CELL = (() => {
  const sum = String.raw`(?:(?:up\s+to|max(?:imum)?\.?(?:\s+of)?|limit(?:ed\s+to)?|not\s+exceeding)\s+)?(?:\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+\.\d{2})(?:\.-|/-)?(?:\s*\(?(?:per|each|every|a|any\s+one|/)\s*(?:policy\s+|insured\s+)?(?:year|annum|person|adult|child|member|life|visit|day|night|week|month|trip|claim|accident|event|incident|illness|injury|disability|admission|lifetime|policy|period)\)?)*`;
  return new RegExp(String.raw`^${sum}(?:\s*(?:,|;|/|and)\s*${sum})*\s*[*\u2020\u2021^#]*$`, "i");
})();
/** A column of words beside the sums. A row may print nothing in it, and then has fewer cells than the heading. */
const WORDS_COLUMN = /^(?:remarks?|notes?|conditions?|comments?|description|details|basis(?:\s+of\s+(?:payment|cover))?|terms|status)$/i;
/** A line that is part of a row, never a title: the first line of a wrapped name ("Accidental death and"), its last line
 * ("permanent disablement"), or a sentence on how the row above pays ("Payable to the estate."). It prints no figure. */
const ROW_LINE = /^(?:[A-Za-z(][^\d:\t]{0,70}(?:\b(?:and|or|of|for|the|to|due|by|with|from)|[,/&-])|[a-z(][^\d:.\t]{0,60}|(?:Payable|Paid|We\s+pay|Covers|Includes|Including|Excludes|Excluding|Subject\s+to|Applies)\b[^\d:.\t]{0,100}\.)$/;
const COVER_WORD = /\b(?:death|dying|dismemberment|disab\w+|injur\w+|illness\w*|diseases?|sickness|accident\w*|hospital\w*|surg\w+|treatments?|medical|dental|maternity|medicines?|expenses|benefits?|loss|funeral|burial|repatriation|evacuation|cancell?ation|curtailment|baggage|belongings|liability|fire|theft|damage|ambulance|consultations?|therapy|rehabilitation|cancer|dialysis|transplants?|implants?|prosthes[ie]s|allowance)\b/i;
const rowLineOnly = (line: string) => ROW_LINE.test(line) && (/\.$/.test(line) || COVER_WORD.test(line)) && !NOT_THE_SUM.test(line) && !/\b(?:funds?|holdings?|invest\w*|accounts?|allocations?|portfolio|loans?|table|schedule|below|following)\b/i.test(line) && !COLUMN_CURRENCY.some(([, names]) => new RegExp(String.raw`(?<![A-Za-z])(?:${names})(?![A-Za-z])`, "i").test(line));
/** Whether a name that prints a currency still names no sum: "Units (S$)", "Issue date (S$)", "Members (S$)". */
const countsAnything = (head: string, printed: string, value: number) => IDENTIFIES.test(head) || !labelsSum(head, printed, value);
/** The currency a row's own label gives its figure: "Sum insured (S$): 100,000", "Daily cash (S$)	90". The label ends at the
 * currency, names no unit, rate or code, and every value on the row is a sum. The nearest heading above it, where there is
 * one, must not count the figure in something else or in another currency. */
function labelledCurrency(pageText: string, start: number, row: string, value: number): string | null {
  if (row.includes("\n") || SAID_SCALE.test(pageText)) return null;
  const cells = row.replace(/^([^\t:]*?)\s*(?:\t\s*:|:)\s*/, "$1\t").split("\t").map((c) => c.trim()).filter((c, i) => i === 0 || c);
  const named = columnCurrency(cells[0]);
  if (!named?.head || cells.length < 2 || countsAnything(named.head, cells.slice(1).find((c) => numbersIn(c).some((n) => sameValue(n, value))) ?? "", value)) return null;
  const whole = /^(?:\d{1,3}(?:,\d{3})+|[1-9]\d*|0)(?:\.\d{2})?(?:\s+(?:per|a|each)\s+(?:day|night|week|month|visit|claim|trip|year))?$/;
  if (!cells.slice(1).every((c) => SUM_CELL.test(c) || (cells.length === 2 && whole.test(c)))) return null;
  if (!cells.slice(1).some((c) => numbersIn(c).some((n) => sameValue(n, value)))) return null;
  const lines = pageText.slice(0, start).split("\n").slice(0, -1);
  for (let i = lines.length - 1; i >= 0 && lines[i].includes("\t"); i--) {
    const above = lines[i].split("\t").slice(1).map((c) => c.trim()).filter(Boolean);
    if (!above.length || above.some((c) => /\d/.test(c) || /^:/.test(c) || WORDS_VALUE.test(c))) continue;
    return above.some((c) => { const own = columnCurrency(c); return own ? own.code !== named.code : NOT_THE_SUM.test(c.replace(SAID_APPLIES, " ")); }) ? null : named.code;
  }
  return named.code;
}
/** Whether a subheading says the rows under it are in another currency than the column's heading: "Section B - Malaysia (RM)",
 * "Part 2 Overseas benefits THB", "Section C - Thai Baht". */
const subheadingNamesOther = (line: string, code: string) => rowNamesOtherCurrency(line, code) || rowNamesOtherCurrency(`(${titleCode(line)})`, code) || rowNamesOtherCurrency(`(in ${CURRENCY_TAIL.exec(line)?.slice(1).join("").trim() ?? ""})`, code);
/** What a sum is for, by the word its label ends at: a cover, a cost or the sum itself. A closed list, as for a bare figure on
 * a page that declares its currency: a label that names anything else ("Cover ceases at	70", "NCD	25", "Policy	7,001",
 * "Family members	25") gives no sum, though its column is headed "(S$)" (Test engineer and Critic, PR 1506). */
const SUM_HEAD = /\b(?:benefits?|cover(?:age)?|limits?|sub-?limits?|sums?\s+(?:insured|assured)|amounts?(?:\s+(?:payable|insured))?|premiums?|instal?lment|payouts?|lump\s+sum|deductible|excess|co-?pay(?:ment)?|fees?|charges?|costs?|expenses?|bills?|fares?|cash|income|allowance|grant|reimbursement|death|dying|dismemberment|disab(?:ility|lement)|tpd|injur(?:y|ies)|illness(?:es)?|diseases?|sickness|accidents?|fractures?|dislocations?|burns?|coma|paralysis|blindness|deafness|cancers?|stroke|heart\s+attack|dialysis|transplants?|surger(?:y|ies)|surgical|operations?|anaesthesia|treatments?|consultations?|physiotherapy|chiropractic|acupuncture|therapy|rehabilitation|medicines?|medication|drugs|scans?|x-?rays?|tests?|vaccinations?|screening|check-?ups?|implants?|prosthes[ie]s|wheelchair|mobility\s+aids?|hospitali[sz]ation|hospital|confinement|room\s+(?:and|&)\s+board|ward|icu|intensive\s+care|(?:nursing|home|hospice|palliative|emergency|maternity|dental|medical|day|long[\s-]term)\s+care|inpatient|in-patient|outpatient|out-patient|medical|dental|maternity|childbirth|delivery|pregnancy|ambulance|evacuation|repatriation|funeral|burial|cremation|bereavement|loss|theft|damage|fire|flood|burglary|liability|legal\s+(?:costs|defence)|fraud|kidnap|hijack(?:ing)?|cancell?ation|curtailment|interruption|postponement|delay|missed\s+(?:connection|flight|departure)|overbooking|diversion|baggage|luggage|belongings|(?:personal|valuable|lost|stolen|household)\s+(?:items|effects|property)|(?:sports?|golf|baby|medical)\s+equipment|jewell?ery|laptops?|computers?|cameras?|a\s*&\s*e|gp|specialists?|(?:home|private)\s+nursing|second\s+opinion|stamp\s+duty|gst|contents|renovations?|building|money|cash|passport|documents|life|watches|mobile\s+phone|handphone|(?:level|decreasing|family|mortgage|whole|term)\s+(?:term|insurance|assurance)|maturity|surrender\s+value|cash\s+value|rider|waiver|total|tcm|optical|glasses|spectacles|windscreen|towing|taxi|transport|chemotherapy|radiotherapy|(?:alternative|temporary|hotel|travel|pet)\s+accommodation|compensation|hole-?\s?in-?\s?one|valuables|glass|debris|(?:passport|key|lock)\s+replacement|(?:pregnancy|maternity)\s+complications|(?:congenital|birth)\s+(?:conditions|defects)|hearing\s+aids?|dengue(?:\s+fever)?|food\s+poisoning|retrenchment|bicycles?|compassionate\s+(?:visit|leave)|fixtures|fittings|locksmiths?|spoilage|broken\s+bones?)$/i;
/** What a limit may be of besides a cover or a cost: a span of time, an event, the policy. */
const LIMIT_OF = /\b(?:trip|journey|family|plan|third\s+party|annual|yearly|monthly|weekly|daily|lifetime|overall|policy|aggregate|combined|maximum|max|total|basic|main|inner|event|claim|accident|admission|overseas|worldwide|local|general|reimbursement|financial|cash|section|item|article)$/i;
/** Care that is counted when it is said in the plural. */
const COUNTED_CARE = /\b(?:tests|scans|x-?rays|consultations|treatments|operations|surgeries|vaccinations|check-?ups|transplants|accidents|injuries|fractures|dislocations|illnesses|cancers|implants|instal?lments)$/i;
const SMALL_SUM_HEAD = /\b(?:benefit|(?:sub-?)?limit|amount(?:\s+payable)?|premium|instal?lment|payout|deductible|excess|fees?|charges?|costs?|expenses|bills?|fares?|cash|income|allowance|consultation|physiotherapy|chiropractic|acupuncture|therapy|tcm|x-?ray|scan|vaccination|screening|check-?up|medicines?|medication|dental|optical|glasses|spectacles|ambulance|taxi|transport|a\s*&\s*e|gp|specialist|room\s+(?:and|&)\s+board|(?:travel|baggage|luggage|flight)\s+delay|total)$/i;
/** Words of a count, a time, a share or a multiple anywhere in the label, which no word after them turns into a sum. */
const NO_SUM = /\b(?:time|hours?|months?|years?|yrs?|multiples?|salar(?:y|ies)|x(?!-?\s?rays?\b)|number|no|pages?|count|qty|quantity|index|score|class|type|band|group(?!\s+(?:term|life|personal|hospital|medical))|option|clause|loading|discount|percent(?:age)?|ratio|share|ceases?|expir(?:y|es)|ends?|starts?|from\s+age|cc|kms?|kg|date|due(?!\s+to\b)|duration|mileage|distance|weight|height|altitude|depth|speed|occupancy|seating|capacity|headcount|guests?|strength|miles|steps|odometer|cm|sqm|sqft)\b|%/i;
const PEOPLE_OR_THINGS = /\b(?:children|dependants?|dependents?|persons?|people|members?|lives|adults?|employees?|workers?|staff|drivers?|passengers?|travellers?|vehicles?|rooms?(?!\s+(?:and|&)\s+board)|beds?|seats?|pets?|trips|claims|visits|sessions)$/i;
const PEOPLE = /^(?:(?:insured|covered|each|per)\s+)*(?:children|child|adults?|spouse|passengers?|person)(?:\s+(?:insured|covered))?$/i;
/** "Compassionate visit" is a cover, not a number of visits. */
const COMPASSIONATE = /\bcompassionate\s+visits?\b/i;
/** Whether a label under a column headed in a currency names a sum. */
function labelsSum(label: string, printed: string, value: number): boolean {
  const bare = /^[1-9]\d*$/.test(printed);
  // A year, though its row names a sum ("Sum insured	2024"); a round one ("Sum insured	2000") is a sum.
  if (bare && value >= 1900 && value <= 2100 && value % 100 !== 0) return false;
  const words = labelAlone(label).replace(COMPASSIONATE, "compassionate leave").replace(/^\s*(?:\(?[a-z\d]{1,3}[.)]|[-\u2022*])\s+/i, "").replace(/\s*[*\u2020\u2021^#]+\s*$/, "").replace(SAID_APPLIES, " ").replace(/\bper\s+(?:policy\s+)?(?:day|night|week|month|quarter|stay|admission|item|article|tooth|eye|limb)\b/gi, " ").replace(/\b(?:up\s+to|until|before|after|below|from)\s+age\s+\d+\b/gi, " ").replace(/(?:\s*[-\u2013,])?\s+(?:overseas|abroad|worldwide)\s*$/i, "").replace(/\s+/g, " ").trim();
  // Beside a stay, 180, 365, 366 or 730 may be its days, as for a bare figure on a page that declares its currency.
  if (bare && [180, 365, 366, 730].includes(value) && /\b(?:hospital\w*|confinement|ward|icu|intensive\s+care|care|room\s+(?:and|&)\s+board|(?:in|out)-?patient|treatment|rehabilitation)$/i.test(words)) return false;
  if (BARE_COST.test(label.trim()) || (value > 100 && (BARE_SUM_INSURED.test(label.trim()) || BARE_COVER.test(label.trim())))) return true;
  if (bare && value < 20) return false;
  // A bare figure up to 100 beside a share of the bill may be a percentage.
  if (bare && value <= 100 && /\b(?:reimbursement|co-?\s?pay(?:ment)?|bonus)\b/i.test(label)) return false;
  if (PEOPLE.test(words)) return value >= 1000;
  // "Death or permanent disablement" is one cover; "or" is no sum only in a heading.
  if (NO_SUM.test(words) || NOT_THE_SUM.test(words.replace(/\b(?:and\/or|or)\b/gi, "and"))) return false;
  // The name ends at its first bracket, dash or comma, or at the words that say how it comes about ("Death due to accident",
  // "Loss of sight", "Damage to contents").
  const name = words.split(/\s*[(\[,:;\u2013\u2014]|\s+-\s+|\s*\/\s*/)[0].trim();
  const first = name.split(/\s+(?:of|to|due|by|for|in|at|on|upon|from|while|during|following|arising|caused|resulting|with|under|outside)\s+/i)[0].trim();
  // "Length of cover" and "Notice of loss" end at their first words, which name no sum.
  if (!(SUM_HEAD.test(first) || /^removal\s+of\s+debris$/i.test(name)) || PEOPLE_OR_THINGS.test(name)) return false;
  // "Trip duration limit" and "Member limit" measure something else: the word before "limit" is a cover, a cost or a span.
  const limited = /^(.*?)\s*\b(?:sub-?)?limits?$/i.exec(first);
  if (limited?.[1] && !SUM_HEAD.test(limited[1]) && !LIMIT_OF.test(limited[1])) return false;
  // "Trip limit	120" may be days, and "Family limit	4" people.
  if (limited?.[1] && value < 1000 && /\b(?:trip|journey|family|plan|third\s+party)$/i.test(limited[1])) return false;
  // "Screening tests	120", and a share of up to 200 paid for a loss ("Loss of one eye	150").
  if (bare && value < 1000 && COUNTED_CARE.test(first)) return false;
  // "Ambulance: 995" is the number to call.
  if (bare && /^(?:995|999|911|112|993)$/.test(printed) && /\b(?:ambulance|emergency|hotline|police)\b/i.test(label)) return false;
  if (bare && value <= 200 && /^(?:loss|(?:.*\s)?(?:disab\w+|dismemberment))$/i.test(first)) return false;
  // Up to 100 a bare figure beside a thing that is counted, aged or numbered ("Operations	25", "Whole life	99", "Ward	45")
  // or paid as a share ("Loss of hearing	100") may be no sum: only a cost, a limit or a benefit is.
  return !bare || value > 100 || SMALL_SUM_HEAD.test(first);
}
/** The currency a box gives its figure: a line of names straight above a line of values, "Sum insured (S$)	Annual premium
 * (S$)" over "100,000	1,200.50". Every value has its own name, and each one that prints the figure names the same currency. */
function boxedCurrency(pageText: string, start: number, row: string, value: number): string | null {
  if (row.includes("\n") || SAID_SCALE.test(pageText)) return null;
  const cells = row.split("\t").map((c) => c.trim()), above = (pageText.slice(0, start).split("\n").at(-2) ?? "").split("\t").map((c) => c.trim());
  if (cells.length !== above.length || !cells.every((c) => /\d/.test(c)) || above.some((c) => !/[a-z]/i.test(c) || SAID_VALUE_CELL.test(c))) return null;
  const printing = cells.flatMap((c, i) => (numbersIn(c).some((n) => sameValue(n, value)) ? [i] : []));
  const codes = printing.map((i) => {
    const named = columnCurrency(above[i]);
    const sum = SUM_CELL.test(cells[i]) || /^[1-9]\d*(?:\.\d{2})?$/.test(cells[i]);
    return named?.head && sum && !countsAnything(named.head, cells[i], value) ? named.code : null;
  });
  return codes.length && codes.every((c) => c === codes[0]) ? codes[0] : null;
}
/** Whether a cell can stand under a currency: a sum, with or without its sign and its terms ("up to S$5,000 per year"), or words
 * that say there is none. "Plan 2", "80%", "2024", "365" and "2" cannot: that row has a cell its heading does not. */
const inMoneyColumn = (c: string) => !c || /^(?:[-*\u2013\u2014\u2020]+|see\s+note\s*\(?[a-z\d]{0,2}\)?)$/i.test(c) || WORDS_VALUE.test(c) || NO_COVER_CELL.test(c)
  || (/^(?:(?:up\s+to|maximum|max\.?|limit(?:ed)?\s+(?:of|to))\s+)?(?:(?:[A-Z]{1,3}\$|[A-Z]{2,3}|\$|£|€)\s*)?\d/i.test(c) && !/^\d[\d.,]*\s*(?:%|x\b|days?\b|weeks?\b|months?\b|years?\b|visits?\b|times\b)/i.test(c)
    && !/^(?:1?\d|19\d\d|20\d\d|36[56])$/.test(c.replace(/^0$/, "")));
/** The currency of the column a figure stands in, where the table's own heading names it: "Benefit	Sum insured (S$)" over
 * "Accidental death	200,000". Such a table's amounts were left out unless the page said its currency once more (chat loop
 * probe, 25 Dec). The figure is a cell of its own; the row has as many cells as the heading; the heading names no rate, unit
 * or count; only rows of the table and subheadings of cover stand between; no scale is printed on the page. A figure under
 * two columns takes a currency only where both give the same. */
function headedColumnCurrency(pageText: string, start: number, row: string, value: number): string | null {
  if (row.includes("\n") || SAID_SCALE.test(pageText)) return null;
  const cells = row.split("\t").map((c) => c.trim());
  while (cells.length > 2 && !cells[cells.length - 1]) cells.pop();
  // "Hospital cash	200 per day": the figure is the sum, where its label names one; "90 per year" may count days.
  const paidBy = (c: string) => { const m = /^([1-9]\d*)\s+(?:per|a|each)\s+(?:day|night|week|month|visit)$/i.exec(c); return !!m && !/\d/.test(cells[0]) && sameValue(Number(m[1]), value) && labelsSum(cells[0], m[1], value); };
  const at = cells.findIndex((c, i) => i > 0 && (paidBy(c) || (/^(?:\d{1,3}(?:,\d{3})+|[1-9]\d*|0)(?:\.\d{2})?$/.test(c) && sameValue(Number(c.replace(/,/g, "")), value)) || (SUM_CELL.test(c) && plainAmountsIn(c).some((n) => sameValue(n, value)))));
  if (at < 0 || IDENTIFIES.test(cells[0]) || !labelsSum(cells[0], cells[at], value)) return null;
  const lines = pageText.slice(0, start).split("\n").slice(0, -1);
  // "All overseas benefits are in RM.": which rows a sentence means isn't settled here, so the column doesn't answer for them.
  const saidIn = (code: string) => pageText.split("\n").some((l) => !l.includes("\t") && /\b(?:benefits?|limits?|amounts?|figures?|sums?|covers?|payable|paid)\b.*\bin\s/i.test(l) && rowNamesOtherCurrency(l, code));
  let unit: string | null = null, units: string[] | null = null, plans = false, uneven = false;
  const crossed: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    const above = lines[i].split("\t").map((c) => c.trim());
    while (above.length > 2 && !above[above.length - 1]) above.pop();
    if (above.length < 2) {
      if (!unit && !plans && rowLineOnly(lines[i].trim())) { crossed.push(lines[i].trim()); continue; }
      if (unit || plans || lines[i].length > 60 || !COVER_SUBHEADING.test(lines[i].trim()) || NOT_THE_SUM.test(lines[i])) return null;
      crossed.push(lines[i].trim());
      continue;
    }
    const values = above.slice(1).filter(Boolean);
    // Only a column of words may be empty on a row, on this one or on one above it.
    const whole = above.length === cells.length || above.length === row.split("\t").length || (above.length > cells.length && above.slice(cells.length).every((c) => WORDS_COLUMN.test(c)));
    const valued = !unit && !plans && (SAID_VALUE_CELL.test(above[at] ?? "") || WORDS_VALUE.test(above[at] ?? ""));
    if (!whole && !plans && !(valued && Math.abs(above.length - cells.length) === 1)) return null;
    if (!whole) uneven = true;
    // "Currency	: SGD" is a field of the page, never a column.
    if (/\bcurrency\b/i.test(above[0]) || /^:/.test(above[at] ?? "")) return null;
    // One heading printed over the plans ("Limit (S$)" above "Plan A	Plan B") gives its currency to each of them.
    if (plans) {
      const over = values.length === 1 && above.length <= cells.length ? columnCurrency(values[0]) : null;
      return over && !NOT_THE_SUM.test(over.head.replace(SAID_APPLIES, " ")) && !saidIn(over.code) && !crossed.some((l) => subheadingNamesOther(l, over.code)) ? over.code : null;
    }
    if (!unit && values.length > 1 && values.length === cells.length - 1 && values.every((c) => SAID_PLAN_COLUMN.test(c))) { plans = true; continue; }
    if (valued) continue;
    const named = columnCurrency(above[at]);
    // A row of units alone under the heading ("	S$	days") gives the unit; the heading above it, the name.
    if (!unit && named && !named.head && !above[0] && values.length) { unit = named.code; units = above; continue; }
    const head = named?.head ?? above[at];
    if (unit ? Boolean(named) && named!.code !== unit : !named) return null;
    const code = unit ?? named!.code;
    // Words, a bare count, a share, a year or a plan's number in any currency's column mean the row's cells do not line up with the heading ("Medical
    // expenses	Inpatient	5,000" or "Medical expenses	2	5,000" under "Benefit	SGD	USD").
    const currencies = (units ?? above).flatMap((c, j) => (j > 0 && columnCurrency(c) ? [cells[j] ?? ""] : []));
    // Unless they stand to each other as the sums of another row do: "365	270" under "800	600" is one sum in two currencies.
    const rate = (row: string[]) => { const at = (units ?? above).flatMap((c, j) => (j > 0 && columnCurrency(c) ? [row[j]?.trim() ?? ""] : [])); return at.length === 2 && at.every((c) => /^\d[\d,]*(?:\.\d{2})?$/.test(c)) ? Number(at[0].replace(/,/g, "")) / Number(at[1].replace(/,/g, "")) : 0; };
    const own = rate(cells), sameRate = own > 0 && lines.slice(i + 1).some((l) => Math.abs(rate(l.split("\t")) / own - 1) < 0.03);
    // Nor is it known which cell is missing from an uneven table.
    if (currencies.length > 1 && uneven) return null;
    if (currencies.length > 1 && currencies.some((c) => !inMoneyColumn(c)) && !sameRate) return null;
    const twin = above.some((c, j) => j !== at && j > 0 && numbersIn(cells[j] ?? "").some((n) => sameValue(n, value)) && (unit ? false : columnCurrency(c)?.code !== code || NOT_THE_SUM.test((columnCurrency(c)?.head ?? c).replace(SAID_APPLIES, " "))));
    if (saidIn(code) || crossed.some((l) => subheadingNamesOther(l, code))) return null;
    return twin || NOT_THE_SUM.test(head.replace(SAID_APPLIES, " ")) ? null : code;
  }
  return null;
}
/** A label without the words that say when or how often its sum is paid: "Specialist (per year)", "Pre-hospital treatment (within
 * 180 days)", "Policy year limit", "Intensive care unit". They were read as what the figure counts, and the sum was left out
 * (chat loop probe, 25 Dec). A bracket that only names a unit ("(days)") stays. */
const labelAlone = (label: string) => label.replace(/\(\s*((?:per|each|every)\s+[^()\d]{2,30})\)/gi, "$1").replace(/\(\s*(?:within|after|before|during|first|up\s+to|single\s+(?:article|item)\s+limit|\d[\d,]*\s+for\s+every)\s[^()]*\d[^()]*\)/gi, " ").replace(/\b(?:policy|calendar|benefit)\s+year\s+(?=(?:benefit\s+)?limit\b)/gi, "annual ").replace(/\bintensive\s+care\s+units?\b/gi, "intensive care").replace(/\s+/g, " ").trim();
/** "Label: 500" lines read as rows of a table, where the figure's own line is one. */
const COLON_ROW = /^([^:\t]{2,70}):[ ]+(?=(?:up\s+to\s+)?\d)/i;
function colonRows(pageText: string, start: number, row: string): { page: string; start: number; row: string } {
  if (row.includes("\n") || row.includes("\t") || !COLON_ROW.test(row)) return { page: pageText, start, row };
  const swap = (l: string) => (l.includes("\t") ? l : l.replace(COLON_ROW, "$1\t")), above = pageText.slice(0, start).split("\n").map(swap).join("\n");
  return { page: above + swap(row) + pageText.slice(start + row.length).split("\n").map(swap).join("\n"), start: above.length, row: swap(row) };
}
const lastLine = (lines: string[], is: (line: string) => boolean) => { let i = lines.length - 1; while (i >= 0 && !is(lines[i])) i--; return i; };
/** A cell that is only a length of time ("30 days"), in a column of its own beside the sum. */
const LENGTH_CELL = /^\d{1,3}(?:\s+|-)(?:hours?|days?|weeks?|months?|years?)$/i;
/** A table whose first column only numbers its rows ("Section	Benefit	Limit" over "1	Ambulance	500"), read without it. */
const ROW_NUMBER = /^(?:(?:section|item)\s+)?(?:\d{1,2}(?:\.\d{1,2}){0,2}|[a-z]|[ivx]{1,4})[a-z]?[.)]?$/i, NUMBER_COLUMN = /^(?:section|item|ref|s\/?n|no|s\/?no|item\s+no|#)?\.?$/i;
function unnumbered(pageText: string, start: number, row: string): { page: string; start: number; row: string } {
  const same = { page: pageText, start, row }, cells = row.split("\t");
  if (row.includes("\n") || cells.length < 3 || !ROW_NUMBER.test(cells[0].trim())) return same;
  const above = pageText.slice(0, start).split("\n").slice(0, -1), head = lastLine(above, (l) => l.includes("\t") && !/\d/.test(l) && NUMBER_COLUMN.test(l.split("\t")[0].trim()));
  if (head < 0 || above[head].split("\t").length < 3 || above.slice(head + 1).some((l) => l.includes("\t") && !ROW_NUMBER.test(l.split("\t")[0].trim()) && l.split("\t")[0].trim())) return same;
  const cut = above.map((l, i) => (i >= head && l.includes("\t") ? l.split("\t").slice(1).join("\t") : l)).join("\n") + "\n", rest = cells.slice(1).join("\t");
  return { page: cut + rest + pageText.slice(start + row.length), start: cut.length, row: rest };
}
const SHARE_ROW = new RegExp(String.raw`^\s*${SHARE_NAME}\s*\t`, "i");
const rowNamesOwnCurrency = (line: string, code: string) => columnCurrency(line.trim())?.code === code;
/** Covers and costs that are never a number of days, by the whole label. A closed list: "Hospital cover	120", "Room and board
 * 120", "Benefit payout	120" and "Maternity benefit	280" may each be days, so they stay left out. */
const NEVER_DAYS_ONE = String.raw`(?:(?:loss|removal|theft|damage|repatriation|repair|replacement|cost)\s+(?:of|to)\s+(?:your\s+|the\s+)?)?(?:(?:emergency|local|overseas|personal|household|home|travel|trip|flight|medical|accidental|air|road|private|annual|basic|major|minor|wages|lost|stolen|sports?|golf|child(?:ren)?'?s?)\s+){0,2}(?:ambulance|dental|optical|spectacles|glasses|hearing\s+aids?|wheelchair|prosthes[ie]s|physiotherapy|chiropractic|acupuncture|tcm(?:\s+treatment)?|x-?rays?|vaccinations?|health\s+screening|screening|check-?ups?|medicines?|medication|chemotherapy|dialysis|(?:medical|dental|funeral|burial|travel|legal|evacuation|repatriation|transport)\s+(?:expenses|costs?)|expenses|fees?|charges?|funeral|burial|cremation|bereavement|repatriation|evacuation|baggage|luggage|belongings|baggage\s+delay|cancell?ation|curtailment|missed\s+(?:connection|flight|departure)|overbooking|passport|passport\s+replacement|mobile\s+phone|handphone|laptops?|cameras?|jewell?ery|money|valuables|documents|equipment|theft|burglary|fire|flood|fraud|(?:snatch|identity)\s+theft|liability|windscreen|glass|towing|taxi|transport|locks?|bicycles?|contents|renovations?|compensation|hole-?\s?in-?\s?one|death|fractures?|burns?|dengue(?:\s+fever)?|food\s+poisoning|surger(?:y|ies)|compassionate\s+visit|vet\s+fees?|debris|fixtures|fittings|locksmiths?|(?:frozen\s+)?food\s+spoilage|spoilage|broken\s+bones?|(?:a\s+|one\s+|both\s+)?(?:limbs?|eyes?|hands?|feet|fingers?|thumb|sight(?:\s+in\s+(?:one|both)\s+eyes?)?|hearing|speech)|rent|property|(?:third\s+party\s+)?property\s+damage|second\s+opinion|(?:organ\s+)?transplants?|kidney\s+dialysis|retrenchment|building|personal\s+accident)(?:\s+(?:benefit|cover|limit))?`;
const NEVER_DAYS = new RegExp(String.raw`^${NEVER_DAYS_ONE}(?:\s*(?:,|and|&|or)\s+${NEVER_DAYS_ONE}){0,2}$`, "i");
/** Care given in sessions: 156 is a year of dialysis three times a week, and 120 may be the days after a stay. Below 1,000
 * only a round sum from 200 up is money. */
const IN_SESSIONS = /\b(?:dialysis|physiotherapy|chiropractic|acupuncture|tcm|chemotherapy)\b/i;
/** A title that says what the figures under it count: "Days covered". */
const COUNTS_TITLE = /^\W*(?:(?:maximum|number\s+of|no\.?\s+of|limits?\s+in|the)\s+)*(?:days|nights|weeks|visits|sessions|hours)\b[^.\d]*$/i;
/** A sum with how often it is paid, and for how long at most: "500 per accident", "200 a week for up to 104 weeks". */
const PAID_EACH = /^(?:up\s+to\s+)?([1-9]\d*)\s+(?:per|a|each)\s+(?:day|night|week|month|visit|consultation|treatment|claim|trip|accident|event|item|person|disability|admission)(?:,?\s+(?:for\s+)?(?:up\s+to|max(?:imum)?\.?)\s+\d{1,3}\s+(?:days|nights|weeks|months|visits)(?:\s+(?:per|a|each)\s+(?:policy\s+)?year)?)?$/i;
/** Whether a page that declares its currency prices a bare whole figure as a column headed in that currency would: "Ambulance
 * 500" under "Benefit	Limit" and "All amounts are in S$." is the row under "Limit (S$)". Most sums under 1,000 were left out
 * (chat loop probe, 25 Dec). "Limit" and "Cover" may also count days, so there no figure that is the days in a half year, a year
 * or two. */
function declaredColumnPrices(pageText: string, rowStart: number, printedRow: string, value: number, declared: string): boolean {
  const colon = colonRows(pageText, rowStart, printedRow), read = unnumbered(colon.page, colon.start, colon.row), row = read.row.split("\t").map((c, i) => (i ? c.trim().replace(PAID_EACH, "$1").replace(/^(?:up\s+to|max(?:imum)?\.?)\s+(?=[1-9]\d*$)/i, "") : c)).join("\t");
  const page = read.page.slice(0, read.start) + row + read.page.slice(read.start + read.row.length), start = read.start, span = row !== read.row ? /\s(?:per|a|each)\s+(day|night|week|month)\b/i.exec(read.row.split("\t").slice(1).join(" "))?.[1].toLowerCase() : undefined;
  // More than the hours of a day, a week or a month could be: "100 per day", never "56 a week".
  const timed = !!span && value >= (span === "week" ? 170 : span === "month" ? 750 : 50), lines = page.slice(0, start).split("\n").slice(0, -1);
  if (page.split("\n").some((l) => rowNamesOtherCurrency(l, declared) || saysFiguresElse((colon.row !== printedRow ? l.replace(/^([^:\t]{2,40})[\t:]\s*\d{1,3}(?:\.\d+)?\s*%\s*$/, "$1").replace(/\d+(?:\.\d+)?\s*%/g, " ") : l).replace(/\([^()]*\d+\s+(?:hours|days|weeks|months|years|visits)\s*\)/gi, " ").replace(SHARE_SAID, " ")))) return false;
  // One bare figure on the row, above 100: a smaller one may be a count under any heading ("Medicine per month	30").
  const label = labelAlone(row.split("\t")[0].trim()), figure = row.split("\t").slice(1).map((c) => c.trim()).filter((c) => /\d/.test(c) && !LENGTH_CELL.test(c));
  const cost = BARE_COST.test(label) && value >= 20;
  if ((value <= 100 && !cost && !timed) || (value >= 1900 && value <= 2100) || figure.length !== 1 || !/^[1-9]\d{1,6}$/.test(figure[0]) || !saidLabelBracketsPlain(label)) return false;
  // Below 1,000, only what no one counts in days.
  // Paid by the day or the week, the figure is no number of days itself.
  if (value < 1000 && !timed && !cost && !NEVER_DAYS.test(label.replace(SAID_APPLIES, " ").replace(COMPASSIONATE, "compassionate visit").trim())) return false;
  if (value < 1000 && IN_SESSIONS.test(label) && (value < 200 || value % 50 !== 0)) return false;
  if (value < 1000 && lines.some((l) => !l.includes("\t") && l.trim().length <= 60 && COUNTS_TITLE.test(l))) return false;
  if (page.split("\n").filter((l) => l.trim() === row.trim()).length > 1) return false;
  // Beside it, only how often it is paid or a word of cover: "5000	x salary" is no sum.
  if (row.split("\t").slice(1).some((c) => c.trim() && c.trim() !== figure[0] && !WORDS_VALUE.test(c.trim()) && !LENGTH_CELL.test(c.trim()) && !/^(?:per|each|every)\s+(?:insured\s+)?(?:person|visit|trip|claim|accident|event|item|(?:policy\s+)?year|disability|admission|month|week|day|night)$/i.test(c.trim()))) return false;
  // A short line of its own may be a currency's sign ("Rs", "Rp").
  if (page.split("\n").some((l) => /^\W*[A-Z][A-Za-z]{0,2}\W*$/.test(l) && !rowNamesOwnCurrency(l, declared))) return false;
  const at = row.split("\t").findIndex((c, i) => i > 0 && numbersIn(c).some((n) => sameValue(n, value)));
  const head = lastLine(lines, (l) => !l.includes("\t") || l.split("\t").slice(1).filter((c) => c.trim()).every((c) => !SAID_VALUE_CELL.test(c.trim()) && !WORDS_VALUE.test(c.trim()) && !/\d/.test(c)));
  if (head < 0 || at < 1 || lines.slice(head + 1).some((l) => /%/.test(l) && !SHARE_ROW.test(l))) return false;
  // Rows straight under a title that gives the currency, with no heading of their own.
  if (!lines[head].includes("\t") && row.split("\t").length === 2 && lines.slice(head + 1).every((l) => l.split("\t").length === 2) && (colon.row !== printedRow || namesCover(columnCurrency(lines[head])))) {
    const over = [...lines.slice(0, head), `Benefit\tBenefit amount (${declared})`, ...lines.slice(head + 1)].join("\n") + "\n";
    return headedColumnCurrency(over + page.slice(start), over.length, row, value) === declared;
  }
  if (!lines[head].includes("\t")) return false;
  const cells = lines[head].split("\t").map((c) => c.trim());
  const money = (c: string) => saidMoneyHead(c) && !SAID_NOT_MONEY_COLUMN.test(c.replace(SAID_APPLIES, " "));
  if (!money(cells[at] ?? "")) return false;
  const sums = /^(?:(?:maximum\s+)?(?:benefit\s+)?amounts?(?:\s+(?:payable|insured|assured))?|sums?\s+(?:insured|assured)|(?:maximum\s+)?benefits?\s+payable|fees?|charges?)$/i.test(cells[at]);
  if (!sums && [180, 365, 366, 730].includes(value)) return false;
  const over = [...lines.slice(0, head), cells.map((c, i) => (i > 0 && money(c) ? `${c} (${declared})` : c)).join("\t"), ...lines.slice(head + 1)].join("\n") + "\n";
  return headedColumnCurrency(over + page.slice(start), over.length, row, value) === declared;
}
/** The one currency a page gives its figures by its sign or code, where nothing else on it settles one: "All amounts are in
 * S$." wherever it stands, or the title of the table the row sits in ("Schedule of benefits (S$)", "Overseas cover (RM)").
 * Only the names of a currency counted before. The page names no other currency and prints no scale. */
function notedCurrency(pageText: string, start: number): string | null {
  if (SAID_SCALE.test(pageText)) return null;
  const lines = pageText.split("\n"), at = pageText.slice(0, start).split("\n").length - 1;
  const settled = (code: string) => (code === "THB" ? null : pageCurrency(`${pageText}\nCurrency\t: ${code}`) === code ? code : null);
  const noted = new Set<string>();
  for (const line of lines) {
    if (line.includes("\t")) continue;
    const m = /^\W*(?:notes?\W+)?(?:\d+[.)]\s*)?(?:all\s+)(?:the\s+)?(?:amounts?|figures?|benefits?|limits?|sums?\s+(?:insured|assured))\s+(?:(?:shown|stated|quoted)\s+)?(?:are\s+)?(?:(?:shown|stated|expressed|quoted|given)\s+)?in\s+([^\s.]+(?:\s+dollars?)?)\s*\.?\s*$/i.exec(line);
    const named = m && columnCurrency(m[1]);
    if (named && !named.head) noted.add(named.code);
  }
  if (noted.size) {
    // The sentence is about amounts: never a table headed only by counts ("Members	Count", "Fund	Units held").
    for (let j = at - 1; j >= 0 && lines[j].includes("\t"); j--) {
      const heads = lines[j].split("\t").slice(1).map((c) => c.trim()).filter(Boolean);
      if (!heads.length || heads.some((c) => SAID_VALUE_CELL.test(c) || WORDS_VALUE.test(c))) continue;
      if (heads.every((c) => NOT_THE_SUM.test(c.replace(SAID_APPLIES, " ")) || /\b(?:count|quantity|qty|held)\b/i.test(c))) return null;
      break;
    }
    return noted.size === 1 ? settled([...noted][0]) : null;
  }
  // The title: a short line in brackets straight above the table's heading row, past rows of the table alone.
  let i = at - 1;
  while (i >= 0 && lines[i].includes("\t")) {
    const cells = lines[i].split("\t").slice(1).map((c) => c.trim()).filter(Boolean);
    const heading = cells.length > 0 && !cells.some((c) => SAID_VALUE_CELL.test(c) || WORDS_VALUE.test(c));
    i--;
    if (!heading) continue;
    if (!cells.every((c) => SAID_PLAN_COLUMN.test(c) || (saidMoneyHead(c) && !SAID_NOT_MONEY_COLUMN.test(c.replace(SAID_APPLIES, " "))))) return null;
    const title = lines[i] ?? "";
    if (title.includes("\t") || title.length > 80 || !/[)\]]\s*$/.test(title)) return null;
    const named = columnCurrency(title);
    return namesCover(named) ? settled(named!.code) : null;
  }
  // "Benefits payable (S$)" straight above rows with no heading of their own.
  const named = columnCurrency(lines[i] ?? "");
  return i >= 0 && lines.slice(i + 1, at + 1).every((l) => l.split("\t").length === 2) && lines[i].length <= 80 && /[)\]]\s*$/.test(lines[i]) && namesCover(named) ? settled(named!.code) : null;
}
/** Whether a title that ends in a currency names cover: "Schedule of benefits (S$)", "Benefits payable (RM)". */
const PLAIN_TITLE = /\b(?:we(?:\s+will|'ll)?\s+pay|you\s+(?:are|get|will\s+get)\s+(?:covered|paid)|you\s+(?:will\s+)?get|what\s+is\s+covered|your\s+(?:cover|benefits|limits)|all\s+(?:limits|amounts|benefits))\b/i;
/** A title over what the household pays ("What you pay before we pay (S$)") names no cover. */
const PAID_BY_YOU = /\b(?:you\s+(?:must\s+|will\s+|have\s+to\s+)?pay|your\s+(?:share|premiums?|costs?)|before\s+we\s+pay|excess|deductible|not|never)\b|n['\u2019]t\b/i;
const namesCover = (named: { head: string } | null) => {
  const head = named?.head ?? "";
  const listed = COVER_SUBHEADING.test(head.replace(/\b(?:schedule|table|summary)\s+of\s+/i, "").replace(/\b(benefits?|cover(?:age)?)\s+(?:payable|provided|limits?|amounts?)$/i, "$1"));
  return (listed || (head.length <= 70 && PLAIN_TITLE.test(head) && !PAID_BY_YOU.test(head))) && !NOT_THE_SUM.test(head);
};
/** A figure printed without a sign but written as an amount: grouped thousands ("300,000.00", "1,000") or two decimals
 * ("470.85"). A count, a code or a percentage never is. */
const PLAIN_AMOUNT = /(?<![\d.,$\w])(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+\.\d{2})(?![\d%]|\.\d|\s?%|\s?per\s?cent)/g;
const plainAmountsIn = (text: string) => [...(text ?? "").matchAll(PLAIN_AMOUNT)].map((m) => Number(m[1].replace(/,/g, "")));
const formatMoney = (sign: string, value: number) => sign + value.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });

type Base = { found: Found; cover: string; asOf: string | null };
type Stay = { value: number; text: string; currencyResolved: boolean; stay: number; payable: number; rule: string; working: string; yearly: boolean };
type Bill = { text: string; currencyResolved: boolean; bill: string; within: boolean };
type Count = { value: number; text: string; currencyResolved: boolean; count: number; payable: number; most: number | null; unit: string; rule: string };
type Checked = { s: ModelStatement; found: Found | null; amount: { value: number; text: string; currencyResolved: boolean; illustration: boolean; fromSettings?: boolean } | null; person: string | null; note: string | null; base?: Base | null; conditions?: string[]; stay?: Stay | null; /** The stay was given in nights, and this daily card could be worked out for a stay given in days. */ nights?: number | null; weeks?: number | null; count?: Count | null; bill?: Bill | null; billed?: Billed | null; uncovered?: string | null; whole?: string | null;
  /** A point about one file, or one person's files, stated from the library's record (libraryFact, libraryList). */
  libraryDoc?: number; libraryPerson?: string;
  /** The library's count of files (libraryCount). */
  libraryCount?: boolean };

const valueOf = (raw: string) => Number(raw.replace(/^[^\d]+/, "").replace(/,/g, ""));

/** Where the row's own line starts and ends: the line holding the first quoted words. */
function rowLine(pageText: string, offset: number): { start: number; end: number; text: string } {
  const start = pageText.lastIndexOf("\n", offset - 1) + 1;
  const e = pageText.indexOf("\n", offset);
  const end = e < 0 ? pageText.length : e;
  return { start, end, text: pageText.slice(start, end) };
}
/** A limit or condition on a percentage that working it out would drop (R50-2): it is then never multiplied. "Greater
 * than 8%" on a burns row is a row label, not a limit (R52-2); "whichever is the greater" is. */
export const CAPPED = /\b(?:up\s+to|maximum|max\.?|whichever\s+is\s+(?:the\s+)?(?:lesser|greater|lower|higher)|capped|limit(?:ed)?|subject\s+to|balance)\b/i;
/** A line that is one labelled field of its own ("Hospital cash: S$150 per day", "Annual premium: S$2,412.00"): a short
 * label of words, a colon, then its value. */
const FIELD_LINE = /^\s*([A-Za-z][A-Za-z ()'&/.#-]{0,48}?)\s*:\s*\S/;
/** The labels of fields that are never part of what a benefit pays, matched as the whole label (an allow-list): the
 * premium, the policy's number, the person, the plan's name, its period and dates, its currency, how it is paid, the
 * agent. A field with any other label ("Ceiling", "Sum insured", "Waiting period", "Thereafter", "Ward type") stays with
 * the row above it, as before, so a limit or condition is never cut off from its figure (Critic P392). */
const PERIODIC = String.raw`(?:annual|annualised|annualized|yearly|monthly|quarterly|half[- ]?yearly|semi[- ]?annual|single|regular|modal|instalment|installment|total|basic|first[- ]year|renewal|gross|net)`;
const NON_BENEFIT_LABELS = [
  String.raw`(?:${PERIODIC}\s+)*premiums?(?:\s+(?:amount|payable|due|paid|frequency|mode|term|(?:\(?(?:incl|including|inclusive\s+of|excl|excluding|exclusive\s+of)\.?\s+)?(?:gst|tax|vat)\)?))*`,
  String.raw`(?:policy|certificate|contract|member(?:ship)?|plan|account|reference|ref\.?|proposal|application)\s*(?:no\.?|number|#|id)`,
  String.raw`(?:name\s+of\s+)?(?:(?:the\s+)?(?:life\s+)?(?:insured|assured)(?:\s+person)?|policy\s*(?:holder|owner)|policyholder|policyowner|owner|proposer|member|employee|name|full\s+name|nric|nric\s+no\.?|date\s+of\s+birth|dob|gender|sex|occupation|address|relationship)(?:\s+name)?`,
  String.raw`(?:plan|product)(?:\s+(?:name|type|code))?`,
  String.raw`(?:policy|cover(?:age)?|insurance)\s+(?:period|term)|period\s+of\s+(?:cover|coverage|insurance)`,
  String.raw`(?:(?:policy|cover(?:age)?|commencement|effective|start|end|expiry|issue|inception|renewal|maturity|print(?:ed)?|due|next\s+due|billing)\s+)?date`,
  String.raw`(?:policy\s+)?currency`,
  String.raw`(?:payment|premium\s+payment|billing)\s+(?:mode|method|frequency|term)|(?:mode|method|frequency)\s+of\s+payment`,
  String.raw`(?:servicing\s+|financial\s+)?(?:agent|adviser|advisor|consultant|representative)(?:\s+(?:name|code|no\.?))?|agency|branch`,
];
const NON_BENEFIT_LABEL = new RegExp(String.raw`^(?:${NON_BENEFIT_LABELS.join("|")})$`, "i");
/** Words in a field's value that may limit what a row pays: a limit, a cap, a count of days or a stay. */
const LIMIT_IN_VALUE = /\b(?:limits?|limited|max(?:imum)?|min(?:imum)?|up\s+to|caps?|capped|ceiling|aggregate|overall|total|in\s+all|not\s+more|no\s+more|excess|deductible|reduced|half|thereafter|after|from|per|each|days?|weeks?|admissions?|stays?|confinements?|benefits?)\b/i;
/** A money figure in a field's value ("S$2,000", "USD 500", "2,000.00"). */
const MONEY_IN_VALUE = /(?:[A-Z]{1,3}\$|\$|£|€|¥|\b(?:SGD|USD|MYR|RM|GBP|EUR|AUD|HKD)\b)\s?\d|\d{1,3}(?:,\d{3})+|\d+\.\d{2}\b/i;
/** Whether a labelled field is one that is never part of what a row pays: an allowed label (NON_BENEFIT_LABEL) whose value
 * prints no limit or day words, and, except for a premium (which is money by nature), no money figure ("Plan type: S$2,000
 * limit" and "Coverage period: up to 10 days" stay with the row: Critic P392B). */
function nonBenefitField(label: string, value: string): boolean {
  const name = label.trim().replace(/\s+/g, " ");
  if (!NON_BENEFIT_LABEL.test(name) || LIMIT_IN_VALUE.test(value)) return false;
  return /\bpremiums?\b/i.test(name) || !MONEY_IN_VALUE.test(value);
}
/** The row's own line and the lines that continue it ("15% of Sum Insured" / "or up to S$50,000, whichever is lesser"),
 * up to the next row, bullet or numbered item (R52-1). On a schedule that prints one labelled field per line, the next
 * labelled field ("Annual premium: S$2,412.00" under "Hospital cash: S$150 per day") is the next row, not part of this one
 * (TE overnight F1), but only when its label is one of a few fields that are never about what a row pays. */
export function rowWithContinuation(pageText: string, offset: number): string {
  const row = rowLine(pageText, offset);
  const rest = pageText.slice(row.end + 1).split("\n");
  const more: string[] = [];
  for (const l of rest.slice(0, 3)) {
    if (!l.trim() || /^\s*(?:[•●▪*#^\-–]|\(?[a-z0-9]{1,3}[.)]\s)/i.test(l) || /\t/.test(l)) break;
    more.push(l);
  }
  return [row.text, ...more].join(" ");
}

/** Words that, anywhere below a daily row on its page, may change what a stay pays: a limit, an
 * aggregate, a day rule or a condition on the stay (TE #392 layouts, Critic P392). Any day word left once the row's own
 * day cap field is taken out is a day rule ("Plan: Basic (days 1 to 3 not covered)", TE #392). Unsure means no total. */
export const STAY_BLOCK_WORDS = /\b(?:limits?|limited|limitation|sub-?limits?|aggregate|overall|totals?|in\s+all|ceiling|caps?|capped|capping|plafond|restricted|not\s+more|no\s+more|not\s+exceed\w*|excess|deductible|elimination|deferred|deferment|deferral|waiting|excluding|exclud\w*|except|unless|reduced|reduction|half|thereafter|only|once|frequency|sum\s+(?:insured|assured)|per\s+(?:admission|confinement|disability|year|annum|policy\s+year|lifetime)|annual(?:ly)?|lifetime|whichever|subject|balance|co-?pay\w*|co-?insurance|intensive|icu|first\s+\d+|after\s+(?:the\s+)?\d+|minimum|at\s+least|less\s+than|(?:a|each|every|per)\s+(?:year|month|week|quarter)|days?|unpaid|not\s+(?:covered|paid|payable)|non-?payable|no\s+benefit|wards?|paid\s+(?:for|in|if|when|only)|payable\s+(?:for|in|if|when|only)|if|provided|eligib\w*|conditions?|stops?|together|combined|shared|most\s+(?:paid|payable))\b/i;
/** The row's own day numbers: its first paid day and its most days ("from the 3rd day", "maximum 30 days"). */
const ROW_DAYS = /\b(?:after|from)\s+(?:the\s+)?(\d+)\s*(?:st|nd|rd|th)?\s+day\b|\bmax(?:imum)?\.?\s*(?:of\s*)?:?\s*(?:[a-z-]+\s*)?\(?(\d+)\)?\s*(?:continuous\s+)?days?\b/gi;
/** A daily row and every line under it to the end of its page. No line ends it (a heading, a table's heading row, a blank
 * line, a table row, a bullet or a numbered item may all be followed by a limit on this row: Critic P392 rounds 3, 4 and
 * F). Left out of it:
 * - each non-benefit field (premium, policy number, person, plan, dates, currency, payment, agent: nonBenefitField);
 * - another benefit's tabbed rate row and a table's heading row (nextTableRow), and a ward field naming no ward ("Ward:
 *   any", ANY_WARD);
 * - under a later table's heading row, each tabbed row that names none of this row's own words and prints no limit or
 *   rule word: that table's own row ("Trip cancellation\tS$5,000\tS$10,000" under "Travel\tClassic\tBusiness");
 * - a line that only repeats the row's own first paid day or most days ("Payable from: day 3" under "from the 3rd day",
 *   Critic P392 round 4): no money, every number one of the row's own day numbers, and no other limiting word.
 * What a stay pays is worked out only when nothing else is left below the row's own line that could change it.
 * tail: the block below the row's own line. */
export function stayBlock(pageText: string, offset: number): StayBlock {
  const row = rowLine(pageText, offset);
  const own = ownRowLines(pageText, offset);
  const days = new Set([...own.text.matchAll(ROW_DAYS)].map((m) => Number(m[1] ?? m[2])));
  const kept: StayLine[] = [];
  const others: string[] = [];
  // The row's own name words ("Ward cash" in "Ward cash\tS$150 per day"), to tell a row of a later table that names it.
  const label = rowName(row.text);
  const names = (label.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !GENERIC_NAME_WORD.test(w));
  let inLaterTable = false;
  // Whether the later table's heading names no cover of its own ("Benefit\tPlan A\tPlan B", "Section 2", blank): only
  // then may a row under it that names a hospital stay be this row's cap (Critic P396 H).
  let genericHeading = false;
  // A later heading whose first cell says its rows are most amounts ("Maximum benefit\tPlan A\tPlan B"): a limit line once
  // a row under it prints money or days (Critic P396 G); an age table under "Maximum age" is not one (TE #396 AC).
  let limitHeading: string | null = null;
  // Once another benefit's own row has been passed, a line below may be that row's, not this one's (stay-wrap).
  let after = false;
  // Whether the next line kept is the one printed straight under the row's own lines, with no blank or other line between.
  let next = true;
  // Each line with the lines its cells wrap onto ("…instead of the daily" / "hospital income"), so a wrapped part of
  // another row stays with that row (stay-wrap, TE-ACC-20261116).
  for (const l of logicalLines(pageText.slice(row.end + 1).split("\n").slice(own.used))) {
    if (!l.trim()) { next = false; continue; }
    const straight = next;
    next = false;
    const table = nextTableRow(l);
    // A table's heading row is left out, never the end of the block: a cap printed under it may be this row's (Critic
    // P392 F). Was (round 5): it ended the block.
    // A heading row whose own words say it prints most amounts ("Maximum benefit\tPlan A\tPlan B", "Yearly maximum", "Max.
    // payable", "Highest amount paid") is a limit line: the rows under it may cap this one (Critic P396 G).
    if (table === "heading") {
      const first = l.split("\t")[0];
      inLaterTable = true;
      genericHeading = genericHeadingCell(first);
      // Only the first cell: a plan tier column named "Max" is not one (Critic P396 H).
      limitHeading = HEADING_LIMIT.test(first) ? l : null;
      continue;
    }
    if (limitHeading && /\t/.test(l) && MONEY_OR_DAYS.test(l)) { kept.push({ text: limitHeading, after }, { text: l, after }); limitHeading = null; continue; }
    // Another rate row is left out, as on main; past one named by anything but a benefit kind ("Lee Mei Ling\tS$80 per
    // day", "Plan B\tS$80 per day": this benefit for another person or plan, gate #508 HIGH 3), no line below is taken as
    // this row's by its name (its own name stands in for that row's in `others`).
    if (table === "rate") { const n = rowName(l); others.push(benefitKindName(n) && !CARE_WORD.test(n) ? n : `${label} ${own.labelMore.join(" ")}`); after = true; continue; }
    // Under a later table's heading, a tabbed row that names none of this row's words and prints no limit or rule word is
    // that table's own row ("Trip cancellation\tS$5,000\tS$10,000" under "Travel\tClassic\tBusiness"): left out.
    if (inLaterTable && /\t/.test(l) && !(genericHeading && STAY_WORD.test(l)) && !names.some((w) => (genericHeading || !STAY_WORD.test(w)) && new RegExp(String.raw`\b${w}`, "i").test(l)) && !STAY_BLOCK_WORDS.test((genericHeading ? l : l.replace(CARE_LEVEL, " ")).replace(MAX_DAY_FIELD, " ")) && !CAP_OR_RULE.test(l)) continue;
    if (ANY_WARD.test(l)) continue;
    const field = FIELD_LINE.exec(l);
    if (field && nonBenefitField(field[1], l.slice(field[0].length - 1))) continue;
    // The same field printed as a table row ("Annual premium\tS$310.00", stay-wrap): its label cell and value cell.
    const cells = l.split("\t");
    if (cells.length === 2 && /^\s*[A-Za-z]/.test(cells[0]) && nonBenefitField(cells[0], cells[1])) continue;
    if (claimStepsField(l)) continue;
    // Another benefit's own row, with its own amount and terms ("Medical expenses\tUp to S$2,500 per accident"): left
    // out, and every line after it is marked, since it may be that row's (stay-wrap).
    // Never under a later table's heading that names no cover of its own: its rows may cap this stay (Critic P396 H).
    const other = inLaterTable && genericHeading ? null : otherBenefitRow(l, `${label} ${own.labelMore.join(" ")}`);
    if (other) { others.push(other); after = true; continue; }
    const numbers = [...l.matchAll(/\d+/g)].map((m) => Number(m[0]));
    const rest = l.replace(/\b\d+\s*(?:st|nd|rd|th)?\b|\bdays?\b/gi, " ");
    if (numbers.length && numbers.every((n) => days.has(n)) && !MONEY_IN_VALUE.test(l) && !STAY_BLOCK_WORDS.test(rest) && !CAP_OR_RULE.test(rest)) continue;
    kept.push({ text: l, after, ...(straight ? { next: true } : {}) });
  }
  return { text: [own.text, ...kept.map((k) => k.text)].join(" "), tail: kept.map((k) => k.text).join(" "), own: own.text, labelMore: own.labelMore, wrapped: own.used > 0, lines: kept, others };
}
/** One line kept below a daily row, with the lines that wrap onto it joined (logicalLines); after: another benefit's
 * own row stands between it and the daily row. */
export type StayLine = { text: string; after: boolean; next?: boolean };
/** A daily row and the lines below it (stayBlock). own: the row's line with the lines its cells wrap onto; labelMore: the
 * words of its name that wrapped onto a line of their own; lines: every line kept below it; others: the names of the
 * other benefits' rows passed on the way. */
export type StayBlock = { text: string; tail: string; own: string; labelMore: string[]; wrapped: boolean; lines: StayLine[]; others: string[] };
/** Whether `next` is the rest of `prev`'s cell, wrapped onto the next line ("up to 365 days per" / "policy year"): no tab,
 * it starts in lower case, and `prev` does not end a sentence or a field. Any other line is a line of its own. */
function wrapsOnto(prev: string, next: string): boolean {
  return !/\t/.test(next) && /^\s*[a-z]/.test(next) && !/[.:;!?]\s*$/.test(prev);
}
/** The lines, each with the lines that wrap onto it joined (wrapsOnto); a blank line is kept, and ends a cell. */
function logicalLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const last = out.length ? out[out.length - 1] : "";
    if (last.trim() && l.trim() && wrapsOnto(last, l)) out[out.length - 1] = `${last} ${l.trim()}`;
    else out.push(l);
  }
  return out;
}
/** Words of a benefit's name only ("income", "Benefit", "hospital cash"): a line of them alone under a row is the row's
 * name wrapped onto the next line. Never a level of care ("ICU" under the row may head the ICU rows). */
const nameOnly = (s: string) => { const w = s.toLowerCase().match(/[\p{L}\d]+/gu) ?? []; return w.length > 0 && !/\d/.test(s) && !CARE_WORD.test(s) && w.every((x) => BENEFIT_NAME_WORDS.has(x)); };
/** The daily row's own line with the lines its cells wrap onto (stay-wrap, TE-ACC-20261116): its terms ("…up to 365 days
 * per" / "policy year"), its name ("Hospital" … / "income"), or both ("income\tpolicy year"). A name part is kept apart
 * (labelMore) and only ever holds benefit-name words; any other line is not the row's. At most three lines. */
function ownRowLines(pageText: string, offset: number): { text: string; labelMore: string[]; used: number } {
  const row = rowLine(pageText, offset);
  let text = row.text, used = 0;
  const labelMore: string[] = [];
  for (const l of pageText.slice(row.end + 1).split("\n").slice(0, 3)) {
    if (!l.trim()) break;
    const cells = l.split("\t");
    if (cells.length === 2 && nameOnly(cells[0]) && /^\s*[a-z]/.test(cells[1]) && !/[.:;!?]\s*$/.test(text)) { labelMore.push(cells[0].trim()); text = `${text} ${cells[1].trim()}`; }
    else if (cells.length === 1 && nameOnly(l)) labelMore.push(l.trim());
    // A lower-case line under the row is read as the row's own words, so "see notes on the next page" stops the figure
    // (gate #508 round 2 MEDIUM 3, kept on purpose): notes printed elsewhere may add conditions this page does not show.
    else if (wrapsOnto(text, l)) text = `${text} ${l.trim()}`;
    else break;
    used++;
  }
  return { text, labelMore, used };
}
/** A row's first cell when it only numbers the row ("4", "(b)", "2a."): not part of its name. */
const SECTION_CELL = /^\s*\(?(?:\d{1,2}[a-z]?|[a-z])[.)]?\s*$/i;
/** A row's name: its line up to the first tab, colon or money figure, past a first cell that only numbers it. */
function rowName(line: string): string {
  const cells = line.trim().split("\t");
  while (cells.length > 1 && SECTION_CELL.test(cells[0])) cells.shift();
  return /^[^\t:$]*?(?=\s*(?:\t|:|[A-Z]{0,3}\$|£|€|\b(?:SGD|USD|MYR|RM|GBP|EUR|AUD|HKD)\b|$))/.exec(cells.join("\t").trim())?.[0] ?? "";
}
/** Words of a benefit's name that do not tell one benefit from another, when two rows' names are compared. */
const NAME_GENERIC = /^(?:benefits?|daily|the|and|for|per|day|days|plan|cover|amount|payable|paid|income|cash|allowance|rider|of|in|on|a|an|to|with|or)$/;
const nameWords = (s: string) => (s.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !NAME_GENERIC.test(w));
/** Money with its sign ("S$2,500", "US$80", "RM 300"). */
const MONEY_SIGNED = /(?:[A-Z]{1,3}\$|\$|£|€|¥|\b(?:SGD|USD|MYR|RM|GBP|EUR|AUD|HKD)\s?)\s?\d/;
/** The words another benefit's own row may be named with (an allow-list, gate #508 HIGH 3 / NEW-HIGH 1): kinds of
 * benefit only. A row named by anything else (a person, a plan tier, "Spouse", "Deluxe", a pool, an overall or family
 * limit, a level of care) is never taken for another benefit: it stays in the block, and stops the figure. */
const OTHER_BENEFIT_NAME_WORDS = new Set(("medical surgical surgery operation operations expenses expense reimbursement treatment fracture fractures "
  + "dislocation dislocations burns burn dental ambulance physiotherapy funeral repatriation rehabilitation recovery convalescence convalescent "
  + "home nursing outpatient follow up specialist consultation emergency transport travel accidental death disablement disability permanent "
  + "partial loss sight hearing limb limbs scarring dismemberment mobility aids prosthesis prosthetic benefit benefits cash "
  + "income allowance rider of and or a the").split(" "));
/** Words in another row's name that make it a limit shared with this row, or over several benefits (otherBenefitRow). */
const SHARED_NAME = /\b(?:cash|income|allowances?|benefits|and|or)\b|[&/+]/i;
/** Words of a benefit name that name no one benefit ("Accidental benefit", "Rider benefit"). */
const UNSPECIFIC_NAME_WORDS = new Set("benefit accidental accident rider of a the personal".split(" "));
const nameWordsOf = (name: string) => name.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
/** Whether a row's name is a benefit kind only (OTHER_BENEFIT_NAME_WORDS), with brackets and hyphens. */
const benefitKindName = (name: string) => { const w = name.toLowerCase().match(/[\p{L}\d]+/gu) ?? []; return w.length > 0 && w.every((x) => OTHER_BENEFIT_NAME_WORDS.has(x)); };
/** What another benefit's own terms may hold (an allow-list, gate #508 NEW-HIGH 1, MEDIUM 5): its own money amounts, each
 * with a unit ("per accident", "per operation"), and a closed set of words around them ("up to", "after an excess of").
 * A bare lump amount, a pool, a shared or family limit, an alternative to this row ("instead of", "in place of",
 * "substitutes", "replaces") or any other word keeps the row in the block. */
// Round 3 (gate #508 NEW-HIGH 1): only a plain unit rate ("S$500 per operation"). Any limit shape ("up to", "maximum",
// per accident, claim, year, stay or overall) may be a limit this row shares, so that row stays and stops the figure.
const OTHER_TERMS_WORDS = new Set("per each a day operation fracture visit procedure".split(" "));
const OTHER_TERMS_UNIT = /\b(?:per|each|a)\s+(?:day|fracture|operation|visit|procedure)\b/i;
/** A level of care in a name or terms (one test at a time, no global state): ICU, intensive, high dependency, critical
 * care (gate #508 HIGH 4). */
const CARE_WORD = /\b(?:intensive(?:\s+care)?|icu|hdu|high[\s-]+dependency|critical\s+care)\b/i;
/** Another benefit's own row under a daily row ("Medical expenses\tUp to S$2,500 per accident, after an excess of S$100
 * per claim", "Surgical benefit\tUp to S$2,000 per operation"), by its name; null when it may be this row's, another
 * person's or plan's, or a limit on it. Allow-lists (stay-wrap, TE-ACC-20261116; gate #508):
 * - a tabbed row whose name cells come before its first money figure;
 * - its name is a benefit kind only (OTHER_BENEFIT_NAME_WORDS) and shares no word with this row's name, past generic
 *   ones (so another person's row of the same benefit is never one);
 * - its terms are its own amounts with a unit and words of OTHER_TERMS_WORDS only;
 * - never a level of care (CARE_WORD).
 * Its own day cap, waiting days or limit are then never this row's. */
function otherBenefitRow(line: string, ownName: string): string | null {
  const cells = line.split("\t").map((c) => c.trim());
  while (cells.length > 1 && SECTION_CELL.test(cells[0])) cells.shift();
  const at = cells.findIndex((c) => MONEY_SIGNED.test(c));
  if (at < 1) return null;
  const name = cells.slice(0, at).join(" "), ownWords = nameWords(ownName), words = nameWords(name);
  // A word of either name that begins a word of the other ("Wardcash" and "Ward cash") is a shared word too.
  const starts = (w: string, t: string) => new RegExp(String.raw`\b${w}`, "i").test(t);
  if (!words.length || !ownWords.length || /[:\d]/.test(name) || words.some((w) => starts(w, ownName)) || ownWords.some((w) => starts(w, name))) return null;
  if (!benefitKindName(name) || CARE_WORD.test(name)) return null;
  // A name that may hold this row's own kind or several benefits is a shared limit, never another benefit (gate #508 round
  // 2 NEW-HIGH 1: "Medical and cash benefits\tUp to S$3,000 per accident", "Accidental benefits\t..."): a cash, income or
  // allowance word, "and" / "or", or a plural "benefits". Nor is a name with no specific benefit word ("Accidental
  // benefit"), whose "up to S$3,000 per accident" may be a limit on every benefit.
  if (SHARED_NAME.test(name) || !nameWordsOf(name).some((w) => !UNSPECIFIC_NAME_WORDS.has(w))) return null;
  const terms = cells.slice(at).join(" ");
  if (CARE_WORD.test(terms) || !OTHER_TERMS_UNIT.test(terms)) return null;
  const left = terms.replace(/(?:[A-Z]{1,3}\$|\$|£|€|¥|\b(?:SGD|USD|MYR|RM|GBP|EUR|AUD|HKD)\s?)\s?\d[\d,]*(?:\.\d+)?/g, " ").toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  return left.every((w) => OTHER_TERMS_WORDS.has(w)) ? name : null;
}
/** How to claim, printed as a field under the row ("How to claim: notify us within 30 days of the accident and send the
 * claim form"): steps and a notice period, never what a stay pays. Left out of the block only when, past a notice period
 * in a closed form, its words hold no money and no limit, rule or penalty word (stay-wrap, TE-ACC-20261116). */
const CLAIM_FIELD = /^(?:how\s+to\s+(?:make\s+a\s+)?claim|to\s+(?:make\s+a\s+)?claim|making\s+a\s+claim|claims?(?:\s+(?:procedure|process|notification|notice))?|notification\s+of\s+claims?)$/i;
function claimStepsField(line: string): boolean {
  const f = FIELD_LINE.exec(line);
  if (!f || !CLAIM_FIELD.test(f[1].trim().replace(/\s+/g, " "))) return false;
  const value = line.slice(f[0].length - 1).replace(/\bwithin\s+\d{1,3}\s+days?\s+(?:of|after|from)\s+(?:the\s+)?(?:date\s+of\s+(?:the\s+)?)?(?:accident|event|incident|injury|discharge|admission|loss|diagnosis)\b/gi, " ");
  return !MONEY_SIGNED.test(value) && !MONEY_IN_VALUE.test(value) && !STAY_BLOCK_WORDS.test(value)
    && !/\b(?:late|declin\w*|reject\w*|forfeit\w*|void|los[et]|reduc\w*|otherwise|fail\w*|penalt\w*|percent|deduct\w*)\b|%/i.test(value);
}
/** A tabbed table row with no limit or rule word in it:
 * - "rate": another benefit's own rate row ("Hospital cash\tS$100 per day, maximum 30 days"), left out of the block but
 *   never its end, so a shared cap under it still holds this row back (Critic P392 E);
 * - "heading": a table's heading row ("Travel\tClassic\tBusiness": two or more tabs, no figure), left out of the block;
 *   the rows under it that do not name this row are that table's own (stayBlock; Critic P392 F).
 * A tabbed lump sum ("Overall limit\tS$2,000", "Plafond\tS$2,000") is neither, nor is any line with a limit or rule word. */
function nextTableRow(line: string): "rate" | "heading" | null {
  if (!/\t/.test(line)) return null;
  const rate = /(?:[A-Z]{1,3}\$|\$|£|€|¥|\b(?:SGD|USD|MYR|RM|GBP|EUR|AUD|HKD)\s?)\s?\d[\d,]*(?:\.\d+)?\s*(?:per|a|each)\s+(?:day|week|month)\b/gi;
  const words = line.replace(rate, " ").replace(MAX_DAY_FIELD, " ");
  if (STAY_BLOCK_WORDS.test(words) || CAP_OR_RULE.test(words)) return null;
  if (rate.test(line)) return MONEY_IN_VALUE.test(words) ? null : "rate";
  return (line.match(/\t/g) ?? []).length >= 2 && !/\d/.test(line) ? "heading" : null;
}
/** The first cell of a table's heading row that says its rows are most amounts: "Max.", "Maximum benefit", "Yearly
 * maximum", "Highest amount paid", "Most payable" (Critic P396 G); never "Most popular" (P396 H). */
const HEADING_LIMIT = /\b(?:max(?:imum|ima)?|highest|most\s+(?:paid|payable|amounts?|benefits?)|upper\s+limits?)\b/i;
/** Money or a number of days in a line: what makes a row under a "Maximum ..." heading a limit (TE #396 AC). */
const MONEY_OR_DAYS = /(?:[A-Z]{1,3}\$|\$|£|€|¥|\b(?:SGD|USD|MYR|RM|GBP|EUR|AUD|HKD)\s?)\s?\d|\b\d+\s*(?:days?|nights?)\b/i;
const GENERIC_HEADING_WORD = /^(?:benefits?|description|type|of|item|plans?|payable|section|schedule|cover(?:age)?|details|summary|continued|[a-z]|sgd|usd|myr|rm|gbp|eur|aud|hkd)$/;
/** A heading is another cover's table ("Travel", "Personal accident", "Maximum age") only when its first cell has a word
 * outside GENERIC_HEADING_WORD and no word of a hospital stay; otherwise ("Benefit description", "Benefits (S$)",
 * "Hospital benefits", "In-patient benefits", blank) its rows may be this stay's (Critic P396 H, I). */
const genericHeadingCell = (first: string) => STAY_WORD.test(first) || (first.toLowerCase().match(/[a-z]+/g) ?? []).every((w) => GENERIC_HEADING_WORD.test(w));
/** A level of hospital care ("ICU", "intensive care"): under a heading that names another cover ("Critical illness\tPlan
 * A\tPlan B"), a row that says one ("Admitted to ICU lump sum\tS$10,000") is that cover's own row, not a rule on this stay
 * (Critic P396 H). */
const CARE_LEVEL = /\b(?:intensive(?:\s+care)?|icu)\b/gi;
/** Words of a hospital stay: under a generic heading (genericHeadingCell), a row that says one ("Hospital
 * confinement\tS$2,000") may cap this stay row, so it is never taken for that table's own row (Critic P396 G, H). */
const STAY_WORD = /\b(?:hospital\w*|confine\w*|in-?patient|admission|admitted|warded|wards?|stays?)\b/i;
/** Words of a benefit's name that do not tell one benefit from another ("Daily ... Benefit"). */
const GENERIC_NAME_WORD = /^(?:benefits?|daily|the|and|for|per|day|days|plan|cover|amount|payable|paid)$/;
/** A ward field that names no ward at all ("Ward: any", "Ward type: all wards"): no condition on the stay. */
const ANY_WARD = /^\s*wards?(?:\s+(?:type|class))?\s*:\s*(?:any|all)(?:\s+wards?)?\s*\.?\s*$/i;
/** Words beside a repeated day number that make it a rule of its own, never a repeat ("up to", "first", "after"). */
const CAP_OR_RULE = /\b(?:up\s+to|first|after|within|before|until|following|last|each|every|per|not|no|except|only|less|more|minimum|at\s+least|continuous(?:ly)?|consecutive)\b/i;
/** The sum a percentage row is a percentage of (Critic round 50), read only above the row's own line on its page:
 * - the nearest "% of S$5,000" or "Limit: S$5,000" heading gives that sum;
 * - the nearest table heading "(% of Sum Insured)" (in parentheses, as a column heading prints it) gives "sum_insured";
 * - a heading naming another base ("percentage of Comatose State Sum Insured") gives null: never worked out.
 * The row itself may print "100% of Sum Insured" on a short table line with no limit on it. Prose ("will be 15% of the
 * Sum Insured", "100% of the Sum Insured, up to a maximum amount of $400,000") is never a base. */
function rowBase(pageText: string, rowOffset: number): { value: number; raw: string } | "sum_insured" | null {
  const row = rowLine(pageText, rowOffset);
  const above = pageText.slice(0, row.start);
  type Head = { at: number; base: { value: number; raw: string } | "sum_insured" | null };
  const heads: Head[] = [];
  for (const re of [new RegExp(String.raw`%\s*of\s*(${MONEY_SIGN}\s?\d[\d,]*(?:\.\d+)?)`, "gi"), new RegExp(String.raw`\blimit\s*:?\s*(${MONEY_SIGN}\s?\d[\d,]*(?:\.\d+)?)`, "gi")])
    for (const m of above.matchAll(re)) heads.push({ at: m.index ?? 0, base: { value: valueOf(m[1]), raw: m[1] } });
  for (const m of above.matchAll(/\(\s*%\s*of\s*(?:the\s*)?sum\s*(?:insured|assured|covered)\s*\)/gi)) heads.push({ at: m.index ?? 0, base: "sum_insured" });
  // "percentage of Comatose State Sum Insured", "% of the Benefit Amount": a base this check cannot know.
  for (const m of above.matchAll(new RegExp(String.raw`(?:%|percentage|per\s?cent)\s+of\s+(?!(?:the\s+)?sum\s+(?:insured|assured|covered)\b)(?!${MONEY_SIGN})([A-Za-z][^\n]{0,60}?)\b(?:sum\s+(?:insured|assured|covered)|amount|limit)\b`, "gi"))) heads.push({ at: m.index ?? 0, base: null });
  const nearest = heads.sort((a, b) => b.at - a.at)[0];
  const whole = rowWithContinuation(pageText, rowOffset);
  if (CAPPED.test(whole)) return null;
  if (/\d\s?%\s*of\s*(?:the\s*)?sum\s*(?:insured|assured|covered)\b/i.test(row.text)) {
    // A table line such as "Death due to Accident	100% of Sum Insured" names its own base; it never takes the table's.
    return /\d\s?%\s*of\s*(?:the\s*)?sum\s*(?:insured|assured|covered)\s*$/i.test(row.text.trim()) && row.text.length <= 90 ? "sum_insured" : null;
  }
  if (!nearest) return null;
  return nearest.base;
}

type AmountCheck = { ok: true; amount: NonNullable<Checked["amount"]>; base?: Base; found?: Found } | { ok: false; why: string; asFact?: boolean; found?: Found; baseUnknown?: true };

const PCTS = /(?<![\d.])(\d+(?:\.\d+)?)\s?(?:%|per\s?cent)/gi;
const LABEL_STOP = new Set(["and", "the", "for", "due", "with", "from", "any", "one", "per", "all", "his", "her", "its", "of", "to", "or", "in", "on", "an", "by"]);
const labelWords = (s: string) => s.toLowerCase().replace(/\d+/g, " ").split(/[^a-z]+/).filter((w) => w.length >= 3 && !LABEL_STOP.has(w));
/** The table row a percentage statement means when its quote is the table's heading rather than any row (release-set B4
 * quoted "Simple Fracture Benefit Limit: S$5,000" for the hip row). Only when neither the quote nor its line prints a
 * percentage: a quoted row whose percentage is not the stated one is refused, never moved (R59-1, R55-1). It is the one
 * table line in the quoted document that ends in the stated percentage (or "<percentage> of Sum Insured") and whose
 * distinct label words all appear in the statement's own text. Two or more such lines: none is chosen. */
function rowFor(st: ModelStatement, found: Found, household: Household): Found | null {
  const pct = st.percentOf!.percent;
  if ((st.quote ?? "").match(PCTS)) return null;
  const said = new Set(labelWords(st.text));
  for (const di of [found.docIndex]) {
    const doc = household.documents[di];
    if (unreadable(doc)) continue;
    const hits: Found[] = [];
    for (const page of doc.pages) {
      let at = 0;
      for (const line of page.text.split("\n")) {
        const start = at; at += line.length + 1;
        if (line.length > 120 || !/\t/.test(line)) continue;
        const pcts = [...line.matchAll(PCTS)];
        const last = pcts.at(-1);
        if (!last || Number(last[1]) !== pct) continue;
        if (!/^\s*(?:of\s+(?:the\s+)?sum\s+(?:insured|assured|covered))?\s*$/i.test(line.slice((last.index ?? 0) + last[0].length))) continue;
        const words = [...new Set(labelWords(line.slice(0, last.index)))];
        if (!words.length || !words.every((w) => said.has(w))) continue;
        const lead = line.length - line.trimStart().length;
        hits.push({ docIndex: di, page: page.page, excerpt: line.trim().replace(/[ \t]+/g, " "), offset: start + lead });
      }
    }
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return null;
  }
  return null;
}

/** A cover's name as headings print it: "GROUP PERSONAL ACCIDENT(POLICY NO. 1)", "BENEFIT 2: GROUP PERSONAL ACCIDENT",
 * and "Group Personal Accident" all read "personal accident". Null for a contents line or a line too long to be a heading. */
function coverName(line: string): string | null {
  // A contents line ("2. Group Personal Accident	7") names a section that starts later, so it is no heading.
  if (/\t\s*\d+\s*$/.test(line)) return null;
  const t = line.replace(/\(\s*(?:group\s+)?policy\s*no[^)]*\)?/gi, " ").replace(/\s+-\s+.*$/, "").replace(/^\s*(?:benefit\s*\d+\s*[:.-]|\d+\.)\s*/i, "").replace(/\t+\d+\s*$/, "");
  const words = t.toLowerCase().replace(/[^a-z& ]+/g, " ").split(/\s+/).filter((w) => w && !["group", "policy", "insurance", "benefit", "benefits"].includes(w));
  return words.length && words.length <= 5 && t.trim().length <= 60 ? words.join(" ") : null;
}
/** The covers a sum-insured document heads its lines with (all-capital lines, such as a certificate's product headings). */
function headingsOf(pageText: string): { line: number; cover: string }[] {
  return pageText.split("\n").flatMap((l, i) => { const letters = l.replace(/[^A-Za-z]/g, ""); const c = letters.length >= 8 && letters === letters.toUpperCase() ? coverName(l) : null; return c ? [{ line: i, cover: c }] : []; });
}
/** Whether a line is a section heading: "BENEFIT 2: GROUP PERSONAL ACCIDENT", an all-capital title ("OUTPATIENT MEDICARE
 * POLICY", "DISABILITY INCOME"), or a standalone line naming a cover. A scheme title line ("HARBOUR STAFF GROUP INSURANCE
 * VOLUNTARY SCHEME") names the whole document, not a section. */
function sectionHeading(line: string, covers: Set<string>): string | null {
  const c = coverName(line);
  if (!c || /\bscheme\b/.test(c)) return null;
  if (covers.has(c)) return c;
  const letters = line.replace(/[^A-Za-z]/g, "");
  return /^\s*benefit\s*\d+\s*[:.-]/i.test(line) || (letters.length >= 8 && letters === letters.toUpperCase()) ? `other:${c}` : null;
}
/** The section a table row sits under (R50-4): the last heading, on this page above the row or on an earlier page. Any
 * heading counts, so a later "OUTPATIENT MEDICARE POLICY" ends the personal accident section. */
function sectionOf(doc: HouseholdDocument, page: number, offset: number, covers: Set<string>): string | null {
  let last: string | null = null;
  for (const p of doc.pages) {
    if (p.page > page) break;
    const lines = p.text.split("\n");
    const text = p.page === page ? p.text.slice(0, offset) : p.text;
    text.split("\n").forEach((l, i) => { const h = sectionHeading(l, covers) ?? schemeSection(l, lines.slice(i + 1, i + 4), covers); if (h) last = h; });
  }
  return last;
}
/** A product summary that opens with the scheme's title instead of the product's ("HARBOUR STAFF GROUP INSURANCE VOLUNTARY
 * SCHEME", "(GROUP POLICY NO: G00750)", "The Group Term Life Insurance provides coverage ...", release-set H1) starts
 * the section of the one cover its next lines name; the longest name wins ("living care plus" over "living care"). */
function schemeSection(line: string, next: string[], covers: Set<string>): string | null {
  const c = coverName(line);
  if (!c || !/\bscheme\b/.test(c)) return null;
  const words = ` ${next.join(" ").toLowerCase().replace(/[^a-z&]+/g, " ")} `;
  const named = [...covers].filter((k) => !k.startsWith("other:") && words.includes(` ${k} `)).sort((a, b) => b.length - a.length);
  if (!named.length) return null;
  // Two different covers named (not one inside the other): no section is read from the title.
  return named.every((k) => named[0].includes(k)) ? named[0] : null;
}
const AS_OF = /\bas\s+of\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\b/i;
/** A "% of Sum Insured" row worked out on one person's own sum insured (release-set B1, B4, B5, D3). The base is accepted
 * only when its quote is printed in the household's documents, on a line that names the person and prints that one amount
 * with its currency, under a cover heading that is the same cover the row's table sits under in its own document (BS p8's
 * fracture rows sit under "BENEFIT 2: GROUP PERSONAL ACCIDENT"; the certificate prints "GROUP PERSONAL ACCIDENT" above
 * the person's S$600,000). Anything less keeps the percentage as a fact, never multiplied. */
function sumInsuredBase(st: ModelStatement, found: Found, household: Household, person: string | null): { ok: true; value: number; raw: string; base: Base } | { ok: false; why: string } {
  const po = st.percentOf!;
  if (!person) return { ok: false, why: "a percentage of the sum insured needs the person it is for" };
  if (!po.baseQuote) return { ok: false, why: "no quoted sum insured" };
  const preferred = po.baseDocument ? Number(/^D(\d+)$/i.exec(po.baseDocument.trim())?.[1] ?? NaN) - 1 : null;
  const bf = locateQuote(household, po.baseQuote, Number.isFinite(preferred) ? preferred : null);
  if (!bf) return { ok: false, why: "the quoted sum insured is not in the stored pages" };
  const want = moneyFiguresIn(po.baseAmount)[0];
  const printed = moneyFiguresIn(bf.excerpt);
  if (!want || printed.length !== 1 || !sameValue(printed[0].value, want.value)) return { ok: false, why: "the quoted line does not print that one sum insured with its currency" };
  const bdoc = household.documents[bf.docIndex];
  const page = bdoc.pages.find((p) => p.page === bf.page)!;
  const lines = page.text.split("\n");
  const who = tokens(person);
  // The quoted line itself must name the person and print the amount (R50-3): another person's line never counts.
  const at = page.text.slice(0, bf.offset).split("\n").length - 1;
  const own = lines[at] ?? "";
  const have = new Set(tokens(own));
  if (!who.every((w) => have.has(w)) || !moneyFiguresIn(own).some((f) => sameValue(f.value, want.value))) return { ok: false, why: "the quoted sum insured is not on a line naming the person" };
  const heads = headingsOf(page.text);
  const head = heads.filter((h) => h.line < at).at(-1);
  if (!head) return { ok: false, why: "no cover heading above the sum insured" };
  const section = sectionOf(household.documents[found.docIndex], found.page, found.offset, new Set(heads.map((h) => h.cover)));
  if (section !== head.cover) return { ok: false, why: "the sum insured is for a different cover than the row's table" };
  const d = AS_OF.exec(lines[at]);
  return { ok: true, value: want.value, raw: printed[0].raw ?? po.baseAmount, base: { found: bf, cover: head.cover, asOf: d ? `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : null } };
}
/** The refusals after which a 100% statement may still be its person's printed sum insured (verifyAnswer): the
 * percentage could not be tied to a table row, or its row prints no sum it is a percentage of. A row whose table prints its
 * own base has settled the base, and every other refusal (a cap, another cover's sum) stands (Critic R126-1). */
const NO_PRINTED_BASE = "the row prints no sum it is a percentage of";
const NOT_ROW_FIGURE = "the percentage is not the quoted row's own figure";
const WHOLE_FALLBACK = new Set([NOT_ROW_FIGURE, NO_PRINTED_BASE]);
/** The cap a percentage row prints with its own currency ("25% of Sum Assured per claim, maximum RM 50,000 per claim",
 * "15% of the Sum Insured, up to S$50,000"), read from the row's own line and the lines that continue it, when:
 * - the row (with its continuation) prints exactly one money figure, it carries a currency (not a bare "$"), a cap word stands
 *   right before it ("up to", "maximum", "not exceeding", "limited to", "capped at"): a row with a second figure (an
 *   overall limit, another benefit's sum) or a bare number gives nothing;
 * - the statement names a household member, the document is linked to them, and the page names no other life.
 * The cap is then checked as a plain amount (plainAmount) on that row. Fail-safe: anything else gives null and the
 * percentage stays a fact with no amount. */
/** The person's name as this document prints it, once the document is linked to them (lib/benefit-table/lives.ts). */
const printedIn = (doc: Household["documents"][number], person: string, people: string[]) =>
  doc.linkedPeople.some((p) => baseName(p) === person) ? printedAs(person, doc.pages.map((p) => p.text).join("\n"), people) : person;
/** What a cap's percentage may be of: the benefit's own sum (closed list, in the languages households' documents use). */
const PCT_BASE = /^(?:(?:basic\s+|plan\s+|policy\s+|benefit\s+)?(?:sum\s+(?:assured|insured|covered)|amount\s+of\s+cover|cover\s+amount|coverage\s+amount|benefit\s+amount|face\s+amount|insured\s+amount)|(?:the\s+)?capital\s+assur[ée])\b/i;
/** A row that is a share the household pays or a charge, never a cap on what the policy pays (closed list). */
const CHARGE_ROW = /\b(?:co-?insurance|co-?pay(?:ment)?s?|excess(?:es)?|deductibles?|premiums?|loading|contributions?|fees?|charges?|levy|tax)\b/i;
/** Words that may follow a row's cap figure: what it is per, and the lesser-of rule (closed list). */
const CAP_TAIL = new Set(["per", "each", "any", "one", "a", "an", "the", "in", "for", "of", "all", "and", "claim", "claims", "accident", "accidents", "admission",
  "admissions", "bone", "bones", "fracture", "fractures", "injury", "event", "illness", "condition", "policy", "year", "lifetime", "aggregate", "overall", "only",
  "whichever", "is", "lesser", "will", "shall", "be", "payable", "paid", "lower", "less", "smaller", "life", "insured", "person", "an"]);
function rowCap(st: ModelStatement, at: Found, household: Household, person: string | null): { found: Found; raw: string; amount: NonNullable<Checked["amount"]> } | null {
  if (!person) return null;
  const doc = household.documents[at.docIndex];
  const page = doc.pages.find((p) => p.page === at.page);
  if (!page || !doc.linkedPeople.some((p) => baseName(p) === person)) return null;
  const people = household.members.map((m) => m.name.replace(/\s*\(.*\)\s*$/, ""));
  if (otherLife(page.text, printedIn(doc, person, people), people)) return null;
  const row = rowLine(page.text, at.offset);
  // The row's own line, with the lines that continue its sentence ("... 15% of Sum Insured" / "or up to S$50,000, whichever
  // is lesser"); a line that starts a new label ("Overall limit for all early stage claims: RM 100,000") is another row.
  const whole = rowWithContinuation(page.text, at.offset), extra = whole.slice(row.text.length).trim();
  // A continuation starts with a closed list of sentence words and prints no label of its own ("burns: maximum S$50,000",
  // "(Dislocation: up to S$20,000)" and "and Burns: up to £5,000" are other benefits' rows, Critic #318 H1).
  const continues = /^(?:or|whichever|subject\s+to|up\s+to|max(?:imum)?\b|max\.|not\s+exceeding|limited\s+to|capped\s+at|per)\b/i.test(extra) && !/:/.test(extra);
  const text = extra && continues ? whole : row.text;
  const figures = moneyFiguresIn(text);
  if (new Set(figures.map((f) => f.value)).size !== 1 || numbersIn(text.replace(/\d+(?:\.\d+)?\s*%/g, " ")).some((n) => !sameValue(n, figures[0].value))) return null;
  const fig = figures[0];
  const i = text.indexOf(fig.raw);
  // A bare "$" names no currency (S$, US$, A$ ...); a row that defines another sum ("Comatose State sum insured will be 15%
  // of the Sum Insured or maximum of $50,000") is that sum's rule, not what this benefit pays.
  if (!fig.currency || fig.currency === "$" || i < 0 || !CAP_BEFORE.test(text.slice(Math.max(0, i - 40), i))) return null;
  if (/\bsum\s+(?:insured|assured)\s+(?:will\s+be|shall\s+be|is|equals?)\b/i.test(text)) return null;
  // The cap is the most only when the percentage is of the benefit's own sum (closed list, several languages) and any
  // "whichever" picks the lesser: "whichever is greater" makes the figure a floor, and "10% of each claim" or "of the
  // bill" is a share the household pays (TE #318). A row that is a share paid or a charge (co-insurance, excess,
  // premium ...) is never a cap on what the policy pays.
  // A row that offers the percentage or the figure ("... or up to S$50,000", "atau", "ou", "oder", "或") is a cap only when
  // it says the lesser applies; "the larger of the two", "if bigger", "mana-mana yang lebih tinggi" or no rule at all
  // gives no figure (TE #318 round 2).
  const lesser = /\bwhichever\s+is\s+(?:the\s+)?(?:lesser|lower|less|smaller)\b/i.test(text);
  if (/\bwhichever\b/i.test(text) && !lesser) return null;
  if (/\b(?:or|atau|ou|oder|o)\b|或/i.test(text) && !lesser) return null;
  // The words after the cap say what it is per, from a closed list; anything else ("if bigger", "where this exceeds the
  // percentage", "per day") may change what the figure means, so no figure.
  const tail = text.slice(i + fig.raw.length).toLowerCase().replace(/[,.;()]/g, " ").split(/\s+/).filter(Boolean);
  if (tail.some((w) => !CAP_TAIL.has(w))) return null;
  if (/\b(?:greater|higher|minimum|min\.|at\s+least|not\s+less\s+than)\b/i.test(text)) return null;
  const pctOf = [...text.matchAll(/\d+(?:\.\d+)?\s*%\s*(?:of\s+(?:the\s+|your\s+|its\s+)?)?([^,;.\t]{0,40})/gi)];
  if (!pctOf.length || pctOf.some((m) => !PCT_BASE.test(m[1]))) return null;
  if (CHARGE_ROW.test(text)) return null;
  const found: Found = { docIndex: at.docIndex, page: at.page, excerpt: text.trim().replace(/[ \t]+/g, " "), offset: row.start };
  const plain = plainAmount({ ...st, percentOf: null, amount: fig.raw, quote: found.excerpt }, found, household);
  return plain.ok && /^Up to /.test(plain.amount.text) ? { found, raw: fig.raw, amount: plain.amount } : null;
}
/** The person's own sum a capped percentage row is a share of, so the card can show the lesser of the two (TE #311 round 4:
 * "25% of Sum Assured per claim, maximum RM 50,000 per claim" on a certificate printing "Sum Assured: RM 150,000" pays at
 * most RM 37,500 a claim, never RM 50,000). Found only when all of these hold, otherwise null and no figure is shown:
 * - it is in the row's own document, which is linked to the person, on a page that names no other life;
 * - its line's label is the benefit's own sum and nothing else (PCT_BASE: "Sum Assured:", "Sum Insured", "Amount of cover")
 *   and the line prints exactly one figure, with a currency (not a bare "$") that is the cap's currency;
 * - the document prints exactly one such sum (a basic plan and a rider's sums assured could be either);
 * - the model's base, when it gives a figure, is that same sum. */
function capBase(st: ModelStatement, row: Found, household: Household, person: string, capCurrency: string): { value: number; raw: string; base: Base } | null {
  const doc = household.documents[row.docIndex];
  if (!doc.linkedPeople.some((p) => baseName(p) === person)) return null;
  const people = household.members.map((m) => baseName(m.name));
  const sums: { value: number; raw: string; found: Found }[] = [];
  const rowCover = coverOfPercent(rowWithContinuation(doc.pages.find((p) => p.page === row.page)?.text ?? "", row.offset));
  for (const page of doc.pages) {
    if (otherLife(page.text, printedIn(doc, person, people), people)) return null;
    let offset = 0;
    for (const line of page.text.split("\n")) {
      const figures = moneyFiguresIn(line);
      const at = figures.length ? line.indexOf(figures[0].raw) : -1;
      const label = at >= 0 ? line.slice(0, at).replace(/[:\t]/g, " ").replace(/\s+/g, " ").trim() : "";
      const m = PCT_BASE.exec(label);
      // "Sum Assured (Critical Illness): S$300,000" is the sum too, when its bracket names the cover the row's percentage is
      // of, or the row names none.
      const tail = m ? label.slice(m[0].length).trim() : "";
      const bracket = /^\(([A-Za-z ]+)\)$/.exec(tail);
      const exact = !!m && (!tail || (!!bracket && (!rowCover.length || sameWords(tokens(bracket[1]).filter((w) => !COVER_FILLER.has(w)), rowCover))));
      // Another sum named as a sum ("Rider Sum Assured", "Sum Insured for Accidental Death") could be the base too: a doubt.
      if (!exact && SUM_WORDS.test(label) && !/%|per\s?cent/i.test(line)) return null;
      if (exact && !/%|per\s?cent/i.test(line)) {
        if (figures.length !== 1 || numbersIn(line).length !== 1) return null;
        sums.push({ value: figures[0].value, raw: figures[0].raw, found: { docIndex: row.docIndex, page: page.page, excerpt: line.trim(), offset } });
      }
      offset += line.length + 1;
    }
  }
  // A plan table's "Sum Assured" column, on the row named by the cover the percentage is of ("20% of the Critical Illness sum
  // assured" -> "Critical Illness Cover\t200,000.00\t180.40"), on a page declaring one currency: one more place the sum is.
  const cover = rowCover;
  if (cover.length) for (const page of doc.pages) {
    const lines = page.text.split("\n");
    const declared = pageCurrency(page.text);
    let start = 0;
    lines.forEach((l, i) => {
      const at = start; start += l.length + 1;
      if (!/\t/.test(l)) return;
      const r = planRow(lines, i);
      if (!r) return;
      const words = tokens(r.name).filter((w) => !COVER_FILLER.has(w));
      if (!words.length || !words.every((w) => cover.includes(w)) || !cover.every((w) => words.includes(w))) return;
      if (!declared || !SIGN[declared]) { sums.push({ value: NaN, raw: "", found: { docIndex: row.docIndex, page: page.page, excerpt: l.trim(), offset: at } }); return; }
      sums.push({ value: r.value, raw: formatMoney(SIGN[declared], r.value), found: { docIndex: row.docIndex, page: page.page, excerpt: r.line.trim().replace(/[ \t]+/g, " "), offset: at } });
    });
  }
  if (sums.some((x) => !Number.isFinite(x.value)) || new Set(sums.map((x) => x.value)).size !== 1) return null;
  const sum = sums[0], cur = moneyFiguresIn(sum.raw)[0]?.currency;
  if (!cur || cur === "$" || cur !== capCurrency) return null;
  const said = moneyFiguresIn(st.percentOf?.baseAmount ?? "")[0]?.value ?? numbersIn(st.percentOf?.baseAmount ?? "")[0];
  if (said != null && !sameValue(said, sum.value)) return null;
  return { value: sum.value, raw: sum.raw, base: { found: sum.found, cover: "", asOf: null } };
}
/** Whether the cap is the most a claim pays whichever of the person's sums the percentage is of: the model's quoted base is
 * printed in the household's documents on a line that names the person and prints one figure in the cap's currency, and
 * every line of that document naming the person with one such figure (each of their sums there: a life cover's, an
 * accident cover's) works out to at least the cap ("15% of Sum Insured or up to S$50,000, whichever is lesser" with
 * sums of S$400,000 and S$1,000,000 pays S$50,000 on either). Any line that works out lower, or any doubt: false. */
function capBindsForEverySum(st: ModelStatement, row: Found, household: Household, person: string, capValue: number, capCurrency: string): boolean {
  const po = st.percentOf;
  if (!po?.baseQuote || !(po.percent > 0)) return false;
  const preferred = po.baseDocument ? Number(/^D(\d+)$/i.exec(po.baseDocument.trim())?.[1] ?? NaN) - 1 : null;
  const bf = locateQuote(household, po.baseQuote, Number.isFinite(preferred) ? preferred : null);
  if (!bf) return false;
  const doc = household.documents[bf.docIndex];
  if (!doc.linkedPeople.some((p) => baseName(p) === person)) return false;
  // The sums must be this policy's: the base is in the row's own document, or in one printing the same policy number. A
  // whole life plan's S$1,000,000 says nothing about an accident plan's own sum (Critic #349 H1).
  const number = (d: HouseholdDocument) => (d.policyNumber ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  const rowDoc = household.documents[row.docIndex];
  if (bf.docIndex !== row.docIndex && !(number(rowDoc) && number(rowDoc) === number(doc))) return false;
  const who = tokens(person);
  const sums: number[] = [];
  let quotedIsOne = false;
  for (const page of doc.pages) {
    let start = 0;
    for (const line of page.text.split("\n")) {
      const end = start + line.length;
      const have = new Set(tokens(line));
      const figures = moneyFiguresIn(line);
      if (who.every((w) => have.has(w)) && figures.length) {
        if (figures.length !== 1 || figures[0].currency !== capCurrency) return false;
        sums.push(figures[0].value);
        if (page.page === bf.page && bf.offset >= start && bf.offset <= end) quotedIsOne = true;
      }
      start = end + 1;
    }
  }
  return quotedIsOne && sums.length > 0 && sums.every((v) => Math.round(v * po.percent) / 100 >= capValue);
}
/** The lesser of a percentage row's worked-out amount and its own printed cap, or null when the row prints a figure that
 * may limit the amount but is not a cap rowCap can read (fail closed: no figure). A row with no figure of its own (other than
 * the sum it is a share of) keeps its amount. */
function cappedAmount(st: ModelStatement, at: Found, household: Household, person: string | null, amount: NonNullable<Checked["amount"]>, baseValue: number | null):
  { keep: true } | { keep: false; cap: NonNullable<ReturnType<typeof rowCap>> } | null {
  const page = household.documents[at.docIndex].pages.find((p) => p.page === at.page);
  if (!page) return null;
  const text = rowWithContinuation(page.text, at.offset);
  const others = moneyFiguresIn(text).filter((f) => baseValue == null || !sameValue(f.value, baseValue));
  if (!others.length && !CAP_WORD.test(text)) return { keep: true };
  const cap = rowCap(st, at, household, person);
  if (!cap) return null;
  return cap.amount.value < amount.value ? { keep: false, cap } : { keep: true };
}
/** A percentage figure the server worked out from a benefit-table row (lib/benefit-table/chat.ts serverFigureOf): pointers to
 * the words it rests on, never a figure to take on trust. The row's percentage of the person's own sum insured, the line
 * that prints that sum, and the row's printed maximum, if any. Built only by the server, never from the model's JSON. */
export type ServerFigure = { text: string; person: string; quote: string; percent: number; currency: string;
  /** The amount the benefit table shows for the row: the figure worked out again here must be the same, or none is given. */
  value: number;
  /** The row's own printed words (a capped row's statement quotes its cap instead). */
  row: { docIndex: number; page: number; quote: string };
  base: { value: number; docIndex: number; quote: string }; cap: { value: number; docIndex: number; page: number; quote: string } | null;
  /** The row's benefit name as the table read it: the only words that may sit between a wrapped cell's cap word and its
   * figure (capIntroduces). Left out, the cap word must stand right before the figure. */
  benefit?: string;
  /** The row's own printed condition the model named as paying a multiple of its amount in one case ("a compound fracture
   * is paid at double", lib/benefit-table/multiplier.ts noteMultiple): read again here from its stored page, with the row's
   * own words (`own`), `section` and the benefit names of the person's other rows (`others`). When it checks, the card's
   * basis adds the multiple as a condition in the note's own words with its figure; the card's amount stays `value`. */
  times?: { times: number; docIndex: number; page: number; quote: string; own: string; section: string | null; others: string; docNames: string; perDay: boolean } | null;
  /** A child's share printed in the row's own cell (lib/benefit-table/child-limit.ts): its share and age, the row's own
   * share (`own`), whether the table found the
   * person is that child, and the days that must hold (today and the printed period of insurance). The checks read the
   * share again from the row's line and the date of birth or relationship again from the person's own line. */
  child?: { percent: number; belowAge: number | null; own: number; status: "child" | "not_child"; days: number[]; benefit: string; section: string | null; others: { benefit: string; section: string | null }[];
    sums?: { person: string; sum: number }[] };
  /** The row's document prints a child-limit sentence outside the row's own cell (lib/benefit-table/child-limit.ts
   * childLimitNotes) with this highest age: the table found the person is proven not that child on these days; the checks
   * read the document and the person's own line again. */
  adult?: { days: number[]; age: number | null } };
/** The labels of the field that names the insured life or lives on a schedule or certificate, in any of its languages
 * ("Life assured", "Person covered", "Tertanggung", "Hayat diinsuranskan"), plural ones too ("Insured persons", "Lives
 * covered"): a plural field names one life only when its whole value is that life. */
const INSURED_LABEL = String.raw`(?:(?:the\s+)?(?:life|lives)\s+(?:assured|insured|covered)|insured(?:\s+(?:persons?|lives|members?|names?))?|persons?\s+(?:insured|covered)|covered\s+(?:persons?|lives|members?)|also\s+covered|assured|participants?|peserta|tertanggung|orang\s+(?:yang\s+)?dilindungi|hayat\s+diinsuranskan)(?:\s+names?)?`;
/** An insured-person field: its label at the start of a line or after a tab, a colon or a tab, and the WHOLE rest of the
 * line ("Life assured: Ana Lee<TAB>Policy currency: SGD", "Insured<TAB>Ana Lee<TAB>Ben Lee"). */
const INSURED_FIELD = new RegExp(String.raw`(?:^|\t)[ \t]*${INSURED_LABEL}[ \t]*(?::[ \t]*|\t[ \t]*)([^\n]+)`, "gim");
/** Words that may stand in an insured-person field beside the person's own name: titles and Malay/Indian name particles. */
const NAME_PARTICLES = new Set(["bin", "binti", "bte", "bt", "mr", "mrs", "ms", "miss", "mdm", "madam", "dr", "encik", "en", "puan", "pn", "cik", "tuan", "haji", "hajah", "al", "ap"]);
/** Any sign of a second insured life, anywhere on a document: numbered lives ("Life 2", "Insured 2", "Member 2", "LA2",
 * "Tertanggung 2"), "lives assured", joint or co-lives, partners, spouses and dependants in any listed language, a main or
 * additional life, "Mr & Mrs", families, adults, "also covered", "+1", and the general other-insured words
 * (lib/benefit-table/lives.ts otherLife). */
const SECOND_LIFE = /\b(?:life|lives|insured|assured|member|participant|peserta|tertanggung|person)[ ]?[-#(]?[ ]?(?:[2-9](?![\d,.])|i{2,3}\b|iv\b|two\b|three\b|kedua\b)|\bLA\s*\d|\blives\b|\binsureds\b|\bjoint\b|\bco-?(?:life|lives|insured|assured|owner)\b|\bpartners?\b|\b(?:isteri|suami|pasangan|anak|keluarga)\b|\b(?:main|first|second|third|additional|other)\s+(?:life|lives|insured|assured|person|member|participant)s?\b|\bmrs?\.?\s*(?:&|and)\s*mrs?\b|\bcovered\s+(?:persons|members|lives)\b|\bfamil(?:y|ies)\b|\badults?\b|\balso\s+covered\b|\bplus\s+\d|\+\s*\d|\b(?:spouses?|wi(?:fe|ves)|husbands?|dependants?|dependents?|child(?:ren)?|sons?|daughters?|nominees?\s+insured)\b/i;
/** Words that make a line a heading, an insurer's or a currency's name rather than a person's (personLikeLine). */
const NOT_A_NAME = new Set(["benefit", "benefits", "provisions", "schedule", "policy", "certificate", "summary", "table", "plan", "cover", "coverage", "rider", "riders", "notes", "note",
  "section", "part", "important", "details", "particulars", "contribution", "premium", "premiums", "sum", "insured", "assured", "covered", "life", "term", "critical", "illness",
  "hospital", "medical", "accident", "accidental", "death", "disability", "income", "takaful", "insurance", "assurance", "berhad", "bhd", "ltd", "limited", "pte", "inc", "plc",
  "company", "group", "corporation", "bank", "ringgit", "dollars", "dollar", "pounds", "sterling", "euro", "singapore", "malaysia", "endorsement", "amendment", "schedule", "page",
  "terms", "conditions", "exclusions", "definitions", "general", "provisions", "contact", "us", "customer", "service", "the", "of", "and", "for", "to", "your", "our", "in", "with", "per"]);
/** A line that may be a person's name: no tab, colon or digit, two to five words outside brackets, every one capitalised,
 * none a heading, insurer, product or currency word (NOT_A_NAME, the document's own insurer and product), and not the
 * person's own name. A name printed alone ("Ben Lee") heads another life's block. */
function personLikeLine(line: string, own: string[], docWords: Set<string>): boolean {
  const t = line.trim();
  if (!t || /[\t:\d]/.test(t)) return false;
  const words = t.replace(/\([^)]*\)/g, " ").split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 5 || !words.every((w) => /^\p{Lu}[\p{L}'’.-]*$/u.test(w))) return false;
  const lower = words.map((w) => w.toLowerCase().replace(/[^\p{L}]/gu, ""));
  if (lower.some((w) => NOT_A_NAME.has(w) || docWords.has(w))) return false;
  return !lower.every((w) => own.includes(w) || NAME_PARTICLES.has(w));
}
/** The labels of the person's own particulars that may sit beside the insured-person field on its line, as a label cell and
 * a value cell ("Life assured<TAB>Ana Lee<TAB>Age<TAB>45"). */
const PARTICULAR_LABEL = /^(?:age|age next birthday|anb|date of birth|dob|gender|sex|nric(?:\s+no\.?)?|id(?:\s+no\.?)?|passport(?:\s+no\.?)?|occupation|smoker(?:\s+status)?|policy\s+(?:number|no\.?)|certificate\s+(?:number|no\.?)|(?:policy\s+)?currency|class)$/i;
/** Whether every cell on an insured-person field's line is a "Label: value" field of its own, or the line is label and
 * value pairs whose other labels are the person's own particulars (PARTICULAR_LABEL). */
function fieldCells(cells: string[]): boolean {
  if (cells.every((c) => /^[^:]{1,40}:/.test(c))) return true;
  const at = cells.findIndex((c) => new RegExp(String.raw`^${INSURED_LABEL}$`, "i").test(c));
  if (at < 0 || at + 1 >= cells.length) return false;
  const rest = [...cells.slice(0, at), ...cells.slice(at + 2)];
  const pairs: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (/^[^:]{1,40}:/.test(rest[i])) continue;
    if (!PARTICULAR_LABEL.test(rest[i]) || i + 1 >= rest.length) return false;
    pairs.push(rest[i + 1]); i++;
  }
  return pairs.every(oneParticular);
}
/** The closed words a particular may be: a gender, a smoker status, a standard rating. */
const PARTICULAR_WORDS = new Set(["m", "f", "male", "female", "lelaki", "perempuan", "smoker", "non-smoker", "nonsmoker", "non smoker", "standard"]);
const PARTICULAR_MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
/** Whether a particular's value is exactly ONE value: one number, one date, one ID, one currency code, one class code, or
 * one word from PARTICULAR_WORDS. "45 / 42", "M/F", "01/01/1980 & 02/02/1982", "S1234567A, S7654321B" or an ID followed
 * by a name each print two people, so they are refused; so is any other word. */
function oneParticular(value: string): boolean {
  const v = value.trim();
  if (/[&,;+]|\band\b|\bdan\b/i.test(v)) return false;
  return /^\d{1,3}$/.test(v) // an age
    || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(v) // one date
    || new RegExp(String.raw`^\d{1,2}\s+${PARTICULAR_MONTH}\.?\s+\d{4}$`, "i").test(v)
    || /^\d{4}-\d{2}-\d{2}$/.test(v)
    || /^[A-Z]{0,3}-?\d{5,}-?[A-Z0-9]?$/i.test(v) // one ID or policy number
    || /^\d{6}-\d{2}-\d{4}$/.test(v) // a Malaysian IC number
    || /^(?:SGD|USD|MYR|HKD|GBP|EUR|AUD|NZD|IDR|PHP|THB|CNY|INR)$/.test(v) // a currency code
    || /^(?:class\s+)?[A-D]?\d?$/i.test(v) && v.length > 0 && v.length <= 8
    || PARTICULAR_WORDS.has(v.toLowerCase());
}
/** Whether a document is printed for this person alone, so that a line on it need not repeat their name: true, or why not.
 * An ALLOW-list: ALL of these must hold, else main's rule (the line names the person) stands:
 * - it is linked to this person and no one else;
 * - every page has text and none was left unread or unchecked (an empty page may be the other life's);
 * - it prints at least one insured-person field (INSURED_FIELD), and every such field names this person in full and only
 *   them (their words, plus titles and name particles), the same each time; any later cell on that line is a field of
 *   its own ("Policy currency: SGD"), never a bare name;
 * - no page shows a sign of a second life (SECOND_LIFE, lives.ts otherLife), no line on any page may be another person's
 *   name (personLikeLine), and no other household member's full name or first name with another word of theirs appears. */
function soleLifeDocument(d: HouseholdDocument, person: string, household: Household): true | string {
  if (!d.linkedPeople.length || d.linkedPeople.some((p) => baseName(p) !== person)) return "linked to someone else";
  if (!d.pages.length || d.pages.some((pg) => !pg.text.trim()) || d.uncheckedPages?.length || d.unreadablePages?.length || d.partCheckedPages?.length) return "a page has no checked text";
  const own = tokens(person);
  // Every line holding a field is read whole: each cell is a "Label: value" field of its own, or the line is just the
  // label and its value in two cells ("Life assured<TAB>Ana Lee"). A bare name in another cell is another life.
  const fieldLines = d.pages.flatMap((pg) => pg.text.split("\n").filter((l) => new RegExp(INSURED_FIELD.source, "im").test(l)));
  if (!fieldLines.length) return "no insured-person field";
  for (const l of fieldLines) {
    const cells = l.split("\t").map((c) => c.trim()).filter(Boolean);
    if (!(cells.length === 2 && !cells[0].includes(":")) && !fieldCells(cells)) return "an insured-person field's line prints a cell that is not a field";
  }
  const fields = d.pages.flatMap((pg) => [...pg.text.matchAll(INSURED_FIELD)].map((m) => [m[1].split("\t")[0].trim()]));
  for (const [value] of fields) {
    const v = tokens(value ?? "");
    if (!v.length || !own.every((w) => v.includes(w)) || v.some((w) => !own.includes(w) && !NAME_PARTICLES.has(w))) return "an insured-person field names someone else";
  }
  if (new Set(fields.map(([value]) => tokens(value ?? "").join(" "))).size !== 1) return "two insured-person fields";
  const people = household.members.map((m) => m.name.replace(/\s*\(.*\)\s*$/, ""));
  const docWords = new Set(tokens(`${d.insurer ?? ""} ${d.productName ?? ""}`));
  for (const pg of d.pages) {
    if (SECOND_LIFE.test(pg.text) || otherLife(pg.text, person, people)) return "a page names a second life";
    if (pg.text.split("\n").some((l) => personLikeLine(l, own, docWords))) return "a line may be another person's name";
    const words = new Set(tokens(pg.text));
    for (const m of people) {
      const t = tokens(m);
      if (baseName(m) === person || !t.length || t.every((w) => own.includes(w))) continue;
      if (nameOnPage(m, pg.text) || (t.length > 1 && words.has(t[0]) && t.slice(1).some((w) => words.has(w) && !own.includes(w)))) return "a page names another household member";
    }
  }
  return true;
}
/** Words that mark a heading or line as a rider's, an add-on's or an optional cover's. */
const RIDER_WORDS = /\b(?:riders?|add-?ons?|supplementary|optional|tambahan)\b/i;
/** A heading line: no tab, colon or figure, two or more words outside brackets, all capitals or every word capitalised. */
const headingLine = (l: string) => {
  const t = l.trim();
  if (!t || /[\t:\d]/.test(t)) return false;
  const words = t.replace(/\([^)]*\)/g, " ").split(/\s+/).filter((w) => /\p{L}/u.test(w));
  return words.length >= 2 && (t === t.toUpperCase() || words.every((w) => /^\p{Lu}/u.test(w)));
};
/** Why the sum's line on a one-life document may be another block's (a rider's, another life's), or null. On the sum's
 * page, the person's insured-person field must come first, and between it (or the top of the page when it is on an
 * earlier page) and the sum's line there may be no heading line and no line with a rider's words. */
/** The words of a heading over the schedule's own table of benefits, not over another cover's or life's block. */
const TABLE_HEADING_WORDS = new Set(["benefit", "benefits", "summary", "schedule", "table", "of", "the", "policy", "details", "cover", "coverage", "sum", "sums", "assured", "insured", "covered", "amount", "amounts", "your"]);
function sumLineInOwnBlock(text: string, lineAt: number): string | null {
  const lines = text.split("\n");
  let from = -1;
  lines.forEach((l, i) => { if (i < lineAt && new RegExp(INSURED_FIELD.source, "im").test(l)) from = i; });
  if (from < 0 && lines.some((l) => new RegExp(INSURED_FIELD.source, "im").test(l))) return "comes before the insured-person field";
  for (const l of lines.slice(from + 1, lineAt)) {
    if (RIDER_WORDS.test(l)) return "is below a rider's line";
    // A heading of the schedule's own table ("BENEFIT SUMMARY") opens no other block.
    if (headingLine(l) && !tokens(l).every((w) => TABLE_HEADING_WORDS.has(w))) return "is below a heading";
  }
  return null;
}
/** The structural rule for a document printed for one life (gate rounds 3 to 6): EVERY money figure on the whole document
 * (and any sum written out in words) is a possible sum, wherever it stands and however its line is labelled, indented or
 * cased, unless a reason on this closed list points at THAT figure:
 * - it is in this row's own quoted words or its maximum's, or in the stored maximum of another row the table worked out
 *   (`caps`), each located on its stored page;
 * - its WHOLE label is a premium, contribution, fee or charge item ("Annual premium", "Monthly contribution", "Policy
 *   fee"), the label being the line's first cell (its own cell, or the single cell before it), and nothing on the whole
 *   line names a sum or a cover (NAMES_SUM_OR_COVER). A column's header is never its label. "Return of premium" and "Waiver of premium" are covers, so they count;
 * - the words right after it in its cell tie it to a day, a week or a month ("S$100 per day in hospital");
 * - it is the first figure on a line whose line above prints a percentage and ends with a cap word: the wrap of a
 *   percentage cell ("25% of the Sum Covered, up to a maximum of" / "RM 50,000").
 * A figure the list does not place counts. All the figures counted must be one figure, this sum's, in its currency. Two
 * lines with the same figure agree ("Sum covered  RM 150,000" and "Death benefit  RM 150,000"); two different figures, or
 * a sum in words, leave main's rule (the line names the person). Per year figures count: a sum may be paid yearly. */
const CHARGE_LABEL = /^(?:(?:annual|annualised|annualized|yearly|monthly|quarterly|half-yearly|semi-annual|modal|basic|total|first|initial|regular|single|renewal|policy|certificate|admin(?:istration|istrative)?|service|stamp|takaful|wakalah)\s+)*(?:premiums?|contributions?|caruman|fees?|charges?|levy|levies|duty)(?:\s*\((?:annual|yearly|monthly|quarterly|p\.?a\.?)\))?\s*:?$/i;
const SHORT_PERIOD_AFTER = /^\s*(?:(?:per|a|each|every|setiap)\s+(?:day|week|month|hari|minggu|bulan)\b|sehari\b|daily\b|weekly\b|monthly\b|\/\s?(?:day|week|month)\b)/i;
/** Words that name a sum or a cover: a line or cell printing one is never a charge's. */
const NAMES_SUM_OR_COVER = /\b(?:sums?\s+(?:assured|insured|covered)|covers?|coverage|death|benefits?|plans?)\b/i;
const PERCENT_IN_LINE = /\d\s?(?:%|per\s?cent)/i;
const CAP_WORD_END = /\b(?:up\s+to|maximum(?:\s+of)?|max\.?|not\s+exceeding|limited\s+to|capped\s+at)\s*:?\s*$/i;
/** A sum written out in words: a number word with a currency word ("two hundred thousand Singapore dollars"). */
const SUM_IN_WORDS = /\b(?:hundred|thousand|million|billion|ratus|ribu|juta)\b[^\n]*\b(?:dollars?|ringgit|pounds?|euros?|rupiah|pesos?|baht|yuan|rupees?)\b/i;
/** The stored maximums of the other rows the table worked out for this answer. */
const otherCaps = (all: readonly ServerFigure[], sf: ServerFigure) => all.filter((f) => f !== sf && f.cap).map((f) => ({ quote: f.cap!.quote, docIndex: f.cap!.docIndex }));
/** Each money figure on line `i`, where it stands, and whether a closed reason marks it as no sum (oneSumOnDocument's
 * list, all but the located quotes): a whole charge label, a day's, week's or month's rate, or a wrapped percentage
 * cell's maximum. */
function lineFigures(lines: string[], i: number): { f: StatedFigure; at: number; notSum: boolean }[] {
  const l = lines[i];
  const out: { f: StatedFigure; at: number; notSum: boolean }[] = [];
  let from = 0;
  moneyFiguresIn(l).forEach((f, n) => {
    const at = l.indexOf(f.raw, from);
    if (at < 0) { out.push({ f, at: -1, notSum: false }); return; }
    from = at + f.raw.length;
    const cellStart = l.lastIndexOf("\t", at - 1) + 1;
    const before = l.slice(cellStart, at);
    // Its charge label: the words before it in its own cell or, when it opens its cell, the cell right before it. It is a
    // charge only when that label is the line's FIRST cell (the row's own label) and nothing on the whole line names a sum
    // or a cover ("TPD<TAB>Annual premium S$450,000", "Premium<TAB>S$450,000<TAB>Sum assured").
    const cellsBefore = l.slice(0, Math.max(0, cellStart - 1)).split("\t").map((c) => c.trim()).filter(Boolean);
    const label = before.trim() ? before.trim() : cellsBefore.length === 1 ? cellsBefore[0] : "";
    const nextTab = l.indexOf("\t", from);
    const after = l.slice(from, nextTab < 0 ? l.length : nextTab);
    const ownCell = l.slice(cellStart, nextTab < 0 ? l.length : nextTab);
    const cells = l.split("\t").map((c) => c.trim()).filter(Boolean);
    const labelIsFirstCell = before.trim() ? cells[0] === ownCell.trim() : cellsBefore.length === 1;
    const charge = CHARGE_LABEL.test(label) && labelIsFirstCell && !NAMES_SUM_OR_COVER.test(l);
    const notSum = charge || SHORT_PERIOD_AFTER.test(after)
      || (n === 0 && i > 0 && PERCENT_IN_LINE.test(lines[i - 1]) && CAP_WORD_END.test(lines[i - 1].trimEnd()));
    out.push({ f, at, notSum });
  });
  return out;
}
function oneSumOnDocument(d: HouseholdDocument, docIndex: number, sf: ServerFigure, household: Household, caps: readonly { quote: string; docIndex: number }[]): string | null {
  // Where the row's own words and its maximum's, and other worked-out rows' maximums, are printed, by their stored place.
  const own: { page: number; from: number; to: number }[] = [];
  for (const q of [{ quote: sf.row.quote, doc: sf.row.docIndex }, ...(sf.cap ? [{ quote: sf.cap.quote, doc: sf.cap.docIndex }] : []), ...caps.map((c) => ({ quote: c.quote, doc: c.docIndex }))]) {
    const f = q.quote ? locateQuote(household, q.quote, q.doc) : null;
    if (f && f.docIndex === docIndex) own.push({ page: f.page, from: f.offset, to: f.end ?? f.offset + q.quote.length });
  }
  const seen = new Set<string>();
  for (const pg of d.pages) {
    const lines = pg.text.split("\n");
    let lineAt = 0;
    lines.forEach((l, i) => {
      const start = lineAt;
      lineAt += l.length + 1;
      const inOwn = (at: number) => own.some((o) => o.page === pg.page && start + at >= o.from && start + at < o.to);
      if (SUM_IN_WORDS.test(l) && !inOwn(l.search(SUM_IN_WORDS))) seen.add(`words|${l.trim().toLowerCase()}`);
      for (const { f, at, notSum } of lineFigures(lines, i)) {
        if (at < 0) { seen.add(`unplaced|${f.raw}`); continue; }
        if (inOwn(at) || notSum) continue;
        seen.add(`${f.currency}|${Math.round(f.value * 100)}`);
      }
    });
  }
  return seen.size === 1 && seen.has(`${sf.currency}|${Math.round(sf.base.value * 100)}`) ? null : "is one of several sums the document prints";
}
/** Words a sum's own line may print besides its figure on a document for one life, with the row's own words: the names of
 * the sum and of a cover. */
const SUM_LINE_WORDS = new Set(["sum", "insured", "assured", "covered", "amount", "basic", "base", "benefit", "benefits", "cover", "coverage", "plan", "policy", "the", "of", "and",
  "rm", "sgd", "myr", "usd", "gbp", "eur", "hkd", "aud", "nzd", "jumlah", "dilindungi", "diinsuranskan", "face", "value"]);
/** Why the sum's line on a one-life document could be another life's or another cover's, or null: it must print no person
 * and no word for a life, and every word of its label must be the row's own (`row`: "Total and permanent disability 100%
 * of the death sum assured" for "Death  S$450,000") or a name of a sum (SUM_LINE_WORDS). */
function sumLineIsRows(line: string, row: string, person: string, household: Household): string | null {
  const label = moneyFiguresIn(line).reduce((t, f) => t.split(f.raw).join(" "), line);
  if (SECOND_LIFE.test(label) || /\b(?:child(?:ren)?|kids?|minors?|infants?|juniors?|sons?|daughters?|adults?|seniors?|spouses?|wi(?:fe|ves)|husbands?|dependants?|dependents?|juveniles?|policy\s*holders?)\b/i.test(label)) return "names a life";
  const others = new Set(household.members.flatMap((m) => tokens(m.name)).concat(tokens(person)));
  const rowWords = new Set(tokens(row));
  const words = tokens(label);
  if (words.some((w) => others.has(w) && !rowWords.has(w))) return "names a person";
  if (words.some((w) => !rowWords.has(w) && !SUM_LINE_WORDS.has(w))) return "prints words that are not the row's own or a sum's name";
  return null;
}
/** The amount a server-worked percentage row pays, checked again from the stored pages and worked out here (TE-ACC-20261113:
 * every percentage of a person's sum insured on a family schedule was refused, because the layout rules below look for the
 * sum under a cover heading or on a page that names one life; the benefit table had already tied each row to the person's
 * own line). One general rule for any layout, insurer and currency. Shown only when all of these hold, else null and the
 * usual checks decide:
 * - the row's own printed line (with its continuation) prints the percentage;
 * - the base line is in a document linked to the person, names the person, and prints exactly one money figure: the base,
 *   in the row's currency (a bare "$" is no currency);
 * - no other line prints a different sum in that currency on a line naming the person: two sums are doubt, so no figure.
 *   When the row and the sum are in the same document, only that document's lines count; otherwise every live document
 *   of the same policy does (a superseded document never counts);
 * - a maximum is printed with its currency right after a cap word in its quoted words, in the same currency, and the row
 *   prints no cap when none is given;
 * - the amount is worked out here: the percentage of the base in cents, and the lesser of that and the maximum. */
function serverFigureChecked(sf: ServerFigure, st: ModelStatement, found: Found, household: Household, person: string, caps: readonly { quote: string; docIndex: number }[] = []): Checked | { refused: string } {
  const no = (refused: string) => ({ refused });
  if (!(sf.percent > 0) || !sf.currency || sf.currency === "$") return no("no percentage, or no currency (a bare \"$\" is none)");
  const rf = locateQuote(household, sf.row.quote, sf.row.docIndex);
  if (!rf || rf.docIndex !== sf.row.docIndex || rf.page !== sf.row.page) return no("the row's own words are not on its stored page");
  const rowText = rowWithContinuation(household.documents[rf.docIndex].pages.find((p) => p.page === rf.page)!.text, rf.offset);
  // A child's share printed in the row's cell, read again from its line: the same share and age, and nothing else in the
  // line but the row's own share (lib/benefit-table/child-limit.ts). The card's percentage is the child's share for the
  // child, the row's own for anyone else.
  const child = sf.child ? childLimitIn(rowText.replace(/\t/g, " "), sf.child.own) : null;
  // Other words about an insured child on the row's page (gate R4-H3: a note or footnote; never the row's own line and what
  // continues it, or a line naming a household member): no child share, and the row's own share only for a person whose
  // own line proves they are not a child (read again below).
  const rpage = household.documents[rf.docIndex].pages.find((p) => p.page === rf.page)!.text, rrow = rowLine(rpage, rf.offset);
  const rpages = household.documents[rf.docIndex].pages, rown = { page: rf.page, from: rrow.start, to: rrow.start + rowText.length };
  // Names as the documents print them: a preferred name is listed in brackets after it (Test engineer C1 on #527).
  const members = household.members.map((m) => baseName(m.name));
  const notes = childLimitNotes(rpages, rown, members);
  const childNote = notes.found;
  // A child's share only when nothing else in the document speaks of children or ages (gate R6-H1).
  if (child && !childShareAllowed(rpages, rown, members, { benefit: sf.child!.benefit, section: sf.child!.section }, sf.child!.others, sf.child!.sums ?? [])) return no("a child's share, but the document speaks of children or ages elsewhere");
  if ((child && childNote) || (childNote && (!sf.adult?.days.length || sf.adult.age !== notes.age))) return no("the document prints a child-limit note, and the person is not proven past its age on the days that count");
  if (sf.child && (!child || child.percent !== sf.child.percent || child.belowAge !== sf.child.belowAge
    || sf.percent !== (sf.child.status === "child" ? child.percent : sf.child.own))) return no("the row's child share, read again from its line, differs from the table's");
  const ownText = child ? withoutChildLimit(rowText, child) : rowText;
  const pcts = new Set([...ownText.matchAll(PCTS)].map((m) => Number(m[1])));
  if (!pcts.has(sf.child ? sf.child.own : sf.percent)) return no("the row's line does not print the percentage");
  // One share only: a row whose line or what continues it prints another percentage ("10% ... For an insured child, 5%"),
  // or names a kind of life, is for someone it cannot settle from the line (Critic #449 rounds 4-5).
  if (pcts.size > 1) return no("the row's line prints another percentage");
  if (/\b(?:child(?:ren)?|kids?|minors?|infants?|juniors?|sons?|daughters?|adults?|seniors?|elderly|spouses?|dependants?|dependents?)\b/i.test(ownText)) return no("the row's line names a kind of life");
  // The base: the person's own line, in a document linked to them.
  const bdoc = household.documents[sf.base.docIndex];
  if (!bdoc || unreadable(bdoc) || !bdoc.linkedPeople.some((p) => baseName(p) === person)) return no("the sum's document is not linked to the person");
  const bf = locateQuote(household, sf.base.quote, sf.base.docIndex);
  if (!bf || bf.docIndex !== sf.base.docIndex) return no("the sum's line is not in its stored document");
  const bpage = bdoc.pages.find((p) => p.page === bf.page)!;
  const at = bpage.text.slice(0, bf.offset).split("\n").length - 1;
  const line = bpage.text.split("\n")[at] ?? "";
  const who = tokens(person), have = new Set(tokens(line));
  // A line names the person only when it names no household member whose name holds theirs and more ("Wei Ling Tan" is
  // not "Wei Tan"'s line, Critic #449 F8).
  const longer = household.members.map((m) => tokens(m.name)).filter((t) => t.length > who.length && who.every((w) => t.includes(w)));
  const namesPerson = (lt: Set<string>) => who.every((w) => lt.has(w)) && !longer.some((t) => t.every((w) => lt.has(w)));
  const onLine = moneyFiguresIn(line);
  // A document printed for this person alone needs no name on the sum's own line (TE-ACC-20261114-R3 failure 4: "100% of
  // the death sum assured" was worked out on the table and refused here because "Death  S$450,000" does not repeat the
  // life assured's name). ALLOW-list, all of it or main's rule (soleLifeDocument, sumLineIsRows).
  const ownDocument = soleLifeDocument(bdoc, person, household);
  if (!namesPerson(have)) {
    if (ownDocument !== true) return no(`the sum's line does not name the person, and its document is not printed for them alone (${ownDocument})`);
    const rowWords = `${sf.row.quote}\n${st.text}`;
    const lineWhy = sumLineIsRows(line, rowWords, person, household) ?? oneSumOnDocument(bdoc, sf.base.docIndex, sf, household, caps) ?? sumLineInOwnBlock(bpage.text, at);
    if (lineWhy) return no(`the sum's line ${lineWhy}`);
  }
  if (onLine.length !== 1) return no("the sum's line prints no money figure or more than one");
  if (onLine[0].currency !== sf.currency || !sameValue(onLine[0].value, sf.base.value)) return no("the sum's line prints another figure or currency");
  // On a document for one life, the sum's line is known by its label ("Death"): the same label printing another sum is doubt.
  const labelOf = (l: string) => moneyFiguresIn(l).reduce((t, f) => t.split(f.raw).join(" "), l).toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
  const baseLabel = labelOf(line);
  // A child's share, or a row under a child-limit note, is settled only from the person's own printed line: the sum's line
  // must name them (the one-life waiver above never settles whom a child's share is for).
  if ((child || childNote) && !namesPerson(have)) return no("a child's share or a child-limit note needs the person's own named line, and the sum's line does not name them");
  // Whom the child's share is for, read again from the person's own line on the base's page.
  // The household's record of the account holder or their spouse joins it (householdLife): never an insured child, unless
  // the printed line says otherwise.
  // Members are listed as "Full Name (Preferred)" when they have a preferred name: match the name either way (Test engineer C1).
  const own = household.members.find((m) => m.name === person) ?? household.members.find((m) => m.name.replace(/\s*\([^)]*\)\s*$/, "") === person);
  const lifeAt = () => householdLife(printedLife(bpage.text.split("\n"), at, person, members), own ?? {}).life ?? null;
  const life = child ? lifeAt() : null;
  if (child && (!sf.child!.days.length || personStatus(life, child, sf.child!.days) !== sf.child!.status)) return no("whom the child's share is for is not settled by the person's own printed line");
  if (childNote && !provenAdult(lifeAt(), notes.age, sf.adult!.days).adult) return no("the person's own printed line does not prove them past the child-limit note's age");
  // Two sums for the person are doubt. When the row and the sum are printed in the same document, that document settles it
  // and only its own lines count (a renewal schedule's table and its own sums, whatever last year's schedule printed).
  // Otherwise every live document of the same policy counts (a wording's table with a sum from one of two schedules).
  const number = (d: HouseholdDocument) => (d.policyNumber ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  const rowDoc = household.documents[rf.docIndex];
  const samePolicy = (d: HouseholdDocument) => d === bdoc || d === rowDoc || (bdoc !== rowDoc && !!number(d) && (number(d) === number(bdoc) || number(d) === number(rowDoc)));
  for (const d of household.documents) {
    if (d.supersededAt || unreadable(d) || !samePolicy(d) || !d.linkedPeople.some((p) => baseName(p) === person)) continue;
    for (const pg of d.pages) for (const l of pg.text.split("\n")) {
      const figs = moneyFiguresIn(l).filter((f) => f.currency === sf.currency);
      if (figs.length !== 1 || sameValue(figs[0].value, sf.base.value)) continue;
      if (namesPerson(new Set(tokens(l)))) return no("another line naming the person prints a different sum");
      if (ownDocument === true && baseLabel && soleLifeDocument(d, person, household) === true && labelOf(l) === baseLabel) return no("another line with the sum's own label prints a different sum");
    }
  }
  // The maximum, from its own printed words; a row that prints a cap word but none was given is never worked out.
  let cap: { value: number; found: Found } | null = null;
  if (sf.cap) {
    const cdoc = household.documents[sf.cap.docIndex];
    const cf = cdoc ? locateQuote(household, sf.cap.quote, sf.cap.docIndex) : null;
    if (!cf || cf.docIndex !== sf.cap.docIndex || cf.page !== sf.cap.page) return no("the maximum's words are not on their stored page");
    const fig = moneyFiguresIn(cf.excerpt).find((f) => sameValue(f.value, sf.cap!.value));
    if (!fig || fig.currency !== sf.currency) return no("the maximum is not printed in the row's currency");
    const i = cf.excerpt.indexOf(fig.raw);
    if (!capIntroduces(cf.excerpt, i, sf.benefit)) return no("the maximum is not printed after a cap word");
    cap = { value: fig.value, found: cf };
  } else if (CAP_WORD.test(ownText) && moneyFiguresIn(rowText).some((f) => !sameValue(f.value, sf.base.value))) return no("the row prints a cap but none was given");
  if (child && (sf.cap || CAP_WORD.test(ownText) || moneyFiguresIn(ownText).length)) return no("a child's share on a row that prints a cap or a figure is not worked out");
  const worked = Math.round(sf.base.value * sf.percent) / 100;
  const capped = !!cap && worked > cap.value;
  const value = capped ? cap!.value : worked;
  if (!sameValue(value, sf.value)) return no("worked out again, the amount differs from the table's");
  const cur = currencyOf(onLine[0].raw, line, bdoc, bf.page);
  const money = (v: number) => formatMoney(cur.sign, v);
  const where = `${docLabel(household, bdoc)}, page ${bf.page}`;
  // The child's share with its printed words and what settles it: 'Grace Okafor's date of birth on page 1 is 09/04/2017.'
  // When the schedule's line printed neither, the status came from the household's own record (householdLife): say so,
  // never cite the page for it (Critic on #527, H2).
  const lifeWords = !child ? "" : life!.birth && child.belowAge != null ? `${person}'s date of birth on page ${bf.page} is ${life!.birth}`
    : life!.relationship ? `page ${bf.page} prints ${person} as "${life!.relationship}"`
    : life!.household && life!.householdBirth && life!.household !== "spouse" ? `${person}'s date of birth in your family details is ${life!.householdBirth}`
    : life!.household === "spouse" ? `${person} is recorded in your family details as your spouse`
    : life!.household === "self" ? `${person} is recorded in your family details as you`
    : life!.birth ? `${person}'s date of birth on page ${bf.page} is ${life!.birth}`
    : `page ${bf.page} prints ${person}'s line`;
  const childLine = !child ? "" : sf.child!.status === "child"
    ? `. The policy (page ${rf.page}) says: "${child.words.replace(/[.;]+$/, "")}", and ${lifeWords}`
    : `. The policy (page ${rf.page}) pays ${child.percent}% for ${childCase(child)}, which ${person} is not: ${lifeWords}`;
  const basis = `${sf.percent}% of ${person}'s sum insured of ${money(sf.base.value)} (${where})${childLine}${capped ? ` is ${money(worked)}, more than the most it pays, so up to ${money(cap!.value)} (page ${cap!.found.page})` : cap ? `, within its maximum of ${money(cap.value)}` : ""}`;
  return { s: { ...st, kind: "amount", percentOf: null, alternativeGroup: st.alternativeGroup }, found, person, note: null, whole: basis + timesLine(sf, household, cap, money),
    amount: { value, text: (capped ? "Up to " : "") + money(value), currencyResolved: cur.resolved, illustration: true } };
}
/** A named note's multiple as a condition beside the card's single amount, in the note's own printed words ('. Note (a) on
 * page 2 says: "a compound fracture is paid at double ...". If that applies, this pays £800 (double), within the £1,500
 * maximum'; above the maximum: 'If that applies, double would be £3,200, but the most it pays is £1,500'). Read
 * again from the note's stored page in the row's document and checked as the row step does (one plain multiple of this
 * row's own case, lib/benefit-table/multiplier.ts noteMultiple); the multiplied share is never past the printed maximum,
 * and above it only when the note keeps that maximum. It is true whoever the case is, so the household's words are not
 * read (PR #472 round 7). "" when any check fails: the card is then as it is with no note named. */
function timesLine(sf: ServerFigure, household: Household, cap: { value: number; found: Found } | null, money: (v: number) => string): string {
  if (!sf.times) return "";
  const tf = locateQuote(household, sf.times.quote, sf.times.docIndex);
  if (!tf || tf.docIndex !== sf.row.docIndex || tf.page !== sf.times.page) return "";
  const d = noteMultiple(sf.times.quote, { own: sf.times.own, section: sf.times.section, cap: cap?.value ?? null, others: sf.times.others,
    docNames: sf.times.docNames, perDay: sf.times.perDay });
  if (!d || Math.abs(d.times - sf.times.times) > 1e-9) return "";
  const worked = Math.round(sf.base.value * sf.percent * d.times) / 100;
  if (cap && worked > cap.value + 0.005 && !keepsCapIn(sf.times.quote, cap.value)) return "";
  // A fraction of a share already above the maximum: whether it is taken of the share or of what is paid is not said.
  if (d.times < 1 && cap && Math.round(sf.base.value * sf.percent) / 100 > cap.value + 0.005) return "";
  const capped = !!cap && worked > cap.value;
  // The note by its own printed label when it has one ("Note (a) on page 2 says"), else by the page.
  const label = /^\s*(note\s*(?:\([a-z0-9]+\)|[a-z0-9]+\b)?)\s*[:.-]\s*/i.exec(sf.times.quote);
  const words = sf.times.quote.slice(label ? label[0].length : 0).trim().replace(/[.;]+$/, "");
  const says = label ? `${label[1].replace(/^note/i, "Note")} on page ${tf.page} says` : `The policy (page ${tf.page}) says`;
  const times = d.words;
  // The answer first: "this pays £1,500 (double would be £2,000, more than the £1,500 maximum)", "this pays £800
  // (double)", "this pays half: £200".
  return `. ${says}: "${words}". If that applies, ${capped ? `this pays ${money(cap!.value)} (${times} would be ${money(worked)}, more than the ${money(cap!.value)} maximum)`
    : d.times < 1 ? `this pays ${times}: ${money(worked)}` : `this pays ${money(worked)} (${times})`}`;
}
/** The cover a row's percentage is of, by name ("20% of the Critical Illness sum assured" -> ["critical", "illness"]); empty
 * when the row says only "of (the) Sum Assured". */
function coverOfPercent(rowText: string): string[] {
  const m = /\d+(?:\.\d+)?\s*%\s*of\s+(?:the\s+|your\s+|its\s+)?((?:[A-Za-z]+\s+){0,5}?)(?:sum\s+(?:assured|insured|covered)|amount\s+of\s+cover)\b/i.exec(rowText);
  return m ? tokens(m[1]).filter((w) => !COVER_FILLER.has(w)) : [];
}
const sameWords = (a: string[], b: string[]) => a.length === b.length && a.every((w) => b.includes(w));
const COVER_FILLER = new Set(["cover", "benefit", "benefits", "plan", "basic", "the", "of", "and", "rider"]);
/** A row that pays a percentage of a sum with a cap printed on the row ("25% of Sum Assured per claim, maximum RM 50,000 per
 * claim"): its one percentage, or null. A plain amount card quoting that cap is held to the same lesser-of rule. */
function percentOfRow(rowText: string): number | null {
  const pcts = new Set([...rowText.matchAll(PCTS)].map((m) => Number(m[1])));
  if (pcts.size !== 1) return null;
  if (!/\d\s*%\s*of\s+(?:the\s+|your\s+|its\s+)?(?:[A-Za-z]+\s+){0,5}?(?:sum\s+(?:assured|insured|covered)|amount\s+of\s+cover|cover\s+amount|benefit\s+amount|face\s+amount|insured\s+amount)\b/i.test(rowText)) return null;
  return [...pcts][0];
}
const SUM_WORDS = /\b(?:sum\s+(?:assured|insured|covered)|amount\s+of\s+cover|cover\s+amount|coverage\s+amount|benefit\s+amount|face\s+amount|insured\s+amount)\b/i;
const CAP_WORD = /\b(?:up\s+to|maximum|max\.?|not\s+exceeding|limited\s+to|capped\s+at)\b/i;
/** Where a 100% statement's quoted sum insured is the person's own for the policy the wording is from, or null. The base
 * is printed with its currency, or on a page that settles it (plainAmount checks that), and:
 * - it is in the same document as the wording, or in a document with the same policy number;
 * - its page names no other household member and no other insured person (otherLife);
 * - its line names the person, or names nobody on a page that names them (a one-life schedule prints the name once, as
 *   "Life Assured : ...", not on the sum insured's line);
 * - its page prints exactly one benefit amount, of any size, so it is not another cover's (TE #103 A3, Critic R127-1);
 * - it is printed with the name of the benefit the wording is headed by (R127-1);
 * - it is a sum insured (its lines or the table heading above say "sum insured" or "sum assured"), not a limit or an
 *   expense amount (TE #103 A10b), and its lines print nothing but the heading's benefit words, "sum insured" and the
 *   amount (A10c). */
/** Whether the household put two documents into one policy folder for this person (sql/policy-folders.sql): both are in
 * the same folder, that folder is for this person, neither is a superseded copy, and they do not print two different
 * policy numbers (a document put in the wrong folder is not joined on the folder's word alone). A folder for someone else,
 * or two folders, is not the same policy. Every other check (the base line names the person, prints the cover's sum)
 * still applies. */
function sameFolder(household: Household, a: HouseholdDocument, b: HouseholdDocument, person: string): boolean {
  if (a.supersededAt || b.supersededAt) return false;
  const number = (d: HouseholdDocument) => (d.policyNumber ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (number(a) && number(b) && number(a) !== number(b)) return false;
  return (household.folders ?? []).some((f) => f.documents.includes(a.policyId) && f.documents.includes(b.policyId) &&
    f.people.some((p) => baseName(p) === baseName(person)));
}
function wholeSumInsured(st: ModelStatement, wording: Found, household: Household, person: string, serverWords: ReadonlySet<string> = new Set()): Found | null {
  const po = st.percentOf!;
  if (!po.baseQuote) return null;
  const preferred = po.baseDocument ? Number(/^D(\d+)$/i.exec(po.baseDocument.trim())?.[1] ?? NaN) - 1 : null;
  const bf = locateQuote(household, po.baseQuote, Number.isFinite(preferred) ? preferred : null);
  if (!bf) return null;
  const wdoc = household.documents[wording.docIndex], bdoc = household.documents[bf.docIndex];
  const number = (d: HouseholdDocument) => (d.policyNumber ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  const samePolicy = bf.docIndex === wording.docIndex || !!(number(wdoc) && number(wdoc) === number(bdoc)) || sameFolder(household, wdoc, bdoc, person);
  if (samePolicy && quotedLineIsWhole(bf, wording, household, person)) return bf;
  // Otherwise the plan's own Sum Assured cell, in the wording's document or the base's (when it is the same policy).
  const want = moneyFiguresIn(po.baseAmount)[0]?.value ?? numbersIn(po.baseAmount)[0];
  if (want == null) return null;
  // Words a plan row's name may print besides the benefit's: the product's name as the app read it (the document's own
  // record, or the server's label for a table row; never the model's words).
  // A rider's words in the product's name ("... II with Early Critical Illness Rider") are not the plan's (TE #104 P2).
  const product = [wdoc, ...(samePolicy ? [bdoc] : [])].flatMap((d) => tokens((d.productName ?? "").split(RIDER_PART)[0]));
  return planSumAssured(household, [wording.docIndex, ...(samePolicy && bf.docIndex !== wording.docIndex ? [bf.docIndex] : [])], wording, person, want,
    new Set([...product, ...(serverWords.has(st.text) ? tokens(st.text) : [])]));
}
/** A policy schedule's plan table: a header line with exactly one "Sum Assured" (or "Sum Insured") column, which may be
 * printed over two lines ("Sum" above "Assured/"), and the first row under it, with as many cells: the basic plan, whose
 * sum assured is "the Sum Assured" its wording pays a percentage of. Only the header's own continuation lines (each with
 * a tab) may come between the header and the row: an amount, or a line with no tab (a row's name printed above its cells,
 * "Early" over "Critical Illness\t50,000.00"), makes it no first row (TE #104 P1). A rider's row is never the plan's. The row's name is its first cell and the lines right after it that continue the
 * name ("Comprehensive Critical" / "Illness Benefit"). */
const SA_HEAD = /^\s*sum\s*(?:assured|insured|covered)\b/i;
const RIDER_PART = /\b(?:with|riders?|plus|supplementary|add-?ons?)\b|[+&]/i;
const SA_CELL = new RegExp(String.raw`^${MONEY_SIGN}?\s?(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+\.\d{2})$`);
function planRow(lines: string[], i: number): { name: string; value: number; line: string } | null {
  const cells = lines[i].split("\t").map((c) => c.trim());
  if (cells.length < 2 || !/[A-Za-z]/.test(cells[0]) || /\d/.test(cells[0])) return null;
  for (let j = i - 1; j >= Math.max(0, i - 8); j--) {
    if (AMOUNT.test(lines[j]) || !/\t/.test(lines[j])) return null;
    const head = lines[j].split("\t").map((c) => c.trim());
    if (head.length !== cells.length) continue;
    const k = head.flatMap((c, n) => SA_HEAD.test(c) || (/^sum$/i.test(c) && /^\s*(?:assured|insured|covered)\b/i.test(lines[j + 1] ?? "")) ? [n] : []);
    if (k.length !== 1 || k[0] === 0) return null;
    const cell = SA_CELL.exec(cells[k[0]]);
    if (!cell) return null;
    let name = cells[0];
    for (const l of lines.slice(i + 1, i + 3)) { if (!l.trim() || /\t|\d/.test(l)) break; name += ` ${l.trim()}`; }
    if (RIDER_PART.test(name)) return null;
    return { name, value: Number(cell[1].replace(/,/g, "")), line: lines[i] };
  }
  return null;
}
/** The person's sum assured for the plan a 100% wording is from, read from the plan table's Sum Assured cell (planRow) in
 * the given documents (release-set A3: "Comprehensive Critical	300,000.00	269.05 ..." under "Sum / Assured/"). Taken
 * only when every such row says the same:
 * - its page names the person and no other life;
 * - its name prints every word of the benefit the wording is headed by ("critical illness"), and no other word but the
 *   product's own name (`allowed`): "Personal Accident Hospital Income" is another benefit (TE #103 A10c);
 * - its line prints no limit, expense or "per" word;
 * - its cell is the sum the row step worked the 100% out on (`want`), and no other such row prints another sum.
 * Fail-safe: anything else is null and the percentage stays a fact. */
function planSumAssured(household: Household, docs: number[], wording: Found, person: string, want: number, allowed: Set<string>): Found | null {
  const name = headingWords(household, wording);
  if (!name.length) return null;
  const people = household.members.map((m) => m.name.replace(/\s*\(.*\)\s*$/, ""));
  const hits: { found: Found; value: number }[] = [];
  for (const di of docs) for (const page of household.documents[di].pages) {
    const printed = printedIn(household.documents[di], person, people);
    if (!nameOnPage(printed, page.text) || otherLife(page.text, printed, people)) continue;
    const lines = page.text.split("\n");
    let at = 0;
    lines.forEach((l, i) => {
      const start = at; at += l.length + 1;
      if (!/\t/.test(l)) return;
      const row = planRow(lines, i);
      if (!row) return;
      const words = tokens(row.name);
      if (!name.every((w) => words.includes(w)) || words.some((w) => !name.includes(w) && !allowed.has(w) && !HEADING_STOP.has(w))) return;
      if (/\b(?:limits?|up\s+to|max(?:imum)?|expenses?|per\s+(?:claim|day|event|visit|trip|accident|incident))\b/i.test(row.line)) return;
      hits.push({ found: { docIndex: di, page: page.page, excerpt: row.line.trim().replace(/[ \t]+/g, " "), offset: start + (l.length - l.trimStart().length) }, value: row.value });
    });
  }
  if (!hits.length || hits.some((h) => !sameValue(h.value, want))) return null;
  return hits[0].found;
}
/** The quoted base line itself is the person's whole sum insured for this policy (the checks listed on wholeSumInsured). */
function quotedLineIsWhole(bf: Found, wording: Found, household: Household, person: string): boolean {
  const bdoc = household.documents[bf.docIndex];
  const page = bdoc.pages.find((p) => p.page === bf.page);
  if (!page) return false;
  const people = household.members.map((m) => m.name.replace(/\s*\(.*\)\s*$/, ""));
  const printed = printedIn(bdoc, person, people);
  if (otherLife(page.text, printed, people)) return false;
  // The base line names the person, or names nobody on a page about them alone (a one-life schedule's "Life Assured : ...").
  const lines = page.text.split("\n");
  const line = lines[page.text.slice(0, bf.offset).split("\n").length - 1] ?? "";
  if (!nameOnPage(printed, line) && !(nameOnPage(printed, page.text) && !people.some((n) => nameOnPage(n, line)))) return false;
  // Exactly one benefit-amount line on the page, of any size ("Death Benefit 5,000.00" counts as much as "300,000.00"); a
  // premium, total, discount or tax line is not a benefit amount. Two lines cannot say which one the 100% is of (Critic R127-1).
  const amountLines = lines.filter((l) => AMOUNT.test(l) && !NOT_BENEFIT_AMOUNT.test(l));
  if (amountLines.length !== 1) return false;
  // The base's lines (with the line either side, where a wrapped name continues) name the benefit the wording is headed by.
  const name = headingWords(household, wording);
  const at = page.text.slice(0, bf.offset).split("\n").length - 1;
  const near = new Set(tokens(lines.slice(Math.max(0, at - 1), at + bf.excerpt.split("\n").length + 1).join(" ")));
  if (!name.length || !name.every((w) => near.has(w))) return false;
  // It is a sum insured: its lines, or the table heading just above them ("Sum Assured / ..."), say so, and its lines are
  // not a limit or an expense amount ("Medical Expenses limit S$15,000", TE #103 A10b).
  const own = lines.slice(at, at + bf.excerpt.split("\n").length).join("\n");
  if (/\b(?:limits?|up\s+to|max(?:imum)?|expenses?|per\s+(?:claim|day|event|visit|trip|accident|incident))\b/i.test(own)) return false;
  if (!/\bsum\s+(?:insured|assured|covered)\b/i.test(lines.slice(Math.max(0, at - 10), at + bf.excerpt.split("\n").length).join("\n"))) return false;
  // Fail-safe: once the heading's benefit words, "sum insured" or "sum assured", the amount and its currency are taken out,
  // nothing may be left on the base's lines. Any other word ("Hospital Income", a plan code, another column's figure) may
  // make it another benefit's amount, so it is refused (TE #103 A10c).
  const rest = own.replace(/\bsum\s+(?:insured|assured|covered)\b/gi, " ").replace(new RegExp(String.raw`${MONEY_SIGN}?\s*\d[\d,]*(?:\.\d+)?`, "gi"), " ").replace(new RegExp(String.raw`(?<![A-Za-z])(?:SGD|USD|MYR|HKD|AUD|NZD|EUR|GBP)(?![A-Za-z])`, "gi"), " ");
  if (tokens(rest).some((w) => !name.includes(w) && !HEADING_STOP.has(w)) || /\d/.test(rest)) return false;
  return true;
}
/** A printed amount: a figure with thousands separators or two decimals (not a phone number, code or count). */
const AMOUNT = /(?<![\w.])\d{1,3}(?:,\d{3})+(?:\.\d{2})?(?![\d,])|(?<![\w.,])\d+\.\d{2}(?![\d])/;
const NOT_BENEFIT_AMOUNT = /\b(?:premiums?|instalments?|installments?|total|discount|gst|tax|fees?|charges?|payable\s+for\s+advice)\b/i;
const HEADING_STOP = new Set(["benefit", "benefits", "the", "of", "and", "for", "on", "a", "an", "to", "in"]);
/** The name words of the heading above the quoted wording ("2.2. Critical Illness Benefit" gives critical, illness), from
 * the nearest line above it that is a numbered heading or in capitals. Empty when there is none (refused, fail-safe). */
function headingWords(household: Household, found: Found): string[] {
  const page = household.documents[found.docIndex].pages.find((p) => p.page === found.page);
  if (!page) return [];
  const above = page.text.slice(0, found.offset).split("\n").reverse();
  for (const l of above) {
    const t = l.trim();
    const numbered = /^(?:\d+(?:\.\d+)*\.?|[A-Z]\.)[ \t]+([A-Za-z][A-Za-z &'()/-]{2,60})$/.exec(t);
    const capitals = !numbered && /^[A-Z][A-Z &'()/-]{2,60}$/.test(t) ? t : null;
    const heading = numbered?.[1] ?? capitals;
    if (heading) return tokens(heading).filter((w) => !HEADING_STOP.has(w));
  }
  return [];
}
/** Whether the quoted wording, with the lines that continue its row, limits the amount: a cap or limit word, or any money
 * figure ("100% of the Sum Insured, up to S$400,000"), or a line above it on its page prints a sum insured or limit with a
 * figure. Fail-safe: such wording is never read as the whole sum insured. */
function limitedWords(household: Household, found: Found): boolean {
  const page = household.documents[found.docIndex].pages.find((p) => p.page === found.page);
  const words = `${page ? rowWithContinuation(page.text, found.offset) : ""}\n${found.excerpt}`;
  // A table above that prints its own base ("Accidental Medical Expenses (Sum Insured S$5,000)", "% of S$5,000") has
  // settled what its 100% is of (Critic R126-1).
  const above = page ? page.text.slice(0, found.offset).split("\n") : [];
  if (above.some((l) => /\b(?:sum\s+(?:insured|assured)|benefit\s+limit|limit|%\s*of)\b/i.test(l) && moneyFiguresIn(l).length > 0)) return true;
  return moneyFiguresIn(words).length > 0 || /\b(?:up\s+to|limits?|limited|max(?:imum)?|whichever|less(?:er)?|greater|caps?|capped|exceed(?:s|ing)?|reduc\w*|minus|less\s+any|deduct\w*|pro-?rat\w*|proportion\w*|exclud\w*|net\s+of|aggregate\w*|balance|instalments?|advance)\b/i.test(words);
}
/** The amount a statement may show, or why it may not. An amount is a currency-signed figure printed in the quote, or a
 * percentage the quote prints of the sum its own table heading prints on the same page. A percentage of the sum insured is
 * never multiplied: the documents do not tie a benefit row to one of a person's sums insured, so the percentage is shown as
 * a fact and the sum insured as its own printed amount. */
function checkAmount(st: ModelStatement, quoted: Found, household: Household, person: string | null): AmountCheck {
  if (st.percentOf && st.percentOf.percent > 0) {
    const pct = st.percentOf.percent;
    // The percentage must be the row's own compensation figure: printed on the row's line (the first quoted words), and the
    // last percentage on it, since a row label can print thresholds ("Equals to or greater than 8%	100%", R55-1). A quote of
    // the table's heading or wording is read as the one row it means, when exactly one fits (rowFor).
    const ownPcts = (f: Found) => [...rowLine(household.documents[f.docIndex].pages.find((p) => p.page === f.page)!.text, f.offset).text.matchAll(PCTS)].map((m) => Number(m[1]));
    let found = quoted;
    // A quote that opens on a footnote mark printed on its own line above the row ("#" / "Arm , Elbow, Wrist or Ribs	25%",
    // live 17 Nov C4) is that row: the mark is read past, inside the quote only, when nothing but marks stands before it.
    const marked = ownPcts(found).length ? null : pastMarkLines(household, found);
    if (marked && ownPcts(marked).at(-1) === pct) found = marked;
    if (ownPcts(found).at(-1) !== pct) {
      const row = ownPcts(found).length ? null : rowFor(st, quoted, household);
      if (!row) return { ok: false, why: NOT_ROW_FIGURE };
      found = row;
    }
    const r = percentAmount(st, found, household, person);
    return { ...r, found };
  }
  return plainAmount(st, quoted, household);
}
/** A line that is only footnote or reference marks ("#", "*", "^", "**", "†"): no letter, digit or percentage. */
const MARK_LINE = /^[ \t]*[#*^†‡§¶]+[ \t]*$/;
/** The quote read from its first line that is not only marks, when the quote opens on one or more mark-only lines and goes on
 * past them on the same page. Null when it does not open on a mark line, or nothing of the quote follows the marks. */
function pastMarkLines(household: Household, found: Found): Found | null {
  const page = household.documents[found.docIndex]?.pages.find((p) => p.page === found.page);
  if (!page || found.end == null) return null;
  let start = rowLine(page.text, found.offset).start, skipped = false;
  for (;;) {
    const nl = page.text.indexOf("\n", start);
    const line = page.text.slice(start, nl < 0 ? undefined : nl);
    if (!MARK_LINE.test(line)) break;
    if (nl < 0) return null;
    // The mark must be the quote's own first words, and the quote must go on past its line.
    if (nl + 1 >= found.end) return null;
    start = nl + 1; skipped = true;
  }
  if (!skipped || start < found.offset) return null;
  const lead = page.text.slice(start).length - page.text.slice(start).trimStart().length;
  const offset = start + lead;
  if (offset >= found.end) return null;
  return { docIndex: found.docIndex, page: found.page, excerpt: page.text.slice(offset, found.end).replace(/[ \t]+/g, " ").trim(), offset, end: found.end };
}
function percentAmount(st: ModelStatement, found: Found, household: Household, person: string | null): AmountCheck {
  const doc = household.documents[found.docIndex];
  {
    const pct = st.percentOf!.percent;
    const page = doc.pages.find((p) => p.page === found.page)!;
    const printed = rowBase(page.text, found.offset);
    if (printed === "sum_insured") {
      const b = sumInsuredBase(st, found, household, person);
      if (!b.ok) return { ok: false, why: b.why, asFact: true, baseUnknown: true };
      const cur = currencyOf(b.raw, b.base.found.excerpt, household.documents[b.base.found.docIndex], b.base.found.page);
      const value = Math.round(b.value * pct) / 100;
      return { ok: true, amount: { value, text: formatMoney(cur.sign, value), currencyResolved: cur.resolved, illustration: true }, base: b.base };
    }
    const base = moneyFiguresIn(st.percentOf!.baseAmount)[0]?.value ?? numbersIn(st.percentOf!.baseAmount)[0];
    if (!printed) return { ok: false, why: NO_PRINTED_BASE, baseUnknown: true };
    if (base == null || !sameValue(printed.value, base)) return { ok: false, why: "the sum is not the one this row's table is a percentage of", baseUnknown: true };
    const cur = currencyOf(printed.raw, page.text, doc, page.page);
    const value = Math.round(base * pct) / 100;
    return { ok: true, amount: { value, text: formatMoney(cur.sign, value), currencyResolved: cur.resolved, illustration: true } };
  }
}
/** A term or a plan word straight before the figure ("Plan 3", "Policy Term 20", "Plan No. 4"), when the figure is printed
 * as a plain whole number (no thousands separator): "Harbour Flexi Plan  100,000.00" is the plan's sum. */
const TERM_OR_PLAN_BEFORE = /\b(?:term|plans?)(?:\s*\((?:years?|yrs?|months?)\))?(?:\s+(?:no\.?|number|code|#))?\s*[:\-]?\s*$/i;
/** The household's own currency for a figure on this page of this document, as the document reading decides it
 * (lib/documents/household-currency householdCurrencyPages): null unless the household chose one and nothing the document
 * or its other documents of the same policy print names another currency. */
function householdCurrencyFor(household: Household, doc: HouseholdDocument, page: number, value: number, person: string | null): string | null {
  // Only on a page where the stored reading already gave a figure the household's currency from the setting: the same
  // decision Home made at upload, which also weighed the currencies the page image names and the related documents of every
  // policy number the reading found (Critic #546 HIGH-1: page text alone can lose an "RM" the image check confirmed).
  // And only for the very figure Home shows that way, for the same person: a bare figure is held to its person by the
  // document, not the line, so on a page with more than one insured person (named in the household or not, in any
  // wording) the figure must be the one Home gave this person (TE #546 W1, W1b).
  if (!household.currency) return null;
  const same = (doc.settingCurrencyFigures ?? []).filter((f) => f.page === page && sameValue(f.amount, value));
  const whose = new Set(same.map((f) => baseName(f.person)));
  if (!same.length || (person ? !whose.has(baseName(person)) : whose.size !== 1)) return null;
  const key = (n: string | null | undefined) => String(n ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const related = key(doc.policyNumber) ? household.documents.filter((o) => o !== doc && !o.supersededAt && key(o.policyNumber) === key(doc.policyNumber)).flatMap((o) => o.pages.map((p) => p.text)) : [];
  // A page that could not be read may print another currency: it is not known, so it blocks the fill (unknownPage).
  const pages = [...doc.pages.map((p) => ({ pageNumber: p.page, text: p.text })), ...(doc.unreadablePages ?? []).map((n) => ({ pageNumber: n, text: "", unreadable: true }))];
  return householdCurrencyPages(pages, household.currency, related).get(page)?.code ?? null;
}
/** A cover's status cell, which stands between its name and its sum on many schedules. */
const STATUS_CELL = /^(?:in\s*force|active|lapsed|manual\s+lapse|paid[\s-]*up|premium\s+paying|premium\s+holiday|matured|terminated|surrendered|reinstated|current|valid)$/i;
/** A cell that is a term or a plan number, not a cover's name: "Term", "Premium Term", "Policy Term (Years)", "Plan",
 * "Plan No.", "Plan Type". */
const TERM_OR_PLAN_CELL = /^(?:(?:premium|policy|benefit|cover(?:age)?|payment|contract|payout)\s+)?(?:term|plans?)(?:\s*\((?:years?|yrs?|months?)\)|\s+in\s+(?:years|months)|\s+(?:no\.?|number|code|type|#))?\.?$/i;
/** Whether every printing of `value` in `text` is part of a rule for paying a large claim in parts, never an amount of cover
 * (live 18 Nov, a group policy's TPD terms: "If the sum payable in respect of a valid claim is above S$200,000, the Company
 * will first pay a lump sum of S$200,000 and pay the balance in three (3) equal annual instalments."). Such a figure is
 * - the threshold of a condition ("if / where / when ... is above", "claims of more than", "exceeds", "in excess of"), with
 *   no negation between the condition and the figure: a cap ("shall not at any time exceed S$3,000", "cannot be more
 *   than") is never one (Critic on #545, NEW-HIGH); or
 * - the first part paid before the rest ("first pay a lump sum of", "the first S$200,000", "S$200,000 upfront /
 *   immediately / first / at once / in a lump sum");
 * and the figure's own sentence, or a next sentence that opens by referring back to the rest ("The balance ...", "Any
 * amount above that ..."), pays that rest in instalments or yearly / monthly payments or payouts, never the premium's. The figure says how a benefit is paid, not how
 * much it is, so it is never an amount. */
const SCHEDULE_CONDITION = /\b(?:if|where|when(?:ever)?|in\s+the\s+event|claims?\s+(?:of|that|which)|any\s+claim\s+(?:of|that|which))\b(?![^.;,:]*\b(?:not|never|no|cannot)\b|[^.;,:]*n't\b)[^.;,:]{0,100}\b(?:above|over|exceeds?|exceeding|more\s+than|greater\s+than|in\s+excess\s+of)\s*$/i;
const SCHEDULE_FIRST = /\b(?:(?:first|initial(?:ly)?)\b[^.;]{0,40}\blump[\s-]+sum(?:\s+payment)?\s+(?:of\s+)?|the\s+first\s+)$/i;
const SCHEDULE_FIRST_AFTER = /^\s*(?:(?:will\s+be|shall\s+be|is|are)\s+)?(?:(?:paid|payable)\s+)?(?:first|initially|up\s*front|immediately|at\s+once|(?:as\s+|in\s+)(?:a|one)\s+lump[\s-]+sum)\b/i;
const SCHEDULE_REST = /\b(?:instal+ments?|(?:annual|monthly|yearly|quarterly|half[\s-]?yearly|equal|regular)\s+(?:payments|payouts|amounts))\b/i;
const SCHEDULE_BALANCE = /\b(?:balance|remaining\s+(?:amount|sum|benefit)|remainder|rest\s+of\s+the|any\s+(?:amount|sum)\s+(?:above|over|in\s+excess\s+of)\s+(?:that|this|it))\b/i;
/** A sentence that opens by referring back to what is left: "The balance ...", "Any amount above that ...", "The remainder". */
const SCHEDULE_BALANCE_START = /^\s*(?:the\s+(?:balance|remainder|remaining\s+(?:amount|sum|benefit))|any\s+(?:amount|sum|balance)\s+(?:above|over|in\s+excess\s+of)\s+(?:that|this|it)|any\s+balance)\b/i;
export function scheduleFigure(text: string, value: number): boolean {
  const flat = text.normalize("NFKC").replace(/\s+/g, " ");
  const at = [...flat.matchAll(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,])|(?<![\d.,])\d+(?:\.\d+)?(?![\d.,]*\d)/g)].filter((m) => Math.abs(Number(m[0].replace(/,/g, "")) - value) < 0.005);
  if (!at.length) return false;
  const END = /[.;](?:\s|$)/g;
  const endFrom = (i: number) => { END.lastIndex = i; const e = END.exec(flat); return e ? e.index + 1 : flat.length; };
  return at.every((m) => {
    const start = Math.max(flat.slice(0, m.index).search(/[^.;]*$/), 0);
    const after = m.index! + m[0].length;
    const own = flat.slice(start, endFrom(after));
    const nextStart = start + own.length;
    const next = flat.slice(nextStart, endFrom(nextStart + 1));
    // The rest of the payment is named where the figure's own sentence pays it, or in the next sentence only when that
    // sentence opens by referring back ("The balance will be paid in ... instalments", "Any amount above that is paid in
    // instalments"). A neighbouring benefit's or the premium's instalments never count (Critic on #545 re-check: a lump
    // sum death benefit beside an income rider or monthly premiums kept its figure).
    const rest = (t: string) => SCHEDULE_REST.test(t) && SCHEDULE_BALANCE.test(t) && !/\b(?:premiums?|contributions?)\b/i.test(t);
    if (!(rest(own) || (SCHEDULE_BALANCE_START.test(next) && rest(next)))) return false;
    const lead = flat.slice(start, m.index).replace(/(?:[A-Z]{1,3}\$|RM|SGD|USD|MYR|HKD|GBP|EUR|AUD|£|€|\$)\s*$/i, "");
    return SCHEDULE_CONDITION.test(lead) || SCHEDULE_FIRST.test(lead) || SCHEDULE_FIRST_AFTER.test(flat.slice(after));
  });
}
const SCALE_SIGN = String.raw`(?:(?:s|us|a|hk)?\$|rm|sgd|usd|myr)`;
/** A scale as a table prints it: "S$'000", "in thousands", "in units of 1,000", "S$ million". Never a scale word alone. */
const SCALE_AS_UNIT = String.raw`(?:${SCALE_SIGN}\s?(?:['\u2018\u2019${"`"}]?\s?0{3}s?|thousands?|millions?|mil|mn|mio|m|k)(?![-\w,.]*\w)|${SCALE_SIGN}?\s?1,?0{3}(?:,0{3})?\s?['\u2019]?s\b(?!\s+of)|(?:\bin\s+)?\bmultiples\s+of\s+(?:${SCALE_SIGN}\s?)?10{0,2},?0{3}(?![\w,.]*\w)|['\u2018\u2019${"`"}]0{3}s?\b|\b0{3}s\b|\bin\s+(?:(?:units?|multiples)\s+of\s+)?(?:one\s+|${SCALE_SIGN}\s?)?(?:thousands?|millions?|hundreds?|mil|mn|mio|['\u2018\u2019${"`"}]?0{3}s?|1[, ]?0{3}(?:[, ]0{3})?(?:['\u2019]?s)?|1\s(?:thousand|million))(?![\w,.]*\w))`;
/** A name that says its figures are in thousands or millions: "Limit ('000)", "Sum insured (S$ mil)", "Surgery (in thousands)". */
const SCALED_NAME = new RegExp(String.raw`(?:${SCALE_AS_UNIT})(?!\s+of\s+(?!(?:singapore|us|malaysian)?\s*(?:dollars?|ringgit)))|\(\s*(?:${SCALE_SIGN}\s?)?(?:thousands?|millions?|hundreds?|mil|mn|mio)\s*\)`, "i"), IN_K = /\(\s*(?:in\s+)?k\s*\)/;
const scaledName = (t: string) => SCALED_NAME.test(t) || IN_K.test(t);
/** A line that is a note on a table's scale, in one of the few ways a page prints it ("Figures in S$'000", "(in thousands)",
 * "Unit: 1,000", "000s omitted", "All limits below are in thousands of Singapore dollars."). The tail of a sentence broken over
 * lines ("... can cost / thousands of dollars.") is none (Test engineer, rounds 18-22). */
const SCALE_NOTE = new RegExp(String.raw`^\W*?(?:notes?\s*:?\s+)?(?:(?:(?:all|the)\s+)*(?:figures|amounts|sums(?:\s+(?:insured|assured))?|sum\s+(?:insured|assured)\s+(?:figures|amounts)|limits|benefits|values|premiums|money)\s*:?\s*(?:(?:below|above|shown|stated|here|in\s+(?:this|the)\s+(?:table|schedule|section|illustration)(?:\s+below)?)\s+)*(?:(?:is|are)\s+)?(?:(?:shown|stated|expressed|quoted|given|printed)\s+)?|(?:expressed|stated|shown)\s+|(?:unit|currency)\s*:\s*(?:in\s+)?)?(?:${SCALE_AS_UNIT}|(?<=unit\s*:\s*)thousands?|(?<=unit\s*:\s*)(?:${SCALE_SIGN}\s?)?1,?0{3}(?:,0{3})?)(?:\s+(?:of\s+)?\(?(?:(?:singapore|us|malaysian)?\s*(?:dollars?|ringgit)|${SCALE_SIGN})\)?)?(?:\s+omitted|[\s,]+(?:unless|except|and\s+are|per\s+policy)\b.*)?\W*$`, "i");
/** A scale alone on its line, in small letters as a caption prints it. */
const SCALE_ALONE = /^\W*(?:one thousand|thousands|mio)\W*$/;
/** A table's title that gives its scale: "Schedule of benefits (S$'000)". */
const SCALED_TITLE = new RegExp(String.raw`^[^\t:.\d]*\(\s*(?:in\s+)?(?:${SCALE_SIGN}\s?)?(?:['\u2018\u2019${"`"}]0{3}s?|thousands?|millions?)\s*\)\W*$`, "i");
/** The same in other words, where the whole line is made of words such a note uses: "Sum insured in S$'000", "Table 1: Benefits
 * (S$'000)", "All limits are per year and in thousands of Singapore dollars" (Critic, PR 1521). One word more and it may be
 * about something else: "Benefits in thousands of clinics", "Amounts are in dollars, not in thousands". A printed "S$ 1,000" may
 * be the sum itself, so it is none here. */
const SCALE_WORDS = new RegExp(String.raw`(?:${SCALE_SIGN}\s?)?['\u2018\u2019${"`"}]0{3}s?\b|\bin\s+(?:${SCALE_SIGN}\s?)?(?:thousands|millions)\b|\(\s*(?:${SCALE_SIGN}\s?)?(?:thousands|millions)\s*\)|(?<=^\W*units?\s*:\s*)(?:thousands|millions)\b`, "gi");
const NOTE_FIGURE = /\b(?:limits?|amounts?|figures|sums?\s+(?:insured|assured)|benefits?|coverage|schedule|currency|units?)\b/i;
const NOTE_WORD = /^(?:please|note|notes|that|all|the|these|figures|amounts?|sums?|insured|assured|limits?|benefits?|coverage|cover|schedule|table|currency|units?|values|dollar|dollars|singapore|malaysian|us|ringgit|sgd|usd|myr|s|rm|is|are|shown|stated|expressed|quoted|given|printed|below|above|here|of|in|and|per|person|year|policy|insurance|maximum|section|part|\d{1,2}|[a-d])$/i;
const saysScale = (line: string) => {
  const rest = line.replace(SCALE_WORDS, " ");
  return rest !== line && NOTE_FIGURE.test(rest) && (rest.match(/[a-z]+|\d[\d,.]*\d|\d/gi) ?? []).every((w) => NOTE_WORD.test(w)) || /^\W*multiply\s+(?:all\s+|the\s+)*(?:figures|amounts|limits)\s+(?:(?:below|above|shown)\s+)?by\s+1,?000\W*$/i.test(line);
};
/** A title of its own that also gives the scale ("Schedule A: figures in S$'000"): it is for its own table alone. */
const TITLE_LEAD = /^\W*(?:\d{1,2}[.):]|(?:schedule|table|section|part)\s+(?!(?:of|in|is)\b)[\da-z]{1,2}\b)/i;
/** A line that can be a table's title: short, starting with a capital or a number, no sentence, no note mark. */
const TABLE_TITLE = /^(?!page\b)(?:\d{1,2}[.)]\s*)?[A-Z][^\t:]{2,60}(?:(?<=\d):[^\t]{2,50})?(?<![.,;:])$/;
/** A title that is plainly a part of the schedule above it: "Section B", "Part 2: Outpatient", "Hospital benefits", "For your
 * family". Any other ("Premiums", "Policy no. P-22871", "For Odell Castell", "Optional riders") starts something else (Test
 * engineer, PR 1521: a premium of S$1,234.50 under a table in thousands was left out). */
const PART_TITLE = /^(?:\d{1,2}[.)]\s*)?(?:(?:section|part)\s+(?:[a-z]|\d{1,2}|[ivx]{1,4})\b(?!.*\b(?:premiums?|policy|fees?|charges?|riders?|claims?|insured|payments?)\b).*|(?:(?:your|the|main|basic|core|other|additional|extra|hospital|medical|surgical|inpatient|outpatient|in-patient|out-patient|dental|maternity|accident|accidental|personal|critical|illness|life|death|disability|travel|overseas|emergency|cancer|home|contents|liability|and|&)\s+){0,4}(?:benefits?|cover|coverage|expenses|treatment|care)|(?:(?:in|out)-?patient|hospitali[sz]ation|surgery|surgical|maternity|dental|accident|liability|death|disability)|for\s+(?:you|(?:you\s+and\s+)?your\s+(?:family|spouse|children|child|home)|each\s+(?:person|adult|child)|adults|children))$/i;
/** One "Label: figure" line, a table row printed with no columns. */
const LABELLED_FIGURE = /^[^:\t]{1,80}:\s*(?:[a-z]{1,3}\$?\s?|\$|\u00a3|\u20ac)?\d[\d,.]*\W*$/i;
/** Whether the document says a figure in a table is in thousands or millions: in its own label, over its column, or in a note
 * on its table ("Figures in S$'000"). A page that declares its currency showed "5,000" under such a note as S$5,000 (chat loop
 * probe, 25 Dec). A note or a title is for the table under it, up to the next title or heading, or for the one it stands
 * under; "All figures ..." is for the rest of the page, and a note on a page with no table for the pages that have one. */
function inScale(doc: HouseholdDocument, pageText: string, rowAt: number, row: string, value: number): boolean {
  const cells = row.split("\t").map((c) => c.trim());
  if (cells.length < 2 && !LABELLED_FIGURE.test(row.trim())) return /^[^:]*\D:/.test(row) && scaledName(row.split(":")[0]);
  if (scaledName(cells[0])) return true;
  // "S$1,234.50": no page prints a sum in thousands with its sign and its cents.
  const signedCents = cells.slice(1).filter((c) => numbersIn(c).some((n) => sameValue(n, value)));
  if (value >= 100 && signedCents.length && signedCents.every((c) => /^(?:[a-z]{1,3}\$|\$|rm|[a-z]{3}|\u00a3|\u20ac)\s?\d[\d,]*\.\d{2}(?!\d)(?!\s*(?:k|m|mil|mio|million|thousand)\b)/i.test(c))) return false;
  const isRow = (line: string) => line.includes("\t") && line.split("\t").slice(1).some((c) => !scaledName(c) && /^\W*(?:[a-z]{1,3}\$?)?\s*\d/i.test(c.trim()));
  const names = (line: string) => line.includes("\t") && !isRow(line);
  // A sentence that runs on into a line is no part of a note.
  const runsOn = (above: string) => !above.includes("\t") && /[a-z(,$]\s*$/.test(above) && above.trim().split(/\s+/).length > 3;
  const isNote = (all: string[], i: number, alone = false) => !all[i].includes("\t") && all[i].length < 160 && ((SCALE_NOTE.test(all[i].trim()) || SCALE_ALONE.test(all[i]) || saysScale(all[i]) || (alone && SCALED_TITLE.test(all[i]) && /\b(?:benefits?|sums?|limits?|schedule|cover)\b/i.test(all[i]) && !/\billustration\b/i.test(all[i]))) && !(i > 0 && !/^\W*(?:all|figures|amounts|sums|limits|benefits|values|unit|notes?|expressed|\()/i.test(all[i]) && runsOn(all[i - 1])));
  const lines = pageText.split("\n"), at = pageText.slice(0, rowAt).split("\n").length - 1;
  // A title over rows of its own ("Policy schedule" under an illustration in thousands) ends the table above it. A part of the
  // same schedule (PART_TITLE: "Section B", "Hospital benefits", "For your family") does not, where the table's own headings give a limit or
  // a sum insured, whatever its first column is called ("Event	Limit", "Plan	Limit"; Critic).
  const benefitTable = (head: string) => !/^\W*(?:(?:policy\s+)?year|age|funds?)\b/i.test(head) && (/^(?:benefits?|cover(?:age)?|items?|section|description|type\s+of\s+(?:benefit|cover))\b/i.test(head.trim()) || head.split("\t").slice(1).some((c) => /\b(?:limits?|sums?\s+(?:insured|assured)|maximum|benefits?|cover(?:age)?)\b/i.test(c)));
  // "Dependant: Odell Castell", "Second policy: Harbour Hospital Plan": whose or which cover comes next.
  const ends = (line: string, head: string) => /^(?:(?:my|your|the|first|second|third|main|other|another|\d(?:st|nd|rd|th)?)\s+)?(?:spouse|wife|husband|partner|dependants?|dependents?|child|son|daughter|parent|mother|father|employee|travell?er|policy|plan|scheme|module|rider|certificate|product)(?:\s+(?:\d{1,2}|name))?\s*:\s*[A-Z\d][^\t]{0,60}$/i.test(line.trim()) || /^(?:(?:life|person)\s+)?(?:insured|assured|policyholder|member|name|policy(?:\s+(?:no\.?|number))?)(?:\s+(?:person|member|name))?\s*:\s*\S[^\t]{0,60}$/i.test(line.trim()) || TABLE_TITLE.test(line.trim()) && !rowLineOnly(line.trim()) && !(benefitTable(head) && PART_TITLE.test(line.trim()));
  // "Surgery: 5,000" straight under a note, or under other lines like it.
  if (cells.length < 2) {
    let i = at - 1;
    while (i >= 0 && LABELLED_FIGURE.test(lines[i].trim()) && !isNote(lines, i)) i--;
    // A blank line between the note and its first line changes nothing, unless the note closes a table above it, or the sum is
    // one no page prints in thousands: "S$500,000", "S$3,500.00" (Test engineer).
    let note = i;
    while (note >= 0 && !lines[note].trim()) note--;
    const before = lines.slice(0, Math.max(note, 0)).filter((l) => l.trim()).at(-1) ?? "";
    return scaledName(row.split(":")[0]) || (note >= 0 && isNote(lines, note) && (note === i || (!isRow(before) && value < 100000 && !/\.\d{2}\W*$/.test(row))));
  }
  const col = cells.findIndex((c, i) => i > 0 && numbersIn(c).some((n) => sameValue(n, value)));
  const ownHead = lines.slice(0, at).filter(names).at(-1) ?? "";
  for (let i = at - 1; col > 0 && i >= 0; i--) {
    if (!names(lines[i]) && !lines[i].includes("\t") && !isNote(lines, i) && ends(lines[i], ownHead)) break;
    if (!names(lines[i])) continue;
    const head = lines[i].split("\t").map((c) => c.trim());
    // Over its own column, or a cell that says only the scale, which is every column's.
    if (scaledName(head[col] ?? "") || head.some((c) => SCALE_NOTE.test(c))) return true;
    // A row of units, or of plans, stands under the heading: read on to the line straight above it.
    if (names(lines[i - 1] ?? "") && (!head[0] || head.slice(1).every((c) => SAID_PLAN_COLUMN.test(c)))) {
      const over = lines[i - 1].split("\t").map((c) => c.trim());
      if (scaledName(over[col] ?? "") || (over.filter(Boolean).length === 1 && over.some(scaledName))) return true;
    }
    break;
  }
  const notedBy = (above: string[], next = "") => {
    let noted: "table" | "title" | "page" | null = null, rows = 0, head = "", title = "";
    for (const [i, line] of [...above, next].entries()) {
      if (!line.trim()) continue;
      if (i < above.length && isNote(above, i)) { noted = /^\W*(?:notes?\W+)?all\b/i.test(line) ? "page" : TITLE_LEAD.test(line) ? "title" : "table"; rows = 0; title = ""; }
      else if (SCALED_TITLE.test(line)) { noted = "title"; rows = 0; title = ""; }
      else if (isRow(line)) {
        if (rows && title && noted !== "page" && ends(title, head)) noted = null;
        rows++; title = "";
      }
      else if (!names(line)) title = line;
      else {
        // A title inside a table ("Section B") ends no note. Other column headings do, and so does a new title over the same
        // ones where the note was in a title itself, or where the new title gives its own currency.
        const other = line !== head || (!!title && (noted === "title" || ends(title, head) || /\bdollars\b|(?:s|us|a|hk)?\$|\b(?:rm|sgd|usd|myr)\b/i.test(title)));
        if (rows && other && (noted !== "page" || line.split("\t").some((c) => columnCurrency(c)))) noted = null;
        head = line; title = "";
      }
    }
    return !!noted;
  };
  if (notedBy(lines.slice(0, at), lines[at])) return true;
  // The table of the page before it runs on: no heading of its own above the row, or the same one printed again.
  const own = lines.slice(0, at).filter(names), last = doc.pages.filter((p) => p.page < (doc.pages.find((x) => x.text === pageText)?.page ?? 0)).at(-1)?.text.split("\n") ?? [];
  if (last.some(isRow) && (!own.length || last.filter(names).at(-1) === own.at(-1)) && notedBy(last)) return true;
  // Under the table: straight after its last row.
  for (let i = at + 1; i < lines.length; i++) {
    if (isNote(lines, i, true) && !lines.slice(i + 1).some(isRow)) return true;
    if (lines[i].trim() && (names(lines[i]) || (!isRow(lines[i]) && !isNote(lines, i) && lines.slice(i).some(names)))) break;
  }
  return doc.pages.some((p) => { const other = p.text.split("\n"); return p.text !== pageText && (!other.some(isRow) || (other.some((l) => /^\W*notes?\b[^\t]{0,40}$/i.test(l)) && !other.some((l) => isRow(l) && plainAmountsIn(l).length + moneyFiguresIn(l).length > 0))) && other.some((_, i) => isNote(other, i, true)); });
}
/** Words that hold a sum to something: how often, how long, how much, or what must be so first. */
const TERM_WORD = /n['\u2019]t\b|\b(?:an?\s+(?:day|night|week|month|year|visit|claim|trip)|twice|per|each|every|once|only|if|unless|except|excluding|provided|subject\s+to|less|after|before|until|from\s+the|within|up\s+to|maximum|max|at\s+least|minimum|limited\s+to|not|panel|waiting|deductible|co-?pay(?:ment)?|co-?insurance|lifetime)\b/i;
/** Words that make the sum beside them another sum: a share or a multiple of it, the lower of two, one end of a range, what it
 * was before or will be later, an example, a rider not taken. "50% of S$100,000" and "S$5,000 (previously S$3,000)" were shown
 * as S$100,000 and S$3,000 (chat loop probe, 26 Dec). */
const CHANGES_SUM = /\d\s*(?:to|-|\u2013|\u2014)\s*(?:[A-Z]{0,3}\$|RM|[A-Z]{3}\s)\s?\d|\d\s?%|\bper\s?cent\b|\b(?:half|double|triple|times|lower|lesser|smaller|greater|higher|whichever|elsewhere|without|previous(?:ly)?|formerly|(?:increas|decreas|reduc|rais|lower|chang|revis)ed|depending|example|illustrat(?:ion|ive)|optional|declined|waived|suspended|daily|weekly|fortnightly|monthly|quarterly|yearly|annually)\b|\/\s?(?:day|night|week|month|year|visit|trip)\b|\b(?:from|on|starting)\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2},?\s+)?\d{4}\b/i;
/** What stands before a sum in its own cell and changes it: "50% of", "2 times", "the lower of", "S$500 to". */
const CHANGED_BEFORE = /\d\s?%|\bper\s?cent\b|\b(?:half|double|triple|times|lower|lesser|smaller|greater|higher|whichever|previous(?:ly)?|formerly|example|from)\b|\d\s*(?:to|-|\u2013|\u2014)\s*(?:[A-Z]{0,3}\$|RM|[A-Z]{3})?\s*$/i;
/** A column that holds every sum of its row to something, whatever its cell looks like. */
const TERM_COLUMN = /\b(?:waiting|deferred|deferment|survival|co-?pay(?:ment)?|co-?insurance|deductible|excess)\b|^\W*(?:max(?:imum|\.)?|number\s+of|no\.?\s+of)\s+(?:number\s+of\s+)?(?:days|nights|weeks|months|visits|claims)\b/i;
/** A column that holds the words of its row, whichever sum they stand beside: "Conditions", "Remarks", "How often". Any other
 * heading ("Kofi", "Gold", "Child", "Overseas") may be another person's or plan's column, whose words are not this sum's. */
const ROW_WORDS_COLUMN = /\b(?:conditions?|remarks?|notes?|details?|basis|frequency|terms?|how|when|requirements?|descriptions?|explanations?|restrictions?|exclusions?|comments?|applies|limitations?|qualifications?)\b/i;
/** Whether a line runs on into the next: the next starts in small letters, or this one stops at a word that needs more. */
const runsOn = (line: string, next: string) => /^\s*(?:[a-z(]|\d+[\s-](?:hour|day|night|week|month|year)s?\b)/.test(next) && !/^\s*\([a-z\d]{1,3}\)/.test(next) || /(?:,|\b(?:a|an|the|of|for|to|by|in|on|at|with|and|or|if|is|are|be|only|not|than|from|within|your|our|any|each|per|up|S?\$|RM))\s*$/i.test(line) && !/^\s*(?:[-\u2022\u2013*]|\([a-z\d]{1,3}\)|\d{1,2}[.)])\s/.test(next);
const YOU_PAY = /\b(?:you|the\s+(?:insured(?:\s+person)?|member|patient|policyholder))\s+(?:[a-z]+\s+){0,3}(?:pays?|bears?)\b/i;
/** Whether words already say a printed term: every number in it, and most of its words. */
function saysTerm(said: string, term: string): boolean {
  const stems = (t: string) => new Set((t.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !/^(?:the|and|for|you|your|are|our|will|this|that|with|from|which|pay|pays|paid|payable)$/.test(w)).map((w) => w.slice(0, 5)));
  const have = stems(said), want = [...stems(term)];
  // "Payable in the first 30 days" does not say "not payable in the first 30 days".
  const denies = /n['\u2019]t\b|\b(?:not|no|never|unless|except|excluding|excludes?|excluded)\b/i;
  if (denies.test(term) && !denies.test(said)) return false;
  return numbersIn(term).every((n) => numbersIn(said).some((m) => sameValue(m, n))) && want.filter((w) => have.has(w)).length >= want.length * 0.6;
}
/** Where a figure stands on its page: the line that prints it and its place there. */
function figurePlace(pageText: string, found: Found, value: number): { start: number; line: string; at: number; end: number } | null {
  const from = rowLine(pageText, found.offset).start, count = found.excerpt.split("\n").length;
  let start = from;
  for (const line of pageText.slice(from).split("\n").slice(0, count)) {
    const m = [...line.matchAll(/(?<![\d.,])\d[\d,]*(?:\.\d+)?/g)].find((x) => start + x.index! >= found.offset && sameValue(Number(x[0].replace(/,/g, "")), value));
    if (m) return { start, line, at: m.index!, end: m.index! + m[0].length };
    start += line.length + 1;
  }
  return null;
}
/** A title over what the household pays or is given back, whatever its rows are called. */
const TITLE_OF_SUMS_OWED = /\b(?:premiums?|fees?|charges?|costs?|payments?|instal?ments?|discounts?|bonus(?:es)?|rebates?|refunds?|excess(?:es)?|taxe?s?|riders?)\b/i;
/** The heading of the table a row stands in. A title, a blank line or a sentence ends that table, and so does a heading with
 * other columns: "Waiting period" over one table says nothing of the premiums printed under the next title (Test engineer,
 * PR 1540). */
function ownHeads(above: string[], width: number, row: string): string[] {
  let below = row;
  for (const l of above.reverse()) {
    const under = below;
    below = l;
    // "Section B - What you pay" starts a table of the household's own costs (Test engineer, PR 1540).
    if (/\b(?:you\s+pay|payable\s+by\s+you|your\s+(?:share|costs?))\b/i.test(l) && !l.includes("\t")) return [];
    // "Section B" and "Hospital benefits" stand inside the table (PART_TITLE), and its waiting period still holds (Critic).
    if (PART_TITLE.test(l.trim())) continue;
    // A gap between two benefits of one table: the row past it names a cover, and no premium or fee.
    if (!l.trim() && COVER_WORD.test(row.split("\t")[0]) && !NOT_BENEFIT_AMOUNT.test(row.split("\t")[0]) && !/\b(?:bonus(?:es)?|excess|deductible|co-?pay\w*|rebates?|refunds?)\b/i.test(row.split("\t")[0])) continue;
    // The first line of a label that wraps, "Hospital cash for each day in a" over "private ward | S$200", is no title. "Premiums" over
    // "(a) Basic plan" or "basic plan" is one (Critic).
    if (!l.includes("\t") && l.trim() && /^\s*[a-z(]/.test(under) && !/^\s*\([a-z\d]{1,3}\)/.test(under) && !NOT_BENEFIT_AMOUNT.test(l) && !NOT_BENEFIT_AMOUNT.test(under.split("\t")[0]) && !TITLE_OF_SUMS_OWED.test(l) && under.includes("\t") && !/[.:;!?]\s*$/.test(l)) continue;
    if (!l.includes("\t")) return [];
    const h = l.split("\t").map((c) => c.trim());
    // A row told in words is a row: "Dental | As charged | No deductible" is no heading for the "90 days" under it. Where its
    // first line is not known, neither is its table (Critic).
    if (h.slice(1).some((c) => WORDS_VALUE.test(c) || NO_COVER_CELL.test(c) || /\d\s?%|\d[\s-]*(?:hour|day|night|week|month|year)|^(?:see|refer|after|subject|if|only|not?|payable|paid)\b(?!\s*\.?\s*of\b)/i.test(c))) continue;
    const named = h.slice(1).every((c) => !SAID_VALUE_CELL.test(c));
    if (named && h.length === width && width > 2) return h;
    if (named && h.slice(1).some(Boolean) && !h.slice(1).some((c) => WORDS_VALUE.test(c) || NO_COVER_CELL.test(c))) return [];
  }
  return [];
}
/** Whether a cell is what its heading names: a length under "Waiting period", a share or a sum under "Co-pay", a count under
 * "Maximum days". "12 instalments" or "5% discount" there belongs to a row of something else. */
function fitsTerm(head: string, cell: string): boolean {
  const more = String.raw`(?:\s*[(,;+/].*|\s+(?:of|per|each|every|an?|or|and|plus|for|from|after|up|min|max|minimum|maximum|subject|on|in|if|with|whichever|any|all)\b.*)?$`;
  const KIND = String.raw`(?:(?:consecutive|successive|continuous|calendar|working|business|full|whole|complete|policy)\s+)*`;
  if (/\b(?:waiting|deferred|deferment|survival)\b/i.test(head)) return new RegExp(String.raw`\d(?:st|nd|rd|th)?\s*\)?\s*-?\s*${KIND}(?:hours?|hrs?|days?|nights?|weeks?|months?|mths?|years?|yrs?)\b`, "i").test(cell) || (/\b(?:days|weeks|months|years)\b/i.test(head) && /^\d+$/.test(cell));
  // "2 claims" is no number of days; "30 days or 2 claims" is (Critic).
  if (!/\d\s*(?:(?:consecutive|successive|continuous|calendar|working|business|full|whole)\s+)*(?:days?|nights?|weeks?|months?)\b/i.test(cell) && /\b(?:days|nights)\b/i.test(head) && /\d\s*(?:visits?|claims?|sessions?|treatments?|consultations?|trips?|times)\b/i.test(cell)) return false;
  if (/^\W*(?:max|number|no)/i.test(head)) return new RegExp(String.raw`^(?:up\s+to\s+)?\d[\d,]*(?:\s+${KIND}(?:days?|nights?|weeks?|months?|visits?|claims?|sessions?|treatments?|consultations?|trips?|times))?` + more, "i").test(cell);
  // A share or a sum in words not thought of is still the co-pay ("S$50 excess", "10% above S$5,000"): dropping it is worse.
  if (/(?:\$|RM|\u00a3|\u20ac|\b[A-Z]{3})\s?\d|\d\s*(?:%|per\s?cent)/.test(cell) && !/\b(?:discount|rebate|refund|loading|bonus|instal?ments?|premiums?|due|cash\s?back|increase|interest)\b/i.test(cell)) return true;
  return new RegExp(String.raw`^(?:(?:up\s+to|first|minimum|maximum|min\.?|max\.?)\s+)?(?:[A-Z]{0,3}\$|RM|[A-Z]{3}|\u00a3|\u20ac)?\s?\d[\d,]*(?:\.\d+)?\s*%?` + more, "i").test(cell);
}
/** A line that opens a note: "* Panel clinics only", "(1) Per policy year". */
const NOTE_LINE = /^(?:\*+|[\u2020\u2021\u00b9\u00b2\u00b3]|\(\d\))\s*\S/;
/** The note a row's mark points to: among the notes straight after its own table, never a bullet under another title
 * ("Exclusions", "Your duties") (Test engineer, PR 1540). Null where none, or two, carry the mark. */
function ownNote(after: string[], mark: string): string | null {
  const notes: string[] = [];
  let open = false;
  for (const [i, l] of after.entries()) {
    if (l.includes("\t")) {
      // Another heading starts another table.
      if (notes.length || l.split("\t").slice(1).every((c) => !SAID_VALUE_CELL.test(c.trim()) && !WORDS_VALUE.test(c.trim()) && !NO_COVER_CELL.test(c.trim()))) break;
      continue;
    }
    if (!l.trim()) { open = false; continue; }
    if (NOTE_LINE.test(l)) { notes.push(l); open = true; continue; }
    if (open && runsOn(after[i - 1], l)) { notes[notes.length - 1] += " " + l.trim(); continue; }
    if (/^\W*(?:foot)?notes?\W*$/i.test(l) || (!notes.length && PART_TITLE.test(l.trim()))) continue;
    break;
  }
  const own = notes.filter((l) => l.startsWith(mark) && !l.startsWith(mark + "*"));
  return own.length === 1 ? own[0].slice(mark.length) : null;
}
/** The full stops that end a sentence, not the one of "Dr.", "e.g." or "no. 4". */
const SENTENCE_STOP = String.raw`(?:[;!?]|(?<!\b(?:Drs?|Mrs?|Ms|Mdm|Prof|St|e\.g|i\.e|[Aa]pprox|[Ii]ncl|[Ee]xcl|(?:[Mm]ax|[Mm]in|Ltd|LTD)(?!\.\s+[A-Z][a-z])|vs|Pte|[Nn]os?(?=\.\s*\d)|para(?=\.\s*\d)|cl(?=\.\s*\d)|p(?=\.\s*\d)))\.)`;
/** The terms printed with a sum that its card does not say ("S$100 per day, from the 4th day" shown as S$100): from its own
 * cell, a cell of words beside it, its own sentence, or the footnote its row points to, word for word (chat loop probe, 25
 * Dec). A quote cut short hid them. */
function unsaidTerms(pageText: string, found: Found, value: number, said: string): string[] {
  // From a column that names a term, "Excess" too, which is no term word by itself (Critic).
  const columns = new Set<string>();
  const place = figurePlace(pageText, found, value);
  if (!place) return [];
  const { line, at, end } = place, terms: string[] = [], tidy = (t: string) => t.replace(/\s+/g, " ").replace(/^[\s,;:.\u2013\u2014-]+|[\s,;:\u2013\u2014-]+$/g, "").trim();
  const field = COLON_ROW.exec(line);
  if (field && at >= field[0].length) {
    // "Medical expenses (each person): 2,000 per accident": what follows the sum, and whom its label says it is for.
    terms.push(tidy(line.slice(end).split(/[.;]\s|,\s+(?=[A-Z][^:,]{1,40}:)/)[0]), ...[...field[1].matchAll(/\(([^()]*)\)/g)].map((m) => tidy(m[1])));
  } else if (line.includes("\t")) {
    // Words under another plan's heading are that plan's; a length under "Waiting period" is this row's.
    const cells = line.split("\t"), heads = ownHeads(pageText.slice(0, place.start).split("\n").slice(0, -1), cells.length, line);
    const starts = cells.map((_, i) => cells.slice(0, i).reduce((n, c) => n + c.length + 1, 0)), own = cells.findIndex((c, i) => at >= starts[i] && at < starts[i] + c.length);
    const isSum = (i: number) => i > 0 && !TERM_COLUMN.test(heads[i] ?? "") && (moneyFiguresIn(cells[i]).length > 0 || /^\W*\d[\d,]*(?:\.\d+)?\W*$/.test(cells[i].trim()));
    const several = cells.some((_, i) => i !== own && isSum(i));
    for (const [i, cell] of cells.entries()) {
      if (i === own) { terms.push(CHANGED_BEFORE.test(cell.slice(0, at - starts[i])) || /^\s*(?:to|-|\u2013|\u2014)\s*(?:[A-Z]{0,3}\$|RM|[A-Z]{3})\s?\d/.test(cell.slice(end - starts[i])) ? tidy(cell) : cell.slice(end - starts[i]).replace(/^\s*\/\s?(?=[a-z])/i, "per ").replace(/^[\s,;:.\u2013\u2014-]+|[\s,;:\u2013\u2014-]+$/g, "").replace(/^\((.*)\)$/, "$1").replace(/^([^(]*)\)$/, "$1").replace(/\s+/g, " ").trim()); continue; }
      // "Dental rider (declined)", "Surgery (per year)": what its own label puts in brackets. One that holds a sum of its own is given with its label.
      if (i === 0) terms.push(...[...cell.matchAll(/\(([^()]*)\)/g)].map((m) => tidy(moneyFiguresIn(m[1]).length ? cell : m[1])));
      const head = heads[i] ?? "", termColumn = TERM_COLUMN.test(head);
      if (i === 0 || isSum(i) || SAID_PLAN_COLUMN.test(head) || (head && !termColumn && !ROW_WORDS_COLUMN.test(head))) continue;
      // Beside several sums, words under a heading of their own hold for the row ("Plan A | Plan B | Waiting period"); under a
      // heading printed twice, or none, they are the sum's just before them ("Plan A | Co-pay | Plan B | Co-pay").
      if (several && (!head || heads.filter((h) => h === head).length > 1) && (i < own || cells.some((_, k) => k > own && k < i && isSum(k)))) continue;
      if (termColumn && /\d/.test(cell) && fitsTerm(head, cell.trim())) { const t = `${head}: ${tidy(cell)}`; terms.push(t); columns.add(t); }
      else if (!/^\W*(?:[A-Z]{0,3}\$|RM|[A-Z]{3})?\s?\d/.test(cell.trim()) && !WORDS_VALUE.test(cell.trim()) && !moneyFiguresIn(cell).length) terms.push(tidy(cell));
    }
  } else {
    // The sentence, over the lines it wraps on. A list of "Premium: S$50" lines is not one sentence.
    const lines = pageText.split("\n"), n = pageText.slice(0, place.start).split("\n").length - 1;
    let first = n, last = n;
    while (first > 0 && n - first < 10 && lines[first - 1].trim() && !lines[first - 1].includes("\t") && runsOn(lines[first - 1], lines[first])) first--;
    while (last + 1 < lines.length && last - n < 10 && lines[last + 1].trim() && !lines[last + 1].includes("\t") && runsOn(lines[last], lines[last + 1])) last++;
    const before = [...lines.slice(first, n), line.slice(0, at)].join("\n"), after = [line.slice(end), ...lines.slice(n + 1, last + 1)].join("\n");
    const head = before.slice(Math.max(0, ...[...before.matchAll(new RegExp(SENTENCE_STOP + String.raw`(?=\s)`, "g"))].map((m) => m.index! + 1))).replace(/^\s*(?:[-\u2022\u2013*]|\([a-z\d]{1,3}\)|\d{1,2}[.)])\s/, "");
    const stop = after.search(new RegExp(SENTENCE_STOP + String.raw`(?:\s|$)|\s[A-Z][a-z]+(?:\s[a-z]+){0,3}:\s`));
    const sentence = tidy(head + line.slice(at, end) + (stop < 0 ? after : after.slice(0, stop)));
    // "Example: a dental bill of S$900. We pay S$720.": the example runs on over its sentences.
    const example = /(?:^|[\n.]\s*)((?:for\s+example|example|illustration)\b[^\n]*)$/i.exec(before);
    const whole = example ? tidy(example[1] + line.slice(at, end) + (stop < 0 ? after : after.slice(0, stop))) : sentence;
    if (whole.length <= 320) terms.push(whole);
    else if (sentence.length <= 320) terms.push(sentence);
  }
  const MARK = /(?:\*+|[\u2020\u2021\u00b9\u00b2\u00b3]|\(\d\))(?=\s*(?:\t|$))/;
  const mark = (MARK.exec(line.split("\t")[0]) ?? MARK.exec(line.slice(end).split("\t")[0]))?.[0];
  if (mark && line.includes("\t")) {
    const note = ownNote(pageText.slice(place.start + line.length + 1).split("\n"), mark);
    if (note) terms.push(tidy(note));
  }
  // "Up to S$2,000" is said by the amount itself.
  return terms.filter((t) => t && (columns.has(t) || CHANGES_SUM.test(t) || TERM_WORD.test(t.replace(/\b(?:up\s+to|(?:a\s+)?max(?:imum)?(?:\s+of)?|not\s+(?:exceeding|more\s+than)|limited\s+to)\s+(?=(?:[A-Z]{0,3}\$|RM|[A-Z]{3})\s?\d|\d{1,3},\d{3})/gi, " "))) && !saysTerm(said, t));
}
/** "We do not pay S$5,000 for surgery overseas": a sum said not to be paid is no benefit. "Not more than" is a limit. Read on
 * the sum's own line: "Cosmetic surgery is not covered" on the line above says nothing of it. */
const NOT_PAID_BEFORE = /(?:\bnot|\bnever|n['\u2019]t)\s+(?:be\s+)?(?:pay|paid|cover(?:ed)?|payable|reimburse[d]?)\s+(?:(?:you|for|the|a|sum|of|benefit|insured)\s+)*(?:[A-Z]{0,3}\$|RM|[A-Z]{3})?\s*$/i;
/** "We do not pay" at the end of a line wants the sum on the next; "is not covered", or "if you were drunk we will not pay", is
 * finished, and says nothing of the line under it (Critic). */
const PAY_NOT_WRAPS = /(?:^|[.;!?]\s+)(?!(?:[^.;!?]*\s)?(?:if|when|where|while|unless|once|after|before|what|which|that)\b)[^.;!?]*\bwe\s+(?:(?:do|will|shall|can)\s?not|(?:do|wo|sha|ca)n['\u2019]t|(?:will\s+)?never)\s+(?:pay|cover|reimburse)(?:\s+(?:you|for|the|a|sum|of|benefit))*\s*$/i;
/** The currency of a sum printed "1.5 million" or "150K" alone in the one value cell of a row that names a sum, where the page or
 * the column gives its currency once ("Currency: SGD", "Limit (S$)"). Such a sum was left out (chat loop probe, 26 Dec). */
function scaledCell(doc: Household["documents"][number], found: Found, value: number): string | null {
  const pageText = doc.pages.find((p) => p.page === found.page)?.text ?? "", { start } = rowLine(pageText, found.offset), row = pageText.slice(start).split("\n")[0];
  const cells = row.split("\t").map((c) => c.trim()), m = /^(\d[\d,]*(?:\.\d+)?)\s?(?:million|mil|mio|mn|m|thousand|k)$/i.exec(cells[1] ?? "");
  // "85M" on a page of premiums by sex or size is no sum in millions.
  if (/\d\s?M$/.test(cells[1] ?? "") && LETTER_MEANS_ELSE.test(pageText.split("\n").filter((l) => l !== row).join("\n"))) return null;
  if (!m || cells.length !== 2 || found.excerpt.includes("\n") || !found.excerpt.includes(cells[1])) return null;
  const printed = Number(m[1].replace(/,/g, "")), full = `${cells[0]}\t${value.toLocaleString("en")}`;
  const code = headedColumnCurrency(pageText.slice(0, start) + full + pageText.slice(start + row.length), start, full, value) ?? pageCurrency(pageText);
  if (!code || code === "$" || !sameValue(moneyFiguresIn(`${cells[0]} ${code} ${cells[1]}`).at(-1)?.value ?? 0, value) || PEOPLE.test(cells[0]) || !labelsSum(cells[0], value.toLocaleString("en"), value)) return null;
  if (inScale(doc, pageText, start, row, printed) || rowNamesOtherCurrency(row, code) || tableNamesOtherCurrency(pageText, start, row, printed, code, true) || doc.pages.some((p) => FIGURES_NOTE.test(p.text))) return null;
  return code;
}
/** A table row "Dental | We do not pay" is finished: it says nothing of the row under it (Test engineer, PR 1540). */
const notPaidAbove = (line: string) => !line.includes("\t") && PAY_NOT_WRAPS.test(line);
const inMillions = (text: string) => text.replace(/((?:\$|RM|[A-Z]{3})\s?\d{1,3}(?:\.\d{1,2})?)\s?M(?![A-Za-z])/g, "$1 million");
/** A woman's price beside it, or a cost's name before it: "S$8.50M | S$9.60F", "Yearly charge on sum assured S$8.50M". */
const WHY_CENTS = /\d\s?F\b|^[^\d$]*\b(?:costs?|charges?)\b|\dM?\s+(?:a|each|every)\s+month\b/i;
/** "Male | Sum assured | S$85M" may be a man's price or S$85 million: the sum is taken out of the quote, so neither is shown. Not
 * where the line prints a premium of its own ("Sum assured S$20M | Annual premium S$1,200"), nor "Sex: Male | Sum assured: S$1M":
 * nobody pays S$1, and it was shown for a cover of a million (Critic, PR 1578). */
const EITHER_M = /(\$|RM|[A-Z]{3})\s?\d{2,3}(?:\.\d{1,2})?\s?M(?![A-Za-z])/g;
const unsaidLetter = (cut: string, line: string, above: string) => {
  const elsewhere = LETTER_MEANS_ELSE.test(line) && moneyFiguresIn(line).length < 2;
  // A line that names a cover to its end is a price only by its neighbours' words (coverInMillions). "Premiums" over a row of its own
  // ("Annual limit | S$1.50M") may be a title: neither sum is shown (Critic, PR 1578).
  const wrapped = coversInMillions(line) && !(ONLY_A_PRICE.test(above) && /[\t|]/.test(line));
  const cents = cut.replace(CENTS_M, elsewhere || WHY_CENTS.test(line) || wrapped ? "$1 " : "");
  return cents === cut && elsewhere ? cut.replace(EITHER_M, "$1") : cents;
};
/** Words of a price near a figure: a cost, a fee, a sum paid each month, a woman's price beside a man's. */
const SAYS_PRICE = /\b(?:costs?|charges?|fees?|prices?|payable\s+by\s+you|you\s+pay|contributions?|a\s+month|per\s+month|each\s+month|modal|payment\s+mode|deductions?\s+from\s+salary|tariffs?)\b|\d\s?[FY]\b/i;
/** A line that is about prices and no row of its own: it prints no figure, only what a price is worked out on ("Charges per S$1,000"),
 * or a few dollars like the ones in question ("Total monthly premium S$5.00"). "Surgeon's fees | S$5,000" is a row of its own. */
const NOT_A_ROW = (line: string) => { const sums = moneyFiguresIn(line); return !sums.length || /^\s*(?:costs?|charges?|fees?|prices?|rates?)\b[^\t|]*$/i.test(line) || sums.every((f) => f.value <= 30 && !/\dM/.test(f.raw)); };
/** A particular of the policy or the person, not a heading of a table of prices: "Sex: M", "Premium payment mode: Monthly", "Premium
 * term 20 years". A closed list of labels, each with its value (Test engineer, PR 1616). "Payment mode: M" says what the M is. */
const PARTICULAR = /^(?!.*\bM\s*=)\W*(?:(?:life\s+(?:insured|assured)(?:['\u2019]s)?\s+)?(?:sex|gender|(?:non-?\s?)?smok(?:er|ing)(?:\s+status)?)|(?:mode|frequency|method)\s+of\s+(?:premium\s+)?payment|(?:premium\s+)?(?:payment|billing)\s+(?:mode|frequency|method|term|period)|premiums?\s+(?:paying\s+|payment\s+)?(?:term|period|mode|frequency|due\s+dates?|status|expiry(?:\s+date)?|payer|waiver|holiday))\s*(?:[:|\t]|\s)\s*(?!M\s*$|M\s*=|(?:male|m)\s*[|\t\/]\s*(?:female|f)\b)\S[^\t|]*$/i;
/** What a bill is paid by, in a hospital plan: "Room charges | As charged", "Reasonable and customary charges apply". No price here.
 * "Premium rates (includes GST)" is the heading of a table of prices (Test engineer, PR 1629). */
const AS_BILLED = /\bas\s+(?:charged|billed)\b|\breasonable\s+and\s+customary\b|\bless\s+any\s+(?:fees?|charges?)\b|^(?!\W*(?:(?:our|the|current|standard|monthly|annual|yearly|quarterly)\s+){0,3}premium\s+(?:rates?|table)\s*[(,]?\s*includes?\s+GST\W*$).*\bincludes?\s+GST\b/i;
const SEX_M = /^\W*(?:life\s+(?:insured|assured)(?:['\u2019]s)?\s+)?(?:sex|gender)\s*(?:[:|\t]\s*M\s*$|\/\s*age\s*[:|\t]\s*[MF]\s*\/\s*\d)/i;
/** A title of what is paid out ("Schedule of benefits", "Your cover at a glance"): a price said above it is not about the rows under it. */
const BENEFITS_TITLE = /^\W*(?:(?:your|the|summary|schedule|table|list|key|main|policy|plan|of|insurance)\s+)*(?:benefits?|cover(?:age)?)(?:\s+(?:at\s+a\s+glance|summary|schedule|table|details|provided|payable))?\W*$/i;
/** A sentence of the paper ("We pay hospital charges in full.", "Fees and charges: see page 4") is no heading of a table of prices.
 * "Death benefit | S$1.50M" under it was shown as S$1.50 (Critic, PR 1616). */
/** "Our monthly premium rates" is a heading for all its "our"; "We waive your premium" and "See the table of rates" are not (Critic, PR 1629). */
const OUR_PRICES = /^\W*our\s+(?:(?:current|new|standard|monthly|annual|yearly|quarterly|insurance)\s+){0,3}(?:premiums?|rates?|costs?|prices?|charges?|fees?)(?:\s+(?:rates?|table|per\s+month|each\s+month))?\s*:?\s*$/i;
const IS_PROSE = (line: string) => !/\bM\s*(?:=|:|is|means)/.test(line) && !OUR_PRICES.test(line) && (/[a-z)]\.\s*$/.test(line) || /\b(?:see|refer|we|our|there\s+is)\b/i.test(line));
/** "S$1.50M", "S$2.00M", "S$10.00M": read as cents, these are a few dollars. "S$12.50M" stays a price, whatever its label. */
const FEW_DOLLARS_M = /((?:\$|RM|[A-Z]{3})\s?)(?:\d\.\d0|\d\d\.00)\s?M(?![A-Za-z])/g;
const CENTS_M = /((?:\$|RM|[A-Z]{3})\s?(?:\d{1,3}\.\d0|\d{2,3}(?=\s)))\s?M(?![A-Za-z])/g;
/** A quote whose "S$85M" stands under a heading of premiums, sexes or sizes, with the letter set aside: "Premium per month (M =
 * male)" over "35 | S$85M" (Test engineer, PR 1550). A heading prints no sum, and one that names a cover too settles nothing. */
function withoutLetters(pageText: string, found: Found): Found {
  const LETTER = /((?:\$|RM|[A-Z]{3})\s?\d{2,3}(?:\.\d\d)?\s?)M(?![A-Za-z])/g;
  const row = rowLine(pageText, found.offset);
  const above = pageText.slice(0, row.start).split("\n").slice(-9, -1).filter((l) => !/\d\s?[A-Z]?\s*(?:\t|$)/.test(l) && !moneyFiguresIn(l).length);
  // The age may stand outside the quote: "S$85M" quoted from "Age 35 | S$85M". Under "Age | Sum assured" the M is millions.
  if (AGE_ROW.test(row.text)) {
    const head = above.at(-1) ?? "", insured = /\bsums?\s+(?:insured|assured)\b/i.test(head) && !LETTER_MEANS_ELSE.test(head) && !/\brates?\b/i.test(head);
    return { ...found, excerpt: found.excerpt.replace(/((?:\$|RM|[A-Z]{3})\s?(?:\d|\d{2,3}(?:\.\d{1,2})?)\s?)M(?![A-Za-z])/g, insured ? "$1 million" : "$1 ") };
  }
  // The label may stand outside the quote: "S$1.50M" quoted from "Annual limit | S$1.50M".
  // Each line by its own label: "Premium | S$85.50M" quoted under it stays a price.
  // And by its whole line on the page: "Sum assured | S$8.50M" quoted from "Premium for sum assured | S$8.50M" is a price in cents,
  // as it is without a cover's label (Test engineer, PR 1578). With no reason on the line for a price ("The annual limit is S$1.50M for
  // each person insured"), no amount is read at all: a limit of S$1.50 is worse than none (Critic, PR 1578).
  const printed = pageText.split("\n"), first = pageText.slice(0, row.start).split("\n").length - 1, quoted = found.excerpt.split("\n");
  const lines = quoted.map((l, i) => (coverInMillions(printed, first + i) ? inMillions(l) : coversInMillions(l) ? unsaidLetter(l, printed[first + i] ?? "", printed[first + i - 1] ?? "") : l));
  // "Death benefit | S$1.50M" with no word of a price on its line, over it or under it: S$1.50 is no cover, and S$1.5 million is only a
  // guess under a label no list holds, so no amount is read (Critic, PR 1591). Each line of a quote for itself. Another row's own fee
  // ("Surgeon's fees | S$5,000") says nothing of this one.
  // The heading may stand any number of rows above it, and the reason underneath ("Total monthly premium S$5.00", "(M = monthly)").
  const ends = (i: number) => [printed[i] ?? "", /^\s*(?:per|a|monthly)\b/i.test(printed[i + 1] ?? "") ? printed[i + 1] : ""].join("\n");
  // Only from the last title of benefits down, and never a sentence. A row of its own with a small fee ("Claim fee S$50.00") is no
  // price of this one; a small premium is.
  const from = (i: number) => { for (let k = i - 1; k >= 0; k--) if (BENEFITS_TITLE.test(printed[k]!)) return k; return 0; };
  const about = (i: number) => [...printed.slice(from(i), i), ...printed.slice(i + 1, i + 9)].filter((l) => NOT_A_ROW(l) && !IS_PROSE(l) && !PARTICULAR.test(l) && !SEX_M.test(l) && !AS_BILLED.test(l));
  const priced = (i: number) => [LETTER_MEANS_ELSE, SAYS_PRICE].some((why) => why.test(ends(i)) || about(i).some((l) => why.test(l) && (why === LETTER_MEANS_ELSE || !moneyFiguresIn(l).length || /^\s*(?:charges?|costs?|prices?|rates?)\b/i.test(l))));
  const read = lines.map((l, i) => (l !== quoted[i] || priced(first + i) ? l : l.replace(FEW_DOLLARS_M, "")));
  if (read.some((l, i) => l !== quoted[i])) return { ...found, excerpt: read.join("\n") };
  if (!LETTER.test(found.excerpt)) return found;
  const heads = above.slice(-3).join("\n");
  if (!LETTER_MEANS_ELSE.test(heads) || /\b(?:benefits?|limits?|cover(?:age)?|sums?\s+(?:insured|assured))\b/i.test(heads)) return found;
  return { ...found, excerpt: found.excerpt.replace(LETTER, "$1 ") };
}
function plainAmount(st: ModelStatement, quoted: Found, household: Household): AmountCheck {
  const doc = household.documents[quoted.docIndex], found = withoutLetters(doc.pages.find((p) => p.page === quoted.page)?.text ?? "", quoted);
  const given = (st.amount ?? "").trim(), raw = quoted.excerpt.includes(given) && found.excerpt.includes(inMillions(given)) ? inMillions(given) : given;
  // "S$85M" given for the page's "S$85M | S$90F" is the sum the page prints.
  const same = /\d\s?[KM]$/.test(raw) && quoted.excerpt.includes(raw) ? moneyFiguresIn(found.excerpt).filter((f) => raw.startsWith(f.raw)) : [];
  const figures = same.length ? same.slice(0, 1) : moneyFiguresIn(raw);
  const plain = numbersIn(raw);
  // One figure per amount: "S$1,250 to S$2,000" is a range, never an amount.
  if (figures.length > 1 || plain.length > 1) return { ok: false, why: "an amount must be one figure" };
  const value = figures[0]?.value ?? plain[0];
  if (value == null) return { ok: false, why: "no amount given" };
  // A figure that only says when or how a large claim is paid in parts (scheduleFigure) is not an amount: read with its whole
  // sentence on the page, so a quote cut before "the balance in instalments" is caught too.
  {
    const pageText = doc.pages.find((p) => p.page === found.page)?.text ?? "";
    const from = Math.max(0, Math.min(found.offset, pageText.length)), quoteEnd = Math.min(pageText.length, found.end ?? found.offset + found.excerpt.length);
    const back = pageText.slice(Math.max(0, from - 400), from), after = pageText.slice(quoteEnd, quoteEnd + 800);
    // The quote's own sentence, back to its start and on through the two sentences after it (scheduleFigure reads that far).
    const ends = [...after.matchAll(/[.;](?:\s|$)/g)].map((e) => e.index! + 1);
    const sentences = back.slice(Math.max(0, back.search(/[^.;]*$/))) + pageText.slice(from, quoteEnd) + after.slice(0, ends[2] ?? after.length);
    if (scheduleFigure(found.excerpt, value) || (moneyFiguresIn(found.excerpt).some((f) => sameValue(f.value, value)) && scheduleFigure(sentences, value)))
      return { ok: false, why: "the figure is when or how a large claim is paid in parts, not an amount of cover" };
  }
  {
    const pageText = doc.pages.find((p) => p.page === found.page)?.text ?? "", start = rowLine(pageText, found.offset).start;
    const quoted = pageText.slice(start).split("\n").slice(0, found.excerpt.split("\n").length);
    const own = quoted.findIndex((line) => numbersIn(line).some((n) => sameValue(n, value)));
    if (own >= 0 && inScale(doc, pageText, start + quoted.slice(0, own).reduce((n, line) => n + line.length + 1, 0), quoted[own], value)) return { ok: false, why: "the figure is printed in thousands or millions" };
  }
  {
    const pageText = doc.pages.find((p) => p.page === found.page)?.text ?? "", place = figurePlace(pageText, found, value);
    const wraps = !!place && /^\W*(?:[A-Z]{0,3}\$|RM|[A-Z]{3})?\s*$/i.test(place.line.slice(0, place.at)) && notPaidAbove(pageText.slice(0, place.start).replace(/\n$/, "").split("\n").at(-1)!);
    if (place && (wraps || NOT_PAID_BEFORE.test(place.line.slice(0, place.at).split("\t").at(-1)!.replace(/\s+/g, " "))) && !/^[^.;]{0,200}\b(?:unless|until|except|more\s+than\s+once)\b/i.test(pageText.slice(place.start + place.end))) return { ok: false, why: "the page says the figure is not paid" };
  }
  const scaled = figures[0] ? scaledCell(doc, found, value) : null;
  if (scaled && scaled === figures[0].currency) return { ok: true, amount: { value, text: formatMoney(SIGN[scaled] ?? scaled + " ", value), currencyResolved: true, illustration: false } };
  // Only a figure printed with its currency sign counts: a percentage, a count, a plan number or a code never does. A page
  // that declares one currency for all its figures (a policy schedule) gives that currency to a figure written as an amount.
  if (!moneyFiguresIn(found.excerpt).some((f) => sameValue(f.value, value))) {
    const pageText = doc.pages.find((p) => p.page === found.page)?.text ?? "";
    const signTable = tableCurrency(pageText, found.offset);
    // A page that already declares its currency ("All amounts are in Singapore dollars") is read as before: the words
    // over a table matter only where nothing else on the page settles the currency.
    const rowAt = rowLine(pageText, found.offset).start;
    // Words quoted with the heading or the row above them: the one line that prints the figure is its row.
    const quoted = pageText.slice(rowAt).split("\n").slice(0, found.excerpt.split("\n").length), rows = quoted.join("\n");
    const figureRows = quoted.filter((line) => line.split(/\t|:/).some((c) => numbersIn(c).some((n) => sameValue(n, value))));
    const figureRow = figureRows.length === 1 ? figureRows[0] : rows;
    const figureRowAt = figureRows.length === 1 ? rowAt + quoted.slice(0, quoted.indexOf(figureRow)).reduce((n, line) => n + line.length + 1, 0) : rowAt;
    const colon = colonRows(pageText, figureRowAt, figureRow), plainTable = unnumbered(colon.page, colon.start, colon.row);
    const column = headedColumnCurrency(plainTable.page, plainTable.start, plainTable.row, value), own = labelledCurrency(pageText, figureRowAt, figureRow, value) ?? boxedCurrency(pageText, figureRowAt, figureRow, value);
    const marked = column && own && column !== own ? (own === "$" ? column : column === "$" ? own : null) : own ?? column;
    const headed = marked === "$" ? null : marked;
    const said = headed || signTable || pageCurrency(pageText) ? null : saidCurrencyTable(pageText, found.offset);
    const table = signTable ?? said?.code ?? null;
    // A title or a sentence prices only a row whose label names a sum, as a column's heading does.
    const printing = (plainTable.row === figureRow ? rows : plainTable.row).split("\n").map((line) => line.split(/\t|:/).map((c) => c.trim())).find((line) => line.slice(1).some((c) => numbersIn(c).some((n) => sameValue(n, value)))) ?? [];
    const printedIn = printing.slice(1).find((c) => numbersIn(c).some((n) => sameValue(n, value))) ?? "";
    const namedSum = printing.length > 1 && !PEOPLE.test(printing[0]) && labelsSum(printing[0], printedIn, value);
    const pageDeclared = pageCurrency(pageText) ?? table ?? (headed || !namedSum ? null : notedCurrency(plainTable.page, plainTable.row === figureRow ? rowAt : plainTable.start));
    const columns = signTable ? moneyTable(pageText, found.offset)!.plans : said?.plans ?? 0;
    const signed = figures[0]?.currency;
    // Under a table's own currency heading, a whole figure alone in a value cell ("...for Illness	100") is an amount too.
    // A row that names another currency itself never takes the page's or the table's: with no currency of its own that
    // the chat can read, its figure is left out, never shown in the declared one. So with its column, its section or a note.
    // The figure's own column, where its heading names the currency, comes before anything said of the page.
    const unsure = (code: string) => rowNamesOtherCurrency(rows, code) || tableNamesOtherCurrency(pageText, rowAt, rows, value, code, true) || doc.pages.some((p) => FIGURES_NOTE.test(p.text) || (new RegExp(String.raw`\t\s*${value}\s*(?:\t|$)`).test(rows) && givenAUnit(p.text, value, rows.split("\t")[0])));
    const declared = headed ? (unsure(headed) ? null : headed) : pageDeclared && (rowNamesOtherCurrency(rows, pageDeclared) || tableNamesOtherCurrency(pageText, rowAt, rows, value, pageDeclared)) ? null : pageDeclared;
    // Under "Limit ($)" the figure is shown as "$5,000" is where the cell prints it: with its sign, its currency not stated.
    const dollar = marked === "$" && !pageDeclared && !unsure("$");
    // A row prices its figure only when it prints one, or one under each plan column: "Physiotherapy	80	12" under "Limit
    // Per Visit / Max visits" holds a count beside the limit, and no cell of it is read as money (R72-1).
    // A plan column may print that the plan has no such cover ("Not applicable", "Nil", "-"): the row still holds one cell
    // under each plan. A benefit paid by time ("Weekly income", "Hospital cash", "Daily allowance") may print its figure
    // with the period after it ("500 per week, up to 52 weeks"): the figure before the period is the amount, and what
    // follows it (a count of weeks) never is. A words-only cell between the label and the figure ("Hospital cash	Days	90
    // per year") is a label of its own: the row is not a label and its values, and nothing on it is read this way.
    const cells = table ? rows.split("\n").flatMap((line) => {
      const [label, ...parts] = line.split("\t").map((c) => c.trim());
      const none = parts.filter((c) => NO_COVER_CELL.test(c)).length;
      const own = parts.flatMap((c) => (/^\d{1,3}(?:,\d{3})*(?:\.\d{2})?$/.test(c) ? [Number(c.replace(/,/g, ""))] : []));
      const timed = !own.length && PAID_BY_TIME.test(label ?? "") && parts.every((c) => !c || NO_COVER_CELL.test(c) || /\d/.test(c)) ? parts.flatMap((c) => { const m = PERIOD_CELL.exec(c); return m ? [Number(m[1].replace(/,/g, ""))] : []; }) : [];
      const priced = own.length ? own : timed;
      // Beside a figure printed with its own period, a cell that is only a length of time ("52 weeks", "Up to 365 days")
      // says how long it is paid, in a column of its own: "Weekly income	52 weeks	500 per week" prices the 500 (Test
      // engineer, PR 1391 confirm LOW). The length is never the amount.
      // Never beside "90 per year", which counts days as easily as dollars, a figure as small as a count ("3 per day"), or a
      // second length (Test engineer, PR 1434).
      const lengthAside = timed.length === 1 && timed[0] >= 25 && !parts.some((c) => /\b(?:per|a|each)\s+year\b/i.test(c)) && parts.filter((c) => TIME_COUNT_CELL.test(c)).length === 1;
      const figured = parts.filter((c) => /\d/.test(c) && !(lengthAside && TIME_COUNT_CELL.test(c))).length;
      return (priced.length === 1 && (own.length === 1 || figured === 1)) || (columns > 1 && priced.length + none === columns && priced.length === figured) ? priced : [];
    }) : [];
    const inQuote = (v: number) => numbersIn(found.excerpt).some((n) => sameValue(n, v));
    // Under a currency said in words, the row itself must price its figure: one figure on the row, or one under each plan
    // column. A second figure under any other heading ("Limit	Points") may be a count, so nothing on that row is money.
    const saidRowPriced = !said || (plainTable.row === figureRow ? rows : plainTable.row).split("\n").every((line) => {
      const figures = line.includes("\t") ? line.split("\t").slice(1).filter((c) => /\d/.test(c)).length : numbersIn(line).length;
      // A run of years across the columns ("2,026	2,027") is a row of years, not of amounts.
      const values = line.includes("\t") ? line.split("\t").slice(1).flatMap((c) => numbersIn(c).slice(0, 1)) : [];
      const years = values.length > 1 && values.every((v, i) => Number.isInteger(v) && v >= 1900 && v <= 2100 && (i === 0 || v === values[i - 1] + 1));
      // A label that names a time or a count ("Cover ends	2,049", "Expiry age	65") holds no money either.
      // "Surgery	2,000": a round sum with its comma is no year where its label names a sum.
      const roundSum = figures === 1 && namedSum && saidLabelBracketsPlain(line.split("\t")[0].trim()) && value % 100 === 0 && /^[1-9]\d{0,2}(?:,\d{3})+(?:\s+(?:per|a|each)\s+[a-z]+)?$/i.test(printedIn);
      const counted = line.includes("\t") && !roundSum && !saidLabelPrices(labelAlone(line.split("\t")[0].trim()), line.split("\t").slice(1), said.plans);
      const none = line.includes("\t") ? line.split("\t").slice(1).filter((c) => NO_COVER_CELL.test(c.trim())).length : 0;
      const unnamed = said.worded && !labelsSum(line.split("\t")[0].trim(), String(value), value);
      return !years && !counted && !unnamed && (figures <= 1 || (said.plans > 1 && figures + none === said.plans));
    });
    // A document that prints no currency anywhere (a schedule of plain figures, no sign, code or currency field on any page):
    // a printed amount is still the document's amount, shown as printed with its currency said to be not stated, never
    // given a currency and never dropped as "not printed" (live 13 Nov: a TPD answer left out two printed sums, S$100,000
    // and S$13,500 by Coverage's reading, as amounts it "couldn't find printed"). Any currency printed anywhere in the
    // document leaves the figure unresolved as before: it may be that currency or another.
    // Only a figure shaped as an amount ("100,000.00", "181.44"): a bare whole number in a document with no currency is as
    // likely a count or a code.
    const amountShaped = [...found.excerpt.matchAll(AMOUNT_SHAPED)].some((m) => sameValue(Number(m[0].replace(/,/g, "")), value));
    const noCurrencyAnywhere = !declared && amountShaped && printsNoCurrency(doc);
    // The household's own currency (Account settings), as the document reading uses it: only for a figure shaped as an
    // amount, on a page where nothing the document or its related documents print names another currency (a bare "$"
    // blocks it), and only when the amount given is in that currency. Home and Coverage show the same figure in it (live
    // f954eb2: PW9 and EJ7 cards said "Currency not stated" in chat while Home showed S$).
    const ownCurrency = !declared && amountShaped && (!signed || signed === "$" || signed === household.currency) ? householdCurrencyFor(household, doc, found.page, value, st.person ?? null) : null;
    const bareRow = !!declared && inQuote(value) && rows.split("\n").length === 1 && !doc.pages.some((p) => (p.page !== found.page && FIGURES_NOTE.test(p.text)) || givenAUnit(p.text, value, rows.split("\t")[0]));
    const columnPriced = bareRow && declaredColumnPrices(pageText, rowAt, rows, value, declared!);
    if (!(declared || ownCurrency || noCurrencyAnywhere || dollar) || !(saidRowPriced || columnPriced) || !(plainAmountsIn(found.excerpt).some((v) => sameValue(v, value)) || ((headed || dollar) && inQuote(value)) || cells.some((v) => sameValue(v, value) && inQuote(v)) || (bareRow && bareRowPrices(pageText, rows, value, declared!)) || columnPriced) || (declared && signed && signed !== "$" && signed !== declared)) return { ok: false, why: "the amount is not printed with its currency in the quoted words" };
    const at = [...found.excerpt.matchAll(PLAIN_AMOUNT)].find((m) => sameValue(Number(m[1].replace(/,/g, "")), value)) ?? [...found.excerpt.matchAll(/(?<![\d.,])\d[\d,]*(?:\.\d+)?(?![\d.,]*\d)/g)].find((m) => sameValue(Number(m[0].replace(/,/g, "")), value));
    // A figure whose row names a count or a rate is not money, whatever the page's currency (R59-6).
    const label = at ? found.excerpt.slice(Math.max(0, found.excerpt.lastIndexOf("\n", at.index) + 1), at.index) : "";
    // "Per visit" and "per (policy) year" say how often a sum applies, not what is counted; "limit" never makes a count money (R68-1).
    // "Term" and "plan" in a cover's own name ("Term Life", "Long Term Care", "Harbour Flexi Plan", "Hospital Plan B") are
    // not what its figure counts; they count only as a cell of their own ("Premium Term", "Policy Term (Years)", "Plan",
    // "Plan No."), whatever money word is beside it (follow-up to #460: such covers' sums were dropped from the chat).
    // The figure's own label: the nearest cell before it on its page row, a status cell ("In Force") aside. Only that cell
    // can make the figure a term or a plan number: "Plan Type:  Harbour Flexi Plan  Sum Assured:  100,000.00" is a sum (Critic #463).
    const printedFigure = at?.[1] ?? at?.[0] ?? "";
    const figureAt = new RegExp(String.raw`(?<![\d.,])${printedFigure.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\d.,]*\d)`);
    const rowText = rows.split("\n").find((l) => !!printedFigure && figureAt.test(l)) ?? "";
    const ownCell = rowText.slice(0, rowText.search(figureAt)).split(/\t| {2,}|:|\|/).map((c) => c.trim()).filter((c) => c && !STATUS_CELL.test(c)).at(-1) ?? "";
    // A figure printed with its period ("500 per week, up to 52 weeks") is read by its row's own label alone: the cell
    // before it under another plan column holds that plan's count of weeks, which says nothing of this figure. "Per day",
    // "per week" and "per month" in a label say what the sum is paid for, as "per year" does ("Hospital cash per day").
    const figureCell = rowText.includes("\t") ? rowText.split("\t").slice(1).find((c) => figureAt.test(c)) : undefined;
    const ownLabel = figureCell && PERIOD_CELL.test(figureCell.trim()) ? rowText.split("\t")[0] : label;
    const counted = ownLabel.replace(COMPASSIONATE, " ").replace(/\bper\s+(?:policy\s+)?(?:year|visit|annum|day|night|week|month|stay)\b/gi, " ").replace(/\b(?:term|plans?)\b/gi, " ");
    // "Per day", "per week", "per month" or "per stay" set aside, a small figure is money only where its label names money:
    // "Physiotherapy per week 3" and "Home nursing per day 8" count sessions and hours (Test engineer, PR 1391 retest).
    // A figure with cents, one no count of sessions or hours reaches ("Room and board per day 80"), or one whose label
    // names a charge or a payment in the plural or by its place is money (Test engineer, PR 1434: 34 real rows hidden).
    const perStay = /\bper\s+stay\b/i.test(ownLabel);
    if ((perStay ? value < 100 : /\bper\s+(?:day|night|week|month)\b/i.test(ownLabel) && (value < 25 || COUNTED_THING.test(counted))) && !/\.\d{2}$/.test(printedFigure)
      && !SMALL_MONEY_WORD.test(counted) && !(!perStay && value >= 15 && SMALL_MONEY_FROM_15.test(counted) && !COUNTED_THING.test(counted))) return { ok: false, why: "the figure's row names a count or a rate, not money" };
    if (TERM_OR_PLAN_CELL.test(ownCell) || (TERM_OR_PLAN_BEFORE.test(label) && /^\d{1,4}(?:\.0+)?$/.test(at?.[1] ?? at?.[0] ?? ""))) return { ok: false, why: "the figure's row names a count or a rate, not money" };
    // A money word in a label makes its figure money only where the label's own head ends at it: "Hospital benefit days
    // 90", "Benefit rate 3.50", "Income benefit period (months) 24" and "Daily hospital income - days payable 60" name a
    // count or a rate, and each was shown as S$ under a table's own "(S$)" line (Test engineer, PR 1391 B1 parity note).
    // The head is the label before any comma, bracket, dash or "at/until/for/per ..." ("Death benefit up to age 75" and
    // "Premium for the period ..." are sums); a bracket that holds only a unit ("(months)") and "days payable" are counts.
    const labelCell = rowText.includes("\t") ? rowText.split("\t")[0] : ownCell;
    // "Total premium this year", "Premium year 1", "Benefit during waiting period" and "Juvenile benefit below age 5" say
    // when or for whom a sum applies: those words are set aside (Test engineer, PR 1406: each was newly hidden).
    const head = saidHead(labelCell).replace(/\b(?:term|plans?)\b/gi, " ")
      .replace(/\b(?:this|each|every|policy|first|last|current|next)\s+year\b|\byear\s+\d+\b|\bduring\s+(?:the\s+)?(?:[a-z]+\s+)?period\b|\b(?:below|above|under|over|from|to|after|before)\s+age\s+\d+\b/gi, " ");
    const lastAt = (re: RegExp, text: string) => Math.max(-1, ...[...text.matchAll(re)].map((m) => m.index!));
    const headCount = lastAt(COUNT_LABEL_WORD, head), headMoney = lastAt(MONEY_LABEL_WORD, head);
    if (headedByCount(labelCell, value, printedFigure)) return { ok: false, why: "the figure's row names a count or a rate, not money" };
    // "Policy year limit	600,000" and "Pre-hospital treatment (within 180 days)	2,500": a figure printed as a sum, beside a label
    // that names one once its brackets of time are set aside.
    const plainSum = !!declared && /^\d{1,3}(?:,\d{3})+(?:\.\d{2})?$/.test(printedFigure) && labelAlone(labelCell) !== labelCell.replace(/\s+/g, " ").trim() && labelsSum(labelCell, printedFigure, value);
    if (!plainSum && ((headCount >= 0 && headMoney >= 0 && headCount > headMoney) || UNIT_BRACKET.test(labelCell) || /\b(?:days?|weeks?|months?|years?|nights?|visits?)\s+payable\b/i.test(labelCell))) return { ok: false, why: "the figure's row names a count or a rate, not money" };
    if (!plainSum && new RegExp(COUNT_LABEL_WORD.source, "i").test(counted) && !new RegExp(MONEY_LABEL_WORD.source, "i").test(counted)) return { ok: false, why: "the figure's row names a count or a rate, not money" };
    // With no currency anywhere, nothing else says the figure is money: a row that names a count, a rate, an age or a term
    // gives no amount, whatever else it names ("Benefit Age  99", "Premium Term (Years)  20"), Critic #460.
    if (!declared && /\b(?:units?|rates?|ages?|years?|yrs?|points?|factors?|percent(?:age)?|days?|months?|weeks?|times|ratio|count|number|sessions?|visits?|claims|stays?|admissions?|nights?|co-?insurance|(?:premium|policy|benefit|cover(?:age)?|payment)\s+(?:term|period))\b|\bno\.(?!\w)/i.test(label)) return { ok: false, why: "the figure's row names a count or a rate, not money" };
    const currency = declared ?? ownCurrency;
    if (!currency) return { ok: true, amount: { value, text: upTo(found.excerpt, at?.index ?? -1) + formatMoney(dollar ? "$" : "", value), currencyResolved: false, illustration: false } };
    return { ok: true, amount: { value, text: upTo(found.excerpt, at?.index ?? -1) + formatMoney(SIGN[currency] ?? currency + " ", value), currencyResolved: true, illustration: false, ...(declared ? {} : { fromSettings: true }) } };
  }
  // The sign is the one the quoted words print with the figure ("$10,000" stays "$10,000" whatever the model wrote, R-H1).
  const printed = moneyFiguresIn(found.excerpt).find((f) => sameValue(f.value, value))!;
  const cur = currencyOf(printed.raw ?? raw, found.excerpt, doc, found.page);
  // A bare "$" names no currency: where the stored reading or the benefit table already shows this very figure, for this
  // person, in the household's set currency (settingCurrencyFigures) and the page still allows it, the chat shows it the
  // same way with the same note, as Coverage does (fresh review 12 Dec: "$120, Currency not stated" beside Coverage's S$120).
  const own = !cur.resolved && printed.currency === "$" && !moneyFiguresIn(found.excerpt).some((f) => f.currency !== "$") ? householdCurrencyFor(household, doc, found.page, value, st.person ?? null) : null;
  if (own) return { ok: true, amount: { value, text: upTo(found.excerpt, printed.raw ? found.excerpt.indexOf(printed.raw) : -1) + formatMoney(SIGN[own] ?? own + " ", value), currencyResolved: true, illustration: false, fromSettings: true } };
  return { ok: true, amount: { value, text: upTo(found.excerpt, printed.raw ? found.excerpt.indexOf(printed.raw) : -1) + formatMoney(cur.sign, value), currencyResolved: cur.resolved, illustration: false } };
}
/** Words that already say a figure is the household's own share of a bill. */
const SAYS_SHARE = /\b(?:deductibles?|excess(?:es)?|co-?pay(?:ments?)?|co-?insurance|out[\s-]of[\s-]pocket|OOP|stop[\s-]loss|you\s+(?:pay|would\s+pay|must\s+pay|have\s+to\s+pay)|your\s+(?:own\s+)?share)\b/i;
/** Words that say the plan pays, covers or refunds the figure, or that the household pays nothing: model words on a share
 * card with any of these give way to the row's label, even when they also name the share (Critic on PR 1124). */
const SAYS_PLAN_PAYS = /\b(?:(?:plan|policy|insurer|insurance|scheme|cover)\s+(?:will\s+|would\s+)?(?:pays?|covers?|reimburses?|refunds?|takes?\s+care)|pays?\s+(?:this|it|that|for\s+you)|(?:is|are|gets?|be)\s+(?:paid|covered|reimbursed|refunded)|covered\s+up\s+to|you\s+pay\s+nothing|nothing\s+to\s+pay|reimburs\w*|refund\w*|payouts?|benefits?|claimable|you\s+(?:can|could|may)\s+(?:claim|get|receive))\b/i;
/** The label of the row a figure sits on when that row is the household's own share of a bill, "" when it is one with no
 * label of its own, and null when it is not one. */
function shareRowLabel(doc: HouseholdDocument, found: Found, value: number): string | null {
  const page = doc.pages.find((p) => p.page === found.page);
  if (!page) return null;
  const row = rowLine(page.text, found.offset).text;
  const label = () => lineLabel(row, value).replace(/(?:[A-Z]{1,3}\$|R\$|Rp\.?|RM|€|£|¥|₹|₩|₱|฿|₫|Fr\.|kr\.?|\$|\b[A-Z]{3})?[\s:;,=–—-]*$/u, "").trim();
  // The share named right after the figure ("Emergency room US$250 copay"; TE2 on PR 1124): the row's label with that word.
  const after = shareAfterFigure(row, value);
  if (after && !shareOfBill({ evidenceText: row, amount: value })) return [label(), after].filter(Boolean).join(" ");
  if (!shareOfBill({ evidenceText: row, amount: value })) return null;
  return lineLabel(row, value).replace(/(?:[A-Z]{1,3}\$|R\$|Rp\.?|RM|€|£|¥|₹|₩|₱|฿|₫|Fr\.|kr\.?|\$|\b[A-Z]{3})?[\s:;,=–—-]*$/u, "").trim();
}
/** A share of the bill printed right after the figure ("US$250 copay", "$500 deductible applies", "S$100 excess each claim"),
 * never a cover named for it ("US$500 excess waiver", "excess protection", "deductible refund"). The share's word as printed,
 * or null. Every printing of the figure on the row must be followed by one. */
// The share word sits directly after the figure (or after a "per visit" unit, never "a day") and names nothing after it: a share word followed by its own figure or
// percent ("US$500,000 deductible US$1,500", "US$8,000 co-insurance 10%"), "applies" or "of" ("excess of loss") says
// the figure is a benefit with a share beside it (Critic on PR 1135), so that row stays as on main.
const SHARE_AFTER = /^\s*(?:(?:per|each)\s+\w+\s+)?(co-?pay(?:ments?|s)?|deductibles?|excess(?:es)?|co-?insurance|out[\s-]of[\s-]pocket(?:\s+(?:maximum|max|limit|costs?))?)\b(?!\s*(?:waiver|protection|cover(?:age)?|benefit|refund|reimburse\w*|buy[\s-]?back|insurance|is\s+waived|waived|applies|apply|of\b))(?![^.;\n]{0,24}?(?:\d|%))/i;
function shareAfterFigure(row: string, value: number): string | null {
  const at = moneyFiguresIn(row).filter((f) => f.value === value);
  if (!at.length) return null;
  const words = at.map((f) => row.slice(row.indexOf(f.raw) + f.raw.length).match(SHARE_AFTER)?.[1] ?? null);
  return words.every(Boolean) ? words[0]! : null;
}
/** "Up to " when the quoted words print the figure as a limit ("Up to S$500 per incident", "up to maximum of $500",
 * "funeral expenses of up to $2,000"): a cap is never shown as a plain amount (Evidence Reviewer, 21 Oct: B1, C2, D1, H10). */
const CAP_BEFORE = /\b(?:up\s+to|maximum|max\.?|not\s+exceeding|limited\s+to|capped\s+at)(?:\s+(?:a\s+)?(?:maximum|max\.?))?(?:\s+(?:amount\s+)?of)?\s*:?\s*$/i;
function upTo(excerpt: string, at: number): string {
  // A cap word ending the line above, with only a wrapped name's words before the figure, is a limit too: "Up to " is the
  // safe side, so the name is not checked here (capIntroduces checks it before a maximum is used).
  return at >= 0 && (CAP_BEFORE.test(excerpt.slice(Math.max(0, at - 40), at)) || !!wrappedCapGap(excerpt, at)) ? "Up to " : "";
}
/** A cell that wraps beside its benefit's wrapped name: the cap word ends one line and the next line starts with a few words
 * (letters only), then the figure at `at` ("... up to a maximum of\ncoronary artery RM 25,000"). The line with the cap word
 * and those words, or null. Nothing else may sit between them: no figure, number, %, colon, bar, second line or more than
 * six words. */
function wrappedCapGap(excerpt: string, at: number): { line: string; gap: string } | null {
  if (at <= 0) return null;
  const start = excerpt.lastIndexOf("\n", at - 1) + 1;
  if (start === 0) return null;
  const gap = excerpt.slice(start, at);
  if (!/^[ \t]*\p{L}[\p{L}'’-]*(?: \p{L}[\p{L}'’-]*){0,5}[ \t]+$/u.test(gap)) return null;
  const line = excerpt.slice(excerpt.lastIndexOf("\n", start - 2) + 1, start - 1);
  return CAP_BEFORE.test(line.slice(-40)) ? { line, gap } : null;
}
/** Whether the figure at `at` in a cap's printed words is the maximum a cap word introduces in the same cell. Either the cap
 * word stands right before it ("up to a maximum of RM 25,000", "maximum of\nRM 25,000"), or the cell wraps beside the
 * benefit's own wrapped name and the rest of that name stands between them (TE-ACC-20261115-R4 HIGH 4: "Angioplasty and
 * other invasive treatment for 10% of the Sum Covered, up to a maximum of\ncoronary artery RM 25,000"). ALLOW-list for the
 * second: the words between (wrappedCapGap) are exactly the last words of the row's benefit name as the table read it, the
 * line with the cap word starts with the rest of that name, and the name is followed there by a column break or the
 * cell's first figure. So both lines are one row of this benefit, and the words name no other benefit or person. Anything
 * else, or no name, gives false and no maximum is used. */
export function capIntroduces(excerpt: string, at: number, benefit: string | null | undefined): boolean {
  if (at < 0) return false;
  if (CAP_BEFORE.test(excerpt.slice(Math.max(0, at - 40), at))) return true;
  const wrapped = benefit ? wrappedCapGap(excerpt, at) : null;
  if (!wrapped) return false;
  const words = (t: string) => t.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  const name = words(benefit!), tail = words(wrapped.gap), head = name.slice(0, name.length - tail.length);
  if (!head.length || !tail.length || tail.some((w, k) => w !== name[head.length + k])) return false;
  const lineWords = [...wrapped.line.matchAll(/[\p{L}\d]+/gu)];
  if (lineWords.length <= head.length || head.some((w, k) => lineWords[k][0].toLowerCase() !== w)) return false;
  // Before the name only spaces; after it a column break (tab, two spaces, a bar) or the cell's first figure.
  const last = lineWords[head.length - 1];
  if (/\S/.test(wrapped.line.slice(0, lineWords[0].index))) return false;
  return /^(?:\t|\s*\||\s{2,}|\s+(?=\d))/.test(wrapped.line.slice(last.index! + last[0].length));
}

/** What a stay of the given length could pay under a daily benefit (release-set B3, H4), from the quoted words alone. It
 * is worked out only when the row and its own lines print exactly one daily figure ("$30 per day"), one waiting period in
 * a read form ("after the 10th day", "from the 11th day", "does not pay for the first 2 days": readStayRule), one most-days
 * figure ("up to a maximum of thirty (30) days", "Max: 30 days"; a year of cover may be its period, "up to 365 days per
 * policy year", R4 H2-C), at most one yearly cap amount in the daily figure's currency, no other number of days, and no
 * other day rule ("less than", "minimum", "at least", "per admission", intensive care), R59-2. The stay must be one the household described as a stay ("in hospital 12 days",
 * "a 12-day stay"), R59-3. Anything less shows the daily benefit as printed. */
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };
const WARD_CLASS = String.raw`(?:[A-C][12]?\+?|class\s+[A-C][12]?|\d-bedded)`;
const STAY_WORDS = String.raw`(?:in\s+(?:the\s+)?hospital|hospitali[sz]ed|admitted|warded|stayed|in-?patient|stay(?:ing)?\s+in\s+(?:the\s+)?hospital)`;
// "Stayed in hospital there 4 days", "hospital cash ... for 25 days" (overnight run 23 Oct, N258, N145): a few words may
// stand between the stay and its length.
// "Admitted 10 days after the accident", "hospitalised 3 days ago" say when, not how long (Critic R169-4).
// "Hospitalised for 12 days after the fall" is a length: "for" says so (TE pr113 S10). "Admitted within 30 days of the trip"
// is not: the few words between never hold a word that says when (TE pr113 S5).
const NOT_LENGTH = String.raw`(?!\s+(?:ago|after|before|later|earlier|prior|since|from|into|of)\b)`;
// The words between never start a second clause ("warded and took leave for 5 days", "admitted then rested at home for
// 5 days": Test engineer, PR 1406 B2), so no "and", "then", "but" or a new subject.
const FILLER = String.raw`(?:\s+for\s+(?:observation|monitoring|tests|treatment|surgery|an?\s+operation))?(?:\s+(?!(?:for|about|around|within|after|before|by|until|of|ago|since|and|then|but|or|while|when|so|because|he|she|they|we|i|home)\b)[a-z][a-z0-9+&-]*){0,4}?`;
const stayPatterns = (n: string) => [new RegExp(String.raw`\b${STAY_WORDS}\b${FILLER}(?:(?:\s+for|(?<!\bin)\s+(?:about|around))\s+${n}\s*days?\b(?!\s+(?:ago|later|time)\b|['’]\s*time\b)|(?<!\bin)\s+${n}\s*days?\b${NOT_LENGTH})`, "gi"),
  new RegExp(String.raw`\b${n}[\s-]*days?\s+(?:in\s+(?:the\s+)?hospital|hospital\s+stay|stay|in\s+(?:the\s+|a\s+|an\s+)?(?:(?:hospital|private|general|${WARD_CLASS})\s+)?ward|as\s+an?\s+in-?patient|warded|hospitali[sz]ed)\b`, "gi"), new RegExp(String.raw`\b${n}-day\s+(?:hospital\s+)?stay\b`, "gi"),
  // "My stay was 5 days", "my hospitalisation lasted 5 days", "a hospital stay of 5 days", "discharged after 5 days"
  // (chat loop probe, 24 Dec: each gave the rate alone).
  // "Confinement" alone is the weeks at home after a birth, and "our stay", "his stay" are not the asker's own (Test
  // engineer, PR 1406 B3).
  new RegExp(String.raw`(?<!\b(?:our|his|her|their|your)\s+(?:(?:hospital|in-?patient)\s+)?)\b(?:(?:(?:hospital|in-?patient)\s+)?(?:stay|hospitali[sz]ation|admission)|(?:hospital|in-?patient)\s+confinement)\s+(?:was|is|lasted|took|will\s+be|would\s+be|of)\s+(?:for\s+)?(?:about\s+|around\s+)?${n}[\s-]*days?\b(?!\s+ago\b)`, "gi"),
  new RegExp(String.raw`\bdischarged\s+after\s+${n}[\s-]*days?\b`, "gi"),
  new RegExp(String.raw`\bhospital\s+cash\b[^.?!]{0,40}?\bfor\s+(?:a\s+)?${n}[\s-]*days?\b`, "gi")];
/** Whether a length of stay the patterns found is a stay in hospital. "In hospital for 5 days", "admitted for 5 days" and
 * "a 5-day hospital stay" say so themselves (a plan's name, "hospital cash", is not the stay's own word). A bare "stayed 5
 * days" or "a 5-day stay" is a hospital stay unless its sentence says another place or a trip for the stay: "My trip was
 * a 5-day stay in Bali. What does my hospital cash pay per day?", "I stayed home for 5 days with flu" and "My mother
 * stayed 5 days with us" were each worked out as a 5-day hospital stay (chat loop probe, 24 Dec). */
const HOSPITAL_SAID = /\b(?:hospitals?|hospitali[sz]\w*|warded|wards?|admitted|admission|discharged|in-?patient)\b/i;
const HOSPITAL_PRODUCT = /\bhospital(?:i[sz]ation)?\s+(?:cash|income|allowance|benefits?|plans?|cover|insurance|polic(?:y|ies)|riders?)\b/gi;
// Where a stay in hospital may be said to be: "stayed in ICU", "in a private room", "at the medical centre" (Critic, PR 1406).
const CARE_PLACE = String.raw`(?:the\s+|a\s+|an\s+)?(?:(?:private|general|single|shared|isolation|normal|${WARD_CLASS})\s+)?(?:hospital|wards?|ICU|HDU|rooms?|A&E|medical\s+cent(?:re|er)|clinic|intensive\s+care|high\s+dependency)\b`;
// "Stayed 5 days with pneumonia" says why, not where: "with" is a place only before people ("with us", "with my sister").
const WITH_ILLNESS = String.raw`with\s+(?:a\s+|an\s+|the\s+|bad\s+|severe\s+|high\s+|acute\s+)*(?:pneumonia|dengue|fever|flu|influenza|covid|infections?|chest|stomach|abdominal|pains?|complications?|food\s+poisoning|asthma|bronchitis|appendicitis|gastro\w*|kidney|heart|stroke|cancer|injur\w+|fractures?|burns?|sepsis|diarrh\w+|vomiting|bleeding|concussion)\b`;
const STAY_ELSEWHERE = new RegExp(String.raw`\bstay(?:ed|ing|s)?\s+(?:home\b|(?:at|with|in|on|near|over)\s+(?!${CARE_PLACE}))`, "i");
const PLACE_AFTER = new RegExp(String.raw`^\s+(?!${WITH_ILLNESS})(?:at|with|in|on|near|over)\s+(?!${CARE_PLACE}|total\b|all\b)`, "i");
/** "Stayed at Mount Alvernia for 5 days", "5 days at Gleneagles": a name after "at" may be the hospital's, so it is another
 * place only with a trip word in the sentence; "in Bali" and "with us" are places as they stand. */
/** "At Grandma's", "at Tom's": a name with a possessive after "at" is someone's home (Critic, PR 1406 LOW). */
const SOMEONES_HOME = /^(?!(?:St\.?|Saint)\s)(?!(?:[A-Z][\w.'’&-]*\s+(?:and\s+)?)*(?:Hospital|Medical|Clinic)\b)(?!(?:[A-Z][\w-]*\s+)*(?:Women|Children)['’]s\b)(?:[A-Z][\w-]*\s*)+['’]s(?![\w])/;
const namedAfterAt = (text: string, m: RegExpExecArray) => /\bat\s+$/i.test(m[0]) && /^[A-Z]/.test(text.slice(m.index + m[0].length)) && !SOMEONES_HOME.test(text.slice(m.index + m[0].length));
/** Whether a message says a hospital in its own words (a plan's name, "hospital cash", is not one). */
/** Whether the stay's own part of its sentence (up to a comma) says a hospital in its own words (a plan's name, "hospital
 * cash", is not one), and not as the place left behind: "I was discharged and then stayed at Shangri-La for 5 days", "I
 * left hospital and stayed at Marina Bay Sands", "ICU nurse here, stayed in a shared room 5 days" say none (Test engineer,
 * PR 1406 retest 2). */
const hospitalWordIn = (q: string, at: number) => {
  const sentence = sentenceAt(q, at), from = Math.max(0, sentence.before.lastIndexOf(",") + 1), rest = sentence.text.slice(sentence.before.length), end = rest.indexOf(",");
  const part = (sentence.before.slice(from) + (end < 0 ? rest : rest.slice(0, end))).replace(HOSPITAL_PRODUCT, " ");
  // The words must say the asker was in it ("I was warded", "I got admitted", "I am in hospital"), or the name be a
  // hospital's own ("at Raffles Medical Centre"). "I work at the hospital and stayed at Sentosa", "The hospital was full so
  // I stayed at Raffles", "My wife was admitted so I stayed at Marina Bay Sands" (a carer's stay) and "I was not admitted
  // but stayed at ..." say neither (Test engineer, PR 1406 retest 3).
  const mine = /\bI\s+(?:was|am|got|have\s+been|had\s+been|had\s+to\s+be|will\s+be|would\s+be)\s+(?:hospitali[sz]ed|warded|admitted|an?\s+in-?patient|in\s+(?:the\s+|a\s+)?(?:hospital|ICU|HDU|ward))\b/i.test(part);
  return (mine || /\bat\s+(?:[A-Z][\w'’-]*\s+){1,4}(?:Hospital|Medical\s+Cent(?:re|er))\b/.test(part)) && !/\b(?:left|leaving|leave|discharged?|out\s+of|after|then|before)\b/i.test(part);
};
const ROOM_SAID = /\b(?:in|at)\s+(?:the\s+|a\s+|an\s+)?(?:[a-z0-9+-]+\s+)?rooms?\b/i;
/** `strict` is for a length the model did not give: with nothing but the household's words to go by, a name after "at"
 * ("I stayed at Marina Bay Sands for 5 days") or a room is in hospital only where the message says a hospital itself
 * (Test engineer, PR 1406 retest). */
const elsewhere = (q: string, at: number, strict = false) => {
  const sentence = sentenceAt(q, at).text, m = STAY_ELSEWHERE.exec(sentence), said = !strict || hospitalWordIn(q, at);
  return TRIP_SAID.test(sentence) || (!!m && !(said && namedAfterAt(sentence, m))) || (!said && ROOM_SAID.test(sentence));
};
const TRIP_SAID = /\b(?:trips?|holidays?|vacations?|hotels?|resorts?|cruises?|tours?|(?<!(?:doctor(?:['’]s)?|GP|clinic|hospital|specialist|follow-?up)\s)visit(?:s|ed|ing)?(?!\s+(?:to\s+)?(?:the\s+|a\s+|my\s+)?(?:doctor|GP|clinic|hospital|A&E|specialist|polyclinic))|quarantine|chalets?|villas?|airbnb)\b/i;
/** The sentence of a message that holds a position, and the part of it before that position. */
function sentenceAt(q: string, at: number): { text: string; before: string } {
  const from = Math.max(0, ...[...q.slice(0, at).matchAll(/[.?!]\s+|\n/g)].map((m) => m.index! + m[0].length));
  const end = q.slice(at).search(/[.?!](?:\s|$)|\n/);
  return { text: q.slice(from, end < 0 ? q.length : at + end), before: q.slice(from, at) };
}
/** "It was not 5 days in hospital, it was 5 nights", "5 nights, not 5 days": a length said after "not" is the one the
 * household takes back, never the stay's (Test engineer, PR 1391 nights MED). */
const negated = (q: string, at: number) => /(?:\bnot|n['’]t|\bnever)(?:\s+(?:in|at|for|about|around|even|quite|really|actually|the|a|hospital|ward|admitted|warded|hospitali[sz]ed|been|there))*\s+$/i.test(q.slice(0, at));
/** "Less than 5 days", "almost 5 days", "not more than 5 days": no length is given (Test engineer, PR 1406). */
const hedged = (q: string, m: RegExpMatchArray) => {
  const v = m[1] ?? m[2] ?? "";
  const at = m.index! + Math.max(0, m[0].search(new RegExp(String.raw`\b${v}(?![a-z\d])`, "i")));
  return /\b(?:(?:less|more|fewer)\s+than|almost|nearly|under|over|at\s+least|at\s+most|up\s+to|max(?:imum)?(?:\s+of)?)\s+$/i.test(q.slice(0, at)) || negated(q, at);
};
function hospitalStay(q: string, m: RegExpMatchArray, strict = false): boolean {
  if (negated(q, m.index!) || hedged(q, m)) return false;
  if (HOSPITAL_SAID.test(m[0].replace(HOSPITAL_PRODUCT, " "))) return true;
  // "My stay was 5 days in Bali": a place said straight after the length is where the stay was.
  const rest = q.slice(m.index! + m[0].length), after = PLACE_AFTER.exec(rest);
  return !elsewhere(q, m.index!, strict) && !(after && !((!strict || hospitalWordIn(q, m.index!)) && namedAfterAt(rest, after)));
}
/** Whether every place the conversation's latest stay of this length is said gives it as another person's than the
 * card's: "My son was in hospital for 5 days. What is my hospital cash?" is the son's stay, never worked out on the
 * asker's own card. The person is the one named before the stay in its sentence, by a family word ("my son", "our
 * helper") or by another member's name; the card's own name there, or a family word that fits the card's person as the
 * household set them, keeps the stay. A stay with no person before it is the asker's or the turn's, as before. */
const RELATIVE_SAID = /\b(?:my|our)\s+(?:(?:elder|younger|eldest|youngest|older|oldest|little|late|domestic|dear|first|second|third)\s+)?(son|daughter|child|kid|baby|boy|girl|wife|husband|spouse|partner|mother|mum|mom|mummy|father|dad|daddy|parent|brother|sister|sibling|helper|maid|friend|grand(?:mother|father|ma|pa|son|daughter|child)|aunt|uncle|cousin|niece|nephew|(?:mother|father|son|daughter|brother|sister)-in-law|boss|colleague|tenant)\b/gi;
const RELATIVE_FITS: Record<string, RegExp> = { child: /^(?:son|daughter|child|kid|baby|boy|girl)$/i, son: /^(?:son|child|kid|baby|boy)$/i, daughter: /^(?:daughter|child|kid|baby|girl)$/i, spouse: /^(?:wife|husband|spouse|partner)$/i,
  wife: /^(?:wife|spouse|partner)$/i, husband: /^(?:husband|spouse|partner)$/i, parent: /^(?:mother|mum|mom|mummy|father|dad|daddy|parent)$/i, mother: /^(?:mother|mum|mom|mummy|parent)$/i, father: /^(?:father|dad|daddy|parent)$/i,
  sibling: /^(?:brother|sister|sibling)$/i, helper: /^(?:helper|maid)$/i };
function stayOfAnother(asked: string[], days: number, person: string | null, household: Household): boolean {
  const n = String.raw`(\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
  const value = (m: RegExpMatchArray) => { const v = m[1] ?? m[2]; return /^\d+$/.test(v) ? Number(v) : NUMBER_WORDS[v.toLowerCase()]; };
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? "";
  const own = household.members.find((m) => m.name === person);
  for (const q of asked) {
    const said = stayPatterns(n).flatMap((re) => [...q.matchAll(re)]).filter((m) => hospitalStay(q, m) && value(m) === days);
    if (!said.length) continue;
    return said.every((m) => anotherBefore(sentenceAt(q, m.index!).before, person, household) || othersStay(q, m, person, household));
  }
  return false;
}
/** A stay that is a carer's, or whose own subject is someone who is not the card's person: "I stayed in the ward for 5 days
 * to look after her", "Dana was in hospital for 5 days" (no member of the household), "My neighbour was warded", "The dog
 * was warded". Each was worked out as the asker's own hospital stay (chat loop probe, 25 Dec). Only the stay's own part of
 * the sentence (up to a comma, "and" or "but") is read for a carer's words, and only closed lists of people count: "with
 * my broken arm", "because my appendix was infected" and "Unfortunately was in hospital" stay the asker's own. */
const KIN = String.raw`(?:son|daughter|child|children|kids?|boy|girl|wife|husband|spouse|partner|mother|mum|mom|mummy|father|dad|daddy|parents?|brother|sister|grand(?:mother|father|ma|pa|son|daughter|child)|aunt|auntie|uncle|cousin|niece|nephew|(?:mother|father|son|daughter|brother|sister)-in-law|friend|helper|maid|neighbou?r)`;
const CARER_SAID = new RegExp(String.raw`\b(?:(?:look(?:ed|ing)?\s+after|car(?:e|ed|ing)\s+for|tak(?:e|ing)\s+care\s+of|accompan(?:y|ied|ying)|(?:be|being)\s+with)\s+(?:him|her|them|(?:(?:my|our|the)\s+)?(?:\w+\s+)?${KIN}\b)|as\s+(?:an?|the|his|her|their|my\s+[\w'’]+)\s+(?:care-?(?:giver|r)|companion)\b|(?:by|at)\s+(?:his|her|their|(?:my|our)\s+${KIN}['’]s)\s+(?:side|bedside)\b|(?:while|when|because|as)\s+(?:he|she|(?:my|our)\s+(?:\w+\s+)?${KIN})\s+(?:was|were|had|is|has)\s+(?:very\s+|so\s+|also\s+|being\s+)*(?:ill|sick|unwell|warded|admitted|hospitali[sz]ed|in\s+(?:the\s+)?(?:hospital|ward|icu)|operated|(?:having|recovering|treated)\b|(?:an?\s+|her\s+|his\s+)?(?:surgery|operation))\b|for\s+(?:my|our)\s+(?:\w+\s+)?${KIN}['’]s\s+(?:operation|surgery|treatment|admission|illness)\b)`, "i");
/** "with my son" beside the stay: his stay or hers, unless he only visited or helped. */
const STAY_WITH_KIN = new RegExp(String.raw`(?<!\b(?:together|(?:sharing|shared|same)\s(?:(?:a|the)\s)?(?:hospital\s)?(?:ward|room))\s)\bwith\s+(?:my|our)\s+(?!(?:new\s?born|new|baby)\b)(?:\w+\s+)?${KIN}\b(?!\s+(?:by|at|beside|visiting|looking|helping|caring|taking|around|there)\b|['’]s)`, "i");
const NOT_FAMILY = /^(?:(?:my|our|the|an?|his|her|their)\s+)?(?:\S+\s+)?(?:neighbou?r|dog|cat|puppy|kitten|pet|teacher|classmate|flatmate|housemate|roommate|fianc[eé]e?|girlfriend|boyfriend|relative|in-?laws?|godson|goddaughter|godmother|godfather|employee|driver|nanny|landlord|landlady|client|customer|student|friend|colleague)$/i;
const NOT_A_SUBJECT = /^(?:I|Me|Myself|My|Our|The|An?|This|That|These|Those|There|Here|It|We|You|If|In|On|At|For|After|Before|Since|Who|Which|What|When|Where|How|Why|And|But|So|Then|Or|Yes|No|Yeah|Ok|Okay|Hi|Hello|Hey|Sorry|Thanks|Was|Am|Is|Been|Just|Already|Also|Last|Next|First|Yesterday|Today|Tonight|Someday|Once|Still|Never|Stay|Hospital|Hospitali[sz]ation|Admission|Treatment|Surgery|Operation|Illness|Accident|Insured|Policyholder|Patient|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Christmas|Easter|Dengue|Covid|[A-Z]\w*ly)$/i;
function othersStay(q: string, m: RegExpMatchArray, person: string | null, household: Household): boolean {
  const { text, before } = sentenceAt(q, m.index!);
  const rest = text.slice(before.length), end = rest.search(/[,;]|\s(?:and|but)\s/);
  const own = end < 0 ? rest : rest.slice(0, end);
  // "with him", "with Leo", "to be with Otto": someone else of the household was the one in hospital.
  const others = household.members.filter((o) => o.name !== person).map((o) => (o.name.trim().split(/\s+/)[0] ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean);
  const withAnother = (t: string) => new RegExp(String.raw`(?<!\b(?:together|(?:sharing|shared|same)\s(?:(?:a|the)\s)?(?:hospital\s)?(?:ward|room))\s)\bwith\s+(?:him|her|them${others.map((o) => `|${o}`).join("")})\b(?!\s+(?:by|at|beside|visiting|looking|helping|caring|taking|around|there)\b|['’]s)`, "i").test(t);
  if (/\bI\b[^,;]*$/.test(before + rest.slice(0, m[0].length)) && (CARER_SAID.test(own) || STAY_WITH_KIN.test(own) || withAnother(own) || /\bwas\s+(?:an?|the|his|her|their)\s+care-?(?:giver|r)\b/i.test(before + rest.slice(0, m[0].length)))) {
    // "I was in hospital for 5 days with my son", on the son's own card, is his stay.
    const kin = [...own.matchAll(RELATIVE_SAID)].map((r) => r[1]), fits = RELATIVE_FITS[(household.members.find((o) => o.name === person)?.relationship ?? "").toLowerCase()];
    return !kin.some((k) => fits?.test(k));
  }
  // "My mum was in hospital. She stayed for 5 days": the person named nearest before "she" in the message.
  const pronoun = [...(before + rest.slice(0, m[0].length)).matchAll(/\b(?:he|she|I)\b/gi)].at(-1);
  if (pronoun && pronoun[0] !== "I" && /^(?:he|she)$/i.test(pronoun[0])) return anotherBefore(q.slice(0, m.index!), person, household);
  // Who "was in hospital": the words right before the verb, from the sentence's start or its last comma or joining word.
  const clause = /(?:^|[,;:]|\s(?:and|but|because|when|if|that)\s)\s*([^,;:]*?)$/i.exec(before.trimEnd())?.[1] ?? "";
  const subject = /^(.+?)\s+(?:was|is|were|got|has|had)(?:\s+(?:been|being|also|just|then|only|recently))*$/i.exec(clause)?.[1]?.trim();
  if (!subject || /\bI\b/.test(subject)) return false;
  if (/^(?:someone|somebody)(?:\s+else)?$/i.test(subject) || NOT_FAMILY.test(subject)) return true;
  // A name, alone or after a title or "Uncle", that is no part of the card's person's own ("Des" is Desmond).
  const named = /^(?:(?:Mr|Mrs|Ms|Mdm|Madam|Miss|Dr|Uncle|Aunt|Auntie|Aunty|Cousin)\.?\s+)?([A-Z][\w'’-]*(?:\s+[A-Z][\w'’-]*){0,2})$/.exec(subject)?.[1];
  if (!named || NOT_A_SUBJECT.test(named.split(/\s+/)[0])) return false;
  const words = (person ?? "").toLowerCase().split(/\s+/);
  return !named.toLowerCase().split(/\s+/).some((w) => words.some((o) => o.startsWith(w)));
}
/** Whether the person named nearest before a point in its sentence is someone other than the card's person. */
function anotherBefore(before: string, person: string | null, household: Household): boolean {
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? "";
  const own = household.members.find((m) => m.name === person);
  // The person named nearest before the stay is the one whose stay it is ("Mira was in hospital for 5 nights and Otto
  // was in hospital for 5 days" gives Otto the days).
  const last = (name: string) => Math.max(-1, ...[...before.matchAll(new RegExp(String.raw`\b${first(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\b`, "gi"))].map((x) => x.index!));
  // "I gave birth to my daughter and stayed in hospital for 5 days", "in hospital with my newborn son": the relative is
  // not the one who stayed.
  const relatives = [...before.matchAll(RELATIVE_SAID)].filter((r) => !/\b(?:birth\s+to|delivered|with)\s+$/i.test(before.slice(0, r.index!)));
  const fits = (r: string) => !!RELATIVE_FITS[(own?.relationship ?? "").toLowerCase()]?.test(r);
  // "My husband drove me to hospital and I stayed 5 days", "My wife thinks I was in hospital for 5 days": "I" nearer
  // the length than the relative keeps the stay.
  const mine = Math.max(own && first(own.name) ? last(own.name) : -1, ...[...before.matchAll(/\bI\b/g)].map((x) => x.index!), ...relatives.filter((r) => fits(r[1])).map((r) => r.index!));
  const theirs = Math.max(-1, ...household.members.filter((o) => o.name !== person && first(o.name)).map((o) => last(o.name)), ...relatives.filter((r) => !fits(r[1])).map((r) => r.index!));
  return theirs > mine;
}
/** The one length of stay the household's latest message describing a stay gives, or null: what a daily card is worked out
 * for when the model gave none (overnight run 23 Oct, N145). */
export function stayDaysSaid(asked: string[]): number | null {
  const n = String.raw`(\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
  for (const q of asked) {
    const value = (m: RegExpMatchArray) => { const v = m[1] ?? m[2]; return /^\d+$/.test(v) ? Number(v) : NUMBER_WORDS[v.toLowerCase()]; };
    const found = new Set(stayPatterns(n).flatMap((re) => [...q.matchAll(re)].filter((m) => hospitalStay(q, m, true)).map(value)));
    // "In ICU for 3 days and then in the general ward for 7 days", "2 days in ICU and 5 days in the ward": another length makes
    // the stay unclear (TE pr113 S3, R5). A claim window ("within 30 days") or a day said by when ("3 days ago") is not one.
    // Nor is "30 days to claim" or "a 90 days waiting period" (TE pr113 H1).
    const other = [...q.matchAll(new RegExp(String.raw`(?<!\b(?:within|in)\s)\b${n}[\s-]*days?\b${NOT_LENGTH}(?!\s*(?:'s\s+)?(?:waiting|period|notice|to\s+(?:claim|notify|tell|inform)))`, "gi"))].filter((m) => !negated(q, m.index!)).map(value);
    if (found.size) return found.size === 1 && other.every((v) => found.has(v)) ? [...found][0] : null;
  }
  return null;
}
/** A message with its nights written as days ("4 nights in hospital" as "4 days in hospital"), for reading a stay's length. */
const nightsAsDays = (q: string) => q.replace(/\bnight(s?)\b/gi, (_m, s: string) => `day${s}`);
/** The length of stay the household's latest message gives in nights and not in days ("in hospital for 4 nights", "a
 * 4-night stay"), or null. A night is not a day: a benefit paid by the day is never worked out from nights
 * (chat loop probe, 24 Dec), so the household is asked for the days instead (NIGHTS_QUESTION). */
export function stayNightsSaid(asked: string[]): number | null {
  const q = asked[0] ?? "";
  if (!/\bnights?\b/i.test(q) || stayDaysSaid([q]) != null) return null;
  return stayDaysSaid([nightsAsDays(q)]);
}
/** The same for a stay given in weeks ("hospitalised for a week", "two weeks in hospital"): a week in hospital may be six
 * days or eight as the hospital counts them, so the days are asked for and nothing is worked out from the weeks. */
const weeksAsDays = (q: string) => q.replace(/\b(?:a|one)\s+week\b/gi, "1 day").replace(/\bweek(s?)\b/gi, (_m, s: string) => `day${s}`);
export function stayWeeksSaid(asked: string[]): number | null {
  const q = asked[0] ?? "";
  if (!/\bweeks?\b/i.test(q) || stayDaysSaid([q]) != null) return null;
  return stayDaysSaid([weeksAsDays(q)]);
}
export const WEEKS_QUESTION = "How many days was the stay, as the hospital counts them? This benefit is paid by the day, and you gave weeks.";
export const NIGHTS_QUESTION = "How many days was the stay, as the hospital counts them? This benefit is paid by the day, and you gave nights.";
/** What may follow a bare count of days for it to be the stay's length ("6 days", "and if it was 50 days?", "3 days so
 * far", "6 days in total", "6 days, not 4"): the end of its clause or a word about the stay. "5 days of leave" and "3 days
 * MC" are days of something else (Test engineer, PR 1391 nights MED: each was worked out as a hospital stay). */
const BARE_DAYS_END = String.raw`(?=\s*(?:$|[.,;:?!)]|(?:so\s+far|instead|in\s+total|total|altogether|in\s+all|this\s+time|then|now|only|or|and|not|rather|actually|though|in\s+(?:the\s+|a\s+|an\s+)?(?:[a-z0-9+]+\s+){0,2}(?:hospital|ward)|at\s+|after\s+(?:my|the|a|an)|stay|hospital|warded|admitted|hospitali[sz]ed|as\s+an?\s+in-?patient)\b))`;
/** A bare count of days is the stay's length only where its clause says nothing else: "It was 6 days", "and if it was 50
 * days?", "5 days at Gleneagles". "I was on MC for 5 days", "I rested 5 days" and "my flight was delayed 2 days" are days
 * of something else, each worked out as the hospital stay once an earlier message spoke of one (Test engineer, PR 1406). */
const BARE_CLAUSE_WORD = /^(?:it|was|is|were|be|been|would|will|if|and|what|about|for|only|just|actually|sorry|no|yes|oh|ok|okay|wait|make|that|the|stay|stayed|hospital|in|total|so|far|instead|then|now|or|not|rather|though|how|much|do|does|did|i|get|around|altogether|all|this|time|my|me|admitted|warded|hospitali[sz]ed|ward|a|an|as|in-?patient|ended|up|being|there|days?|but|to|extended|discharged|after|turned|out|more|another|pay|paid|plan|cash|claim|can|could|we|still|already|when|became|came|say|suppose|let['’]?s|lasted|took|longer|shorter|end|by|counted|counts|said|says|recorded|meant|mean|like|ago|last|weeks?|months?|yesterday|today|recently|earlier|nights?)$/i;
function bareClause(q: string, m: RegExpMatchArray): boolean {
  const at = m.index!;
  const from = Math.max(0, ...[...q.slice(0, at).matchAll(/[.?!;,:\n]/g)].map((x) => x.index! + 1));
  const end = q.slice(at).search(/[.?!;,:\n]/);
  const clause = q.slice(from, end < 0 ? q.length : at + end)
    .replace(/\b(?:in|at)\s+(?:the\s+|a\s+|an\s+)?(?:[A-Za-z0-9+]+\s+){0,2}(?:[Hh]ospital|ward|ICU|HDU)\b(?:\s+in\s+[A-Z][\w.]*)?/g, " ").replace(/\bat\s+((?:[A-Z][\w'’&-]*\s*){1,4})/g, (all, name: string) => (SOMEONES_HOME.test(name) ? all : " "))
    .replace(/\bafter\s+(?:my|the|a|an)\s+(?:[a-z'’]+\s+){0,2}(?:visit|surgery|operation|fall|accident|procedure|delivery|birth|check-?up|appointment|consultation)\b/gi, " ");
  return (clause.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []).every((w) => BARE_CLAUSE_WORD.test(w) || NUMBER_WORDS[w.toLowerCase()] != null);
}
function stayDaysWritten(asked: string[], days: number): boolean {
  const n = String.raw`(\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
  const res = stayPatterns(n);
  // Once the conversation is about a hospital stay, a later "and if it was 50 days?" or "3 days so far" gives its length
  // (stress run 23 Oct, S050, S088).
  // A turn that names a day rule ("claim within 30 days", "a 90 days waiting period") gives no bare count (TE T2).
  const bare = asked.some((q) => [...q.matchAll(new RegExp(String.raw`\b${STAY_WORDS}\b`, "gi"))].some((m) => HOSPITAL_SAID.test(m[0]) || !elsewhere(q, m.index!)))
    ? new RegExp(String.raw`\b${n}[\s-]*days?\b(?!\s*(?:'s\s+)?(?:waiting|period|ago|since|notice|of\s+(?:cover|the\s+policy)|to\s+(?:claim|notify|tell|inform)))${BARE_DAYS_END}`, "gi") : null;
  const ruleTurn = /\b(?:within|claim\w*|notif\w*|waiting|period|deadline|submit\w*)\b/i;
  const lengths = (q: string, re: RegExp, stay: boolean) => [...q.matchAll(re)].filter((m) => (stay ? hospitalStay(q, m) : !elsewhere(q, m.index!) && !negated(q, m.index!) && !hedged(q, m) && bareClause(q, m))).map((m) => { const v = m[1] ?? m[2]; return /^\d+$/.test(v) ? Number(v) : NUMBER_WORDS[v.toLowerCase()]; });
  // A bare number in reply to the days question ("6", "six", "about 6"), which is asked only after a message that gave
  // the stay in nights or weeks: with the model's own length it is the stay's days.
  const reply = new RegExp(String.raw`^\s*(?:about\s+|around\s+)?${n}\s*[.!]?\s*$`, "i").exec(asked[0] ?? "");
  if (reply && (/^\d+$/.test(reply[1]) ? Number(reply[1]) : NUMBER_WORDS[reply[1].toLowerCase()]) === days && asked.length > 1 && (stayNightsSaid(asked.slice(1)) != null || stayWeeksSaid(asked.slice(1)) != null)) return true;
  // The latest message that gives a length of stay is the one that counts: after "It was 6 days, not 4", the 4 days of
  // an earlier message are no longer the stay, whatever length the model gives.
  for (const q of asked) {
    const given = [...res.flatMap((re) => lengths(q, re, true)), ...(bare != null && !ruleTurn.test(q) ? lengths(q, bare, false) : [])];
    // Two lengths in one message ("hospitalised for 3 days then 5 days in a community hospital") leave the stay unclear.
    if (given.length) return new Set(given).size === 1 && given.includes(days);
  }
  return false;
}
/** "An 8-day", "an 11-day", "an 18-day", otherwise "A 12-day" (TE T4). */
const aDay = (n: number) => `${n === 11 || n === 18 || String(n).startsWith("8") ? "An" : "A"} ${n}`;
const OTHER_DAY_RULE = /\b(?:less\s+than|minimum|at\s+least|per\s+(?:admission|confinement|policy\s+year|year|disability)|intensive|ICU|not\s+payable|waiting)\b/i;
/** A day cap printed as its own field under the row ("Maximum: 30 days", "Up to a maximum of 30 days"): read by the day
 * rules below (one cap only), never a limit word by itself (TE #392 D). */
export const MAX_DAY_FIELD = /\b(?:up\s+to\s+(?:a\s+)?)?max(?:imum)?\.?\s*(?:of\s*)?:?\s*(?:[a-z-]+\s*)?\(?\d+\)?\s*(?:continuous\s+)?days?\b/gi;
/** Day ordinals in words, as schedules print a first paid day ("from the third consecutive day", TE-ACC-20261113). */
export const ORDINAL_DAY: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  fourteenth: 14, fifteenth: 15, twentieth: 20, "twenty-first": 21, thirtieth: 30, "thirty-first": 31 };
/** "the third" -> "the 3rd", so a day printed in words is read as one printed in figures. */
const ordinalDays = (t: string) => t.replace(new RegExp(String.raw`\b(${Object.keys(ORDINAL_DAY).join("|")})(?=\s+(?:consecutive\s+|full\s+)?days?\b)`, "gi"), (w) => `${ORDINAL_DAY[w.toLowerCase()]}th`);
/** A waiting period printed in one of a closed set of forms, with the number of unpaid days it gives (R4 H2-C):
 * - "after the 10th day", "after day 10" (10 unpaid); "from the 11th day", "from day 11", "payable from the third day";
 * - "does not pay for the first 2 days of any hospital stay", "not payable for the first 2 days of each admission",
 *   "excluding the first 2 days of each stay", "the first two (2) days of each stay are not payable".
 * The second kind is read only with its per-stay words ("of any/each hospital stay", admission, confinement): "No benefit
 * is payable for the first 30 days" may be a waiting period from the start of cover, never a stay's (gate SD-H1). Below
 * the row, a form is read only with those words, the first kind too ("The rider pays from the 31st day" is not read).
 * Any other wording ("the first few days", "a waiting period applies", "an excess of 2 days") is not read, so it stays in
 * the words and stops the figure. */
const STAY_NOUN = String.raw`(?:(?:any|each|every|a|an|one)\s+)?(?:(?:hospital|in-?patient)\s+)?(?:stay|admission|confinement|hospitali[sz]ation|period\s+of\s+hospitali[sz]ation)`;
const OF_STAY = String.raw`\s+(?:of|in)\s+${STAY_NOUN}\b`;
const WAIT_FORMS: { re: RegExp; unpaid: (n: number, m: RegExpMatchArray) => number; keepName?: boolean }[] = [
  { re: new RegExp(String.raw`\b(?:(?:paid|payable|pays|starting|commencing|benefit\s+starts)\s+)?(after|from)\s+(?:the\s+)?(\d{1,3})\s*(?:st|nd|rd|th)?\s+(?:consecutive\s+|continuous\s+)?day(${OF_STAY})?(?:\s+onwards?)?\b`, "gi"), unpaid: (n, m) => (m[1].toLowerCase() === "after" ? n : n - 1) },
  { re: new RegExp(String.raw`\b(?:(?:paid|payable|pays|starting|commencing|benefit\s+starts)\s+)?(after|from)\s+day\s+(\d{1,3})\b(${OF_STAY})?(?:\s+onwards?)?`, "gi"), unpaid: (n, m) => (m[1].toLowerCase() === "after" ? n : n - 1) },
  { re: new RegExp(String.raw`\b(?:(?:does|do|will|shall)\s+not\s+pay|(?:is\s+|are\s+)?not\s+(?:payable|paid)|no\s+benefit\s+is\s+(?:payable|paid))\s+(?:for|during)\s+the\s+first\s+()(\d{1,3})\s+(?:consecutive\s+|continuous\s+)?days(${OF_STAY})`, "gi"), unpaid: (n) => n },
  // "No hospital income is paid for the first 2 days of each hospital stay" (stay-wrap): the words between "no" and "is
  // paid" (m[1]) name the benefit, so they are kept in the words left over (takeWaiting) and checked as this row's name.
  { re: new RegExp(String.raw`\bno\s+((?:[a-z-]+\s+){1,4}?)(?:is|are|will\s+be|shall\s+be)\s+(?:payable|paid)\s+(?:for|during)\s+the\s+first\s+(\d{1,3})\s+(?:consecutive\s+|continuous\s+)?days(${OF_STAY})`, "gi"), unpaid: (n) => n, keepName: true },
  { re: new RegExp(String.raw`\bexcluding\s+the\s+first\s+()(\d{1,3})\s+(?:consecutive\s+|continuous\s+)?days(${OF_STAY})`, "gi"), unpaid: (n) => n },
  { re: new RegExp(String.raw`\b(?:the\s+)?first\s+()(\d{1,3})\s+(?:consecutive\s+|continuous\s+)?days(${OF_STAY})\s+(?:(?:are|is)\s+)?not\s+(?:payable|paid)\b`, "gi"), unpaid: (n) => n },
];
/** Words that, once every read waiting form is taken out, show a waiting rule is still there unread. */
const WAIT_LEFT = /\b(?:first|after|from|excluding|exclud\w*|waiting|excess|deductible|elimination|deferred|deferment|not\s+(?:paid|payable|covered)|does\s+not\s+pay|onwards?)\b/i;
/** "Two (2)" -> "2" when both say the same number; "two (3)" -> a word no form reads. "First two days" -> "first 2 days". */
function dayNumbersAsFigures(t: string): string {
  const words = Object.keys(NUMBER_WORDS).join("|");
  return t.replace(new RegExp(String.raw`\b(${words})\s*\(\s*(\d{1,3})\s*\)`, "gi"), (_, w: string, d: string) => (NUMBER_WORDS[w.toLowerCase()] === Number(d) ? d : "unclear-number"))
    .replace(new RegExp(String.raw`\b(${words})(?=\s+(?:consecutive\s+|continuous\s+)?days?\b)`, "gi"), (w) => String(NUMBER_WORDS[w.toLowerCase()]));
}
/** Every read waiting form in `t`: the unpaid days each gives, and `t` with them taken out. */
function takeWaiting(t: string, perStayOnly = false): { unpaid: number[]; rest: string; newForm: boolean } {
  const unpaid: number[] = [];
  let rest = t, newForm = false;
  WAIT_FORMS.forEach((f, k) => { rest = rest.replace(f.re, (...args) => {
    const m = args.slice(0, -2) as unknown as RegExpMatchArray;
    // m[3]: the form's per-stay words. Below the row a form without them is left in the words, where it stops the figure.
    if (perStayOnly && !m[3]) return m[0];
    unpaid.push(f.unpaid(Number(m[2]), m));
    // The negative forms ("does not pay for the first 2 days of any stay") are read since R4 H2-C; "after the 10th day (of
    // hospital stay)" in the row was read before it, as it still is.
    if (k >= 2) newForm = true;
    return f.keepName ? ` ${m[1]} ; ` : " ; ";
  }); });
  return { unpaid, rest, newForm };
}
/** The only words a row may keep, past its label, once its daily figure, waiting period, most days and yearly cap are
 * taken out, when a rule read since R4 H2-C is used (a yearly period, a yearly cap amount, a negative waiting form, or a
 * waiting sentence below the row): grammar words that change nothing. Any other word ("for all insured persons", "per policy", "for illness", "for
 * you and your spouse") may change whose cap it is or which stays wait, so no figure is worked out (gate SD-H2b, SD-H4).
 * An allow-list: no list of sharing or cause words would ever be complete. */
const ROW_GRAMMAR_WORDS = new Set("a an the of and".split(" "));
/** Words in a daily row's name that say whose stays or which stays it pays ("Hospital cash for all lives"). */
const NAME_QUALIFIER_WORDS = new Set("for only solely except excluding unless lives persons insured overseas abroad while when if".split(" "));
/** Verbs and the run of the days a row's terms may hold and say nothing about which stays it pays ("shall be payable",
 * "thirty (30) days continuously"). */
const ROW_TERMS_VERBS = new Set("shall be is are will payable paid continuously consecutively continuous consecutive".split(" "));
/** The period a row's most days are counted by, after them: per stay, confinement, admission, accident, disability. */
const STAY_PERIOD_WORDS = new RegExp([
  // per stay, per hospitalisation, per illness, per sickness or accident, per disability, per event, per admission, per
  // insured / life / person (each person's own cap), per any one illness (gate #513 round 1 NEW-HIGH 1).
  String.raw`\b(?:per|each|for\s+(?:any|each|one)|in\s+(?:any|one|each|a))\s+(?:any\s+one\s+|one\s+)?(?:(?:hospital\s+)?(?:stay|admission|confinement)|hospitali[sz]ation|(?:illness|sickness|accident|injury)(?:\s+or\s+(?:illness|sickness|accident|injury))?|disability|event|period\s+of\s+(?:hospitali[sz]ation|confinement)|insured(?:\s+person)?|life(?:\s+(?:assured|insured))?|person)\b(?:\s+of\s+the\s+policy\b)?`,
  String.raw`\bof\s+(?:(?:continuous|consecutive)\s+)?(?:hospitali[sz]ation|(?:hospital\s+)?(?:stay|confinement|admission))\b`,
  String.raw`\b(?:in|at)\s+(?:(?:the|a|any\s+one)\s+)?hospital\b`, String.raw`\bwhile\s+(?:in\s+hospital|hospitali[sz]ed|confined)\b`,
  String.raw`\bpayable\s+to\s+the\s+(?:policy\s*(?:holder|owner)|insured(?:\s+person)?|life\s+assured)\b`,
].join("|"), "gi");
/** A daily stay benefit's own name core (gate #513 round 2): hospital cash / income / stay / allowance / benefit, daily
 * hospital ..., room and board, ward cash, in-patient cash. */
const STAY_NAME_CORE = /\b(?:hospital(?:i[sz]ation)?\s+(?:daily\s+)?(?:cash|income|stay|allowance|benefit)|daily\s+(?:hospital|room|ward|cash|income|allowance)|room\s*(?:and|&)\s*board|ward\s+(?:cash|allowance|income)|in-?\s?patient\s+(?:daily\s+)?(?:cash|allowance|income|benefit))\b/i;
/** Words in a daily row's name that say whose or which stays it pays: a relation, a cause, a place, a tier
 * (gate #513 round 1 HIGH 2). Unknown words (a brand: "Kestrel Hospital Cash") do not block. */
const NAME_QUALIFIER = new RegExp([
  String.raw`\b(?:child|children|kids?|juvenile|junior|spouse|wife|husband|partner|parents?|father|mother|son|daughter|dependants?|dependents?|family|member|employee|insured's|elderly|senior)\b`,
  String.raw`\b(?:accident|accidental|accidents|illness|illnesses|sickness|injury|injuries|cancer|maternity|pregnancy|disease|critical|overseas|abroad|foreign|worldwide|local)\b`,
  String.raw`\b(?:plan|tier|option|class|level|type|life|lives)\s+(?:[a-z]|\d{1,2}|[ivx]{1,4})\b`, String.raw`\b(?:deluxe|premier|executive|classic|gold|silver|platinum|elite|basic|standard)\b`,
].join("|"), "i");
/** Whether a daily row's name carries a qualifier, so no figure: a qualifier word above, any word of NAME_QUALIFIER_WORDS,
 * a household member's name, or a name with no stay-benefit core that is not benefit words alone ("A Benefit of"). */
function qualifiedName(name: string, words: string[], people: string[], ownWords: string[] = []): boolean {
  // Brackets after the name that hold a currency, a per-day unit or a footnote number say nothing about whose stays.
  const clean = name.replace(/\bhosp\b\.?/gi, "hospital").replace(/\(\s*(?:[A-Z]{0,3}\$|SGD|USD|MYR|RM|GBP|EUR|AUD|HKD|per\s+day|daily|a\s+day|\d{1,2}|[*†‡])\s*\)/gi, " ").replace(/[*†‡]/g, " ");
  if (NAME_QUALIFIER.test(clean) || words.some((w) => NAME_QUALIFIER_WORDS.has(w))) return true;
  const printed = new Set(clean.toLowerCase().match(/[\p{L}\d]+/gu) ?? []);
  const person = people.some((p) => { const t = (p.toLowerCase().match(/[\p{L}]{2,}/gu) ?? []); return t.some((w) => printed.has(w) && !DAILY_NAME_WORDS.has(w)); });
  if (person) return true;
  // An allow-list (gate #513 round 3/4 HIGH): past the qualifier lists, every word of the name is a neutral benefit word,
  // a number, or a word of the document's own product name or insurer ("Kestrel Hospital Cash" in a Kestrel policy).
  // Any other word ("Infant", "Travel", "VIP", "Group", "Singapore", a person not in the household) may say whose or which
  // stays the row pays, so no figure: no deny-list of such words would ever be complete.
  // The document's own words count only as a run printed in its product name or insurer, from its start or to its end
  // ("Kestrel", "Term Guard", "PRU" for "PRUShield"): a word from inside it alone ("Baby" in "Mum & Baby Care") does not.
  // "S" of a printed "S$", and "A" as the name's first word ("A Benefit of"), are not tier letters ("Hospital Cash A").
  const sign = /S\$/.test(name);
  const plain = words.filter((w, i) => !(w === "s" && sign) && !(w === "a" && i === 0));
  if (!withoutOwnPhrases(plain, ownWords).every((w) => NEUTRAL_NAME_WORDS.has(w) || /^\d$/.test(w))) return true;
  if (STAY_NAME_CORE.test(clean)) return false;
  return !words.every((w) => DAILY_NAME_WORDS.has(w) || ROW_GRAMMAR_WORDS.has(w) || /^\d{1,2}$/.test(w) || /^(?:s|sgd|per|day)$/.test(w));
}
/** The words a daily row's own name may hold, on every row (gate #513 round 1 HIGH 2): a kind of daily hospital benefit
 * only. A person, plan, relation, cause or place word ("Child hospital income", "Accidental hospital cash", "Hospital cash
 * Plan B", "Mei Ling hospital cash", "Overseas hospital cash") may say whose or which stays it pays: no figure. */
const DAILY_NAME_WORDS = new Set("hospital hospitalisation hospitalization income cash daily allowance benefit benefits rider in patient inpatient confinement ward".split(" "));
/** The only words a daily row's name may hold besides a number or the document's own product and insurer words: kinds of
 * daily hospital benefit, the unit and currency it is paid in, and a few neutral product words ("Plus", "Enhanced",
 * "Payout", "Protector"). An allow-list (gate #513 round 3/4 HIGH). */
const NEUTRAL_NAME_WORDS = new Set([...DAILY_NAME_WORDS, ...("stay room board and an the of per day payable payout payment amount plus enhanced "
  + "cover coverage insurance plan protector protection protect replacement indemnity compensation grant relief shield guard saver secure support assist "
  + "supplementary supplement additional optional addon each accommodation hosp ii iii sgd usd myr rm gbp eur aud hkd").split(" ")]);
/** Words of a document's insurer or product name that say nothing about whose or which stays ("Life", "Singapore",
 * "Insurance", "Ltd"): never taken as the document's own words. */
const COMPANY_WORDS = new Set(("life insurance assurance general takaful company co ltd limited pte plc inc berhad bhd group holdings financial "
  + "corporation international the of and singapore malaysia hong kong asia pacific asian china chinese america american british india indian "
  + "japan japanese korea korean thailand thai indonesia philippines vietnam australia australian europe european us usa uk").split(" "));
/** The runs of a document's own product name and insurer that a daily row's name may repeat ("Kestrel Hospital Cash" in a
 * Kestrel policy, "Term Guard Hospital Cash" in "Kestrel Term Guard"): the insurer's words from its start, the product's
 * whole name, alone or past the insurer's brand, and the initials of each ("TM" for Tokio Marine), with generic company and place words left out. A run holding a qualifier word is
 * never one. A brand, never a qualifier: a word from the middle alone ("Baby" in "Kestrel Mum & Baby Care") is not a run. */
export function documentOwnWords(doc: { insurer: string | null; productName: string | null }): string[] {
  const runs = new Set<string>();
  const words = (t: string | null) => ((t ?? "").toLowerCase().match(/[\p{L}\d]+/gu) ?? []).filter((w) => !COMPANY_WORDS.has(w));
  const insurer = words(doc.insurer), product = words(doc.productName);
  // The insurer's words from its start; the product's whole name only, so a first word of it alone ("Infant" in "Infant
  // Shield") is never the brand (TE #515 round 1 HIGH).
  for (let i = 1; i <= insurer.length; i++) runs.add(insurer.slice(0, i).join(" "));
  if (product.length) runs.add(product.join(" "));
  for (const ws of [insurer, product]) if (ws.length >= 2) runs.add(ws.map((w) => w[0]).join(""));
  // The product's name past the insurer's own leading words, whole ("Term Guard" in "Kestrel Term Guard"), never a part of
  // it ("Hospice" in "Kestrel Care with Hospice").
  let lead = 0;
  while (lead < product.length && lead < insurer.length && product[lead] === insurer[lead]) lead++;
  if (lead > 0 && lead < product.length) runs.add(product.slice(lead).join(" "));
  // A product word that is plainly a brand (TE #515 round 2): it starts with the insurer's own first letters ("Singlife"
  // by Singapore Life, "ManuCare" by Manulife, "PRUExtra" by Prudential, then "PRU" too) or its initials, or it is one word
  // with a capital inside ("HealthShield", "IncomeShield"). A plain first word ("Infant" in "Infant Shield") never is.
  const rawProduct = ((doc.productName ?? "").match(/[\p{L}\d]+/gu) ?? []).filter((w) => !COMPANY_WORDS.has(w.toLowerCase()));
  // The insurer's first printed word, company or place word or not ("Singapore" in "Singapore Life Ltd" for "Singlife").
  const insurerFirst = ((doc.insurer ?? "").toLowerCase().match(/[\p{L}\d]+/u) ?? [""])[0], insurerInitials = insurer.length >= 3 ? insurer.map((w) => w[0]).join("") : "";
  for (const raw of rawProduct) {
    const w = raw.toLowerCase();
    let common = 0;
    while (common < w.length && common < insurerFirst.length && w[common] === insurerFirst[common]) common++;
    const camel = /\p{Ll}\p{Lu}/u.test(raw) || /^\p{Lu}{2,}\p{Ll}/u.test(raw);
    // Sharing the insurer's first letters counts only for a glued word ("Sing" + "life", "Manu" + "Care"); a plain word
    // that merely shares them ("Single", "Helper" by Helvetia, "Travel" by Travelers) never does (TE #515 round 3).
    const glued = common >= 3 && w.length - common >= 4;
    if (glued || (insurerInitials && w.startsWith(insurerInitials) && w.length > insurerInitials.length) || camel) runs.add(w);
    if (glued || (camel && common >= 3 && common < w.length)) runs.add(w.slice(0, common));
  }
  return [...runs].filter((r) => !r.split(" ").some((w) => NAME_QUALIFIER.test(w) || NAME_QUALIFIER_WORDS.has(w)));
}
/** A name word that is a document's one-word run. A start of a glued word counts only as its own run, when it also starts
 * the insurer's name ("PRU" for "PRUShield" by Prudential); never otherwise ("Infant" in "InfantShield", Critic #515 round 4). */
const ownWordFits = (w: string, run: string) => w === run;
/** Company words a brand may carry in a row's name ("HSBC Life Shield"): skipped only straight after the brand. */
const BRAND_COMPANY_WORDS = new Set("life insurance assurance general takaful".split(" "));
/** A name's words with every run of the document's own words taken out, longest run first. */
function withoutOwnPhrases(words: string[], runs: string[]): string[] {
  const rs = runs.map((r) => r.split(" ")).sort((a, b) => b.length - a.length);
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    const r = rs.find((r) => i + r.length <= words.length && r.every((o, k) => r.length === 1 ? ownWordFits(words[i], o) : words[i + k] === o));
    if (r) { i += r.length; while (i < words.length && BRAND_COMPANY_WORDS.has(words[i])) i++; } else out.push(words[i++]);
  }
  return out;
}
/** Words above a daily row that say its limits are not this person's alone (gate SD-H2d, SD-L2). "Per policy year" and
 * "per-policy year" are a cap's period, not sharing words. */
const SHARED_ABOVE = /\b(?:shared?|sharing|all\s+(?:the\s+)?(?:insured|lives|persons|members)|per[\s-]+policy\b(?!\s+year\b)|not\s+per\s+person|famil(?:y|ies)|combined|aggregate|together|collectively|for\s+everyone|per\s+certificate|households?|pooled|jointly|split\s+between|each\s+policy|whole\s+policy|per\s+plan|dependants?|dependents?)\b/i;
/** Every line of the page above a row, joined, so a phrase split over two lines ("LIMITS FOR ALL" / "INSURED PERSONS")
 * is read whole. No heading ends it: a sharing note may stand above any heading on the page (gate SD-M1). */
const linesAbove = (pageText: string, rowStart: number): string => pageText.slice(0, rowStart).replace(/\s+/g, " ");
/** The words a daily row's own name may hold when such a rule is used: a closed list of benefit-name words. A name that
 * says anything else ("Hospital income (all insured persons)", "Hospital income for you and your spouse", "... for
 * illness or accident") may say whose cap it is or which stays it pays, so no figure is worked out (gate SD-H2c). */
const BENEFIT_NAME_WORDS = new Set(("hospital hospitalisation hospitalization income cash daily allowance benefit rider in patient inpatient "
  + "confinement icu intensive care room board").split(" "));
/** The few words a sentence below the row may keep around a waiting form it states and still be about this row: the row's
 * own name words and a handful of grammar words ("The hospital income rider does not pay for the first 2 days ..."). A
 * sentence naming anything else ("The surgical benefit does not pay ...") is not read as this row's. */
const OWN_SENTENCE_WORDS = new Set("the this a an its it benefit benefits rider cover under".split(" "));
/** A cap period printed right after a day cap or a cap amount: a year of cover. */
const YEAR_PERIOD = String.raw`(?:per|each|every|in\s+(?:any\s+one|any|one|a|each))\s+(?:(policy)\s+year|calendar\s+year|year|annum)\b`;
/** What the row's own words say a stay pays: the unpaid first days, the most days paid (and whether a year of cover is
 * their period), and a yearly cap amount in the daily figure's own currency, or null when any of these cannot be read. */
export type StayRule = { unpaid: number; most: number; period: string | null; cap: { value: number; raw: string; period: string } | null; mostUnsure?: boolean; mostBelow?: boolean; per?: string };
/** Marks, in the words below a row, where the lines past another benefit's own row begin (stayBlock `after`). */
const PAST_OTHER = "§";
/** A field label in front of a waiting sentence ("Waiting days: no hospital income is paid for the first 2 days ..."). */
const WAIT_FIELD_LABEL = /^\s*(?:waiting|deferred|deferment|elimination)\s+(?:days?|period)\s*:/i;
/** A waiting period that runs from the start of cover and names, as all it applies to, another benefit printed on the
 * page as a row of its own ("Waiting period: 90 days from the cover start date (1 January 2026) for any critical
 * illness.", under a hospital cash row in a policy with "Early-stage critical illness" rows): that benefit's, not this
 * row's. A closed form; the benefit it names must be a run of words of one other row's name and share no word with this
 * row's name (stay-wrap, TE-ACC-20261116). Any other waiting wording stays, and stops the figure. */
const CAUSE_WORD = /^(?:illness(?:es)?|sickness(?:es)?|diseases?|injur(?:y|ies)|accidents?|accidental|conditions?|causes?|reasons?|treatments?|hospitali[sz]ations?|stays?|admissions?|events?|medical|health|any|all|other)$/;
function otherCoverStartWait(line: string, ownName: string, pageNames: string[]): boolean {
  const m = /^\s*(?:waiting\s+period\s*:\s*)?(?:an?\s+)?\d{1,3}[\s-]*days?(?:\s+waiting\s+period)?\s+(?:from|after)\s+the\s+(?:(?:cover|policy|risk)\s+)?(?:start|commencement|issue|effective|inception)\s+date(?:\s*\([^()]*\))?(?:\s+of\s+(?:the\s+|this\s+)?(?:cover|policy))?\s+(?:for|applies\s+to|on)\s+(?:any|all|each|every|a|an)?\s*([a-z][a-z -]*?)\s*\.?\s*$/i.exec(line);
  if (!m) return false;
  const scope = m[1].toLowerCase().replace(/-/g, " ").trim().split(/\s+/).filter((w) => !/^(?:claims?|benefits?)$/.test(w));
  const own = nameWords(ownName);
  // It must name a benefit, not only a cause ("for any illness" may be this stay's cause).
  if (!scope.length || scope.some((w) => own.includes(w)) || !scope.some((w) => !NAME_GENERIC.test(w) && !CAUSE_WORD.test(w))) return false;
  const phrase = ` ${scope.join(" ")} `;
  return pageNames.some((n) => ` ${n.toLowerCase().replace(/[^a-z]+/g, " ").trim()} `.includes(phrase) && !nameWords(n).some((w) => own.includes(w)));
}
/** The names of the page's tabbed rows that print an amount or a percentage, other than the row at `rowStart`. */
function pageRowNames(pageText: string, rowStart: number): string[] {
  const out: string[] = [];
  let at = 0;
  for (const l of pageText.split("\n")) {
    if (at !== rowStart && /\t/.test(l) && (MONEY_SIGNED.test(l) || /\d\s*%/.test(l))) { const n = rowName(l); if (n) out.push(n); }
    at += l.length + 1;
  }
  return out;
}
/** What a bracket in a daily row's own words may hold and change nothing: a number ("(30) days"), a currency, or the unit
 * the row is already read by. */
const HARMLESS_BRACKET = /^\s*(?:\d{1,3}|[A-Z]{0,3}\$|SGD|USD|MYR|RM|GBP|EUR|AUD|HKD|per\s+day|a\s+day|days?|consecutive|inclusive|per\s+(?:life(?:\s+(?:assured|insured))?|insured(?:\s+person)?|person))\s*$/i;
/** A bracket that holds only the row's own most days ("(max 30 days)", "(up to 30 days per stay)", "(30 days max)"): the cap,
 * read as printed, never a condition (gate #508 round 5 regression: main reads it). */
const CAP_PERIOD = String.raw`(?:per|each|in\s+any\s+one|for\s+any\s+one|in\s+any|for\s+each)\s+(?:any\s+one\s+|one\s+)?(?:(?:hospital\s+)?(?:stay|confinement|admission)|hospitali[sz]ation|(?:illness|sickness|accident|injury)(?:\s+or\s+(?:illness|sickness|accident|injury))?|disability|event|(?:policy\s+|calendar\s+)?year|period\s+of\s+(?:hospitali[sz]ation|confinement)|insured(?:\s+person)?|life(?:\s+(?:assured|insured))?|person)`;
/** (gate #508 round 6: the full period list, "per life", and a trailing footnote mark: "(max 30 days*)".) */
const CAP_BRACKET = new RegExp(String.raw`^\s*(?:(?:(?:up\s+to\s+(?:a\s+)?)?max(?:imum)?\.?|up\s+to)\s*(?:of\s+)?\d{1,3}\s*(?:consecutive\s+)?days?|\d{1,3}\s*days?\s+max(?:imum)?\.?)(?:\s+(?:of\s+(?:hospitali[sz]ation|(?:hospital\s+)?(?:stay|confinement))|in\s+hospital))?(?:\s*,?\s*${CAP_PERIOD}){0,2}\s*[*†‡^]?\s*$`, "i");
/** Brackets that describe the benefit and never limit it: "(Inpatient)", "(Daily)", "(Per Day)", "(Hospitalisation)". */
const DESCRIPTIVE_BRACKET = /^\s*(?:in-?\s?patient|daily|per\s+day|hospitali[sz]ation)\s*$/i;
/** A bracket of neutral benefit words only ("(Rider)", "(Optional)", "(Each Day)", "(Per Day of Confinement)", "(Daily
 * Cash)", "(Accommodation)"): it describes the benefit and limits nothing (TE journeys on main 9bca70a, R1). */
const neutralBracket = (b: string) => { const w = b.toLowerCase().match(/[\p{L}\d]+/gu) ?? []; return w.length > 0 && w.every((x) => NEUTRAL_NAME_WORDS.has(x)); };
/** Capitals in a bracket that say which stays or whose: a level of care, accident, overseas, critical illness, child. */
const QUALIFIER_CAPS = new Set("ICU HDU CCU NICU PICU OS ACC AO CI CH SP".split(" "));
/** Whether a currency named in a bracket is the row's own: the row prints its daily figure in it. */
function ownCurrency(c: string, rowText: string): boolean {
  const signs: Record<string, RegExp> = { "S$": /S\$|\bSGD\b/, SGD: /S\$|\bSGD\b/, "US$": /US\$|\bUSD\b/, USD: /US\$|\bUSD\b/, RM: /\bRM\b|\bMYR\b/, MYR: /\bRM\b|\bMYR\b/,
    GBP: /£|\bGBP\b/, EUR: /€|\bEUR\b/, "A$": /A\$|\bAUD\b/, AUD: /A\$|\bAUD\b/, "HK$": /HK\$|\bHKD\b/, HKD: /HK\$|\bHKD\b/ };
  const re = signs[c];
  if (c === "$") return true;
  return !!re && re.test(rowText.replace(/\([^()]*\)/g, " "));
}
/** A row's leading number ("(a) ", "1. ", "i) ", "2a)"): a label, never a condition (gate #508 round 3 NEW-HIGH 2). */
const ROW_ENUMERATOR = /^\s*(?:\((?:\d{1,2}[a-z]?|[a-z]|[ivx]{1,4})\)|(?:\d{1,2}[a-z]?|[a-z]|[ivx]{1,4})[.)])\s+/i;
/** Whether a bracket of capitals is the row's own name's code ("Hospital cash (HC)", "(H)", "(HCB)"): its letters are
 * initials of the name's words, in order, from the first, optionally followed by B or R (benefit, rider). Any other code
 * ("(C)", "(PA)", "(VIP)", "(ADB)", "(CHC)") may say whose or which stays the row pays, so no figure (gate #513 round 4
 * HIGH: a closed rule, never a list of bad codes). */
/** Leading words a name's code may leave out: "Daily", "Enhanced", "The" (never a benefit's own core word). */
const CODE_LEAD_WORDS = new Set("daily the a enhanced".split(" "));
function nameAbbreviation(name: string, abbr: string, ownWords: string[] = []): boolean {
  if (!/^[A-Z]{1,5}$/.test(abbr)) return false;
  // "Inpatient" is read as "In Patient" for its initials ("Inpatient Cash (IPC)"; Critic #515 round 2).
  const words = name.replace(/\([^()]*\)/g, " ").replace(/\bin-?patient\b/gi, "In Patient").match(/[\p{L}]+/gu) ?? [];
  // The code may start past leading words that are neutral or the document's own ("Daily Hospital Cash (HC)",
  // "Kestrel Hospital Cash (HC)"; gate #515 round 1 NEW-HIGH 2).
  const starts = [0];
  const lower = words.map((w) => w.toLowerCase());
  for (let s = 0; s < words.length - 1;) {
    if (CODE_LEAD_WORDS.has(lower[s])) { s++; starts.push(s); continue; }
    // The longest run of the document's own words at this point ("Kestrel Term Guard", "K Care", "PRU").
    const run = ownWords.map((r) => r.split(" ")).filter((r) => s + r.length < words.length
      && r.every((o, k) => r.length === 1 ? ownWordFits(lower[s], o) : lower[s + k] === o)).sort((a, b) => b.length - a.length)[0];
    if (!run) break;
    s += run.length;
    starts.push(s);
  }
  const fits = (code: string, initials: string) => {
    if (!code || !initials || initials[0] !== code[0]) return false;
    let i = 0;
    for (const c of initials) if (c === code[i]) i++;
    return i === code.length;
  };
  return starts.some((s) => {
    if (s > 0 && abbr.length < 2) return false;
    const initials = words.slice(s).map((w) => w[0].toUpperCase()).join("");
    return fits(abbr, initials) || (abbr.length >= 2 && /[BR]$/.test(abbr) && fits(abbr.slice(0, -1), initials));
  });
}
/** Whether a line under a daily row is a short fragment that may qualify it: a bracket, a "- x" clause, or up to four
 * words with no figure and no sentence end, that is not neutral benefit words, a harmless, cap or descriptive bracket, or
 * the row's own code. */
function qualifierFragment(line: string, codeName: string, ownWords: string[], people: string[] = []): boolean {
  const t = line.trim();
  if (!t) return false;
  const bracket = /^\((.*)\)\s*[*†‡]?$/.exec(t);
  const dash = /^[-–—]\s*(.+)$/.exec(t);
  const short = !bracket && !dash && t.split(/\s+/).length <= 4 && !/\d|[.:;!?]\s*$/.test(t);
  if (!bracket && !dash && !short) return false;
  const inner = (bracket?.[1] ?? dash?.[1] ?? t).trim();
  // Another plan, tier or life ("(Plan II)", "Life 2") qualifies the row even when its words are neutral (gate #515 round 8).
  if (/\b(?:plan|tier|option|class|level|type|life|lives)\s+(?:[a-z]|\d{1,2}|[ivx]{1,4})\b/i.test(inner)) return true;
  if (HARMLESS_BRACKET.test(inner) || CAP_BRACKET.test(inner) || DESCRIPTIVE_BRACKET.test(inner) || neutralBracket(inner)) return false;
  const code = /^[A-Z]{1,5}$/.test(inner);
  if (code && !QUALIFIER_CAPS.has(inner) && nameAbbreviation(codeName, inner, ownWords)) return false;
  // A line under the row, bracketed or bare, may also be a heading, a footer, a cell or a note ("Surgical Benefits", "NOTES",
  // "(continued)", "(Covered)", "(Note 1)", "(a)"): only a qualifier word, a qualifier code (ICU) or a household member's
  // name in it qualifies the row (gate #515 round 6 NEW-HIGH 1).
  if (code && QUALIFIER_CAPS.has(inner)) return true;
  // A pointer to a note or another page ("(Note 1)", "(see overleaf)") holds terms this row's answer has not read: none.
  if ((bracket || dash) && /\b(?:see\s+)?notes?\s*\(?\d|\bsee\s+(?:note|overleaf|next\s+page|page)\b|\boverleaf\b/i.test(inner)) return true;
  // "For the Life Assured", "For the insured": the policy's own life, said of every row.
  if (/^for\s+the\s+(?:life\s+(?:assured|insured)|insured(?:\s+person)?)$/i.test(inner)) return false;
  const words: string[] = inner.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  // A bare line ending "Benefit(s)" or "Cover", or naming another benefit anywhere ("Early Critical Illness", "B. Personal
  // Accident", "Dread Disease"), is the next section's heading (gate #515 TE round 7), unless it names a person or role
  // ("Child Benefits"): then it may say whose stays. A household member's name still counts.
  const heading = short && (/\b(?:benefits?|cover)$/i.test(inner) || OTHER_BENEFIT_NAME.test(inner)) && !ROLE_WORD.test(inner)
    && !words.some((w) => NAME_QUALIFIER_WORDS.has(w));
  if (heading) return people.some((p) => (p.toLowerCase().match(/[\p{L}]{2,}/gu) ?? []).some((w) => words.includes(w)));
  if (NAME_QUALIFIER.test(inner) || words.some((w) => NAME_QUALIFIER_WORDS.has(w) || FRAGMENT_QUALIFIER_WORDS.has(w))) return true;
  return people.some((p) => (p.toLowerCase().match(/[\p{L}]{2,}/gu) ?? []).some((w) => words.includes(w)));
}
/** Another benefit's name, which a line under a daily row names when it heads the next section. */
const OTHER_BENEFIT_NAME = /\b(?:critical\s+illness(?:es)?|dread\s+diseases?|major\s+illness(?:es)?|terminal\s+illness|personal\s+accident|accidental\s+(?:death|dismemberment|medical)|accident\s+medical|cancer|death|(?:total\s+(?:and|&)\s+)?permanent\s+disability)\b/i;
/** People and roles: a heading that names one may say whose stays the row above pays. */
const ROLE_WORD = /\b(?:child|children|kids?|juvenile|junior|spouse|wife|husband|partner|parents?|father|mother|son|daughter|dependants?|dependents?|family|infants?|baby|babies|newborns?|maids?|helpers?|domestic|staff|employees?|group|corporate|payor|grandparents?|joint|second|students?|women|men|female|male|senior|elderly|retirees?|worker|workers)\b/i;
/** Words that, alone on the line under a daily row, say whose or which stays it pays: people, roles, causes, places. */
const FRAGMENT_QUALIFIER_WORDS = new Set(("infant infants baby babies newborn toddler student students youth retiree retirees pensioner staff "
  + "helper helpers maid maids domestic payor policyholder proposer grandparent grandparents grandchild mum mom dad joint second co-insured "
  + "travel psychiatric dengue hospice private government ward-class group corporate female male women men").split(" "));
/** Words in a line below a row that tie an amount to it ("* Hospital cash counts towards this amount", "including daily
 * benefits", "shared with"): a limit this row may share, so no figure (gate #508 round 3 NEW-HIGH 1). */
const SHARE_WORDS = /\b(?:counts?\s+(?:towards?|against)|count\s+(?:towards?|against)|includ(?:e|es|ed|ing)|inclusive\s+of|part\s+of|within|shared?|sharing|combined|together|aggregate|in\s+total)\b/i;
export function readStayRule(pageText: string, offset: number, excerpt: string, daily: number, people: string[] = [], ownWords: string[] = []): StayRule | null {
  // The row with every line under it up to the next heading (stayBlock), or the quote with those lines when it reaches
  // further; each rule is read once. A limit, aggregate, day rule or condition anywhere below the row gives no total,
  // except a waiting form the row's own sentence states.
  const block = stayBlock(pageText, offset);
  const row = block.text.replace(/\s+/g, " ");
  const quoted = excerpt.replace(/…$/, "").replace(/\s+/g, " ");
  const prep = (t: string) => dayNumbersAsFigures(ordinalDays(t));
  const ownRow = squash(row).text.includes(squash(quoted).text);
  // The row's own words: its line and the lines its cells wrap onto (stayBlock own: "up to 365 days per" / "policy year"),
  // and the lines of the quote that reach past them. A first cell that only numbers the row ("4") is not one of them.
  // Everything else below the row is its tail, line by line.
  const line = block.own.replace(/^\s*\(?(?:\d{1,2}[a-z]?|[a-z])[.)]?\t/i, "").replace(ROW_ENUMERATOR, "").replace(/\s+/g, " ").trim();
  let lines = block.lines.map((l) => ({ ...l, tabbed: l.text.includes("\t"), text: l.text.replace(/\s+/g, " ").trim() }));
  let rowText = quoted;
  if (ownRow) {
    rowText = line;
    if (!squash(line).text.includes(squash(quoted).text)) {
      const tailWords = lines.flatMap((l) => l.text.split(" ").filter(Boolean));
      const q = quoted.trim().split(" ").filter(Boolean), same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
      let wrap = 0;
      for (let j = Math.min(q.length - 1, tailWords.length); j > 0 && !wrap; j--) if (q.slice(-j).every((w, k) => same(w, tailWords[k]))) wrap = j;
      rowText = [line, ...tailWords.slice(0, wrap)].join(" ");
      let left = wrap;
      lines = lines.map((l) => { const w = l.text.split(" ").filter(Boolean), take = Math.min(left, w.length); left -= take; return { ...l, text: w.slice(take).join(" ") }; }).filter((l) => l.text);
    }
  }
  // Any bracket type is a bracket ("[accident only]", "{for all lives}", "（accident only）"; gate #508 round 3 HIGH 3).
  rowText = prep(rowText).replace(/[[{（［｛]/g, "(").replace(/[\]}）］｝]/g, ")");
  // A trailing ", accident only" or "- accident only" clause is a condition, as a bracket is: no figure.
  if (/(?:[,;]|\s[-–—])\s*[\p{L}][\p{L}' -]{0,30}?\bonly\b/u.test(rowText)) return null;
  // The row's name before its first tab: a capitals bracket that abbreviates it ("Hospital cash (HC)") is a label.
  const nameCell = (block.own.replace(/^\s*\(?(?:\d{1,2}[a-z]?|[a-z])[.)]?\t/i, "").replace(ROW_ENUMERATOR, "").split("\t")[0] ?? "").trim();
  // A condition in brackets in the row's own words, on its line or wrapped onto the next ("up to 30 days" / "per stay
  // (accident only)", "(for all lives)", "(overseas only)", "(child)"): the stay may not be paid as the household's own,
  // so no figure, unless the bracket holds only a harmless note (gate #508 round 2 HIGH 2).
  // A bracket that is wholly a waiting form the row reads ("(first 2 days of any admission not payable)") is the row's own.
  // "(30 days max)" is read as "(maximum 30 days)", so the most days are found where a day cap is looked for.
  rowText = rowText.replace(/\(\s*(\d{1,3})\s*days?\s+max(?:imum)?\.?(\s+[^()]*)?\)/gi, (m, d: string, rest: string | undefined) => CAP_BRACKET.test(m.slice(1, -1)) ? `(maximum ${d} days${rest ?? ""})` : m);
  // The name a capitals code is read against: the row's own name, with any words it wraps onto.
  const codeName = `${rowName(rowLine(pageText, offset).text)} ${block.labelMore.join(" ")}`.replace(ROW_ENUMERATOR, "");
  for (const m of rowText.matchAll(/\(([^()]*)\)/g)) {
    // A currency bracket is harmless only when it is the row's own currency ("(S$)" on an S$ row; "(USD)" on one is not).
    const code = /^\s*(?:([A-Z]{0,3})\$|(SGD|USD|MYR|RM|GBP|EUR|AUD|HKD))\s*$/.exec(m[1]);
    if (code) { if (ownCurrency(code[1] !== undefined ? `${code[1]}$` : code[2], rowText)) continue; return null; }
    if (HARMLESS_BRACKET.test(m[1]) || CAP_BRACKET.test(m[1]) || DESCRIPTIVE_BRACKET.test(m[1]) || neutralBracket(m[1])) continue;
    // A bracket of 1-4 capitals anywhere in the row ("(HC)", "(HCB)", "(H)") is a label, unless it names a level of care,
    // a cause or a place (gate #508 round 7).
    // Only the row's own name's code passes (gate #513 round 4 HIGH): "(C)", "(PA)", "(VIP)" give no figure.
    if (/^\s*[A-Z]{1,5}\s*$/.test(m[1]) && !QUALIFIER_CAPS.has(m[1].trim()) && nameAbbreviation(codeName, m[1].trim(), ownWords)) continue;
    if (block.own.includes("\t") && nameCell.endsWith(m[0]) && !QUALIFIER_CAPS.has(m[1].trim()) && nameAbbreviation(nameCell.slice(0, -m[0].length), m[1].trim(), ownWords)) continue;
    const w = takeWaiting(m[1]);
    if (w.unpaid.length && !/[\p{L}\d]/u.test(w.rest.replace(/\b(?:of|the|a|an|any|each|every|is|are)\b/gi, " "))) continue;
    return null;
  }
  const label = rowName(rowLine(pageText, offset).text);
  const ownName = `${label} ${block.labelMore.join(" ")}`;
  const labelWords = new Set(ownName.toLowerCase().match(/[a-z]+/g) ?? []);
  // The words of this row's name that no other benefit's row passed on the way shares ("hospital" in "Daily hospital
  // income", past "Intensive care unit (ICU) income"): past such a row, a waiting sentence must name one of them.
  const otherWords = new Set(block.others.flatMap((o) => o.toLowerCase().match(/[a-z]+/g) ?? []));
  const distinct = nameWords(ownName).filter((w) => !otherWords.has(w));
  const pageNames = pageRowNames(pageText, rowLine(pageText, offset).start);
  const unpaid: number[] = [];
  // Below the row: each sentence that states a read waiting form about this row (nothing but its name and grammar words
  // left) is taken out; every other word stays and is checked as before. Past another benefit's own row, the sentence must
  // name this row by a word that row's name does not hold: "This benefit does not pay ..." there may be that row's.
  let marked = false, shared = false;
  const tailRest = lines.map((l) => {
    if (otherCoverStartWait(l.text, ownName, pageNames)) return " ";
    const said = prep(l.text).split(/(?<=[.;])\s+/).map((s) => {
      const w = takeWaiting(s, true);
      if (!w.unpaid.length) return s;
      const left = (w.rest.replace(WAIT_FIELD_LABEL, " ").toLowerCase().match(/[a-z]+/g) ?? []);
      if (!left.every((x) => labelWords.has(x) || OWN_SENTENCE_WORDS.has(x))) return s;
      if (l.after && !left.some((x) => distinct.includes(x))) return s;
      unpaid.push(...w.unpaid);
      return " ";
    }).join(" ");
    // A line that ties an amount to this row ("* Hospital cash counts towards this amount", "including daily benefits"),
    // or, past another benefit's row, still names this row once its read waiting sentences are out: that row's amount may
    // be this row's limit (gate #508 round 3 NEW-HIGH 1).
    if (SHARE_WORDS.test(said)) shared = true;
    // A fragment under the row and before any other benefit's row, alone or in brackets ("(Spouse)", "(for all lives)",
    // "Infant", "Lee Mei Ling", "- spouse", "(C)"), reads as the row's own qualifier: it may say whose or which stays the
    // row pays, so no figure, unless it holds only neutral benefit words, a harmless or cap bracket (TE journeys W2). Only
    // the line printed straight under the row; a line of cells (another table's row or heading) is not a fragment
    // (Critic #515 round 5).
    if (l.next && !l.after && !l.tabbed && qualifierFragment(said, codeName, ownWords, people)) shared = true;
    const named = said.replace(/\b(?:in\s+|of\s+|per\s+|each\s+|any\s+)?hospital(?:\s+(?:stays?|admissions?|confinements?))?\b(?!\s+(?:cash|income|benefit|allowance))/gi, " ");
    if (l.after && distinct.some((w) => new RegExp(String.raw`\b${w}`, "i").test(named))) shared = true;
    const mark = l.after && !marked ? `${PAST_OTHER} ` : "";
    if (l.after) marked = true;
    return mark + said;
  }).join(" ");
  if (shared) return null;
  const fromRow = takeWaiting(rowText);
  unpaid.push(...fromRow.unpaid);
  const newWaiting = fromRow.newForm || unpaid.length > fromRow.unpaid.length;
  // One waiting period, however many times it is said ("from the 3rd day" and "first 2 days not payable" agree).
  if (!unpaid.length || new Set(unpaid).size !== 1 || unpaid[0] < 0) return null;
  // The row's words end where the lines below begin: a clause never runs on into them.
  // "¶" marks where they begin.
  let rule = `${fromRow.rest} ;¶ ${tailRest}`.replace(/\s+/g, " ");
  if (WAIT_LEFT.test(rule)) return null;
  const tail = tailRest.replace(MAX_DAY_FIELD, " ");
  // A wrapped period ("up to 365 days per" / "policy year") is the row's own words, read with the row.
  if (STAY_BLOCK_WORDS.test(tail)) return null;
  // "Maximum 30 days", or "up to 30 days" (per stay, accident or year: the most days it pays). Only when it ends the
  // clause or names what it limits ("per accident", "of hospitalisation", "in any one year"): "a stay that begins up to 30
  // days after/post the accident" or "starting up to 30 days later" limits when, not how many days (Critic #449 F5).
  const maxes = [...rule.matchAll(/\b(?:max(?:imum)?\.?\s*(?:of\s*)?:?\s*(?:[a-z-]+\s*)?\(?(\d+)\)?\s*days?\b|up\s+to\s+\(?(\d+)\)?\s*days?\b(?=\s*(?:$|[,.;:)\n]|(?:per|each|a|an|in\s+(?:any|one|a|each|total|all)|for\s+(?:any|one|each|all)|of\s+(?:(?:continuous|consecutive)\s+)?(?:hospital\w*|confinement|stay|admission|in-?patient\w*)|in\s+hospital|during)\b)))/gi)];
  if (maxes.length !== 1) return null;
  const most = Number(maxes[0][1] ?? maxes[0][2]);
  // A most-days line printed past another benefit's own row ("Maximum days\t10 days per hospital stay" under the ICU row)
  // may be that row's alone: it is used only where it changes nothing (stayPays), never to cut a stay short.
  const past = rule.indexOf(PAST_OTHER);
  const mostUnsure = past >= 0 && maxes[0].index! > past;
  // Whether the most days are printed on a line of their own below the row ("Maximum days\t10 days per hospital stay")
  // and nothing else is left below it but what a stay is counted by: a reading of the row alone does not see them, so a
  // reading with no most days may still show the stay (keepLabelledAmounts).
  const below = rule.indexOf("¶");
  const mostBelow = maxes[0].index! > below && !/[\p{L}\d]/u.test(rule.slice(below + 1).replace(maxes[0][0], " ").replace(PAST_OTHER, " ")
    .replace(/\b(?:per|each|for\s+(?:any|each|one))\s+(?:hospital\s+)?(?:stay|admission|confinement|accident|disability)\b/i, " "));
  // "Up to 365 days per policy year": a year of cover is the day cap's period, not another day rule (R4 H2-C). Paid days
  // are then min(stay - waiting days, most days), for a stay the household described.
  const capEnd = maxes[0].index! + maxes[0][0].length;
  const yearAfterDays = new RegExp(String.raw`^\s*${YEAR_PERIOD}`, "i").exec(rule.slice(capEnd));
  let period: string | null = null;
  // What the most days are counted by when it is not a year ("per accident", "per hospital stay"): said in the working,
  // so a per-accident cap is never read as one for the stay alone (gate #508 LOW 6).
  const unitAfterDays = /^\s*(?:per|each|for\s+(?:any|each|one))\s+(?:hospital\s+)?(stay|admission|confinement|accident|disability)\b/i.exec(rule.slice(capEnd));
  const per = unitAfterDays ? unitAfterDays[1].toLowerCase() : null;
  if (yearAfterDays) {
    period = yearAfterDays[1] ? "policy year" : "year";
    // "Up to 30 days per family per policy year" never reaches here: "per family" stands between, and stops it below.
    rule = rule.slice(0, capEnd) + " " + rule.slice(capEnd + yearAfterDays[0].length);
  }
  // A yearly cap amount on the row's own line ("maximum S$1,000 per policy year") caps the worked figure, in the daily
  // figure's own currency only. Any other money figure, or a cap in any other words, gives no figure.
  const dailies = moneyFiguresIn(rule).filter((f) => /^\s*(?:per|a|each)\s+day\b/i.test(rule.slice(rule.indexOf(f.raw ?? "") + (f.raw ?? "").length)));
  if (dailies.length !== 1 || !sameValue(dailies[0].value, daily)) return null;
  let cap: StayRule["cap"] = null;
  const capRe = new RegExp(String.raw`(?:[,;]\s*|\band\s+)?(?:up\s+to\s+(?:a\s+)?)?(?:max(?:imum)?\.?(?:\s+of)?|limited\s+to|not\s+exceeding|subject\s+to\s+a\s+maximum\s+of)\s+(\S+\s?\d[\d,]*(?:\.\d+)?)\s+${YEAR_PERIOD}(?=\s*(?:$|[.,;]))`, "gi");
  const caps = [...rule.matchAll(capRe)];
  if (caps.length > 1) return null;
  if (caps.length === 1) {
    const f = moneyFiguresIn(caps[0][1]);
    if (f.length !== 1 || f[0].currency !== dailies[0].currency || f[0].value <= 0) return null;
    cap = { value: f[0].value, raw: caps[0][1].trim(), period: caps[0][2] ? "policy year" : "year" };
    rule = rule.replace(caps[0][0], " ");
  }
  // A yearly period on the day cap or a yearly cap amount is the row's own only when nothing else is printed below the row
  // once its own waiting sentences are taken out: a line below may say whose year it is ("It is for the policy as a
  // whole", gate SD-H2), and a cap shared with anyone else is never this person's alone.
  if ((period || cap) && /[\p{L}\d]/u.test(tailRest)) return null;
  // Nor when any line of the page above it says limits are shared ("HOSPITAL BENEFITS - LIMITS SHARED BY ALL INSURED
  // PERSONS", "Yearly limits below apply per policy, not per person", gate SD-H2d, SD-M1).
  if ((period || cap) && SHARED_ABOVE.test(linesAbove(pageText, rowLine(pageText, offset).start))) return null;
  if (OTHER_DAY_RULE.test(rule)) return null;
  // Any other money figure or overall limit in the row's words may cap what the stay pays ("Overall annual limit:
  // S$3,000", TE #392 E): no total is worked out past it.
  if (moneyFiguresIn(rule).some((f) => !sameValue(f.value, daily))) return null;
  if (/\b(?:limits?|aggregate|overall|in\s+total|in\s+all|ceiling|capped|not\s+more\s+than|no\s+more\s+than|reduced|thereafter|half|family|household|shared|combined|whichever|lifetime|annual\w*|yearly)\b/i.test(rule)) return null;
  // Past the most days, no other cap word is left ("up to", "maximum", "not exceeding", "limited to", "subject to").
  const withoutMost = rule.replace(maxes[0][0], " @most ").replace(/\bup\s+to\s+(?:a\s+)?@most\b/i, " ");
  if (/\bup\s+to\b|\bmax(?:imum)?\b|\bwhichever\b|\bnot\s+(?:to\s+)?exceed|\blimited\s+to\b|\bcapped\b|\bsubject\s+to\b/i.test(withoutMost)) return null;
  // Every number of days left printed is the most days: "(30) days" only.
  const dayNumbers = [...rule.matchAll(/(\d+)\)?\s*(?:st|nd|rd|th)?\s+(?:consecutive\s+)?days?\b/gi)].map((m) => Number(m[1]));
  if (dayNumbers.some((d) => d !== most)) return null;
  // A row whose cells wrap onto the next line is read exactly as if it were printed on one line (gate #508 NEW-HIGH 2).
  const strict = period || cap || newWaiting || mostUnsure;
  // The row's name says whose stays or which stays it pays ("(a) Hospital cash for all lives"): no figure (gate #508
  // round 4 HIGH). With a rule read since R4 H2-C, benefit-name words only.
  const nameWordList = ownName.replace(ROW_ENUMERATOR, " ").replace(/\bpay-out\b/gi, "payout").replace(/\badd-on\b/gi, "addon").replace(/\bfor\s+the\s+(?:insured(?:\s+person)?|life\s+assured)\s*$/i, " ").replace(/\(\s*per\s+(?:life(?:\s+(?:assured|insured))?|insured(?:\s+person)?|person)\s*\)/gi, " ").replace(/\(\s*([A-Z]{1,5})\s*\)/g, (m, a: string) => nameAbbreviation(ownName.replace(ROW_ENUMERATOR, ""), a, ownWords) ? " " : m)
    .toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  if (strict ? !nameWordList.every((w) => BENEFIT_NAME_WORDS.has(w) || ROW_GRAMMAR_WORDS.has(w)) : qualifiedName(ownName, nameWordList, people, ownWords)) return null;
  // Past the name, the row's own terms are an allow-list (gate #508 round 4 HIGH: "…up to 30 days per stay accident
  // only", "…per stay, overseas", "…, for all lives"): its daily figure, the unit it is paid by, its waiting rule (taken
  // out above), its most days and their period (per stay, per policy year, per year, per confinement, per accident),
  // grammar words and punctuation. Any other word may say which stays it pays, so no figure.
  {
    const rowPart = withoutMost.split("¶")[0];
    // The label as printed, or past a leading enumerator ("(a) Hospital cash"), which the row's words no longer hold.
    const bare = label.replace(ROW_ENUMERATOR, "");
    const lab = label && rowPart.toLowerCase().includes(label.toLowerCase()) ? label : bare;
    const at = lab ? rowPart.toLowerCase().indexOf(lab.toLowerCase()) : -1;
    let own = (at >= 0 ? rowPart.slice(0, at) + " " + rowPart.slice(at + lab.length) : rowPart).replace(dailies[0].raw ?? "", " ")
      .replace(/\b(?:per|a|each)\s+day\b(?:\s+in\s+(?:the\s+)?hospital\b|\s+of\s+(?:continuous\s+)?hospitali[sz]ation\b|\s+of\s+(?:a\s+|the\s+)?(?:hospital\s+)?stay\b)?/i, " ").replace(/\bfor\s+(?:a\s+)?@most/i, " ").replace("@most", " ");
    // A period word wrapped onto a line of its own ("maximum 30 days per" / "confinement") was read as the name's: it ends
    // the row's terms.
    const wrappedPeriod = block.labelMore.length > 0 && /^\s*(?:(?:hospital\s+)?(?:stay|admission|confinement)|accident|disability)\s*$/i.test(block.labelMore.join(" "));
    if (!strict) own = (wrappedPeriod ? own.replace(/;\s*$/, ` ${block.labelMore.join(" ")} ;`) : own).replace(ROW_ENUMERATOR, " ").replace(/\(\s*([A-Z]{1,5})\s*\)/g, (m, c: string) => QUALIFIER_CAPS.has(c) ? m : " ")
      .replace(/\(([^()]*)\)/g, (m, b: string) => DESCRIPTIVE_BRACKET.test(b) ? " " : m)
      // A bracketed currency after the name ("Hospital cash (S$)"), cut where the name ends at its sign.
      .replace(/\(?\s*(?:\b[A-Z]{1,3}\$|\$|\b(?:SGD|USD|MYR|RM|GBP|EUR|AUD|HKD)\b)\s*\)/g, " ").replace(STAY_PERIOD_WORDS, " ");
    if (!(own.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).every((w) => ROW_GRAMMAR_WORDS.has(w) || (!strict && ROW_TERMS_VERBS.has(w)))) return null;
  }
  return { unpaid: unpaid[0], most, period, cap, ...(mostUnsure ? { mostUnsure } : {}), ...(mostBelow ? { mostBelow } : {}), ...(per && !period ? { per } : {}) };
}
function stayPays(st: ModelStatement, found: Found, household: Household, amount: NonNullable<Checked["amount"]>, asked: string[]): Stay | null {
  // With none given, only the stay the latest message describes: never one from an earlier turn ("what's the daily amount
  // again" after "hospitalised for 15 days").
  const stay = st.perDay?.stayDays ?? stayDaysSaid(asked.slice(0, 1));
  if (!stay || !Number.isInteger(stay) || stay < 1 || stay > 366 || !stayDaysWritten(asked, stay) || stayOfAnother(asked, stay, st.person ?? null, household)) return null;
  const page = household.documents[found.docIndex].pages.find((p) => p.page === found.page)!;
  const r = readStayRule(page.text, found.offset, found.excerpt, amount.value, household.members.map((m) => m.name), documentOwnWords(household.documents[found.docIndex]));
  if (!r) return null;
  const { unpaid, most, period, cap } = r;
  // A most-days line that may be another row's (readStayRule mostUnsure) is used only when the stay's paid days stay
  // within it: then the figure is the same whether or not it is this row's.
  if (r.mostUnsure && stay - unpaid > most) return null;
  const payable = Math.max(0, Math.min(stay - unpaid, most));
  const days = Math.round(amount.value * payable * 100) / 100;
  const value = cap && days > cap.value ? cap.value : days;
  const sign = amount.text.replace(/^up to\s+/i, "").replace(/[\d,.\s]+$/, "");
  const per = period ? ` per ${period}` : r.per ? ` per ${r.per}` : "";
  const capWords = cap ? `, and at most ${formatMoney(sign, cap.value)} a ${cap.period}` : "";
  // The working, said in full: the paid days, the multiplication and any yearly cap. A yearly cap counts what was already
  // paid in that year, which the household has not said, so the figure is for this stay alone.
  const working = `${payable} × ${amount.text}${cap && days > cap.value ? ` = ${formatMoney(sign, days)}, capped at the ${formatMoney(sign, cap.value)} a ${cap.period}` : ""}`;
  return { value, text: formatMoney(sign, value), currencyResolved: amount.currencyResolved, stay, payable, working, yearly: !!period || !!cap,
    // A most-days line printed past another benefit's row may be that row's (mostUnsure): it is never stated as this row's
    // cap (gate #508 round 2 LOW 4); the figure is used only where it is the same either way.
    rule: `${amount.text} a day, paid from day ${unpaid + 1}, for at most ${most} days${r.mostUnsure ? " (a limit printed after another benefit's row, which may be that row's; this stay is within it either way)" : per}${capWords}` };
}

/** What a figure printed per child could pay for the number of children the household's latest message gives
 * (overnight run 23 Oct, N023: "how much in total if we have two kids" was refused; "S$5,000 per child (up to 2 children)"
 * is S$10,000 for two). Read from the row's printed words alone, and only when they print exactly one money figure, the
 * card's own, followed by "per child" (or "for each child", "per dependant"), at most one most-children figure ("up to 2
 * children", "subject to a maximum of two children"), and no other limit (an overall or family limit, "up to S$5,000 per
 * child", "whichever is less"). The count must be the only number of children the household's latest message gives. A
 * count above the printed most is paid for the most. Anything less shows the figure per child as printed. */
const CHILD_UNIT = String.raw`(?:dependant\s+|dependent\s+|eligible\s+)?(?:child(?:ren)?|dependants?|dependents?)`;
const CHILD_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const CHILD_COUNT = String.raw`(\d{1,2}|${Object.keys(CHILD_WORDS).join("|")})`;
const countValue = (v: string) => (/^\d+$/.test(v) ? Number(v) : CHILD_WORDS[v.toLowerCase()]);
/** The number of children the household's message asks a total for ("how much in total if we have two kids"), or null.
 * The number must be said once ("2 sons and 2 daughters" is four children, never two: Critic R271 H1) and the message
 * must ask for a total for them all ("in total", "altogether", "both", "all of them"): a benefit paid on one child's own
 * event ("if one of my 2 kids gets cancer") is never multiplied by every child (Critic R271 H2). */
export function childrenSaid(message: string): number | null {
  const q = message ?? "";
  const counted = [...q.matchAll(new RegExp(String.raw`\b${CHILD_COUNT}\s+(?:(?:young|little|small|school[-\s]?going|dependant|dependent|eligible|grown[-\s]?up)\s+)?(?:kids?|kiddos?|child(?:ren)?|sons?|daughters?|boys?|girls?|dependants?|dependents?)\b`, "gi"))].map((m) => countValue(m[1]));
  // A child added without a number ("2 sons and a daughter", "one more child", "twins") leaves the number unclear. A
  // benefit's name ("the child education fund") adds no child.
  const added = /\b(?:a|an|another|more|other|extra|plus|new)\s+(?:(?:young|little|baby|third|second|fourth)\s+)?(?:kid|kiddo|child|son|daughter|boy|girl|dependant|dependent|baby)\b|\b(?:twins|triplets|baby|babies|newborn|pregnant|expecting)\b/i.test(q);
  if (counted.length !== 1 || added) return null;
  const total = /\b(?:in\s+total|total(?:ly)?|altogether|all\s+together|combined|in\s+all|both|all\s+(?:of\s+)?(?:them|my|our|the)|for\s+(?:all|both|them)|for\s+the\s+(?:kids|children))\b/i.test(q);
  // Every other word is one of a small set: question and total words, and the insured's own death or disability. Any
  // other word (a name, "he", "one", "the elder", "hospitalised") may single out one child's own event, so no number is
  // taken (Critic R275 H2: a list of single-child words always leaked).
  const rest = q.replace(new RegExp(String.raw`\b${CHILD_COUNT}\s+(?:(?:young|little|small|school[-\s]?going|dependant|dependent|eligible|grown[-\s]?up)\s+)?(?:kids?|kiddos?|child(?:ren)?|sons?|daughters?|boys?|girls?|dependants?|dependents?)\b`, "i"), " ")
    .replace(/\bchild(?:ren)?(?:['’]s)?\s+education\s+fund(?:\s+benefit)?\b/gi, " ").toLowerCase();
  // Any other number left ("2 kids and 1 from my wife", "and 3 for my partner") leaves the count unclear (TE #156 F2).
  if (new RegExp(String.raw`\d|\b(?:${Object.keys(CHILD_WORDS).join("|")})\b`, "i").test(rest)) return null;
  if (!total || !(rest.match(/[a-z]+(?:['’][a-z]+)?/g) ?? []).every((w) => TOTAL_QUESTION_WORDS.has(w))) return null;
  const n = counted[0];
  return n >= 1 && n <= 10 ? n : null;
}
/** The words a question for a total for every child may hold besides its number of children (Critic R275 H2). */
const TOTAL_QUESTION_WORDS = new Set(("how much many what whats what's is are was be would will could can does do did it its them there in total totally "
  + "altogether all together both combined for of from to pay pays paid payable payout get gets got receive claim we us our my me i i'm im you your the "
  + "have has had if when then and so this that benefit fund policy cover insurance amount sum money "
  + "die dies died dying pass passes passed away death dead am become becomes disabled disability permanently totally accident accidental accidentally "
  + "killed an wife husband spouse partner").split(" "));
/** The per-child words printed right after a figure: "per child", "for each child", "each dependant". */
const PER_CHILD = new RegExp(String.raw`^\s*(?:per|for\s+each|each|for\s+every)\s+${CHILD_UNIT}\b`, "i");
const MOST_CHILDREN = new RegExp(String.raw`\(?\s*(?:up\s+to|subject\s+to\s+a\s+maximum\s+of|a\s+maximum\s+of|maximum\s+of|max(?:imum)?\.?(?:\s+of)?)\s+(?:\w+\s+)?\(?${CHILD_COUNT}\)?\s+${CHILD_UNIT}\s*\)?`, "gi");
const OTHER_CHILD_LIMIT = /\bup\s+to\b|\bmax(?:imum)?\b|\bwhichever\b|\bnot\s+(?:to\s+)?exceed|\blimit(?:ed)?\b|\bcapped\b|\baggregate\b|\boverall\b|\bin\s+total\b|\bper\s+(?:family|policy|household)\b|\bcombined\b/i;
/** The words a condition may hold and still leave the total as printed per child: who counts as a child, and the insured's
 * own death or disability as the event (TE #156 F1: "reduced by 50% after age 65", "payable once only, regardless of the
 * number of children" each changed the total, and a list of limit words never held them all). Any other word stops it. */
const HARMLESS_CONDITION_WORDS = new Set(("a an the of in into on to and or nor not no is are be been must should shall will may can if when where who whose which that this these "
  + "child children child's children's dependant dependants dependent dependents son sons daughter daughters legitimate natural adopted step stepchild stepchildren legally "
  + "unmarried married full time full-time student students studying study school education educational institution higher learning tertiary university "
  + "including include includes age aged ages year years old below under up till until enlisted national service military "
  + "insured person persons life assured member members policyholder he she his her their him they it its "
  + "accident accidental accidentally bodily injury injuries sustains sustained result results resulting resulted caused due death dies die died dead "
  + "disability disabled permanent permanently total totally becomes become "
  + "with proof receipt relevant documents document required requires form forms prescribed insurer insurer's company company's us we our "
  + "within days day months month from date event occurrence happening "
  + "benefit benefits claim claims claimed claimable payable paid under scheme schemes core voluntary plan plans cover policy").split(" "));
/** Words a figure's own line may print before it ("• Child Education Fund Benefit*", "pay child education fund of"). */
const NAME_WORDS = new Set("benefit benefits the of for and fund allowance pay pays we will as provided clause".split(" "));
/** An age limit ("aged 25 or younger", "younger than 21") names who counts as a child. "Older", "younger" and "only" on
 * their own may pick one child ("payable to the younger child only"), so they are known only in these shapes, in "only
 * if", and in "can only be claimed either under the Core Scheme or ..." (a choice of scheme, not of child) (TE #156 F3). */
const AGE_LIMIT = /\b\d{1,2}\s*(?:years?\s*)?(?:old\s+)?(?:or|and)\s+(?:older|younger|above|below|under|over)\b|\b(?:younger|older)\s+than\s+\d{1,2}\b|\b(?:under|below)\s+(?:the\s+)?(?:age\s+(?:of\s+)?)?\d{1,2}\b/gi;
/** A time to claim in ("within 30 days of death") changes no amount. */
const CLAIM_WITHIN = /\bwithin\s+\d{1,3}\s+(?:days?|months?)\b/gi;
/** The words of a condition or line, once the known shapes are taken out. A number left over ("payable to 1 child") is
 * returned as a word no list holds, so it always stops the total (TE #156 F4). */
const plainWordsOf = (t: string) => {
  const rest = t.replace(AGE_LIMIT, " ").replace(CLAIM_WITHIN, " ").replace(/\bonly\s+(?=(?:if|when|where)\b)/gi, " ")
    .replace(/\b(can|may)\s+only\s+be\s+(claimed|paid)\s+(?:either\s+)?under\b/gi, "$1 be $2 under");
  return [...(rest.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) ?? []), ...(/\d/.test(rest) ? ["#number"] : [])];
};
function countPays(found: Found, household: Household, amount: NonNullable<Checked["amount"]>, asked: string[], conditions: ModelStatement["conditions"] = [], rowConditions: string[] = []): Count | null {
  const count = childrenSaid(asked[0] ?? "");
  const conditionTexts = [...conditions.flatMap((c) => [c.text, c.quote ?? ""]), ...rowConditions];
  if (conditionTexts.some((t) => /%/.test(t) || !plainWordsOf(t).every((w) => HARMLESS_CONDITION_WORDS.has(w.replace(/['’]s$/, "")) || HARMLESS_CONDITION_WORDS.has(w)))) return null;
  // A condition that states money or a limit ("the total payable under this benefit shall not exceed S$8,000") may cap
  // the total: never multiplied past it (Critic R271 M1).
  if ([...conditions, ...rowConditions.map((t) => ({ text: t, quote: null }))].some((c) => [c.text, c.quote ?? ""].some((t) => moneyFiguresIn(t).length > 0 || OTHER_CHILD_LIMIT.test(t) || /\b(?:total|exceed\w*|sum\s+of|amounts?\s+paid)\b/i.test(t)))) return null;
  // One child is paid the amount printed per child: nothing to work out.
  if (!count || count < 2 || amount.illustration || /^up\s+to\b/i.test(amount.text)) return null;
  const page = household.documents[found.docIndex].pages.find((p) => p.page === found.page);
  if (!page) return null;
  const row = rowWithContinuation(page.text, found.offset).replace(/\s+/g, " ");
  const quoted = found.excerpt.replace(/…$/, "").replace(/\s+/g, " ");
  const rule = squash(row).text.includes(squash(quoted).text) ? row : quoted;
  const figures = moneyFiguresIn(rule);
  if (figures.length !== 1 || !sameValue(figures[0].value, amount.value)) return null;
  const after = rule.slice(rule.indexOf(figures[0].raw ?? "") + (figures[0].raw ?? "").length);
  const per = PER_CHILD.exec(after);
  if (!per) return null;
  const mosts = [...after.matchAll(MOST_CHILDREN)];
  if (mosts.length > 1) return null;
  const most = mosts.length ? countValue(mosts[0][1]) : null;
  // Once the most-children words are taken out, no other limit is left (an overall limit is never multiplied past).
  const rest = mosts.length ? rule.replace(mosts[0][0], " ") : rule;
  if (OTHER_CHILD_LIMIT.test(rest) || CAP_BEFORE.test(rule.slice(0, rule.indexOf(figures[0].raw ?? "")))) return null;
  // The line prints nothing but the benefit's name, the figure, "per child" and the most children: any other word after
  // the figure ("shared equally among all children", "reduced by 50% after age 65") may change the total (TE #156 F1).
  // A paragraph that prints the figure ("... pay child education fund of $5,000 per child, subject to a maximum of two
  // children, provided the Dependant child is unmarried ...") may hold only who counts as a child and the insured's own
  // event.
  // The statement's own words never count: the model can echo the line (Critic R278 L1).
  const harmless = (w: string) => NAME_WORDS.has(w) || HARMLESS_CONDITION_WORDS.has(w) || HARMLESS_CONDITION_WORDS.has(w.replace(/['’]s$/, ""));
  const tail = after.slice(per.index + per[0].length).replace(mosts.length ? mosts[0][0] : "", " ");
  const before = rule.slice(0, rule.indexOf(figures[0].raw ?? ""));
  if (/%/.test(tail + before) || !plainWordsOf(tail).every(harmless) || !plainWordsOf(before).every(harmless)) return null;
  // Every number of children printed is the most: "(up to 2 children)" only.
  const childNumbers = [...rule.matchAll(new RegExp(String.raw`\b${CHILD_COUNT}\)?\s+${CHILD_UNIT}\b`, "gi"))].map((m) => countValue(m[1]));
  if (childNumbers.some((n) => n !== most)) return null;
  const payable = most == null ? count : Math.min(count, most);
  const value = Math.round(amount.value * payable * 100) / 100;
  const sign = amount.text.replace(/[\d,.\s]+$/, "");
  const unit = per[0].trim().replace(/\s+/g, " ").replace(/^(?:for\s+each|each|for\s+every)\b/i, "per").toLowerCase();
  return { value, text: formatMoney(sign, value), currencyResolved: amount.currencyResolved, count, payable, most, unit,
    rule: `${amount.text} ${unit}${most != null ? `, for at most ${most} ${most === 1 ? "child" : "children"}` : ""}` };
}

type Billed = { raw: string; kind: RegExp | null };
/** Where the household wrote a bill figure in this conversation, as money ("$800", "800 dollars"), or null. */
function billWritten(bill: number, written: string[]): { q: string; value: number; currency: string; raw: string } | null {
  return written.flatMap((q) => [...moneyFiguresIn(q).map((f) => ({ q, value: f.value, currency: f.currency, raw: f.raw ?? "" })),
    ...[...q.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:dollars?|sgd)\b/gi)].map((m) => ({ q, value: Number(m[1].replace(/,/g, "")), currency: /sgd/i.test(m[0]) ? "SGD" : "$", raw: m[0] }))]).map((m) => ({ ...m, raw: m.raw.trim().replace(/[.,;:!?]+$/, "") })).find((m) => sameValue(m.value, bill)) ?? null;
}
/** The bill the household gave, as they wrote it, for a "not_found" point that says no cover in the documents pays it (the
 * GP bill of $800 when Outpatient Medicare is not on the certificate): one figure the household wrote in this conversation. */
function billUncovered(st: ModelStatement, written: string[]): Billed | null {
  const nums = numbersIn(st.ofBill?.bill ?? "");
  if (nums.length !== 1 || nums[0] <= 0) return null;
  const m = billWritten(nums[0], written);
  if (!m?.raw) return null;
  // The figure must be written as a bill, charge or cost ("GP bill was $800"), never a premium or a sum (TE #91 Q4).
  const at = m.q.indexOf(m.raw);
  const near = m.q.slice(Math.max(0, at - 40), at + m.raw.length + 25);
  if (at < 0 || !/\b(?:bills?|billed|charged?|charges|costs?|cost\s+me|invoice|receipt|fees?|paid|came\s+to)\b/i.test(near) || /\b(?:premium|instalment|sum\s+(?:insured|assured)|coverage|cover|savings?|salary)\b/i.test(near)) return null;
  return { raw: m.raw, kind: BILL_KINDS.find(([said]) => said.test(m.q))?.[1] ?? null };
}
/** What a bill was for, as the household wrote it, and how the documents name a benefit for that kind of bill. */
const BILL_KINDS: [RegExp, RegExp][] = [
  [/\bGPs?\b|general\s+practitioner|\b(?:poly)?clinics?\b|\bdoctors?\b/i, /\bGPs?\b|general\s+practitioner|medical\s+practitioner|\b(?:poly)?clinics?\b|\bdoctors?\b|\bconsultations?\b|outpatient/i],
  [/\bA\s*&\s*E\b|emergency/i, /\bA\s*&\s*E\b|emergency/i],
  [/specialist/i, /specialist/i],
  [/dental|dentist/i, /dental|dentist/i],
  [/physio/i, /physio/i],
  [/\bx-?ray|\blab(?:oratory)?\b|scan\b|diagnostic/i, /x-?ray|laborator|diagnostic|scan/i],
];
const billPhrase = (raw: string) => (/^[^\d\s]/.test(raw) ? `The ${raw} bill` : `The bill of ${raw}`);
/** Whether a bill can be said to be uncovered for a person (TE #91, Critic R77): it never can when an amount shown for
 * them takes a bill, comes from a per-visit or per-claim row, or names the same kind of care; nor when a document that may
 * be theirs prints a figure for that kind of care (their GP limit, whatever the model said); nor when the bill's kind is
 * not known or the person is not a household member. Leaning safe, the model's own finding then stands without the card. */
function billMayBeUncovered(household: Household, c: Checked, checked: Checked[]): boolean {
  const kind = c.billed?.kind;
  if (!kind || !c.person) return false;
  const theirs = (p: string | null) => !p || p === c.person;
  for (const o of checked) {
    if (!o.amount || !theirs(o.person) || !o.found) continue;
    const page = household.documents[o.found.docIndex].pages.find((p) => p.page === o.found!.page)?.text ?? "";
    const row = rowLine(page, o.found.offset).text;
    if (o.s.ofBill || kind.test(`${row} ${o.found.excerpt}`) || /\bper\s+(?:visit|claim|incident)\b|\bup\s+to\b/i.test(`${row} ${o.found.excerpt}`) || moneyTable(page, o.found.offset)?.perVisit) return false;
  }
  return !household.documents.some((d) => !unreadable(d) && (!d.linkedPeople.length || d.linkedPeople.some((p) => baseName(p) === c.person)) &&
    d.pages.some((p) => {
      // The care's name with a figure on its line or the next three: a table can print the name and its figures on
      // separate lines ("Physiotherapy" over its limits, Critic R78-1).
      const lines = p.text.split("\n");
      return lines.some((l, i) => kind.test(l) && lines.slice(i, i + 4).some((x) => /\d/.test(x.replace(/\b(?:19|20)\d\d\b/g, ""))));
    }));
}

/** The bill the household gave for a row's kind of care, or null: the figure they wrote as a bill, in the latest message
 * that gives one for this kind of care. "My premium is $800 a year", "I earn $800 a week" and "I paid a $800 deductible"
 * were each called "the $800 bill you gave"; a bill corrected later ("Sorry, the bill was $80") or in the same breath
 * ("not $800, it was $80") kept its first figure; a specialist or dental bill was set against the A&E limit; and a son's
 * bill went on the asker's own card (chat loop probe, 25 Dec). A figure is a bill where a bill word ("bill", "charged",
 * "cost", "paid") is in its part of the sentence, nearer than any word for another kind of sum. */
const BILL_WORD = /\b(?:bills?|billed|charged?|charges|costs?|invoiced?|receipt|fees?|paid|spent|came\s+to)\b/gi;
/** What stands straight before a figure that makes it no bill: what the plan pays, covers or costs ("does it pay $800",
 * "the plan costs $800"), or no exact sum ("less than $800", "up to $800"). */
const NOT_BILL_BEFORE = /(?:\b(?:it|they|you|plan|polic(?:y|ies)|insurance|insurer|rider|cover|company|employer)\s+(?:(?:will|would|can|only|also|has|have|already)\s+)*(?:pays?|paid|covers?|covered|gives?|gave|reimburses?|reimbursed)|\b(?:plan|polic(?:y|ies)|insurance|insurer|rider|cover)\s+(?:costs?|charges?|charged|(?:fees?|costs?|charges?|price|bill)\s+(?:is|was|are|were|of))|\bcovered\s+(?:for|up\s+to))\s+(?:me\s+|out\s+)?(?:about\s+|around\s+|only\s+|up\s+to\s+)?$|\b(?:(?:less|more)\s+than|under|over|up\s+to|at\s+least|at\s+most|between)\s+$/i;
/** What stands straight after one: a sum paid again and again, or a range. */
const NOT_BILL_AFTER = /^\s*(?:(?:a|an|per|each|every)\s+(?:year|month|week|quarter|annum|day|night|visit|session|person)\b|each\b|yearly\b|monthly\b|weekly\b|annually\b|(?:-|–|to|or)\s*\$?\d)/i;
/** What the figure's own part says after it, or before it, that makes it the price of the plan ("I paid $800 for this plan",
 * "charged $800 by the insurer", "my renewal cost $800"). */
const PLAN_PRICE = /\b(?:for|on)\s+(?:(?:this|that|the|my|our|a|an|his|her|their)\s+)?(?:\w+\s+){0,2}(?:plan|policy|policies|insurance|rider|coverage)\b|\bby\s+(?:the|my|our)\s+(?:insurer|insurance|plan)\b|\brenew(?:al|ed|ing)?\b/i;
/** Whose bill it is, said after the figure: "I paid $800 for my son". */
const FOR_KIN = new RegExp(String.raw`\bfor\s+(?:him|her|them|(?:my|our)\s+(?:\w+\s+)?${KIN}\b)`, "i");
/** Care that is neither a visit nor a kind the limits are read by: never set against a limit for another kind of care. */
const OTHER_CARE = /\b(?:surger(?:y|ies)|operations?|mri|ct|scans?|hospital\s+(?:bill|stay|charges)|ward|warded|admission|admitted|maternity|delivery|chemotherapy|dialysis)\b/i;
const HOUSEHOLD_BILL = /\b(?:phone|mobile|rent|rental|electricity|water|utilit(?:y|ies)|internet|car|hotel|grocer(?:y|ies)|restaurant|tax|taxi|school)\b/i;
/** "No, it was $80", "$80 actually", "I meant $80": a message of these words and one figure, which takes the place of the
 * bill given before it. */
const FIGURE_CORRECTED = /^[\s,.:;!-]*(?:(?:no|sorry|oops|wait|actually|correction|it|it['’]s|was|is|should|be|i|meant?|only|just|about|the|total|instead|rather|not|make|that|that['’]s|misread|mistyped|typo|mistake|my|a|wrong|read|it)\b[\s,.:;!-]*)*$/i;
const OTHER_SUM_WORD = /\b(?:premiums?|instalments?|sum\s+(?:insured|assured)|savings?|salary|wages?|earn(?:s|ed|ing)?|income|deposit|deductible|excess|co-?\s?pay(?:ment)?s?|co-?insurance|refund(?:ed)?|reimburse[sd]?|got\s+back|claimed|limits?|subsid(?:y|ies|ised|ized)|medisave|quoted?|estimate[sd]?)\b/gi;
/** A question put around the bill, which is not about what the figure is: "Does my plan cover my $800 A&E bill?", "How much
 * does it pay if I was billed $800?", "... is over the limit". */
const BILL_QUESTION = /\b(?:how\s+much|what)\s+(?:does|do|will|would|can|could)\s+(?:it|i|we|they|(?:my|the|our)\s+(?:plan|policy|insurance|insurer))\s+(?:pay|get|claim|cover|reimburse)(?:\s+(?:me|back|for))*(?=\s+(?:if|when|on|for|my)\b)|\b(?:does|do|will|would|can)\s+(?:it|(?:my|the|our)\s+(?:plan|policy|insurance|insurer))\s+(?:cover|pay\s+for|reimburse)(?=\s+(?:my|the|an?)\b)|\b(?:well\s+|just\s+)?(?:over|above|within|under|below)\s+(?:the|my)\s+limit\b/gi;
/** The only words a figure's own part of the sentence may hold for it to be the bill: a list of what else a sum might be
 * ("in premiums", "back from my claim", "estimated", "USD", "for Leo") never ended (Test engineer, PR 1434). Any other
 * word leaves the bill unclear: the limit is shown, with nothing said about a bill. */
const BILL_WORDS_ONLY = /^(?:(?:i|we|me|us|myself|my|our|his|her|their|the|an?|this|it|they(?!\s+say)|there|was|were|is|came|come|comes|to|at|for|of|from|by|with|on|in|after|when|if|and|so|hi|hello|suppose|say|says|said|assume|assuming|about|around|roughly|just|only|total|all|altogether|today|yesterday|last\s+(?:week|night|month)|this\s+(?:week|morning)|went|go|got\s+(?:billed|charged)|(?:had|have|got|received)\s+(?:an?|the|my)\s+(?:(?:a\s*&\s*e|emergency|er|gp|clinic|doctor(?:['’]s)?|specialist|dental|physio(?:therapy)?|x-?ray|surgery|hospital|final)\s+)*(?:bill|invoice|receipt|visit|appointment|consultation|treatment|operation|scan)|a\s*&\s*e|emergency|department|room|gp|general\s+practitioner|doctor(?:['’]s)?|clinic|polyclinic|specialist|dental|dentist|physio(?:therapy|therapist)?|x-?ray|lab|scan|treatment|surgery|operation|visit|trip|appointment|consultation|hospital|bill|billed|charged?|charges|costs?|invoiced?|receipt|fees?|paid|spent|dollars?|sgd|er|final|exactly|amounted|comes|including\s+gst|on\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day)(?![\w'’-])[\s,.:;!?()-]*)*$/i;
/** Words that take back something said before; "bill", "mine", "Leo's" or a figure beside them says it is the bill. */
const TAKES_BACK = /\b(?:no|nope|not|sorry|wrong|meant|actually|wait|ignore|forget|disregard|scrap|misread|mistyped|mistake|double|half|instead|correction|oops)\b/i;
const BILL_TAKEN_BACK = /\bbills?\b|\bmine\b|\b(?:double|half)\s+(?:that|it)\b|\bdollars?\b|\b(?!(?:it|that|what|let|here|there|he|she|who)['’]s)[a-z]+['’]s\b|\b(?:was|were|is)\s+for\b|\d/i;
/** Whether a sentence takes the bill back without giving the new one plainly: "No, that was my son's bill", "Ignore that
 * bill", "no it was 80". "No, it was 3 days" and "No, my premium is $80" are about something else. */
function takesBillBack(text: string): boolean {
  if (!TAKES_BACK.test(text) || !BILL_TAKEN_BACK.test(text)) return false;
  if (new RegExp(OTHER_SUM_WORD.source, "i").test(text) || HOUSEHOLD_BILL.test(text) || PLAN_PRICE.test(text)) return false;
  if (/\d\s*(?:days?|nights?|weeks?|months?|years?|visits?|times|am|pm|jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec|january|february|march|april|august|september|october|november|december)\b|\bi\s*(?:am|['’]m)\s+\d/i.test(text)) return false;
  return !/\b(?:covers?|covered|pays?|claim|get\s+back)\b[^?]*\?/i.test(text);
}
/** "my A&E bill", never "my son's A&E bill". */
const MY_BILL = /\bmy\s+(?:own\s+)?(?:(?!\S*['’]s\b)\S+\s+){0,3}(?:bill|visit|fees?|charges|receipt|invoice)\b/i;
/** "my $800 A&E bill": the figure stands inside the words for the bill, so nothing else in the sentence can make it another
 * sum ("Can I claim my $800 A&E bill?", "Is my $800 A&E bill covered?"). */
const BILL_AROUND = (before: string, after: string) => /\bmy\s+(?:(?:a\s*&\s*e|emergency|gp|clinic|doctor(?:['’]s)?|specialist|dental|physio(?:therapy)?|x-?ray|surgery)\s+)?bill\s+of\s+$/i.test(before) || /\bmy\s+$/i.test(before) && /^\s+(?:(?:a\s*&\s*e|emergency|gp|clinic|doctor(?:['’]s)?|specialist|dental|physio(?:therapy)?|x-?ray|surgery)\s+)?bill\b/i.test(after);
/** "The bill was $800, Leo's", "It was Leo's", "that was for my son": whose bill it was, said on its own. */
const WHOSE_BILL = /(?:^|[,.;:!?(]|\bbut|\band)\s*(?:no\s+)?(?:(?:it|that|this)\s*(?:was|is|['’]s)\s+)?(?:for\s+)?(?:(?:my|our)\s+)?([a-z][\w-]*)(['’]s)?(?:\s+(?:bill|one|visit))?\s*(?=$|[.,;!?)])/gi;
function saysAnothers(q: string, person: string | null, household: Household): boolean {
  const own = (person ?? "").toLowerCase().split(/\s+/), fits = RELATIVE_FITS[(household.members.find((m) => m.name === person)?.relationship ?? "").toLowerCase()];
  const others = household.members.filter((m) => m.name !== person).map((m) => (m.name.trim().split(/\s+/)[0] ?? "").toLowerCase());
  return [...q.matchAll(WHOSE_BILL)].some((m) => {
    // "Mum, my A&E bill was $800" speaks to Mum.
    if (m.index === 0 && !m[2] && /^\s*\S+\s*$/.test(m[0]) && q[m[0].length] === ",") return false;
    const w = m[1].toLowerCase();
    if (!w || own.includes(w) || fits?.test(w) || /^(?:it|that|this|what|let|here|there|he|she|who|(?:mon|tues|wednes|thurs|fri|satur|sun)day|yesterday|today)$/.test(w)) return false;
    // A name or a word for a relative; with "'s", any name written as one.
    return others.includes(w) || new RegExp(String.raw`^${KIN}$`, "i").test(w) || (!!m[2] && /^[A-Z]/.test(m[1]));
  });
}
/** Words for care, an illness or an injury: what makes "Leo was ..." or "Leo had ..." say that Leo was the patient. */
const CARE_SAID = /\b(?:a\s*&\s*e|er|emergency|hospital|clinic|polyclinic|doctor|gp|specialist|dentist|dental|physio\w*|x-?ray|scan|surgery|operation|treatment|sick|ill|unwell|not\s+well|injur\w*|fever|temperature|flu|cough\w*|rash|asthma|attack|seizure|allerg\w*|pain|infection|vomit\w*|diarrh\w*|warded|admitted|accident|ambulance|stitches|appointment)\b/i;
/** Whether a message says one of the people a pattern names was the patient: taken to care, hurt, ill, seen by a doctor, or
 * with a bill or a visit of their own. A name said in passing ("I took Leo to school", "Leo's teacher called me", "Leo
 * drove me to A&E", "Is Leo covered for dental?") does not (Test engineer, PR 1434: each put the asker's own bill on Leo's
 * card). `own` is a message with the bill in it; in another, a bill of theirs with its own figure is a different bill. */
/** The parts of a message that tell what happened: never a question, an "if", or talk of a plan, a cover or a limit ("If Leo is
 * admitted to hospital", "Has Leo got hospital cover?", "Leo has a hospital plan"; review of PR 1449). */
const toldParts = (text: string) => text.split(/[.!?;,:\n]+|\b(?:then|but|because|since|that|after|before|while|so)\b|\band\s+(?=(?:I|we)\b)/i)
  .filter((said) => !/^\s*(?:(?:and|or|ok|okay|thanks)\s+)*(?:if|what|how|who|which|why|has|have|is|are|does|do|did|would|will|can|could|should|suppose|imagine|say)\b|\b(?:if|whether|plans?|cover(?:s|ed|age)?|polic(?:y|ies)|limits?|benefits?|insur\w+)\b/i.test(said));
function patientIn(text: string, who: string, own: boolean): boolean {
  const re = (source: string) => new RegExp(source, "i");
  // "My son was at school when I went to A&E" puts him at school.
  const told = text.replace(re(String.raw`\b${who}\s+(?:was|is)\s+at\s+(?:school|work|home)\s+when\s+(?=I\b)`), " ");
  return toldParts(told).some((said) =>
    (re(String.raw`\b(?:took|take|taking|rushed|drove|brought|bring|bringing|carried|sent)\s+${who}\b(?!['’]s)`).test(said) && (CARE_SAID.test(said) || own))
      && !/\b(?:school|class|work|home|park|airport)\b/i.test(said)
    || re(String.raw`\bfor\s+${who}\b(?!['’]s\s+(?!(?:[\w&-]+\s+){0,3}(?:bill|visit|treatment)\b))`).test(said) && (own || CARE_SAID.test(said))
    || (own || !/\$\s*\d|\d\s*(?:dollars?|sgd)\b/i.test(text)) && re(String.raw`\b${who}['’]s\s+(?:[\w&-]+\s+){0,3}(?:bill|visit|appointment|treatment|fever|fall|accident|injury|surgery|operation|stitches)\b`).test(said)
    || re(String.raw`\b${who}\s+was\s+the\s+(?:patient|one\s+(?:hurt|injured|treated))\b`).test(said)
    || !/\bme\b/i.test(said) && (re(String.raw`\b${who}\s+(?:\w+\s+){0,2}(?:fell|slipped|tripped|twisted|(?:broke|cut)(?!\s+(?:his|her|their|the|a|some)\s+(?!(?:\w+\s+){0,2}${HURT_PART}\b))|burn(?:t|ed)|sprained|fractured|swallowed|vomited|fainted|collapsed|choked|choking|bleeding|hurt|injured|(?:got|was)\s+(?:hit|knocked|bitten|stung|scalded))\b`).test(said)
      || re(String.raw`\b${who}\s+(?:\w+\s+)?(?:had|has|got|was|is|went|needed|needs|felt)\b`).test(said) && CARE_SAID.test(said)));
}
/** Whether a message says the one writing it was the patient: hurt, ill or taken to care ("I hurt my back", "I had chest pain",
 * "my own fever", "Leo drove me to A&E"). `other` is a pattern for anyone else: "I felt terrible, Leo was ill" is not it. */
const SELF_HURT = /\bI\s+(?:scalded|injured|hit|bruised|poisoned|stabbed|grazed)\s+myself\b|\bI\s+(?:(?:just|also|then|only)\s+)?(?:fell|slipped|tripped|twisted|hurt|cut|burn(?:t|ed)|broke|sprained|fractured|fainted|(?:was|felt)\s+(?:sick|ill|unwell)(?!\s+(?:about|with\s+worry))|was\s+(?:warded|admitted|hurt|injured))\b|\b(?:drove|took|brought|rushed|sent)\s+me\b|\bwith\s+me\s+to\b|\bone\s+who\s+went\b/i;
const ILLNESS_SAID = /\b(?:sick(?!\s+(?:about|with\s+worry))|ill|unwell|injur\w*|fever|temperature|flu|cough\w*|rash|asthma|attack|seizure|allerg\w*|pain|infection|vomit\w*|diarrh\w*|warded|admitted|accident|surgery|operation|stitches)\b/i;
/** Being at A&E or a hospital, which a parent is with a child: it says who the patient was only where nobody else is. */
const SELF_AT_CARE = /\bI\s+(?:(?:just|also|then|only)\s+)?(?:went\s+to|was\s+(?:at|in))\s+(?:the\s+)?(?:A\s*&\s*E|hospital|emergency|doctor|clinic|dentist)/i;
/** "Leo and I went to A&E", "I was at A&E with Leo": either may have been the patient. */
const wentTogether = (text: string, other: string) => CARE_SAID.test(text) && new RegExp(String.raw`\b(?:I|we)\b[^.!?]*\bwith\s+${other}\b(?!\s+(?:by|beside|helping|driving)\b)|\b${other}\s+and\s+I\b|\bI\s+and\s+${other}\b`, "i").test(text);
/** What someone "has" that is plainly no illness: "My husband has the receipt", "My son has just turned five". */
const PLAIN_THING = /\b(?:receipts?|jobs?|work|schools?|class(?:es)?|exams?|homework|child(?:ren)?|kids?|birthday|turned\s+(?:\d|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b|eleven\b|twelve\b)|gone\s+(?:home|back|out|to)|(?:moved|left|arrived|started|finished)(?=\s*(?:$|[.,;!?])|\s+(?:school|work|home|house|out|for|a\s+(?:new\s+)?job|primary|secondary|university|college)\b)|paid|asked|told|car|money|meeting|question)(?![a-z])/i;
/** "My son has dengue": no list of illnesses ends, so anything someone else "has", "had" or "caught" leaves the asker's own
 * card without a bill, unless the asker says they were the patient. */
const mayBePatient = (text: string, other: string) => toldParts(text).some((said) => new RegExp(String.raw`\b${other}\s+(?:just\s+|also\s+|still\s+)?(?:has|had|got|caught)\b(?!\s+(?:to|me)\b)`, "i").test(said) && !PLAIN_THING.test(said));
/** The reason said with the figure, as a whole: "I paid $800 because Leo fell off his bike", "after my son broke his arm". */
const NOT_THIS_TIME = /\b(?:not|never|almost|nearly|last|next|ago|once|before|earlier|used|child|baby|years?|months?|weeks?|tomorrow|later|again|too|also|I|me|my\s+own|mine|myself)\b|n['\u2019]t\b/i;
function hurtBecause(rest: string, who: string): boolean {
  const told = new RegExp(String.raw`^(?:because|after|when|since)\s+${who}\s+(?:(?:fell|slipped|tripped)(?:\s+(?:down|over|off|from|on|at)\b(?:\s+[\w&-]+){0,4})?|(?:broke|cut|burnt|burned|sprained|fractured|twisted|hurt|injured)\s+(?:his|her|their)\s+(?:left\s+|right\s+)?${HURT_PART}|had\s+(?:stitches|a\s+(?:high\s+)?fever)|(?:fainted|collapsed))(?:\s+(?:today|yesterday))?$`, "i");
  return !NOT_THIS_TIME.test(rest) && rest.split(/[.!?;\n]+/).some((said) => told.test(said.replace(/^[\s,]+|\s+$/g, "")));
}
/** What is said after the figure puts the bill on someone's card only where it says so outright: "It was for Leo", "That was
 * Leo's bill", "Leo was the patient". "Leo broke his arm" may be about another day, and "Luckily Leo was not injured" and
 * "Leo's surgery is next month" are: each moved the asker's own bill to Leo's card (Test engineer, PR 1449). */
function saidTheirs(rest: string, who: string): boolean {
  const told = new RegExp(String.raw`^(?:it|this|that)\s+(?:was|is)\s+(?:for\s+${who}|${who}['\u2019]s(?:\s+(?:A\s*&\s*E\s+)?(?:bill|visit))?)$|^${who}\s+was\s+the\s+patient$`, "i");
  return rest.split(/[.!?;\n]+/).some((said) => told.test(said.replace(/^[\s,]+|\s+$/g, "")));
}
/** A sentence after the figure that is plainly not about this visit: another time, a denial of any injury, a job. It leaves the
 * asker's own card as it is. */
const NOT_THIS_VISIT = /\b(?:next|tomorrow|cancelled|postponed|last\s+year|years?\s+ago|as\s+a\s+(?:child|baby|kid))\b|(?:\bnot|n['\u2019]t)\s+(?:hurt|injured|ill|sick)\b|\bis\s+(?:a|the)\s+(?:doctor|nurse|dentist|surgeon)\b|\bfor\s+work\b/i;
const SELF_AFTER = /\bI\s+went\s+(?:in\s+|there\s+)?alone\b|\bthis\s+time\s+it\s+was\s+(?:for\s+)?me\b(?!\s+who)|\bmy\s+own\s+(?:visit|bill|treatment)\b/i;
const aboutVisit = (rest: string) => rest.split(/(?<=[.!?;\n])/).filter((said) => !NOT_THIS_VISIT.test(said) || /\bbut\b/i.test(said) && !SELF_AFTER.test(said)).join("");
const HURT_PART = "(?:arm|leg|wrist|ankle|knee|elbow|shoulder|foot|feet|toe|finger|thumb|hand|head|forehead|face|eye|eyebrow|ear|chin|cheek|jaw|lip|tongue|nose|tooth|teeth|neck|skull|rib|collarbone|hip|back|heel|shin|calf|thigh|skin|nail|bone)s?";
const COMPLAINT = "(?:pains?|fever|cough|flu|rash|asthma|injur(?:y|ies)|infection|stitches|surgery|operation|vomiting|diarrh\\w*|allergy|burns?|cuts?|sprain|fracture)";
/** "I went to A&E with a fever", "for my back", "My husband and I went for my chest pain"; never "for my son's fever". */
const MY_COMPLAINT = new RegExp(String.raw`\bfor\s+my\s+(?:own\s+)?(?:(?!${KIN}\b)\w+\s+){0,2}(?:${COMPLAINT}|${HURT_PART})\b(?!['\u2019]s|\s+and\s+(?!I\b|paid\b))|\bI\s+(?:(?:just|also|then|only)\s+)?(?:went\s+to|was\s+(?:at|in))\s+(?:the\s+)?[\w&]+(?:\s+(?:last\s+night|yesterday|today|alone|on\s+my\s+own|by\s+myself))?\s+(?:with|for)\s+(?:an?\s+|some\s+|my\s+)?(?:(?!${KIN}\b|the\b|his\b|her\b|their\b)\w+\s+)?${COMPLAINT}\b(?!['\u2019]s|\s+(?:patient|check|form)\b)`, "i");
/** Whether a message that says "I went to A&E" names anyone else, on file or not, or anything of theirs. Then being there does
 * not say who the patient was: "because of my son's cough", "with a crying Kofi", "Leo's cough was bad", "for my boss's cough"
 * (review and test of PR 1449). Only a mention that puts the other person elsewhere does not count. */
function namesSomeone(text: string, other: string): boolean {
  const who = String.raw`(?:${other}|the\s+(?:kids|children))`;
  const elsewhere = new RegExp(String.raw`\bwithout\s+${who}\b(?!['\u2019]s)|\bwhile\s+${who}\s+(?:was|were)\s+asleep(?=\s*(?:[.,;!?\n]|$))|\b${who}\s+(?:(?:was|is|were)\s+(?:away|overseas|at\s+(?:school|work|home)|(?:asleep|busy)(?:\s+at\s+(?:home|work|school)|(?=,?\s+(?:when|while|so|and)\s+I\b)))|(?:had|has)\s+(?:a\s+meeting|exams?|work|school|the\s+car|my\s+phone)|(?:stayed|waited)\s+(?:at\s+)?home)(?=\s*(?:[.,;!?\n]|$|(?:when|while|so|because|as|and)\s+I\b))|\bafter\s+${who}['\u2019]s\s+(?:party|class|wedding|birthday)\b|\b(?:took|dropped|dropping)\s+${who}\s+(?:off\s+)?(?:to|at)\s+(?:school|work|class)\b`, "gi");
  const left = text.replace(elsewhere, " ").replace(/\b(?:it|that|there|here|what|let|doctor|dentist|today|yesterday)['\u2019]s\b/gi, " ");
  return new RegExp(String.raw`\b${other}\b`, "i").test(left) || /\w['\u2019]s\b|s['\u2019]\s|\b(?:patient|friend|colleague|boss|neighbou?r|helper|maid|nanny|tenant|classmate|roommate|cousin|nephew|niece|someone|somebody|they|them|their|him|her|his|baby|child|kids?)\b/i.test(left);
}
/** "I took him to A&E myself", "the kids", "my toddler": someone was taken to care, whoever they are. */
const TAKEN_THING = String.raw`(?:(?:old|new|spare|reading|own|broken|hearing|walking|\w+\s+)\s*)?(?:taxi|cab|grab|car|bus|train|mrt|bike|bicycle|motorbike|motorcycle|scooter|van|ambulance|lift|ride|bags?|handbag|backpack|things|stuff|documents?|papers?|letters?|forms?|laptop|phone|passport|wallet|purse|ic|cards?|medicines?|medication|pills|tablets|records|reports?|results|referral|x-?rays?|scans?|nric|crutches|cane|stick|wheelchair|walker|glasses|spectacles|dentures|inhaler|aids?|jacket|coat|umbrella|keys|book|insurance|policy|receipts?|bills?|time|lunch|water|charger)\b(?!['\u2019]s)`;
const TOOK_SOMEONE = new RegExp(String.raw`\b(?:took|taken|brought|drove|rushed|carried|sent|accompanied)\s+(?:him|her|them|(?:my|our)\s+(?!(?:own\s+)?${TAKEN_THING}\s+(?:\w+\s+)?to\b)[\p{L}\p{N}'\u2019-]+(?:\s+[\p{L}\p{N}'\u2019-]+){0,3}?|(?:the|a)\s+(?:(?:little|poor|two|three|other|younger|older|elder|eldest|youngest)\s+)*(?:kids?|child(?:ren)?|bab(?:y|ies)|toddler|boys?|girls?|twins|family|friend|colleague|neighbou?r|helper|maid|nanny|patient|man|woman|lady|couple|teenager|student|stranger))\s+(?:\w+\s+)?to\s+(?:the\s+)?(?:A\s*&\s*E|hospital|emergency|doctor|clinic|dentist)\b`, "iu");
/** "I went to A&E for my son's cough and paid $800": the visit and the figure in one breath, with nothing else before it. Said
 * in two sentences it names no one's bill (PR 1462). */
const AILMENT = "(?:check-?\\s?up|vaccinations?|jabs?|surgery|operation|stitches|treatment|cough|colds?|flu|influenza|fever|infection|rash|asthma|attack|allergy|reaction|sprain|fracture|break|burns?|cuts?|wound|injury|fall|bite|sting|concussion|seizure|vomiting|diarrhoea|diarrhea|dehydration|pneumonia|bronchitis|croup|dengue|covid|headache|migraine|earache|toothache|stomach\\s?ache|pains?|ache|swelling|bleeding|nosebleed|appendicitis|tonsillitis|eczema|hives|(?:sore|broken|sprained|swollen|cut|fractured|injured|dislocated|twisted|hurt)\\s+(?:throat|arm|leg|ankle|wrist|foot|toe|finger|hand|nose|knee|elbow|shoulder|eye|ear|back|neck|head|tooth))";
const paidForTheirs = (before: string, who: string) => new RegExp(String.raw`^\s*(?:(?:yesterday|today|last\s+night|this\s+morning),?\s+)?(?:I|we)\s+went\s+to\s+(?:the\s+)?(?:A\s*&\s*E|hospital|emergency|doctor|clinic|dentist)\s+for\s+${who}['\u2019]s\s+(?:(?!and\b)[\w-]+\s+){0,2}${AILMENT}\s+(?:yesterday\s+|today\s+|last\s+night\s+)?and\s+(?:I\s+|we\s+)?(?:paid|spent|was\s+charged|got\s+billed)\s*$`, "i").test(before);
function selfPatient(text: string, other: string): boolean {
  const named = new RegExp(String.raw`\b${other}\b`, "i");
  const told = toldParts(text);
  // "I took Leo to school, then went to A&E myself"; not "I went to A&E myself for my son's cough"
  // or "I took Leo to A&E myself".
  const myself = text.search(/(?<!\bby\s)\bmyself\b/i);
  if (myself >= 0 && !TOOK_SOMEONE.test(text) && !namesSomeone(text.slice(myself), other) && !patientIn(text, other, true)
    && !told.some((said) => new RegExp(String.raw`\b${other}\s+(?:fell|slipped|tripped|had|got|has|felt|hurt|cut|broke|burnt)\b`, "i").test(said))) return true;
  if (/\bcalled\s+(?:an|the)\s+ambulance\s+for\s+me\b(?!,?\s+but\b)/i.test(text) || told.some((said) => MY_COMPLAINT.test(said))) return true;
  if (told.some((said) => SELF_HURT.test(said) || /(?<!\bon\s)\bmy\s+own\b/i.test(said) && CARE_SAID.test(said))) return true;
  if (told.some((said) => {
    const at = said.search(ILLNESS_SAID), name = said.search(named);
    return /\bI\s+(?:(?:just|also|then|only|still)\s+)?(?:had|have|got|caught|felt|was|needed)\b(?!\s+(?:to\b|with\b|worried\b))/i.test(said) && at >= 0 && (name < 0 || name > at) && !/\bbill(?:ed)?\b|\bvisit\b/i.test(said);
  })) return true;
  return SELF_AT_CARE.test(text) && !namesSomeone(text, other) && !patientIn(text, other, true) && !wentTogether(text, other);
}
const namePattern = (name: string) => (name.trim().split(/\s+/)[0] ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
type BillSaid = { q: string; value: number; currency: string; raw: string };
function billGiven(bill: number, written: string[], rowLabel: string, person: string | null, household: Household): BillSaid | null {
  const said = latestBill(written, rowLabel, person, household);
  return said && sameValue(said.value, bill) ? said : null;
}
/** What is said around a bill that changes nothing about it: where ("at Gleneagles", "at Mount Elizabeth Hospital"), how it was
 * paid ("cash", "by credit card") and a plain day ("last Tuesday", "on 3 December", never with a year). A place counts only
 * beside a word for care, so "$800 at Harvey Norman" stays out; "from" a name may be an insurer paying back, so it does too.
 * With a bare "$" the place must be a Singapore hospital and the household's currency S$: "$800 at Johns Hopkins" is US$. */
const CARE_BILL = /\b(?:a\s*&\s*e|emergency|hospital|clinic|polyclinic|doctor(?:['\u2019]s)?|gp|specialist|dental|dentist|physio(?:therapy)?|x-?ray|surgery)\b/i;
const MONTH_SAID = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const PLACE_SAID = /\bat\s+(?:the\s+)?(?!(?:Leisure|Shop|Mall|Home|Work|School)\b)[A-Z][\w'\u2019-]*(?:\s+[A-Z][\w'\u2019-]*){0,3}(?=\s*(?:$|[,.;!?]|(?:was|is|came|cost|for|and|on|last|yesterday|today)\b))/g;
const HOME_HOSPITAL = /\bat\s+(?:the\s+)?(?:(?:Gleneagles|Mount\s+Elizabeth|Mt\.?\s+Elizabeth|Raffles|Mount\s+Alvernia|Farrer\s+Park|Parkway\s+East|Singapore\s+General|National\s+University|Tan\s+Tock\s+Seng|Changi\s+General|Khoo\s+Teck\s+Puat|Ng\s+Teng\s+Fong(?:\s+General)?|Sengkang(?:\s+General)?|Alexandra)(?:\s+(?:Hospital|Novena|Orchard))?|Thomson\s+Medical(?:\s+Centre)?|Woodlands\s+Health|SGH|NUH|TTSH|CGH|KTPH|NTFGH|SKH|KKH?)(?=\s*(?:$|[.,;!?]|(?:was|is|came|cost|for|and|on|last|yesterday|today)\b))/g;
const PAID_BY = /\b(?:in\s+cash|cash|(?:by|with|on|using)\s+(?:my\s+)?(?:(?:credit|debit)\s+)?(?:card|nets|paynow))\b/gi;
const DAY_SAID = new RegExp(String.raw`\blast\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\bon\s+(?:the\s+)?(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH_SAID}|${MONTH_SAID}\s+\d{1,2}(?:st|nd|rd|th)?)\b`, "gi");
const withoutAsides = (own: string, part: string, lettered: boolean, home: boolean) => (!CARE_BILL.test(part) ? own : lettered ? own.replace(PLACE_SAID, " ") : home ? own.replace(HOME_HOSPITAL, " ") : own).replace(PAID_BY, " ").replace(DAY_SAID, " ");
function latestBill(written: string[], rowLabel: string, person: string | null, household: Household): BillSaid | null {
  // Where a figure stands in its message: "$80" is never found inside "$800".
  const where = (q: string, raw: string) => q.search(new RegExp(String.raw`${raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\d]|[.,]\d)`));
  const rowKinds = BILL_KINDS.filter(([, printed]) => printed.test(rowLabel));
  for (const [turn, q] of written.entries()) {
    const figures = [...moneyFiguresIn(q).map((f) => ({ value: f.value, currency: f.currency, raw: f.raw ?? "" })),
      ...[...q.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:dollars?|sgd)\b/gi)].map((m) => ({ value: Number(m[1].replace(/,/g, "")), currency: /sgd/i.test(m[0]) ? "SGD" : "$", raw: m[0] }))]
      .map((f) => ({ ...f, raw: f.raw.trim().replace(/[.,;:!?]+$/, "") })).filter((f) => f.raw && where(q, f.raw) >= 0);
    const kept = figures.filter((f) => !negated(q, where(q, f.raw)));
    if (kept.length === 1 && FIGURE_CORRECTED.test(figures.reduce((t, f) => t.replace(f.raw, " "), q).trim())) {
      return latestBill(written.slice(turn + 1), rowLabel, person, household) ? { q, ...kept[0] } : null;
    }
    const bills: BillSaid[] = [];
    let unclear = false, corrected = false;
    const billSentences = new Set<string>();
    for (const f of figures.sort((x, y) => where(q, x.raw) - where(q, y.raw))) {
      const at = where(q, f.raw);
      const sentence = sentenceAt(q, at);
      const from = at - sentence.before.length;
      // Its own part of the sentence: up to a comma, a semicolon, "and" or "but" on each side.
      const cuts = [...sentence.text.matchAll(/[,;]\s|\s(?:and|but)\s/gi)].map((m) => ({ at: from + m.index!, end: from + m.index! + m[0].length }));
      const start = Math.max(from, ...cuts.filter((c) => c.end <= at).map((c) => c.end));
      const end = Math.min(from + sentence.text.length, ...cuts.filter((c) => c.at >= at + f.raw.length).map((c) => c.at));
      const part = q.slice(start, end), inPart = at - start;
      const plain = part.slice(0, inPart).replace(BILL_QUESTION, " ") + " " + part.slice(inPart + f.raw.length).replace(BILL_QUESTION, " ");
      const gap = (m: RegExpMatchArray) => (m.index! < inPart ? inPart - (m.index! + m[0].length) : m.index! - (inPart + f.raw.length));
      const nearest = (re: RegExp) => Math.min(Infinity, ...[...part.matchAll(re)].map(gap));
      const saidIn = (text: string) => BILL_KINDS.filter(([said]) => said.test(text));
      // "A&E $800", "The A&E visit was $800": the row's own kind of care beside the figure says it is that bill.
      const billWordAt = nearest(BILL_WORD), otherAt = nearest(OTHER_SUM_WORD);
      const billAt = billWordAt < Infinity || !saidIn(part).some((k) => rowKinds.includes(k)) ? billWordAt : part.length;
      if (otherAt < Infinity && (otherAt <= billAt || new RegExp(OTHER_SUM_WORD.source, "i").test(plain))) continue;
      if (NOT_BILL_BEFORE.test(q.slice(from, at)) || NOT_BILL_AFTER.test(q.slice(at + f.raw.length)) || HOUSEHOLD_BILL.test(part) || PLAN_PRICE.test(part)) continue;
      if (OTHER_CARE.test(part) && !OTHER_CARE.test(rowLabel) && !saidIn(part).some((k) => rowKinds.includes(k))) continue;
      // "Not $800, it was $80", "$800, not $80": the figure the household takes back, and the one that takes its place
      // (or the one it would have replaced) is the bill though the bill word is said once.
      if (/(?:\bnot|n['\u2019]t)\s+(?:about\s+|around\s+)?$/i.test(q.slice(0, at))) { if (billAt < Infinity || bills.length) corrected = true; else unclear = true; continue; }
      // A second figure with nothing to say what it is ("$800 before subsidy and $60 after") leaves the bill unclear.
      if (billAt === Infinity && !corrected) { unclear = true; continue; }
      // The kind of care said for this figure, in its own part or else earlier in its sentence: another kind than the
      // row's ("the specialist bill was $90" against the A&E limit) is another bill.
      const kinds = saidIn(part).length ? saidIn(part) : saidIn(sentence.before);
      if (kinds.length && rowKinds.length && !kinds.some((k) => rowKinds.includes(k))) continue;
      // "My dental bill is coming." and then "The bill was $250.": the kind of care said last is the bill's.
      if (!kinds.length && rowKinds.length && !saidIn(q).length) {
        const last = written.slice(turn + 1).map(saidIn).find((k) => k.length);
        if (last && !last.some((k) => rowKinds.includes(k))) continue;
      }
      // "The A&E doctor charged $800" is an A&E bill, not a GP's.
      if (rowKinds.length && !BILL_KINDS[1][1].test(rowLabel) && BILL_KINDS[1][0].test(part)) continue;
      // "My son's A&E bill was $800" is the son's bill, never set against the limit on the asker's own card.
      // So is "his A&E bill", on the card of the one who asks.
      if (anotherBefore(sentence.before, person, household)) continue;
      const after = q.slice(at + f.raw.length, end), rel = household.members.find((m) => m.name === person)?.relationship, self = !rel || rel === "self";
      if (self && FOR_KIN.test(after)) continue;
      if (household.members.some((m) => m.name !== person && new RegExp(String.raw`\bfor\s+${(m.name.trim().split(/\s+/)[0] ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\b`, "i").test(after))) continue;
      if (/\b(?:his|her|their)\s+(?:[\w&-]+\s+){0,3}$/i.test(q.slice(start, at).replace(/\b(?:was|is|came\s+to|cost)\s*$/i, "")) && rel === "self") continue;
      // "My son went to A&E. The bill was $800." is the son's, unless the asker says "my bill"; and so is "The bill was
      // $800." when the message before it was about him.
      // Whose bill it is where it is not said: the patient's. "I went to A&E", "Leo drove me to A&E" and "my bill" say it was
      // the asker; "Leo broke his arm", "I took my son to A&E" say it was him. A member's own login sees no relationships and
      // does not say which member asks, nor that they are on file at all, so "my" is nobody's there unless one person is on file.
      const upTo = q.slice(0, end), rest = q.slice(end), older = written.slice(turn + 1);
      const asker = rel === "self" || (!rel && household.members.length === 1);
      const others = [...household.members.filter((m) => m.name !== person && namePattern(m.name)).map((m) => namePattern(m.name)), String.raw`(?:my|our)\s+(?:\w+\s+)?${KIN}`, "he", "she"];
      const kinFits = Object.entries(RELATIVE_FITS).find(([k]) => k === (rel ?? "").toLowerCase())?.[1].source.replace(/^\^|\$$/g, "");
      const theirs = `(?:${[...(namePattern(person ?? "") ? [namePattern(person ?? "")] : []), ...(kinFits ? [String.raw`(?:my|our)\s+(?:\w+\s+)?${kinFits}`] : [])].join("|") || "(?!)"})`;
      const anyOther = `(?:${others.join("|")})`;
      const everyoneElse = asker ? anyOther : `(?:${[theirs, anyOther].join("|")})`;
      const mineSaid = MY_BILL.test(part) || SELF_AFTER.test(rest) || selfPatient(q, everyoneElse);
      // "I went to A&E and paid $800": the one who paid is said in the words before.
      const iPaid = /\b(?:I|me|we|us)\b/.test(part) || /^\s*(?:then\s+|later\s+)?(?:paid|spent)\b/i.test(part) && /\b(?:I|we)\b/.test(sentence.before) && !wentTogether(sentence.before, theirs);
      if (!asker && mineSaid) continue;
      // "Otto went to A&E. Leo paid the $800 bill.": the one who paid is not the patient where another person on file was.
      if (!asker && new RegExp(String.raw`\b${theirs}\s+(?:\w+\s+)?(?:paid|settled|covered)\b`, "i").test(part) && household.members.some((m) => {
        const kin = Object.entries(RELATIVE_FITS).find(([k]) => k === (m.relationship ?? "").toLowerCase())?.[1].source.replace(/^\^|\$$/g, "");
        const them = [namePattern(m.name), ...(kin && kin !== kinFits ? [String.raw`my\s+${kin}`] : [])].filter(Boolean).join("|");
        return m.name !== person && Boolean(them) && patientIn(q.slice(0, start), `(?:${them})`, true);
      })) continue;
      if (!asker && iPaid && !patientIn(upTo, theirs, true) && !paidForTheirs(q.slice(0, at), theirs) && !saidTheirs(rest, theirs) && !older.some((t) => patientIn(t, theirs, false) && !selfPatient(t, everyoneElse))) continue;
      if (asker && !mineSaid && (TOOK_SOMEONE.test(upTo) || SELF_AT_CARE.test(upTo) && namesSomeone(upTo, anyOther) || [q, ...older].some((t) => wentTogether(t, anyOther) && !selfPatient(t, anyOther)) || [upTo + aboutVisit(rest), ...older].some((t) => mayBePatient(t, anyOther) && !selfPatient(t, anyOther)) || patientIn(upTo, anyOther, true) || patientIn(aboutVisit(rest), anyOther, false) || older.some((t) => patientIn(t, anyOther, false) && !selfPatient(t, anyOther)))) continue;
      if (!mineSaid && anotherBefore(sentence.before && q.slice(0, from).trim() ? `${q.slice(0, from)} ${sentence.before.replace(/\bI\b/g, " ")}` : q.slice(0, at), person, household)) continue;
      if (!/\b(?:I|me|my|we|our)\b/i.test(q.slice(0, at))) {
        const about = written.slice(turn + 1).find((o) => /\b(?:I|me)\b/.test(o) || anotherBefore(o, person, household));
        if (about && anotherBefore(about, person, household)) continue;
      }
      // Its own person's name, or the word for them ("my son's" on the son's card), aside, only a bill's words are left.
      const name = (person ?? "").trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      const fits = RELATIVE_FITS[(household.members.find((m) => m.name === person)?.relationship ?? "").toLowerCase()];
      const own = (name ? plain.replace(new RegExp(String.raw`\b(?:${name})(?:['’]s)?(?![\w'’])`, "gi"), " ") : plain)
        .replace(RELATIVE_SAID, (r, word: string) => (fits?.test(word) ? " " : r)).replace(/(^|\s)['’]s(?=\s|$)/g, " ");
      // "800 dollars US", "$800 (US)": a capital "US" is a currency, not "us". A sum before or after a subsidy is not one bill.
      // "I paid $800 at A&E because Kofi fell": the reason says whose bill it is, and is no word about the sum.
      const reason = own.search(/\b(?:because|after|when|since)\b/i), why = reason < 0 ? "" : part.slice(part.search(/\b(?:because|after|when|since)\b/i));
      const said = (reason >= 0 && (asker ? selfPatient(why, anyOther) : hurtBecause(why, theirs) && !new RegExp(String.raw`\b(?:${anyOther}|and)\b`, "i").test(q.slice(start + part.search(/\b(?:because|after|when|since)\b/i)).split(/[.!?;\n]/)[0].replace(new RegExp(String.raw`\b(?:he|she)\b|${theirs}`, "gi"), " "))) ? own.slice(0, reason) : own).replace(MY_COMPLAINT, " ");
      // Where, when and how it was paid are set aside only in a message that names nobody else ("... and Kofi was the patient").
      const asidesFit = asker ? !namesSomeone(q, anyOther) : !household.members.some((m) => m.name !== person && namePattern(m.name) && new RegExp(String.raw`\b${namePattern(m.name)}\b`, "i").test(q));
      if (/\bUS\b/.test(own) || !(BILL_WORDS_ONLY.test((asidesFit ? withoutAsides(said, part, f.currency === "SGD" || /^S\$/i.test(f.raw), household.currency === "SGD") : said).trim()) || (BILL_AROUND(q.slice(0, at), q.slice(at + f.raw.length)) && !TAKES_BACK.test(part))) || (figures.length > 1 && /\b(?:after|before|less|minus)\s+(?:\w+\s+)?(?:subsid|discount|rebate|deduct)/i.test(q))) { unclear = true; continue; }
      billSentences.add(sentence.text);
      bills.push({ q, ...f });
    }
    // A later message, or a later sentence, that takes the bill back ("No, that was my son's bill", "It was not $800") or
    // gives a figure it does not explain leaves no bill: the older one never stands.
    const takenBack = (q.match(/[^.!?\n]+(?:\.(?=\S)[^.!?\n]*)*[.!?]*/g) ?? [q]).some((x) => ![...billSentences].some((b) => b.includes(x.trim()) || x.includes(b.trim())) && takesBillBack(x));
    if (saysAnothers(q, person, household) || unclear || takenBack || (corrected && !bills.length)) return null;
    if (!bills.length) continue;
    // The latest message that gives a bill for this kind of care decides, and only where it gives one figure.
    if (new Set(bills.map((b) => b.value)).size !== 1) return null;
    return bills[0];
  }
  return null;
}

/** Part of the bill is already met ("insurance already paid $700", "I got $700 back", "the balance"): what is left of it is not known
 * to be the bill they gave, so nothing is set against the limit (Test engineer, PR 1634). "I paid $800 at A&E" and "How much will be
 * reimbursed?" are the bill and the question. */
const PART_PAID = /\b(?:insurance|insurers?|company|employer|work|plan|policy|scheme|shield|medisave|medishield|cpf|medicare|government|they|husband's|wife's)\s+(?:(?:has|have|had|already|only|just|then)\s+)*(?:paid|covered|reimbursed|refunded|settled|gave)\b|\balready\s+(?:been\s+)?(?:claimed|reimbursed|refunded|covered|settled|got|received|paid\s+by)\b|\b(?:was|were|been|have|has|got|i)\s+(?:partly\s+|partially\s+)?(?:claimed|reimbursed|refunded)\b|\b(?:got|gotten|received)\s+(?:\S+\s+){0,3}back\b|\b(?:partly|partially|part)\s+(?:paid|covered|reimbursed|claimed)\b|\b(?:balance|remainder|remaining|outstanding|the\s+rest|left\s+(?:to\s+pay|over))\b|\bafter\s+(?:insurance|medisave|(?:the\s+)?(?:claim|subsidy|reimbursement))\b/i;
/** How much of a bill the household gave a per-visit or per-claim limit could cover (the A&E bill of $800 against
 * Outpatient Medicare's S$100 limit per visit): the card shows the limit and says whether the bill is above or within it,
 * with no worked figure (what is paid or left over), and the bill as the household wrote it. Only
 * when the bill is one figure the household wrote in this conversation, in no other currency than the limit's, and the
 * limit is printed as a limit: "Up to", or a row under a "Limit(s) Per Visit/Claim/..." heading on its page. A co-payment,
 * deductible, excess or premium row is never a limit. Nothing else (co-payment, eligibility) is taken off. */
function billAgainst(st: ModelStatement, found: Found, household: Household, amount: NonNullable<Checked["amount"]>, written: string[], person: string | null): Bill | null {
  const nums = numbersIn(st.ofBill?.bill ?? "");
  if (nums.length !== 1 || !(nums[0] > 0)) return null;
  const bill = nums[0];
  const sign = amount.text.replace(/^Up to\s+/i, "").replace(/[\d,.\s]+$/, "");
  // The bill is a figure the household wrote as money, in their own currency ("$800" stays theirs; "US$80" or "RM800"
  // never meets an S$ limit), for one visit or claim: "$300 for 2 visits" is not set against a per-visit limit (R68-2/3).
  // A count may have words between it and what it counts ("her 2 A&E visits", R72-2); a plural visit or claim, or "twice",
  // means more than one whatever the words.
  const MANY = /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|several|multiple|both)\s+(?:[^\s\d]+\s+){0,3}(?:days|nights|weeks|months|times)\b|\b(?:visits|claims|bills|admissions|sessions|consultations|trips|twice)\b/i;
  const page = household.documents[found.docIndex].pages.find((p) => p.page === found.page)!.text;
  const row = rowLine(page, found.offset).text;
  const mention = billGiven(bill, written, row.split("\t")[0], person, household);
  if (!mention || (mention.currency !== "$" && SIGN[mention.currency] !== sign) || MANY.test(mention.q)) return null;
  if (written.some((w) => PART_PAID.test(w))) return null;
  const raw = mention.raw.trim();
  if (/co-?\s?pay|deductible|excess|premium/i.test(row)) return null;
  // A per-day, per-week or per-year sum is not a limit on one bill (P6, P7).
  if (/\bper\s+(?:day|night|week|month|year|policy\s+year|annum|lifetime|admission)\b|\b(?:daily|weekly|annual|annually)\b/i.test(`${row} ${found.excerpt}`)) return null;
  if (!/^Up to /.test(amount.text) && !moneyTable(page, found.offset)?.perVisit) return null;
  // The bill stays as the household wrote it ("$800": its currency is theirs to say), and the card shows the limit only:
  // never a worked figure such as what is paid or left over, since the documents do not say how the co-payment comes off.
  return { text: `Up to ${formatMoney(sign, amount.value)}`, currencyResolved: amount.currencyResolved, bill: raw, within: bill <= amount.value };
}

// ------------------------------------------------------------------ people
const tokens = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, (m) => " " + m.slice(1, -1) + " ").split(/[^\p{L}]+/u).filter((t) => t.length > 1);
const baseName = (member: string) => member.replace(/\s*\([^)]*\)\s*$/, "").trim();
/** The household member a name means (all its words in the member's name, or when several fit, the one whose whole name
 * it is), or null when none or several fit. */
export function matchMember(household: Household, person: string | null): string | null {
  if (!person?.trim()) return null;
  const want = tokens(person);
  if (!want.length) return null;
  const hits = household.members.filter((m) => { const have = new Set(tokens(m.name)); return want.every((w) => have.has(w)); });
  if (hits.length === 1) return baseName(hits[0].name);
  // Several fit: the one whose whole name it is ("Wei Tan", with "Wei Ling Tan" in the household too: Critic #449 F8).
  const whole = hits.filter((m) => { const have = tokens(baseName(m.name)); return have.length === want.length && have.every((w) => want.includes(w)); });
  return whole.length === 1 ? baseName(whole[0].name) : null;
}

/** Whether the document a figure is quoted from is another member's own and not this person's (TE main journeys 11 Nov,
 * defect 1). A document stays the person's when it names them, or when the household or the reading linked them to it (a
 * dependant is rarely named on the policyholder's or employee's document: Critic #424 A1, A2, A4). Otherwise it is
 * someone else's when it is a personal document linked only to other members, or names another household member -- including a document
 * DearPolicy matched to the person only by its plan (scheme_reference_match), which is no proof it covers them. */
export function someoneElsesDocument(household: Household, docIndex: number, person: string): boolean {
  const doc = household.documents[docIndex];
  if (!doc) return false;
  if (doc.pages.some((p) => nameOnPage(person, p.text))) return false;
  const linked = doc.linkedPeople.map(baseName);
  const matchedOnly = new Set((doc.matchedOnly ?? []).map(baseName));
  if (linked.includes(person) && !matchedOnly.has(person)) return false;
  // A personal document (schedule, certificate, endorsement, statement) linked only to others is theirs; a wording or
  // summary naming no one is the plan's, as before (simple:chat-test either/or across two people).
  if (PERSONAL_AUTHORITY_ROLES.has(doc.documentRole ?? "") && linked.length && !linked.includes(person)) return true;
  const others = household.members.map((m) => baseName(m.name)).filter((n) => n !== person && tokens(n).length > 0);
  return others.some((n) => doc.pages.some((p) => nameOnPage(n, p.text)));
}

// ------------------------------------------------------------------ the written answer carries no money
/** Whether a sentence states money: a figure with a currency, a number with "dollars", or a number with thousands
 * separators. Amounts are shown only on the server's cards, so no sentence the model wrote may carry one -- which is
 * what keeps it from adding amounts or giving a range, whatever words it uses. */
const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?`;
/** Dates are not amounts: they are taken out before a sentence is read for money. */
const DATES = new RegExp(String.raw`\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+${MONTH}\s+\d{4}\b|\b${MONTH}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b|\b${MONTH}\s+\d{4}\b`, "gi");
/** What may follow a number of 100 or more without it being money: a percentage or a length of time. */
const YEAR_BEFORE = new RegExp(String.raw`(?:\b(?:in|since|from|until|by|before|after|of|dated|issued|year|as\s+at|effective)|\b${MONTH})\s+(?:the\s+)?$`, "i");
const RATE_OR_TIME = /^\s*(?:%|per\s?cent|percent|-?\s*(?:calendar\s+)?(?:days?|nights?|weeks?|months?|years?|hours?|minutes?)\b)/i;
/** Whether a sentence states money, in any form (Critic round 40): a figure with a currency; "dollars"; a number with k, m,
 * mn, million, thousand, grand or bn after it; the words hundred, thousand, million, billion or grand; or any number of 100
 * or more that is not a percentage, a length of time, a page number, a year or part of a date. Amounts are shown only on the
 * server's cards, so no sentence the model wrote may carry one -- which is what keeps it from adding amounts or giving a
 * range, whatever words it uses. */
export function statesMoney(sentence: string): boolean {
  // Full-width digits ("S$１,０００,０００") are money as much as ASCII ones (Critic R92-1).
  sentence = (sentence ?? "").normalize("NFKC");
  if (moneyFiguresIn(sentence).length) return true;
  const t = (sentence ?? "").replace(DATES, " ");
  if (/\b(?:dollars?|cents?|SGD|USD)\b/i.test(t) && /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand)\b/i.test(t)) return true;
  if (/\d(?:[\d,.]*\d)?\s*(?:k|m|mn|mil|million|thousand|grand|bn|billion)\b/i.test(t)) return true;
  if (/\b(?:hundreds?|thousands?|millions?|billions?|grand)\b/i.test(t)) return true;
  for (const m of t.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const value = Number(m[0].replace(/,/g, "").replace(/\.$/, ""));
    if (!(value >= 100)) continue;
    const at = m.index ?? 0;
    // A year (1900-2099, no separator) is a date only where a date is introduced: "in 2026", "of the 2026 summary",
    // "October 2026". "She gets 2000" is money.
    if (/^(?:19|20)\d\d,?$/.test(m[0]) && YEAR_BEFORE.test(t.slice(Math.max(0, at - 24), at))) continue;
    if (RATE_OR_TIME.test(t.slice(at + m[0].length)) || /(?:\bpages?|\bpp?\.)\s*$/i.test(t.slice(Math.max(0, at - 8), at))) continue;
    return true;
  }
  return false;
}
/** Sentences, without splitting after an abbreviation ("Group Policy No. G00750", "p. 13"). */
const JOIN = "\u2060";
export const sentences = (text: string) => sentencesOf((text ?? "").replace(/\b(No|Nos|no|nos|p|pp|Cl|cl|Ref|ref|approx|e\.g|i\.e|vs)\.\s+(?=[A-Z0-9])/g, `$1.${JOIN}`)).map((x) => x.replace(new RegExp(JOIN, "g"), " "));
function withoutMoney(text: string, dropped: string[], keep: (s: string) => string = (s) => s): string {
  return withoutOrphans(sentences(text ?? ""), (s) => statesMoney(keep(s)), dropped);
}
/** Every whole number a text prints, in figures or in words. */
const numbersSaid = (text: string) => new Set([...numbersIn(text), ...(text.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((w) => (Object.hasOwn(NUMBER_WORDS, w) ? [NUMBER_WORDS[w]] : []))]);
const PERIOD_SAID = new RegExp(String.raw`(?<![\d.,$])(\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})(?:\s+(?:calendar|consecutive|working|full|policy)|\s*\(\d+\))?[\s-]*(hours?|days?|weeks?|months?|years?|%|per\s?cent)(?![a-z])`, "gi");
type Period = { n: number; unit: string };
/** Lengths said without a number: "a week", "quarterly", "twice a year". */
const LENGTH_WORDS: [RegExp, number, string][] = [[/\b(?:an?|per|each|every)\s+week\b|\bweekly\b/i, 1, "week"], [/\b(?:a|per|each|every)\s+month\b|\bmonthly\b/i, 1, "month"], [/\bquarterly\b|\b(?:a|per|each|every)\s+quarter\b/i, 3, "month"],
  [/\bhalf[\s-]yearly\b|\btwice\s+a\s+year\b|\bsix-monthly\b/i, 6, "month"], [/\b(?:a|per|each|every)\s+(?:policy\s+)?year\b|\byearly\b|\bannual(?:ly)?\b/i, 1, "year"], [/\bone\s+and\s+a\s+half\s+years\b/i, 18, "month"]];
const lengthsInWords = (text: string): Period[] => LENGTH_WORDS.flatMap(([re, n, unit]) => (re.test(text) ? [{ n, unit }] : []));
const periodsSaid = (text: string): Period[] => [...text.matchAll(PERIOD_SAID)].map((m) => ({ n: /^\d/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()], unit: /^(?:%|per)/i.test(m[2]) ? "%" : m[2].toLowerCase().replace(/s$/, "") }));
/** The numbers that say the same length or share: 12 months for a year, 7 days for a week, the 80% left by a 20% share. */
const sameAs = ({ n, unit }: Period) => [n, ...(unit === "year" ? [n * 12, n * 365] : unit === "month" ? [n / 12, n * 30] : unit === "week" ? [n * 7] : unit === "day" ? [n / 7, n / 30, n / 365, n * 24] : unit === "hour" ? [n / 24] : [100 - n])];
/** Two lengths of the same time, whatever their units: 26 weeks and 6 months, 90 days and 3 months. */
const HOURS: Record<string, number> = { hour: 1, day: 24, week: 168, month: 730, year: 8760 };
const sameLength = (a: Period, b: Period) => a.unit !== b.unit && a.unit !== "%" && b.unit !== "%" && Math.abs(a.n * HOURS[a.unit] - b.n * HOURS[b.unit]) <= 0.04 * b.n * HOURS[b.unit];
/** A length worked out from a date, which no page prints: "3 years ago", "20 days left". */
const FROM_A_DATE = /\b(?:ago|left|remaining|remain|to\s+go|old|aged?|since|already|passed|ended|so\s+far|renews?|expires?|have\s+(?:held|had)|more\s+than\s+the|a\s+stay\s+of|after\s+the\s+first)\b/i;
/** Whether a sentence states a length of time or a percentage the words it quotes contradict: "a 90-day waiting period" on
 * "Waiting period	30 days" (chat loop probe, 25 Dec). Contradicted only where the quoted words print a length or share of
 * their own that the sentence does not give. The household's own words count as printed ("in hospital for 5 days"). */
function misstatesPeriod(sentence: string, quotes: string, written: string): boolean {
  if (/\bno\s+waiting\s+period\b|\bwithout\s+(?:a\s+|any\s+)?wait(?:ing)?\b/i.test(sentence) && /\bwaiting\s+period\b[^.\n]{0,40}?\b[1-9]\d*\s*(?:hours?|days?|weeks?|months?|years?)\b/i.test(quotes) && !/\b(?:accidents?|accidental|injur(?:y|ies)|except|unless|once|after)\b/i.test(sentence)) return true;
  // Two printed dates give a length of their own ("01/01/2020 to 31/12/2029").
  if (FROM_A_DATE.test(sentence) || (quotes.match(/\b(?:19|20)\d\d\b/g) ?? []).length > 1) return false;
  const share = (p: Period) => p.unit === "%", said = periodsSaid(sentence).filter((p) => p.n !== 1), printed = periodsSaid(quotes);
  if (!said.length || !printed.length) return false;
  const known = numbersSaid(`${quotes} ${written}`), asked = periodsSaid(written);
  // "30 weeks" is not backed by "30 days": the number stands in the quote only with another unit.
  const otherUnit = (p: Period) => p.unit !== "%" && printed.some((q) => q.n === p.n && q.unit !== p.unit && q.unit !== "%") && (numbersIn(quotes).filter((n) => n === p.n).length <= printed.filter((q) => q.n === p.n).length);
  const backed = (p: Period) => [...printed, ...lengthsInWords(quotes), ...asked].some((q) => (q.n === p.n && q.unit === p.unit) || sameLength(p, q)) || (!otherUnit(p) && sameAs(p).some((n) => known.has(n)));
  return [true, false].some((of) => {
    const mine = said.filter((p) => share(p) === of);
    return mine.length > 0 && printed.some((p) => share(p) === of) && !mine.some(backed);
  });
}
/** Every length and share the readable pages print, as the numbers that say it: "within 30 days", "Waiting period (days)	90". */
function printedPeriods(household: Household): (p: Period) => boolean {
  const known = { "%": new Set<number>(), time: new Set<number>() }, lengths: Period[] = [];
  for (const d of household.documents) if (!unreadable(d)) for (const page of d.pages) for (const line of page.text.split("\n")) {
    for (const p of [...periodsSaid(line), ...lengthsInWords(line)]) lengths.push(p);
    for (const p of periodsSaid(line)) for (const n of sameAs(p)) known[p.unit === "%" ? "%" : "time"].add(n);
    // A table may print the unit apart from its number, and a wrapped sentence on the next line.
    if (/\b(?:hours?|days?|weeks?|months?|years?|yrs?)\b/i.test(line)) for (const n of numbersSaid(line)) known.time.add(n);
    // "01/01/2020 to 31/12/2029" is a policy of 10 years.
    const years = (line.match(/\b(?:19|20)\d\d\b/g) ?? []).map(Number);
    if (years.length > 1) for (const n of [Math.max(...years) - Math.min(...years)]) for (const y of [n, n + 1]) known.time.add(y);
    if (/%|per\s?cent/i.test(line)) for (const n of numbersSaid(line)) known["%"].add(n);
  }
  return (p) => lengths.some((q) => (q.n === p.n && q.unit === p.unit) || sameLength(p, q)) || sameAs(p).some((n) => known[p.unit === "%" ? "%" : "time"].has(n));
}
const DEADLINE_LEAD = String.raw`(?:,?\s*(?:\b(?:but|and)\s+)?\b(?:within|in|no\s+later\s+than|not\s+later\s+than|inside)\s+(?:the\s+(?:first|next)\s+)?)`;
/** Whether a sentence states a length of time or a share that no page prints, the household did not give, and that is not the
 * difference of two numbers either of them gave ("Send the claim within 45 days", chat loop probe, 25 Dec). A 24-hour line and
 * "once a year" state none. */
function statesUnprintedPeriod(sentence: string, printed: (p: Period) => boolean, given: Set<number>): boolean {
  if (FROM_A_DATE.test(sentence)) return false;
  // "Keep your receipts for 7 years." is advice, not a term of the policy; "Send it within 45 days" gives a deadline.
  if (/^\W*(?:keep|ask|take|see|rest|bring|save|store)\b/i.test(sentence) && !new RegExp(DEADLINE_LEAD + String.raw`(?:\d|one\b|two\b|three\b|a\b)`, "i").test(sentence)) return false;
  const bare = new RegExp(DEADLINE_LEAD, "i").test(sentence);
  return periodsSaid(sentence).some((p) => (p.n !== 1 || bare) && !(p.unit === "hour" && p.n === 24) && !printed(p) && !sameAs(p).some((n) => given.has(n)) && ![...given].some((a) => given.has(a - p.n)));
}
/** A step without the deadline no page prints: "Send the claim within 45 days of discharge." says "Send the claim." */
function withoutUnprintedDeadline(step: string, printed: (p: Period) => boolean, given: Set<number>, dropped: string[]): string {
  return sentences(step).flatMap((x) => {
    if (!statesUnprintedPeriod(x, printed, given)) return [x];
    dropped.push(x);
    const cut = x.replace(new RegExp(`${DEADLINE_LEAD}(?:${PERIOD_SAID.source})(?:\\s+(?:of|from|after)\\s+[^.,;]+)?`, "gi"), "").replace(/\s+([.,;])/g, "$1").trim();
    return cut !== x && !statesUnprintedPeriod(cut, printed, given) && cut.split(/\s+/).length >= 3 ? [cut] : [];
  }).join(" ");
}
/** Words that say something is not covered or paid, and words that say it is. */
const SAYS_NOT_PAID = /\b(?:not|never|no\s+longer)\s+(?:be\s+)?(?:covered|payable|paid|insured|included|claimable|reimbursed|provided)\b|\b(?:does|do|will|shall|would|did)(?:\s+not|n['\u2019]t)\s+(?:cover|pay|include|reimburse|insure)\b|\b(?:is|are)n['\u2019]t\s+(?:covered|payable|paid|insured|included|claimable)\b|\bexclud(?:es?|ed|ing)\b|\bexclusions?\b|\bno\s+(?:benefit|cover(?:age)?|payment)\b/gi;
const SAYS_PAID = /\b(?:covered|covers?|payable|pays?|paid|insured|included|includes?|claimable|reimbursed|reimburses?|provided|provides?)\b/i;
/** Words that limit what is said, so "covered only if ..." is never read as the opposite of "not covered unless ...". */
const HEDGED_COVER = /\b(?:not|no|never|none|nothing|without|except|unless|only|if|when|until|till|after|before|once|outside|during|within|provided\s+that|as\s+long\s+as|subject\s+to|cannot|out\s+of|lapsed?|ended|expired)\b|n['\u2019]t\b/i;
/** Words of a sentence about cover that name no benefit. */
const COVER_STOCK = new Set(["covered", "cover", "covers", "coverage", "paid", "pays", "payable", "include", "included", "includes", "insured", "claimable", "reimbursed", "provided", "excluded", "plan", "plans", "policy", "under", "your", "this", "that", "with", "does", "the", "are", "for", "and", "not", "has", "its", "isn", "doesn", "benefit", "benefits", "will"]);
/** Whether everything a sentence about cover names stands in the quoted words ("War injuries" in "injury caused by war"). */
function aboutTheSame(sentence: string, quotes: string): boolean {
  const named = (sentence.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !COVER_STOCK.has(w)), on = quotes.toLowerCase();
  return named.length > 0 && named.every((w) => on.includes(w.length > 5 ? w.slice(0, 5) : w));
}
/** Whether a sentence says a benefit is not covered on the very row that prints its sum or says it is ("Surgery is not covered"
 * on "Surgery	5,000"). Every benefit the sentence names must stand on that row, on a page with no list of exclusions above. */
function deniesCover(sentence: string, quotes: string, above: string): boolean {
  if (!sentence.match(SAYS_NOT_PAID) || HEDGED_COVER.test(sentence.replace(SAYS_NOT_PAID, " ")) || /\bexclu/i.test(sentence)) return false;
  if (HEDGED_COVER.test(quotes) || /\b(?:nil|n\/a|exclu\w*|deductible|excess|co-?pay\w*|waiting)\b/i.test(quotes) || /\bexclu(?:sions?|ded)\b|\bnot\s+(?:covered|insured|payable)\b|\b(?:do|does|will)\s+not\s+(?:cover|pay)\b/i.test(above)) return false;
  return aboutTheSame(sentence, quotes) && (plainAmountsIn(quotes).length > 0 || moneyFiguresIn(quotes).length > 0 || SAYS_PAID.test(quotes));
}
/** Whether a sentence says something is covered on words that only say it is not ("Dental treatment is covered" on "Dental
 * treatment is not covered.", chat loop probe, 25 Dec). */
function reversesCover(sentence: string, quotes: string): boolean {
  if (!SAYS_PAID.test(sentence) || HEDGED_COVER.test(sentence) || sentence.match(SAYS_NOT_PAID)) return false;
  return !!quotes.match(SAYS_NOT_PAID) && aboutTheSame(sentence, quotes) && !SAYS_PAID.test(quotes.replace(SAYS_NOT_PAID, " ")) && !/\b(?:unless|except|other\s+than|only|until|exceeding|above|more\s+than|excluding|\d)/i.test(quotes);
}
const contradictsQuote = (sentence: string, quotes: string, written: string) => misstatesPeriod(sentence, quotes, written) || reversesCover(sentence, quotes);
/** The members a sentence says something of: "Kofi's plan", "Kofi is covered", "pays for Kofi". By the part of the name no other
 * member shares, with its capital, so "you may claim" never names May; or by "your husband", "your daughter" where one member
 * alone fits. A member's own login sees no relationships, so there only a name counts. */
function membersSpokenOf(household: Household, sentence: string): string[] {
  const words = (name: string) => baseName(name).split(/[^\p{L}]+/u).filter((w) => w.length >= 2);
  const all = household.members.map((m) => baseName(m.name));
  const kin = [...sentence.matchAll(/\byour\s+(\p{L}+)(?!\p{L})/giu)].map((m) => household.members.filter((o) => RELATIVE_FITS[(o.relationship ?? "").toLowerCase()]?.test(m[1]))).filter((fits) => fits.length === 1).map((fits) => baseName(fits[0].name));
  return all.filter((name) => kin.includes(name) || words(name).some((w) => {
    if (all.some((o) => o !== name && words(o).some((x) => x.toLowerCase() === w.toLowerCase()))) return false;
    const n = String.raw`(?<!\p{L})${w}(?:\s+\p{Lu}\p{L}+)*`;
    return new RegExp(String.raw`${n}(?:['\u2019]s?(?!\p{L})|\s+(?:is|isn|has|gets?|can|cannot|would|could|will|won|may|must|should|receives?|does|doesn|also|and|or|nor)(?!\p{L})|,\s+your(?!\p{L}))|(?:\b(?:for|covers?|insures?|pays?|to)|\band)\s+${n}(?!\p{L})`, "u").test(sentence);
  }));
}
const ABOUT_COVER = /\b(?:cover\w*|pay\w*|paid|benefits?|plans?|polic(?:y|ies)|insur\w+|limits?|claims?|includ\w+|exclu\w+|waiting|cash|allowance|income|sum|treatment|expenses|premiums?|receives?|gets?)\b/i;
/** Words that say a document leaves a person out, or shows nothing for them, which is true of another member's document. */
const LEAVES_OUT = /(?:\b(?:not|cannot|never|no|nothing|none)|n['\u2019]t)\b[^.]*\b(?:named?|listed|linked|shown?|shows|see|find|found|print(?:s|ed)?|say|mention(?:s|ed)?|documents?|uploaded|library)\b|\bonly\s+(?:names|covers|insures)\b|\b(?:unlike|instead|whose|check|ask|upload)\b|\b(?:own|separate|different|another)\s+(?:plan|polic(?:y|ies)|schedule|documents?)\b|\b(?:plan|policy|schedule)\s+is\s+separate\b/i;
/** Money paid when someone dies goes to others, whoever's policy it is. */
const PAID_ON_DEATH = /\b(?:die[sd]?|dying|death|pass(?:es)?\s+away|beneficiar(?:y|ies)|nominees?|estate)\b/i;
const FAMILY_WORDS = /\b(?:depend[ae]nts?|spouses?|child(?:ren)?|sons?|daughters?|parents?|famil(?:y|ies)|insured\s+persons|members?|husband|wife|partner)\b/i;
/** Words for more than one member at once: "you are both covered", "everyone in your family". */
const ALL_OF_US = /(?<!\b(?:if|when|where|unless|whether)\s+(?:the\s+)?)\b(?:(?:both|the\s+two|neither|none)\s+of\s+you|you(?:['\u2019]re)?\s+(?:are\s+|have\s+|can\s+)?both|all\s+of\s+you|you\s+all|you\s+are\s+all|every(?:one|body)(?!['\u2019])|(?:the|your)\s+(?:whole|entire)\s+(?:family|household)|(?:every|each)\s+(?:member|person)\s+(?:of|in)\s+(?:the|your)\s+(?:family|household))\b/i;
/** Whether a sentence says something of every member on words from a document that names one alone ("You are both covered for
 * hospital cash" on Ama's policy). */
function speaksOfAll(household: Household, sentence: string, doc: HouseholdDocument, quotes: string): boolean {
  if (!ALL_OF_US.test(sentence) || !ABOUT_COVER.test(sentence) || LEAVES_OUT.test(sentence) || PAID_ON_DEATH.test(sentence) || FAMILY_WORDS.test(quotes) || ALL_OF_US.test(quotes)) return false;
  const people = household.members.map((m) => baseName(m.name));
  return people.length > 1 && doc.linkedPeople.length === 1 && people.every((who) => who === baseName(doc.linkedPeople[0]) || onlyAnothers(doc, who));
}
/** Whether a sentence gives another document's plan or insurer as the one its quoted words come from ("Care Two pays hospital
 * cash" on Shield One's own row). A sentence that also names the card's plan compares them, and a name the document prints
 * itself is its own. */
function namesAnotherPlan(household: Household, sentence: string, doc: HouseholdDocument): boolean {
  if (LEAVES_OUT.test(sentence) || /\b(?:not|than|also|besides|both|other|too|as\s+well|same|like|before|after|first|together|along)\b\s*/i.test(sentence.replace(/\bnot\s+(?:be\s+)?(?:covered|cover|pay|paid|included?)\b/gi, " "))) return false;
  // By the name as printed: a plan called "Hospital Cash" is not every hospital cash.
  const quoted = (name: string) => name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const named = (name: string, flags = "u") => new RegExp(String.raw`(?<![\p{L}\d])${quoted(name)}(?![\p{L}\d])`, flags);
  const names = (d: HouseholdDocument) => [d.productName, d.insurer].filter((n): n is string => !!n && n.trim().split(/\s+/).length >= 2);
  const others = household.documents.filter((d) => d !== doc).flatMap(names).filter((n) => named(n).test(sentence) && !names(doc).some((o) => named(n, "iu").test(o)) && !doc.pages.some((p) => named(n, "iu").test(p.text)));
  // "Health Shield Plus" is not Health Shield's own name.
  const rest = others.reduce((text, n) => text.replace(named(n, "gu"), " "), sentence);
  if (!others.length || names(doc).some((n) => named(n, "iu").test(rest))) return false;
  const pays = String.raw`(?:(?:plan|policy|cover)\s+)?(?:pays?|covers?|gives?|provides?|includes?|does\s+not\s+(?:pay|cover|include)|doesn['\u2019]t\s+(?:pay|cover|include)|excludes?)`;
  return others.some((n) => new RegExp(String.raw`(?<![\p{L}\d])${quoted(n)}\s+${pays}(?!\p{L})|\b(?:covered|paid|payable|excluded|included)\s+(?:by|under|in|on)\s+(?:your\s+|the\s+)?${quoted(n)}(?![\p{L}\d])`, "u").test(sentence));
}
/** Whether a document is only someone else's: linked to other people, with none of the member's own name on its pages. */
function onlyAnothers(doc: HouseholdDocument, who: string): boolean {
  if (!doc.linkedPeople.length || doc.linkedPeople.some((p) => baseName(p) === who)) return false;
  const words = who.split(/[^\p{L}]+/u).filter((w) => w.length >= 2), shared = new Set(doc.linkedPeople.flatMap((p) => baseName(p).toLowerCase().split(/[^\p{L}]+/u)));
  return !words.filter((w) => !shared.has(w.toLowerCase())).some((w) => doc.pages.some((p) => new RegExp(String.raw`(?<!\p{L})${w}(?!\p{L})`, "iu").test(p.text)));
}
/** Whether a sentence speaks of one member's cover on words quoted from a document that is only another's ("Kofi's dental
 * treatment is not covered" on Ama's policy, chat loop probe, 25 Dec). A sentence that names both compares them, and a policy
 * that covers a family's members by their relation may cover the one named. */
function speaksOfAnother(household: Household, sentence: string, doc: HouseholdDocument, quotes: string): boolean {
  if (!ABOUT_COVER.test(sentence) || LEAVES_OUT.test(sentence) || PAID_ON_DEATH.test(sentence) || FAMILY_WORDS.test(quotes)) return false;
  // "This is your plan, not Kofi's" says nothing of Kofi's cover.
  const named = membersSpokenOf(household, sentence.replace(/\bnot\s+\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)*(?:['\u2019]s)?/gu, " "));
  // "Ama and Kofi are covered" says it of Kofi as well.
  const people = doc.linkedPeople.map((p) => baseName(p).split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), others = household.members.map((m) => baseName(m.name)).filter((who) => onlyAnothers(doc, who)).map((who) => who.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const joined = String.raw`(?:\s+\p{Lu}\p{L}+)*\s+(?:and|or|nor|&)\s+`;
  if (people && others && new RegExp(String.raw`(?<!\p{L})(?:(?:${people}|[Yy]ou)${joined}(?:${others})|(?:${others})${joined}(?:${people}|you))(?:\s+\p{Lu}\p{L}+)*\s+(?:is|are|has|have|gets?|can|will|does|do)(?:n['\u2019]t)?\s`, "u").test(sentence)) return true;
  return named.length > 0 && named.every((who) => onlyAnothers(doc, who)) && !doc.linkedPeople.some((p) => membersNamedIn(household, sentence).includes(baseName(p)));
}
/** A sentence that leans on the one before it ("That period has passed.", "It pays only if ...") goes with it when that
 * one is left out, so no sentence is left pointing at nothing (unseen set U3). */
const STATES_CONDITION = /\b(?:only\s+if|if|unless|provided|within|subject\s+to|must|after|before|until|waiting|exclu\w*|not\s+(?:paid|payable|covered))\b/i;
const LEANS_ON_PREVIOUS = /^(?:it|its|this|that|they|their|these|those|such)\b/i;
function withoutOrphans(all: string[], leaveOut: (s: string) => boolean, dropped: string[]): string {
  let last = false;
  // A sentence that states a condition ("It is paid only if ...") is kept: what it asks for still holds (Critic R140-2).
  return all.filter((s) => { const out = leaveOut(s) || (last && LEANS_ON_PREVIOUS.test(s.trim()) && !STATES_CONDITION.test(s)); if (out) dropped.push(s); last = out; return !out; }).join(" ").trim();
}
/** A file name is never money ("scan_2026.pdf", release-set E1, E2). */
const FILE_NAME = /[^\s$,()“”"']+\.(?:pdf|png|jpe?g|heic|webp|gif|tiff?|docx?|xlsx?)\b/gi;
/** Numbers the household's documents print as an identifier (release-set A1, B1, H8): a phone number ("6827 8000",
 * "+65 6820 8888"), a code with letters ("G00750"), or a bare number of six or more digits ("1234567"). A number in the
 * answer is read past only when the documents print that same identifier, and never when it is the value of an amount any
 * document prints with a currency (R42-1: "Call 1250" never stands on "S$1,250"). An identity number
 * ("S1234567A") is never read past. */
const IDENTIFIER = /(?<![\w$,+])(?<!\d\.)(?:\+\d{1,3}[ -]?)?\d{3,4}(?:[ -]\d{3,4}){1,2}(?![\w%$]|[.,]\d)|(?<![\w$])[A-Z]{1,3}\d{4,}[A-Z]?(?![\w]|[.,]\d)|(?<![\w$,])(?<!\d\.)\d{6,}(?![\w%$]|[.,]\d)/g;
const NRIC = /^[STFGM]\d{7}[A-Z]$/;
const idKey = (s: string) => s.replace(/[\s+-]/g, "").toUpperCase();
/** What kind of identifier a number is: a phone number by its shape, a code by its letters, and a bare number by the label
 * just before it ("Policy No. 1234567" is a policy number; "Call 1234567" asks for a phone number), as R42-1 requires. */
function idKind(id: string, before: string): string {
  if (/[A-Za-z]/.test(id)) return "code";
  if (/[\s+-]/.test(id.trim())) return "phone";
  const l = ID_LABEL.exec(before);
  return l ? labelKind(l[1]) : "number";
}
const ID_LABEL = /\b(phone|hotline|helpline|call|tel\.?|telephone|fax|(?:policy|certificate|claim)\s*(?:no\.?|number|#))\s*(?:on|at|is)?\s*:?\s*$/i;
const idsOf = new WeakMap<Household, Map<string, Set<string>>>();
function printedIdentifiers(household: Household): Map<string, Set<string>> {
  let ids = idsOf.get(household);
  if (ids) return ids;
  const amounts = new Set<number>();
  const found = new Map<string, Set<string>>();
  for (const d of household.documents) {
    if (unreadable(d)) continue;
    for (const p of d.pages) {
      for (const f of moneyFiguresIn(p.text)) amounts.add(CENT(f.value));
      for (const m of p.text.matchAll(IDENTIFIER)) {
        const k = idKey(m[0]);
        found.set(k, (found.get(k) ?? new Set()).add(idKind(m[0], p.text.slice(Math.max(0, (m.index ?? 0) - 40), m.index))));
      }
    }
  }
  // A code with letters is never an amount; a number made only of digits is never one the documents print as money.
  ids = new Map([...found].filter(([k]) => !NRIC.test(k) && (/[A-Z]/.test(k) || !amounts.has(CENT(Number(k))))));
  idsOf.set(household, ids);
  return ids;
}
/** What the money check reads of a sentence: file names and the documents' own identifiers taken out. */
function proseRead(household: Household): (s: string) => string {
  const ids = printedIdentifiers(household);
  return (s) => s.replace(FILE_NAME, " ").replace(IDENTIFIER, (m, at: number, whole: string) => {
    const kinds = ids.get(idKey(m));
    const kind = idKind(m, whole.slice(Math.max(0, at - 40), at));
    // A bare number with no label in the answer is read past only when the documents print it as plain number too, or when
    // the sentence calls it by the label the documents print it under ("the cover's own policy number ... is 1234567",
    // release-set H8).
    const named = kind === "number" && [...(kinds ?? [])].some((k) => /^(?:policy|certificate|claim)$/.test(k) && new RegExp(String.raw`\b${k}\s*(?:no\.?|number|#)`, "i").test(whole));
    return kinds && (kinds.has(kind) || named) ? " " : m;
  });
}
/** A next step may keep a helpline, policy, certificate or claim number, or a page, when it is labelled as one and the
 * documents cited in this answer print it (R41-2): the number is read past, and the rest of the sentence still may not
 * state money. The cited excerpt must print that whole number directly after the same kind of label, and never as a
 * figure with a currency sign (R42-1): "Call 1250" does not stand on a page that prints "S$1,250". */
const LABEL = String.raw`\b(phone|hotline|helpline|call|tel\.?|telephone|fax|(?:policy|certificate|claim)\s*(?:no\.?|number|#))\s*(?:on|at|is)?\s*:?\s*(\+?\d[\d\s-]*\d)`;
const PAGES = String.raw`\b(?:p\.|pp\.|pages?)\s*(\d+)(?:\s*(?:to|-|–|and)\s*(\d+))?`;
const LABELLED = new RegExp(`${LABEL}|${PAGES}`, "gi");
const labelKind = (label: string) => { const l = label.toLowerCase(); return /^(?:policy|certificate|claim)/.test(l) ? l.match(/^\w+/)![0] : "phone"; };
const digitsOf = (s: string) => s.replace(/\D/g, "");
function labelledNumbersRead(citations: ChatCitation[]): (s: string) => string {
  const printed = new Set<string>();
  for (const c of citations) {
    const excerpt = c.excerpt ?? "";
    const money = moneyFiguresIn(excerpt).map((f) => f.value);
    for (const m of excerpt.matchAll(new RegExp(LABEL, "gi"))) {
      const digits = digitsOf(m[2]);
      if (!money.some((v) => sameValue(v, Number(digits)))) printed.add(`${labelKind(m[1])}:${digits}`);
    }
  }
  const pages = new Set(citations.flatMap((c) => [c.pageStart, c.pageEnd]).filter((n): n is number => typeof n === "number"));
  return (s) => s.replace(LABELLED, (whole, label?: string, num?: string, page?: string, page2?: string) => {
    if (page) return pages.has(Number(page)) && (page2 == null || pages.has(Number(page2))) ? " " : whole;
    const digits = digitsOf(num ?? "");
    return digits.length >= 3 && printed.has(`${labelKind(label ?? "")}:${digits}`) ? " " : whole;
  });
}

const FOOTNOTE = /^\s*([*#^†‡§]+)/;
/** Every cover heading the household's documents print (certificates' product headings and the like), for reading
 * which section a passage sits in. */
const coversOf = new WeakMap<Household, Set<string>>();
function allCovers(household: Household): Set<string> {
  let c = coversOf.get(household);
  if (!c) { c = new Set(household.documents.filter((d) => !unreadable(d)).flatMap((d) => d.pages.flatMap((p) => headingsOf(p.text).map((h) => h.cover)))); coversOf.set(household, c); }
  return c;
}
/** Every page of a document that prints the words: the same sentence can open each cover's section ("If an Insured Person
 * dies ..."). */
function placesOf(household: Household, di: number, quote: string): Found[] {
  return household.documents[di].pages.flatMap((p) => onPage(household, di, p, quote));
}
/** Every place one page prints the words: "This Benefit can only be claimed ..." closes each sub-benefit on a page. */
function onPage(household: Household, di: number, page: HouseholdDocument["pages"][number], quote: string): Found[] {
  const out: Found[] = [];
  let text = page.text;
  for (let n = 0; n < 20; n++) {
    const f = locateQuote({ ...household, documents: [{ ...household.documents[di], pages: [{ ...page, text }] }] }, quote, 0);
    if (!f) break;
    out.push({ ...f, docIndex: di, excerpt: f.excerpt });
    // Blank what was matched (same length, so offsets hold) and look again.
    text = text.slice(0, f.offset) + " ".repeat(Math.min(text.length, f.offset + 1) - f.offset) + text.slice(f.offset + 1);
  }
  return out;
}
/** The line a printed amount moves to when its condition is printed only in another document (Evidence Reviewer, 21 Oct:
 * B1's S$250 recuperation card cited the Product Summary row, while its 24-hour stay condition is on the Benefit Summary
 * page that also prints the $250): the one line, on a page that prints one of the card's conditions, that prints the same
 * figure, in a document linked to the same people, in the same cover's section, under a sub-benefit title whose every
 * word is in the card's own row label ("J, Accidental Hospital Recuperation Benefit"), R60-2. Null when there is none or
 * more than one, and then the card stays as quoted. */
function lineWithCondition(household: Household, c: Checked, quotes: string[]): Found | null {
  const value = c.amount!.value;
  const hits = new Map<string, Found>();
  const from = household.documents[c.found!.docIndex];
  const covers = allCovers(household);
  const cover = sectionOf(from, c.found!.page, c.found!.offset, covers);
  const fromPage = from.pages.find((p) => p.page === c.found!.page)!.text;
  const label = new Set(labelWords(rowLine(fromPage, c.found!.offset).text));
  for (const q of quotes) for (let di = 0; di < household.documents.length; di++) {
    const d = household.documents[di];
    if (di === c.found!.docIndex || unreadable(d) || !d.linkedPeople.length || people(d) !== people(from)) continue;
    for (const f of placesOf(household, di, q)) {
      const text = d.pages.find((p) => p.page === f.page)!.text;
      let at = 0;
      for (const line of text.split("\n")) {
        const start = at; at += line.length + 1;
        if (!moneyFiguresIn(line).some((m) => sameValue(m.value, value))) continue;
        const sub = subBenefitOf(d, f.page, start, covers);
        if (!cover || sectionOf(d, f.page, start, covers) !== cover || !sub || !labelWords(sub).every((w) => label.has(w))) continue;
        hits.set(`${di}:${f.page}:${start}`, { docIndex: di, page: f.page, excerpt: line.trim().replace(/[ \t]+/g, " "), offset: start + (line.length - line.trimStart().length) });
      }
    }
  }
  return hits.size === 1 ? [...hits.values()][0] : null;
}

/** The people a document is linked to, as one key. */
const people = (d: HouseholdDocument) => [...d.linkedPeople].map(baseName).sort().join("|");
/** Whether a condition's quoted words state a condition of the statement (release-set B1, B5, H2):
 * - printed on the statement's own page; a footnote ("*This Benefit can only be claimed ...") only for a row that carries
 *   the same footnote mark;
 * - or printed elsewhere in the statement's own document, in the same section (the 365-day and visible-wound terms of the
 *   personal accident schedule a few pages on). A footnote never travels to another page;
 * - or, for a statement quoting a certificate line that names a household member under a cover heading ("GROUP LIVING
 *   CARE" above a member's S$350,000), printed in the section for that same cover of a document linked to the same
 *   people (the Living Care 90-day waiting period), R62-1.
 * A condition from another document's row is never put on this one (the Benefit Summary's "Core or Voluntary" on the
 * Product Summary's wrist row). */
export function conditionApplies(household: Household, found: Found, quote: string): boolean {
  const doc = household.documents[found.docIndex];
  const page = doc.pages.find((p) => p.page === found.page);
  if (!page) return false;
  const lineOf = (text: string, offset: number) => { const start = text.lastIndexOf("\n", offset - 1) + 1; const end = text.indexOf("\n", offset); return text.slice(start, end < 0 ? undefined : end); };
  const covers = allCovers(household);
  const here = sectionOf(doc, found.page, found.offset, covers);
  const hereSub = subBenefitOf(doc, found.page, found.offset, covers);
  const onThisPage = onPage(household, found.docIndex, page, quote);
  for (const where of onThisPage) {
    const mark = FOOTNOTE.exec(lineOf(page.text, where.offset))?.[1];
    if (!mark) { if (subBenefitOf(doc, where.page, where.offset, covers) === hereSub) return true; continue; }
    // The row is the statement's line, with the mark printed after its first character (a row label such as "Ambulance Cost*").
    // The same mark, not a longer one: "*" is never the "**" row's (TE #105 W3).
    if ([...lineOf(page.text, found.offset).trimStart().slice(1).matchAll(/[*#^†‡§]+/g)].some((m) => m[0] === mark)) return true;
  }
  if (onThisPage.length) return false;
  const footnote = (f: Found) => { const d = household.documents[f.docIndex]; return FOOTNOTE.test(lineOf(d.pages.find((p) => p.page === f.page)!.text, f.offset)); };
  const placesIn = (di: number) => placesOf(household, di, quote);
  if (placesIn(found.docIndex).some((f) => !footnote(f) && sectionOf(doc, f.page, f.offset, covers) === here && subBenefitOf(doc, f.page, f.offset, covers) === hereSub)) return true;
  const lineNo = page.text.slice(0, found.offset).split("\n").length - 1;
  const head = headingsOf(page.text).filter((h) => h.line < lineNo).at(-1);
  if (!head) return false;
  // Only for a line naming a household member, and only from a document linked to the same people (R62-1: a travel
  // policy linked to one spouse never lends its age rule to the other's group certificate line).
  const own = new Set(tokens(lineOf(page.text, found.offset)));
  if (!household.members.some((m) => { const t = tokens(baseName(m.name)); return t.length > 0 && t.every((w) => own.has(w)); })) return false;
  if (!doc.linkedPeople.length) return false;
  return household.documents.some((d, di) => di !== found.docIndex && !unreadable(d) && people(d) === people(doc) && placesIn(di).some((f) => !footnote(f) && sectionOf(d, f.page, f.offset, covers) === head.cover));
}
/** A lettered sub-benefit title within a cover's section ("A. Death due to Accident", "M. Comatose State Lump Sum
 * Benefit", "J, Accidental Hospital Recuperation Benefit", "C. ... (continued)"): a short title-case line with no figures. Numbered lines are a schedule's rows ("7. Loss
 * of ... both hands"), not sub-benefits. */
const SUB_BENEFIT = /^\s*[A-Z][.,)]\s+([A-Z][A-Za-z&'’\/,\- ()]{2,80}?)\s*$/;
/** The sub-benefit a passage sits under, within its section (R59-4): conditions never travel between sub-benefits. Empty
 * when the passage is at the cover's own level. */
function subBenefitOf(doc: HouseholdDocument, page: number, offset: number, covers: Set<string>): string {
  let sub = "";
  for (const p of doc.pages) {
    if (p.page > page) break;
    const text = p.page === page ? p.text.slice(0, offset) : p.text;
    const lines = p.text.split("\n");
    text.split("\n").forEach((l, i) => {
      if (sectionHeading(l, covers) ?? schemeSection(l, lines.slice(i + 1, i + 4), covers)) { sub = ""; return; }
      const m = SUB_BENEFIT.exec(l);
      const title = m?.[1].replace(/\(\s*continued\s*\)/i, "").trim().toLowerCase();
      if (title && title.split(/\s+/).length <= 8) sub = title;
    });
  }
  return sub;
}

/** Whether every excerpt sits on the same line of the same page. */
function oneRow(household: Household, found: Found[]): boolean {
  const f0 = found[0];
  if (found.some((f) => f.docIndex !== f0.docIndex || f.page !== f0.page)) return false;
  const page = household.documents[f0.docIndex].pages.find((p) => p.page === f0.page);
  const parts = found.map((f) => squash(f.excerpt.replace(/…$/, "")).text);
  return !!page && page.text.split("\n").some((line) => { const l = squash(line).text; return parts.every((x) => l.includes(x)); });
}

// ------------------------------------------------------------------ the answer
export type VerifyReport = { dropped: { kind: string; why: string; text: string }[]; sentencesLeftOut: string[]; questionsLeftOut: string[]; conditionsLeftOut: string[]; keptAsFact?: { why: string; text: string }[];
  /** A percentage row the benefit table worked out whose figure the checks did not confirm (serverFigureChecked), with why. */
  serverFigureRefused?: { why: string; text: string }[];
  /** Policy ids of the files the answer's own points about files name, from the library record (libraryFact, libraryGroups):
   * the cover note does not count them again (post-#539 check, live f954eb2). */
  filesListed?: string[] };

const asStrings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : []);
const strOrNull = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
function readPercentOf(v: unknown): ModelStatement["percentOf"] {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.percent !== "number" || typeof o.baseAmount !== "string") return null;
  return { percent: o.percent, baseAmount: o.baseAmount, baseDocument: strOrNull(o.baseDocument), baseQuote: strOrNull(o.baseQuote) };
}
/** A condition without its own quote is read with quote null, and is then left out (verifyAnswer). */
const readConditions = (v: unknown): ModelStatement["conditions"] => (Array.isArray(v) ? v : []).flatMap((c) =>
  typeof c === "string" && c.trim() ? [{ text: c, quote: null }]
    : c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string" && (c as { text: string }).text.trim() ? [{ text: (c as { text: string }).text, quote: strOrNull((c as { quote?: unknown }).quote) }] : []);

/** Whether a sentence asks something. */
const asks = (sentence: string) => /\?["”’)\]]*\s*$/.test(sentence.trim());
/** Text without the sentences that ask something; those are reported. Questions go only in "question" (one at most). */
const askWords = (t: string) => t.toLowerCase().replace(/[\u2019']s\b/g, "").match(/[a-z]+/g) ?? [];
/** Words of asking for more, around the facts asked for: "please tell me …, and I can be more exact". */
const ASK_STOCK = new Set(("please tell let me us dearpolicy know give send share you your i we can could be more exact precise accurate so that then "
  + "and or the a an it is was were who whom what which when whether how long if this that answer").split(" "));
/** A sentence whose ask is for the household to tell DearPolicy more: "tell me …", "let me know …", "give me …",
 * "share …", "send me the details …", with an optional "If …, " before it. */
const TELL_ME = /^(?:if\b[^,]*,\s*)?(?:please\s+)?(?:tell|let)\s+(?:me|us|dearpolicy)\b|^(?:if\b[^,]*,\s*)?(?:please\s+)?(?:give|send|share)\s+(?:me|us)\b/i;
function withoutQuestions(text: string, dropped: string[]): string {
  return withoutOrphans(sentences(text ?? ""), asks, dropped);
}
/** The model telling the household about their own question's wording ("The question says "I" without a name, so here is
 * what the documents show for each of you"). The cards already say whose each amount is, and the question below asks who
 * it is, so the sentence adds nothing (DC, 16 Dec: no "AI-mansplaining"). Only the lead-in goes: what follows "so" is kept
 * in its own words unless it only introduces what is below ("here is what…", "this shows…"). */
/** A word of the lead-in: never a digit, a currency mark, a condition or a joining word, so a figure or a condition never
 * goes with it (Critic #948). */
const TALK_WORD = String.raw`(?:\s+(?!(?:if|unless|only|when|after|before|except|but|and|then|which|while|until)\b)[^\s\d$.,;:?!]+)`;
const QUESTION_TALK = new RegExp(String.raw`^\s*(?:(?:the|your)\s+question\s+(?:says|uses|asks|mentions|does\s*n[o’']t|did\s*n[o’']t|is\s*n[o’']t)|you\s+did\s*n[o’']t\s+(?:say|name)|it\s+is\s*n[o’']t\s+clear|as\s+(?:the\s+question|you)\s+did\s*n[o’']t\s+(?:say|name))`
  + `${TALK_WORD}{0,4}?\\s+(?:["“‘'](?:I|me|my)["”’']|without\\s+(?:a\\s+)?nam(?:e|ing)|nam(?:e|es|ed|ing)\\s+(?:anyone|anybody|someone|a\\s+person|no\\s*one|which\\s+of\\s+you|who)|which\\s+of\\s+you|who\\s+(?:you\\s+mean|is\\s+asking|["“‘']?I["”’']?\\s+(?:is|means|refers))|whose\\s+cover\\s+you\\s+mean)\\b`
  + `${TALK_WORD}{0,4}(?:\\s*,\\s*so\\s+|\\s+so\\s+|\\s*,\\s*(?=(?:here|both|each)\\b)|\\s*[;—]\\s*|\\s+-\\s+|\\s*[.?!]\\s*$)`, "i");
/** A leftover that leans on the cut words ("but only Ann…", "which is…", "I assumed…") keeps the whole sentence. */
const LEANS_ON_TALK = /^(?:but|and|or|which|then|that|i|so)\b/i;
/** A clause that only introduces what is below: no figure, no second clause (",", ";", ":"), and no word that says what is
 * or is not covered ("neither", "not", "only", "except"…) (TE2 #948 HIGH 1). */
const ONLY_INTRODUCES = /^(?:here(?:[’']s|\s+is|\s+are)|below\b|(?:both|each)(?:\s+of\s+you)?\s+(?:are|is)\s+shown\b|th(?:is|e)\s+(?:answer|cards?\s+below)\s+(?:shows?|covers?|gives?|lists?))(?![^.?!]*\b(?:not|no|neither|nor|none|nothing|only|except|unless|but|still|cannot|never|excluded?)\b)(?![^.?!]*n[’']t\b)[^0-9$%,;:—.?!]*[.?!]?\s*$/i;
export function withoutQuestionTalk(text: string, dropped: string[]): string {
  const before = dropped.length;
  const kept = sentences(text ?? "").flatMap((s) => {
    const m = QUESTION_TALK.exec(s);
    if (!m) return [s];
    const rest = s.slice(m[0].length).trim();
    if (!rest || ONLY_INTRODUCES.test(rest)) { dropped.push(s); return []; }
    if (LEANS_ON_TALK.test(rest)) return [s];
    dropped.push(m[0].trim());
    return [rest[0].toUpperCase() + rest.slice(1)];
  }).join(" ").trim();
  // A bottom line that was only this talk keeps the model's own words: an empty one would be filled by a generic line
  // that can name the wrong people (TE2 #948 HIGH 2).
  if (!kept && (text ?? "").trim()) { dropped.length = before; return text.trim(); }
  return kept;
}
/** The model's JSON as a ModelAnswer, or null when it is not one. */
export function readModelAnswer(json: unknown): ModelAnswer | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  if (typeof o.bottomLine !== "string" || !Array.isArray(o.statements)) return null;
  const kinds = new Set(["amount", "fact", "not_found", "uncertainty"]);
  const perDayOf = (v: unknown) => (v && typeof v === "object" && typeof (v as { stayDays?: unknown }).stayDays === "number" ? { stayDays: (v as { stayDays: number }).stayDays } : null);
  const statements = (o.statements as Record<string, unknown>[]).filter((s) => s && typeof s === "object" && kinds.has(String(s.kind)) && typeof s.text === "string").map((s) => ({
    kind: s.kind as ModelStatement["kind"], text: String(s.text),
    person: typeof s.person === "string" ? s.person : null, document: typeof s.document === "string" ? s.document : null,
    quote: typeof s.quote === "string" ? s.quote : null, amount: typeof s.amount === "string" ? s.amount : null,
    percentOf: readPercentOf(s.percentOf),
    conditions: readConditions(s.conditions), alternativeGroup: typeof s.alternativeGroup === "string" && s.alternativeGroup.trim() ? s.alternativeGroup.trim() : null,
    perDay: perDayOf(s.perDay),
    ofBill: s.ofBill && typeof s.ofBill === "object" && typeof (s.ofBill as { bill?: unknown }).bill === "string" ? { bill: (s.ofBill as { bill: string }).bill } : null,
    // The benefit table row's own printed conditions, set by the row step (lib/benefit-table/chat.ts): only ever used to
    // refuse more.
    ...(Array.isArray(s.rowConditions) ? { rowConditions: asStrings(s.rowConditions) } : {}),
    ...(typeof s.rowBeside === "string" ? { rowBeside: s.rowBeside } : {}), ...(s.rowYouPay === true ? { rowYouPay: true as const } : {}),
  }));
  return { bottomLine: o.bottomLine, statements, nextSteps: asStrings(o.nextSteps).slice(0, 3), question: typeof o.question === "string" && o.question.trim() ? o.question.trim() : null };
}

/** A document as the household knows it: its product name, with the file name when two documents share one. */
/** A document as the household would name it: its product, told apart from another file of the same product by the
 * file's own name when a person chose it ("Product Summary"), or else by what kind of document it is. A name a machine
 * gave the file ("0a1b2c3d-....pdf", "scan_20260101090000.pdf") is never shown as a source. Two documents that would
 * still read the same are told apart by their upload date, and then by their order (TE #102). */
export function docLabel(household: Household, d: HouseholdDocument): string {
  const base = (x: HouseholdDocument) => {
    const product = x.productName?.trim();
    const own = personalFileName(x.name);
    const kind = x.documentRole ? x.documentRole.replace(/_/g, " ") : null;
    // No file name in user text (DC): the insurer and kind name a document first; a name a person gave the file only when
    // neither is known (TE2 on #1001: "SYNTHETIC-MAPLE CI Plan (i-ci-endorse)" as a chat source).
    if (!product) return { label: (x.insurer?.trim() || kind ? [x.insurer?.trim(), kind ?? "document"].filter(Boolean).join(" ").replace(/^./, (c) => c.toUpperCase()) : own ?? "Document"), inside: null as string | null };
    const shared = household.documents.some((o) => o !== x && o.productName?.trim().toLowerCase() === product.toLowerCase());
    // Two documents of one product are told apart by their kind ("Endorsement", "Product summary"), never by the file's name.
    const apart = kind ? kind.replace(/^./, (c) => c.toUpperCase()) : null;
    return shared && apart ? { label: product, inside: apart } : { label: product, inside: shared ? "" : null };
  };
  const text = (b: { label: string; inside: string | null }, extra: string[] = []) => {
    const inside = [b.inside, ...extra].filter(Boolean).join(", ");
    return inside ? `${b.label} (${inside})` : b.label;
  };
  const mine = base(d);
  const same = household.documents.filter((o) => text(base(o)).toLowerCase() === text(mine).toLowerCase());
  if (same.length < 2) return text(mine);
  // Then by whose document it is, when each is linked to one person and no two to the same one ("Personal schedule,
  // Daniel Tern"), never by the file's name (TE2 on #1001).
  const one = (x: HouseholdDocument) => x.linkedPeople?.length === 1 ? x.linkedPeople[0] : null;
  if (one(d) && same.filter((o) => one(o) === one(d)).length === 1) return text(mine, [one(d)!]);
  const day = (x: HouseholdDocument) => x.uploadedAt ? `uploaded ${sgDay(x.uploadedAt)}` : null;
  const byDay = same.filter((o) => day(o) === day(d));
  if (day(d) && byDay.length === 1) return text(mine, [day(d)!]);
  return text(mine, [day(d), `file ${same.indexOf(d) + 1} of ${same.length}`].filter((x): x is string => !!x));
}
const sgDay = (iso: string) => {
  const t = new Date(iso.length <= 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(t.getTime()) ? iso.slice(0, 10) : t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });
};
/** A file's name without its extension, when a person gave it; null for a name a scanner, app or upload gave it. */
export function personalFileName(name: string): string | null {
  const base = (name ?? "").replace(/\.[a-z0-9]{2,5}$/i, "").trim();
  if (!/[A-Za-z]{3,}/.test(base)) return null;
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(base) || /^[0-9a-f]{16,}$/i.test(base)) return null;
  // A name made only of words apps and devices give files ("WhatsApp Image 2026-09-01 at 10.15.32", "Screenshot ...",
  // "document (3)", "Download (1)", "PXL_20260901_101532"), with dates, times and counters, is not a name a person chose.
  const rest = base.replace(/(?<![A-Za-z])(?:whatsapp|image|img|screenshot|screen\s*shot|scan|scanned|camscanner|document|doc|file|download|upload|untitled|pdf|photo|pxl|dsc|mvimg|output|attachment|print|copy|of|at|am|pm)(?![A-Za-z])/gi, " ");
  if (!/[A-Za-z]{2,}/.test(rest.replace(/[\d_.:()\s-]+/g, " "))) return null;
  // A name built like a filing code ("1105 CD-594 COI_SAF": underscores, or a code word such as "CD-594" or "A1234") is
  // a system's label, not a title a household would recognise.
  if (base.includes("_") || /(?<![A-Za-z])[A-Za-z]{1,5}-?\d{2,}(?![A-Za-z])/.test(base) && /(?<![A-Za-z])[A-Z]{2,}(?![A-Za-z])/.test(base)) return null;
  return base;
}

/** What the library records about a file, in the server's words. */
/** A question about the library itself: which documents there are, or whose. */
const ABOUT_DOCUMENTS = /\b(?:documents?|files|uploads?|uploaded|paperwork)\b|\bfile\b(?!\s+(?:(?:a|an|the|my|your|his|her|their|our|this)\s+)?claims?\b)/i;
/** A question about claiming ("how do I file a claim", "what documents do I need to claim") is not about the library,
 * unless it also asks what was uploaded or linked (TE #104 L9). */
export const aboutLibrary = (q: string) => ABOUT_DOCUMENTS.test(q) && (!/\bclaim/i.test(q) || /\b(?:upload(?:ed)?|linked|library|dearpolicy)\b/i.test(q));
const ABOUT_FILE = /\b(?:read|readable|unreadable|linked|link|uploaded|upload|scan(?:ned)?|failed)\b/i;
/** A question about whether files were read ("which documents haven't been fully read?", "could all my files be read?"). */
const READ_STATUS_WORD = /\b(?:read|readable|unreadable|scanned|failed)\b/i;
/** Only a which/what/any/all question about files being (not) read; never "I read in my documents ...", "can you read",
 * "did you read my Shield document" (Critic on #521, M2). */
const READ_STATUS = { test: (q: string) => READ_STATUS_WORD.test(q) && /\b(?:which|what|any|all|every|how\s+many)\b[^.?!]*\b(?:read|readable|unreadable|scanned|failed)\b/i.test(q)
  && !/\b(?:i|we)\s+(?:have\s+)?read\b|\b(?:can|could|did|will|would|please)\s+you\s+(?:please\s+)?read\b|\bread\s+(?:it|this|that|my|the)\b/i.test(q) };
/** A file as its Documents page card titles it (documentCardTitle), so the household can find it there: never a file
 * name, raw ("0b5b92fa-....pdf") or a person's ("InformationBookletForTheNewlyInsured.pdf"; live f954eb2, post-#539 check). */
export function fileTitle(household: Household, d: HouseholdDocument): string {
  const titleOf = (x: HouseholdDocument) => documentCardTitle({ product_name: x.productName, original_filename: x.name, insurer: x.insurer, document_role: x.documentRole, policy_number: x.policyNumber });
  const flat = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const title = titleOf(d);
  // Never a file name in an answer (DC, 18 Nov: answers lead with plain names). Two live files the cards title alike are
  // told apart by upload day (overnight run 23 Oct, N195, N282).
  const twins = household.documents.filter((o) => !o.supersededAt && flat(titleOf(o)) === flat(title));
  if (twins.length < 2 || !d.uploadedAt) return title;
  // Uploaded the same day too: told apart by their order that day, as the Documents page lists them (Critic #546 LOW-4).
  const day = sgDay(d.uploadedAt), sameDay = twins.filter((o) => o.uploadedAt && sgDay(o.uploadedAt) === day);
  const nth = sameDay.indexOf(d);
  return sameDay.length > 1 && nth >= 0 ? `${title} (upload ${nth + 1} of ${sameDay.length} on ${day})` : `${title} (uploaded ${day})`;
}
/** A point or question about linking, or whose a file is: "linked", "unlinked", "whose", "who is it for", "for whom",
 * "uploaded for". A point or question naming a household member ("Is Plan U Mei's?") counts too (TE2 #929 M1). */
const ASKS_LINKS = /link|\bwhose\b|\bwho\b[^.?]*\bfor\b|\bfor\s+whom\b|\bbelongs?\b|\bupload\w*\s+for\b/i;
/** `withLinks`: whom the file is linked to is said even when it is not news, for a point or question about linking or
 * whose the file is (Critic #929 MED: "Is Plan E linked to Mei?" must still be told). */
export function libraryFact(household: Household, d: HouseholdDocument, withLinks = false): string {
  // A point about the file itself names the file as its Documents page card does, so the household can find it there.
  const named = fileTitle(household, d);
  const read = stillReading(d) ? `${named} is still being read, so nothing in it is used yet; ask again in a minute.`
    : onHold(d) ? `${named} is ${onHoldWords(d)}${d.holdLabel ? ` (${d.holdLabel})` : ""}, so nothing in it is used yet.`
    : unreadable(d) ? `${named} could not be read (status: ${d.processingStatus}), so nothing in it was used.${offersTryAgain(d) ? " It can be tried again on the Documents page." : ""}${failedWhy(d)}`
    // Every page unreadable: nothing was read (Critic #327 L2).
    : d.unreadablePages?.length && !d.pages.length ? `${named} could not be read: no page of it could be read, so nothing in it was used.`
    : d.uncheckedPages?.length || d.partCheckedPages?.length || d.unreadablePages?.length ? `${named} was read in part:`
      // A page that could not be read at all: named first, since nothing printed only there is known (#324 follow-up).
      + `${d.unreadablePages?.length ? ` ${sentence(pageList(d.unreadablePages))} couldn't be read, so anything printed only there is not known.` : ""}`
      + `${d.uncheckedPages?.length ? ` ${d.unreadablePages?.length ? sentence(pageList(d.uncheckedPages)) : pageList(d.uncheckedPages)} couldn't be checked against the page image, so no amounts from ${d.uncheckedPages.length === 1 ? "it are" : "them are"} used.` : ""}`
      // A page checked line by line: only its unconfirmed amounts are left out (Critic R211-4).
      + `${d.partCheckedPages?.length ? ` Some amounts on ${pageList(d.partCheckedPages)} couldn't be checked against the page image, so they are not used.` : ""}`
    : `${named} was read.`;
  // What the benefit table records of it, in the words other answers use ("has not had its benefits read"), and details
  // not matched to their page, in the Documents page's words (launch checklist C10, 17 Nov).
  const table = tableWords(d);
  const fileRead = !unreadable(d) && !(d.unreadablePages?.length && !d.pages.length);
  // Said of its benefits, never of the file the line before calls read (Critic on #521, M1).
  const OF_BENEFITS: Record<string, string> = { "could not be read": "its benefits could not be read", "stopped being read": "the reading of its benefits stopped",
    "is on hold for its scan": "the reading of its benefits is on hold for its scan", "is still being read": "its benefits are still being read" };
  const benefits = fileRead && table ? table.startsWith("page") || table.startsWith("some pages")
    ? ` Its benefits were read in part: ${table}, so any cover printed only there is not counted.`
    : OF_BENEFITS[table] ? ` ${sentence(OF_BENEFITS[table])}, so no cover or amount from it is counted in answers.`
    : ` It ${table}, so no cover or amount from it is counted in answers.` : "";
  const review = fileRead && d.needsReview ? " Some details in it could not be matched to the page they came from, so DearPolicy does not use them in answers yet." : "";
  // A linked file uploaded for someone else says it as one contrast, as libraryGroups does ("It is linked to Mei, but it
  // was uploaded for Rowan"), never as two flat sentences that read as a contradiction (launch checklist C10).
  const apart = uploadedApart(d);
  // Who a file is linked to is said only when it is news: linked to nobody, or uploaded for someone it is not linked to.
  // Said of every file, "It is linked to Alex and Jamie in DearPolicy." repeated under each reading line and told the
  // household nothing it asked (DC, 16 Dec: every line shown must be of high value; live "which couldn't be read?").
  // A file uploaded for no one ("Not sure") that DearPolicy linked to someone: whom it chose is news (TE2 #929 L1).
  const linked = d.linkedPeople.length ? (apart || withLinks || !d.uploadedFor ? ` It is linked to ${d.linkedPeople.map(baseName).join(" and ")} in DearPolicy${apart ? `, but it was uploaded for ${baseName(d.uploadedFor!)}` : ""}.` : "")
    : ` It is not linked to anyone in DearPolicy; it can be linked on the Documents page.${apart ? ` It was uploaded for ${baseName(d.uploadedFor!)}.` : ""}`;
  return `${read}${benefits}${review}${linked}`;
}
/** What the benefit table records of a document that holds cover, when it is not read in full: TABLE_STATE_WORDS, or the
 * pages read past (readPastWords). Null when read, unknown, or a document that holds no cover (a receipt). */
function tableWords(d: HouseholdDocument): string | null {
  const state = d.tableState;
  // A file a newer upload replaced is not counted for that reason, as noteCoverNotCounted leaves it out.
  if (!state || state === "read" || d.supersededAt) return null;
  if (NO_COVER_READING_ROLES.includes(d.documentRole ?? "") && !MISFILED_STATES.has(state)) return null;
  if (TABLE_STATE_WORDS[state]) return TABLE_STATE_WORDS[state];
  return readPastWords(d, new Map([[d.policyId, state]]));
}
/** Why a failed document could not be read and what to do, as the Documents page says it (lib/documents/failure-advice.ts):
 * fixed words only, never the stored reason. Empty for any other document. */
const failedWhy = (d: HouseholdDocument) => { const f = failureAdvice(d); return f ? ` ${sentence(f.why)}. ${f.step}` : ""; };
/** Who a file was uploaded for, when that is news: someone it is not linked to. Said of a file linked to the same person,
 * it only repeats the line before it (live 7e6d50e, E1). */
const uploadedApart = (d: HouseholdDocument) => !!d.uploadedFor && !d.linkedPeople.some((p) => baseName(p) === baseName(d.uploadedFor!));
const readInFull = (d: HouseholdDocument) => !unreadable(d) && !d.uncheckedPages?.length && !d.partCheckedPages?.length && !d.unreadablePages?.length && !tableWords(d) && !d.needsReview;

/** Points about several files, for a question about the documents: the files read in full, listed together under the
 * people each is linked to, then one sentence for each file that is news on its own (read in part, unreadable, linked to
 * nobody, uploaded for someone it is not linked to). One shape whatever way the model split its points: one point per
 * file used to come back as a line per file repeating "was read. It is linked to ..." (live 7e6d50e, E1, E4, H12), and
 * one point per person as a clean list (6809808). Files already in a person's list are not listed again. A file uploaded
 * for someone it is not linked to is said on its own, once. */
export function libraryGroups(household: Household, docs: HouseholdDocument[], listed: ReadonlySet<string> = new Set(), withLinks = false): string[] {
  const named = (d: HouseholdDocument) => fileTitle(household, d);
  const groups = new Map<string, HouseholdDocument[]>(), out: string[] = [];
  for (const d of docs) {
    // A file a newer upload replaced is not listed, as libraryList leaves it out (TE N2).
    if (d.supersededAt) continue;
    if (!readInFull(d) || !d.linkedPeople.length || uploadedApart(d)) continue;
    // The same people in any stored order are one group (Critic R224a, TE N1).
    const people = [...new Set(d.linkedPeople.map(baseName))].sort((a, b) => a.localeCompare(b));
    if (people.every((p) => listed.has(p))) continue;
    const key = people.length > 2 ? `${people.slice(0, -1).join(", ")} and ${people.at(-1)}` : people.join(" and ");
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  for (const [people, ds] of groups) out.push(`Linked to ${people}${ds.length > 1 ? `, ${ds.length} documents, all read` : ", read"}: ${ds.map(named).join("; ")}.`);
  for (const d of docs) {
    if (!readInFull(d) || !d.linkedPeople.length) out.push(libraryFact(household, d, withLinks));
    else if (uploadedApart(d)) out.push(`${named(d)} was read. It is linked to ${d.linkedPeople.map(baseName).join(" and ")}, but it was uploaded for ${baseName(d.uploadedFor!)}.`);
  }
  return out;
}

/** A person's documents, as the library records them, in the server's words: for a question about the documents, a point
 * the model wrote about whose files are whose ("Alex has 8 documents linked: ...") has no page to quote (stress run
 * 23 Oct, S070: "here is each adult's list" with nothing listed). */
function libraryList(household: Household, person: string): string {
  const docs = household.documents.filter((d) => !d.supersededAt && d.linkedPeople.some((p) => baseName(p) === person));
  if (!docs.length) return `No document is linked to ${person} in DearPolicy.`;
  // A file that is still being read, on hold or could not be read says so: a list never reads as if it can be relied on
  // (TE2 #936 M2: a failed upload listed like a read one).
  const state = (d: HouseholdDocument) => stillReading(d) ? " (still being read)" : onHold(d) ? " (on hold)" : unreadable(d) ? " (could not be read)" : "";
  const named = (d: HouseholdDocument) => fileTitle(household, d) + state(d);
  return `${person} has ${docs.length} document${docs.length === 1 ? "" : "s"} linked in DearPolicy: ${docs.map(named).join("; ")}.`;
}

/** `told`: the files whose own point (libraryFact) is in the same answer; their reason and next step are said there, not again here. */
function libraryCount(household: Household, told: ReadonlySet<number> = new Set()): string {
  const reading = household.documents.filter(stillReading), held = household.documents.filter(onHold);
  const bad = household.documents.filter((d) => unreadable(d) && !stillReading(d) && !onHold(d));
  const n = household.documents.length, read = n - reading.length - held.length - bad.length;
  // In the prototype mode (holdLabel null) a held upload is only "on hold", with no scan wording.
  const heldWords = held.every((d) => d.holdLabel === null) ? "on hold" : `on hold for ${held.length === 1 ? "its" : "their"} scan`;
  const parts = [reading.length ? `${reading.length} ${reading.length === 1 ? "is" : "are"} still being read (${reading.map((d) => fileTitle(household, d)).join(", ")})` : null,
    held.length ? `${held.length} ${held.length === 1 ? "is" : "are"} ${heldWords} (${held.map((d) => fileTitle(household, d)).join(", ")})` : null,
    bad.length ? `${bad.length} could not be read (${bad.map((d) => fileTitle(household, d)).join(", ")})` : null].filter(Boolean);
  // Each failed file's reason and next step, said once for the files that share them (the same kind of failure).
  const why = new Map<string, string[]>();
  for (const d of bad) { const f = told.has(household.documents.indexOf(d)) ? null : failureAdvice(d); if (f) { const key = `${f.why}\u0000${f.step}`; why.set(key, [...(why.get(key) ?? []), fileTitle(household, d)]); } }
  const reasons = [...why].map(([key, names]) => { const [w, step] = key.split("\u0000");
    return names.length === 1 ? ` ${names[0]}: ${sentence(w)}. ${step}` : ` ${names.slice(0, -1).join(", ")} and ${names.at(-1)}: for each, ${w}. ${step}`; });
  return `Of your ${n} uploaded files, ${read} ${read === 1 ? "was" : "were"} read${parts.length ? `${parts.length > 1 ? `, ${parts.slice(0, -1).join(", ")} and ` : " and "}${parts.at(-1)}` : ""}.${reasons.join("")}`;
}

/** A sentence that only says amounts are separate: "They are not a total.", "These are different benefits, not a total;
 * the insurer decides which applies." Anything with a number, a time limit or a condition is more than that. */
/** The household members a sentence names, by the words of each one's name that no other member's name has ("Alex",
 * "Jamie"). */
export function membersNamedIn(household: Household, text: string): string[] {
  const people = household.members.map((m) => baseName(m.name));
  const words = (n: string) => n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);
  const t = ` ${text.toLowerCase().replace(/[^a-z]+/g, " ")} `;
  return people.filter((p) => words(p).filter((w) => !people.some((o) => o !== p && words(o).includes(w))).some((w) => t.includes(` ${w} `)));
}
const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
// Only a plain count ("four documents", "3 uploaded files"): "two travel documents" counts something else (Critic R131-4).
const DOC_COUNT = new RegExp(String.raw`\b(${COUNT_WORDS.join("|")}|\d{1,2})\s+(?:(?:uploaded|linked)\s+)?(?:documents?|files?|uploads?)\b`, "i");
/** The names a sentence can call a document by: its file name when it is a name ("Product Summary.pdf"), and its product. */
function docNames(d: HouseholdDocument): string[] {
  const own = personalFileName(d.name);
  return [own, d.name.replace(/\.[a-z0-9]{2,4}$/i, ""), d.productName].filter((x): x is string => !!x && /[a-z]{3}/i.test(x) && x.split(/\s+/).length <= 8 && !/^[0-9a-f-]{20,}$/i.test(x));
}
/** Sentences of the model's own words about the library itself, held to the library's own record (live run 22 Oct, E4, A8):
 * - a count of a person's (or the household's) documents that is not the count of documents linked to them (or uploaded)
 *   is replaced by the right count, in the server's words;
 * - "uploaded for (under) <person>" or "linked (only) to <people>" said of a document the record does not upload for, or
 *   link to, them is left out;
 * - a premium sentence saying the insurer decides which premium applies is left out (a printed premium is what is charged).
 * Any other sentence is kept as written. */
/** "The insurer decides which premium applies", "Singlife decides if they differ", "the one to rely on": said of premiums, never
 * of a printed rule such as a premium waiver ("waived if the insurer determines you are disabled", Critic R131-3). */
const PREMIUM_DECIDES = (x: string) => /\bpremiums?\b/i.test(x) && /\b(?:decides?|will\s+decide|determines?)\s+(?:which|what)\b|\b(?:decides?|will\s+decide|determines?)\s+(?:if|whether)\s+(?:they|the\s+\w+(?:\s+\w+)?)\s+(?:differ|appl(?:y|ies))\b|\bwhich\s+(?:premium|figure|amount|one)\s+applies\b|\bto\s+rely\s+on\b/i.test(x);
/** "Every document was read", "All of your files have been read": a claim that every upload was read, which the model
 * may say above documents the library holds as read only in part (live 16 Dec: "Every document was read." above three
 * "read in part" lines). "Not every ..." and "... read in part" are not such a claim. */
const EVERY_READ = /^(?:.*?[,;:]\s*)?(?:every|each|all)\s+(?:of\s+(?:your|the|their|our)\s+|your\s+|the\s+)?(?:uploaded\s+)?(?:documents?|files?|uploads?)\b(?:\s+(?:on\s+file|you\s+uploaded|uploaded))?(?:\s+(?:in|on)\s+(?:your|the)\s+(?:household(?:[’']s)?\s+)?(?:list|library|account|records?))?\s+(?:was|were|has\s+been|have\s+been|got)\s+(?:fully\s+|successfully\s+|properly\s+)?read\b(?!\s+(?:only\s+)?in\s+part)/i;
/** The same claim in other words: "Your documents were all read", "DearPolicy read every document", "Everything you
 * uploaded has been read" (TE2 #924). */
const EVERY_READ_OTHER = /\b(?:(?:your|the)\s+(?:documents|files|uploads)\s+(?:were|have\s+(?:all\s+)?been)\s+(?:all\s+)?(?:fully\s+)?read\b(?!\s+(?:only\s+)?in\s+part)|read\s+(?:every|each|all(?:\s+of)?(?:\s+your|\s+the)?)\s+(?:documents?|files?|uploads?)\b(?!\s+(?:only\s+)?in\s+part)|everything\s+(?:you\s+)?(?:uploaded\s+)?(?:has\s+been|was)\s+read\b(?!\s+(?:only\s+)?in\s+part))/i;
/** The library's own words for a claim that every upload was read, or null when it is true (every live upload read in full). */
/** Any one sentence that says every/each/all of the documents (files, uploads, pages) were read, in whatever words lie
 * between (TE2 #935: "Every document you have uploaded was read.", "Every one of your documents was read.", "Every page in
 * your library was read."). Never one about some of them: one naming a household member or "linked", one about the pages
 * of one document ("every page of …"), one in the present or future ("is read", "will be read"). */
const EVERY_READ_ANY = /\b(?:every(?:\s+one)?|each|all|everything)\b(?:(?!\b(?:not|never|linked|of\s+(?:the|this|that|its|their|her|his)\b)|n't)[^.;!?])*?\b(?:documents?|files?|uploads?|pages?)\b(?:(?!\b(?:not|never|linked|of)\b|n't)[^.;!?])*?\b(?:was|were|has\s+been|have\s+been|had\s+been|got)\s+(?:all\s+)?(?:fully\s+|successfully\s+|properly\s+|completely\s+)?read\b(?!\s+(?:only\s+)?in\s+part)/i;
/** One person's documents all read, in any words ("Grace's documents were all read.", "Every document for Grace was
 * read.", "Every document linked to Grace has been read."; TE2 #935 MED). Checked against that person's documents only. */
/** "None of your documents is marked as unreadable…; all were read by the app.", "Your documents? They were all read.": the
 * documents are named before, and "all" / "they" stands for them (live 17 Dec q5, after #935: the same claim above three
 * read-in-part lines, reworded). Only a pronoun or "all" right before the verb, in a sentence that names documents first. */
const EVERY_READ_THEM = /\b(?:documents?|files?|uploads?)\b[^.!?]*?(?:\b(?:all(?:\s+of\s+them)?|each(?:\s+(?:one|of\s+them))?|every\s+one(?:\s+of\s+them)?)\s+(?:were|was|have\s+been|has\s+been|got)|\bthey\s+(?:were|have\s+been|had\s+been)\s+(?:all|each|every\s+one))\s+(?:all\s+)?(?:fully\s+|successfully\s+|properly\s+|completely\s+)?read\b(?!\s+(?:only\s+)?in\s+part)/i;
const PERSON_EVERY_READ = /\b(?:every(?:\s+one)?|each|all)\b(?:(?!\b(?:not|never)\b|n't)[^.;!?])*?\b(?:was|were|has\s+been|have\s+been|had\s+been|got)\s+(?:all\s+|each\s+)?(?:fully\s+|successfully\s+|properly\s+|completely\s+)?read\b(?!\s+(?:only\s+)?in\s+part)|\b(?:documents|files|uploads)\b(?:(?!\b(?:not|never)\b|n't)[^.;!?])*?\b(?:were|have\s+been|had\s+been)\s+(?:all|each)\s+(?:fully\s+|successfully\s+|properly\s+|completely\s+)?read\b(?!\s+(?:only\s+)?in\s+part)/i;
/** The member's name or first name owning the document noun ("Grace's documents"), or the noun followed by for, linked
 * to, of or belonging to them ("every document for Grace"). */
function personScoped(x: string, member: string): boolean {
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const names = [...new Set([member, baseName(member), ...baseName(member).split(/\s+/)].filter((n) => n.length > 1))].map(esc).join("|");
  return new RegExp(`\\b(?:${names})[\\u2019']s\\s+(?:(?:\\w+\\s+){0,2})(?:documents?|files?|uploads?)\\b|\\b(?:documents?|files?|uploads?)\\s+(?:for|linked\\s+to|of|belonging\\s+to|uploaded\\s+for)\\s+(?:${names})\\b|\\b(?:documents?|files?)\\s+(?:that\\s+)?(?:${names})\\s+(?:has\\s+|had\\s+)?uploaded\\b`, "i").test(x);
}
function everyReadClaim(household: Household, everyone: HouseholdDocument[], x: string): string | null {
  const partWords = /\bin\s+part\b|\bpartly\b|\bpartially\b/i.test(x);
  const people = membersNamedIn(household, x);
  const any = (EVERY_READ_ANY.test(x) || EVERY_READ_THEM.test(x)) && !partWords && people.length === 0;
  const negated = /\b(?:not|never|n't)\b/i.test(x.split(/\b(?:every|each|all|everything|were|have)\b/i)[0]);
  // A claim about every document in the household is held to the household first, even when it names someone ("Every
  // document was read, including Grace's."; Critic #939 MED).
  const household_wide = (EVERY_READ.test(x.trim()) || EVERY_READ_OTHER.test(x) || any) && !negated;
  // Only a sentence scoped to one person by its own words ("Grace's documents", "every document for/linked to Grace") is
  // held to that person's documents, and says so.
  const whose = !household_wide && people.length === 1 && !partWords && !negated && PERSON_EVERY_READ.test(x) && personScoped(x, people[0]) ? people[0] : null;
  const live = whose ? everyone.filter((d) => d.linkedPeople.some((p) => baseName(p) === baseName(whose))) : everyone;
  if (!household_wide && !whose) return null;
  const listOf = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  const titles = (ds: HouseholdDocument[]) => ds.map((d) => fileTitle(household, d));
  const one = (n: number, a: string, b: string) => n === 1 ? a : b;
  const reading = live.filter(stillReading), held = live.filter((d) => !stillReading(d) && onHold(d));
  const failed = live.filter((d) => unreadable(d) && !stillReading(d) && !onHold(d));
  const partly = live.filter((d) => !unreadable(d) && !stillReading(d) && !onHold(d) && !readInFull(d));
  // Each state in the Documents page's own words: still being read, on hold, could not be read, not read in full.
  const parts = [reading.length ? `${listOf(titles(reading))} ${one(reading.length, "is", "are")} still being read` : "",
    held.length ? `${listOf(titles(held))} ${one(held.length, "is", "are")} on hold` : "",
    failed.length ? `${listOf(titles(failed))} could not be read` : "",
    partly.length ? `${listOf(titles(partly))} ${one(partly.length, "was", "were")} not read in full` : ""].filter(Boolean);
  if (!parts.length) return null;
  const said = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  if (whose) return reading.length || held.length || failed.length ? `Not every document linked to ${baseName(whose)} has been read: ${said}.` : `Every document linked to ${baseName(whose)} was read, but ${said}.`;
  return reading.length || held.length || failed.length ? `Not every document has been read: ${said}.` : `Every document was read, but ${said}.`;
}
/** "Two are linked to both Alex and Jamie", "3 of them are linked to Alex only": a count of the documents linked
 * to the people it names (live run 23 Oct, E1). */
const LINKED_COUNT = new RegExp(String.raw`\b(${COUNT_WORDS.join("|")}|\d{1,2})\s+(?:(?:of\s+(?:them|these|those)|(?:uploaded\s+)?(?:documents?|files?))\s+)?(?:are|is|were|was)\s+linked\s+(only\s+)?to\s+(?:both\s+)?([^.;,]*)`, "i");
/** Who the documents are linked to, counted from the library's record, in the server's words. */
function linkCounts(live: HouseholdDocument[]): string {
  const groups = new Map<string, number>();
  for (const d of live) { const k = d.linkedPeople.map(baseName).sort().join(" and ") || "no one"; groups.set(k, (groups.get(k) ?? 0) + 1); }
  const parts = [...groups].sort((a, b) => b[1] - a[1]).map(([k, n], i) => `${n}${i ? "" : ` ${n === 1 ? "is" : "are"} linked`} to ${k}${k.includes(" and ") || k === "no one" ? "" : " only"}`);
  return `Of your ${live.length} document${live.length === 1 ? "" : "s"}, ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}` : parts[0]}.`;
}
/** "Alex is linked to 12 of them and Jamie to 11", "Alex is linked to three documents": a count of one person's documents
 * said person first, which LINKED_COUNT ("3 of them are linked to Alex") does not read (live 16 Dec: "Desmond is linked
 * to 12 of them" above the server's list giving him 11). Each "to <count>" belongs to the one member named since the last. */
const PERSON_LINKED = new RegExp(String.raw`\b(?:(?:is|are|was|were)\s+linked\s+to\s+(?:${COUNT_WORDS.join("|")}|\d{1,2})\s+(?:of\s+(?:them|these|those)|(?:uploaded\s+)?(?:documents?|files?|uploads?))|(?:has|have)\s+(?:${COUNT_WORDS.join("|")}|\d{1,2})\s+linked(?=\s*(?:$|[,.;]|and\b|to\b|(?:documents?|files?|uploads?)\b))|(?:${COUNT_WORDS.join("|")}|\d{1,2})\s+of\s+(?:them|these|those)\s+(?:are|is|were|was)\s+[^.,;]*?'s)\b`, "i");
/** "to <count>" or "has <count>" only where a count of documents ends there (end of clause, "and", "of them", "documents",
 * "linked"): "Daniel's Heron Term pays up to 5 times the sum" is not a count (TE2 #923 F1). */
const TO_COUNT = new RegExp(String.raw`\b(?:to|has|have)\s+(${COUNT_WORDS.join("|")}|\d{1,2})\b(?=\s*(?:$|[,.;]|and\b|of\s+(?:them|these|those)\b|(?:uploaded\s+)?(?:documents?|files?|uploads?)\b|linked(?=\s*(?:$|[,.;]|and\b|to\b|(?:documents?|files?|uploads?)\b))))`, "gi");
/** "4 of them are Grace's": the count first, the person after. */
const COUNT_OWNED = new RegExp(String.raw`\b(${COUNT_WORDS.join("|")}|\d{1,2})(?:\s+of\s+(?:them|these|those))?\s+(?:are|is|were|was)\s+([^.,;]*?)'s\b`, "gi");
/** The record's own count for each member a person-first count names, or null when every count it says is right. */
function personFirstCounts(household: Household, live: HouseholdDocument[], x: string): string | null {
  if (!PERSON_LINKED.test(x)) return null;
  const said: [string, number][] = [];
  const count = (w: string) => COUNT_WORDS.includes(w.toLowerCase()) ? COUNT_WORDS.indexOf(w.toLowerCase()) : Number(w);
  let from = 0;
  for (const m of x.matchAll(TO_COUNT)) {
    const whom = membersNamedIn(household, x.slice(from, m.index));
    from = m.index! + m[0].length;
    if (whom.length !== 1) continue;
    said.push([whom[0], count(m[1])]);
  }
  for (const m of x.matchAll(COUNT_OWNED)) {
    const whom = membersNamedIn(household, m[2]);
    if (whom.length === 1) said.push([whom[0], count(m[1])]);
  }
  const truth = (p: string) => live.filter((d) => d.linkedPeople.some((q) => baseName(q) === p)).length;
  if (!said.length || said.every(([p, n]) => truth(p) === n)) return null;
  const people = [...new Set(said.map(([p]) => p))];
  const nobody = live.filter((d) => !d.linkedPeople.length).length;
  const parts = people.map((p, i) => i ? `${p} to ${truth(p)}` : `${p} is linked to ${truth(p)} of your ${live.length} document${live.length === 1 ? "" : "s"}`);
  if (nobody) parts.push(`${nobody} ${nobody === 1 ? "is" : "are"} not linked to anyone`);
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")}${parts.length > 2 ? "," : ""} and ${parts.at(-1)}` : parts[0]}.`;
}
function libraryClaimsRead(household: Household, left: string[]): (text: string, statement?: boolean) => string {
  const live = household.documents.filter((d) => !d.supersededAt);
  return (text: string, statement = false) => {
    // A printed premium is what is charged: "the insurer decides which premium applies" is never said (release-set A6). A
    // statement built on it is left out whole, so no sentence that only explained it is left standing.
    if (statement && PREMIUM_DECIDES(text)) { left.push(text); return ""; }
    return sentences(text).flatMap((x) => {
    if (PREMIUM_DECIDES(x)) { left.push(x); return []; }
    const everyRead = everyReadClaim(household, live, x);
    if (everyRead) { left.push(x); return [everyRead]; }
    const named = membersNamedIn(household, x);
    const linkedCount = LINKED_COUNT.exec(x);
    if (linkedCount) {
      const whom = membersNamedIn(household, linkedCount[3]);
      const only = !!linkedCount[2] || /\bonly\b/i.test(linkedCount[3]);
      const said = COUNT_WORDS.indexOf(linkedCount[1].toLowerCase()) >= 0 ? COUNT_WORDS.indexOf(linkedCount[1].toLowerCase()) : Number(linkedCount[1]);
      const truth = live.filter((d) => { const to = d.linkedPeople.map(baseName); return whom.every((w) => to.includes(w)) && (!only || to.length === whom.length); }).length;
      if (whom.length && said !== truth) { left.push(x); return [linkCounts(live)]; }
    }
    const personFirst = personFirstCounts(household, live, x);
    if (personFirst) { left.push(x); return [personFirst]; }
    const count = DOC_COUNT.exec(x);
    if (count && /\b(?:has|have|had|linked|uploaded|in\s+(?:your|the)\s+library|there\s+(?:are|is))\b/i.test(x) && !/\b(?:print|prints|printed|show|shows|say|says|list|lists|give|gives|differ|different)\b/i.test(x) && named.length <= 1) {
      const said = COUNT_WORDS.indexOf(count[1].toLowerCase()) >= 0 ? COUNT_WORDS.indexOf(count[1].toLowerCase()) : Number(count[1]);
      const person = named[0] ?? null;
      const truth = person ? live.filter((d) => d.linkedPeople.some((p) => baseName(p) === person)).length : live.length;
      if (said !== truth) {
        left.push(x);
        const n = `${truth} document${truth === 1 ? "" : "s"}`;
        return [person ? `${person} has ${n} linked in DearPolicy.` : `Your library has ${n}.`];
      }
    }
    const docs = live.filter((d) => docNames(d).some((n) => x.toLowerCase().includes(n.toLowerCase())));
    // "No document is linked to Alex" says what no file is: not a claim about a named file.
    const negated = (at: number) => /\b(?:no|not|never|none|nothing|neither|nor)\b|n't\b/i.test(x.slice(0, at).split(/[,;]|\b(?:and|but|while)\b/i).pop() ?? "");
    const uploaded = /\buploaded\s+(?:under|for|in)\b([^.;]*)/i.exec(x);
    if (uploaded && docs.length && !negated(uploaded.index)) {
      const whom = membersNamedIn(household, uploaded[1]);
      if (whom.length && docs.some((d) => !d.uploadedFor || !whom.includes(baseName(d.uploadedFor)))) { left.push(x); return []; }
    }
    const linked = /\blinked\s+(only\s+)?to\b([^.;]*)/i.exec(x);
    if (linked && docs.length && !negated(linked.index)) {
      const whom = membersNamedIn(household, linked[2]);
      const to = (d: HouseholdDocument) => d.linkedPeople.map(baseName);
      if (whom.length && docs.some((d) => whom.some((w) => !to(d).includes(w)) || (!!linked[1] && to(d).some((p) => !whom.includes(p))))) { left.push(x); return []; }
    }
    return [x];
  }).join(" ");
  };
}
function onlyNotATotal(sentence: string, docNames: string[] = [], differOk = false): boolean {
  // "The Product Summary and the Benefit Summary print different wrist fracture figures, so the insurer decides which
  // applies." says what the server's note says, once the documents' and the benefit's names are set aside, but only when
  // the server's notes cover every amount shown (`differOk`): otherwise it may be about amounts no note covers (TE #102).
  const differ = differOk && /\b(?:print|prints|printed|show|shows|give|gives|list|lists|state|states)\s+(?:different|differing)\b[^.]*\b(?:figures?|amounts?|sums?)\b/i.test(sentence) && /\binsurer\s+decides\s+which\b/i.test(sentence);
  if (!(/\bnot (?:a|the) total\b/i.test(sentence) || differ) || /\d/.test(sentence)) return false;
  if (/\b(?:within|days?|weeks?|months?|deadline|notice|must|only|if|when|whenever|where|while|unless|except|provided|subject to|waiting|exclu\w*|after|before|until|once|newer|older|latest|later|earlier|dated)\b/i.test(sentence)) return false;
  let rest = sentence;
  for (const n of docNames) rest = rest.split(n).join(" ");
  if (differ) rest = rest.replace(/\b(?:print|prints|printed|show|shows|give|gives|list|lists|state|states)\s+(?:different|differing)\b[^.]*?\b(?:figures?|amounts?|sums?)\b/gi, " ").replace(/\b(?:product|benefit|summary|summaries|certificate|schedule|policy|wording|brochure)\b/gi, " ")
    // "... for the same wrist fracture, so ..." only names the benefit the cards already show.
    .replace(/\bfor\s+(?:the\s+same|this|that)\s+[a-z' -]{1,40}?(?=\s*[,;]|\s+so\b)/gi, " ").replace(/\b(?:two|both)\b/gi, " ");
  rest = rest.replace(/\bnot (?:a|the) total\b/gi, " ").replace(/\b(?:they|these|this|it|are|is|amounts?|figures?|benefits?|separate|different|and|so|the|insurer|decides|which|one|applies|alternatives?|added|together|not|each|other|from|parts?|of|your|documents?|but|be|can|cannot|should)\b/gi, " ");
  return !/[a-z]{3,}/i.test(rest);
}

/** A base figure's printed date in the answer's style ("6 Oct 2022"). A day the calendar does not have (31/02/2022) would
 * roll over to another date, so it keeps the document's own digits instead. */
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function printedDay(iso: string): string {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
  const real = !!t && !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso; // an impossible date is an Invalid Date, and toISOString() on it throws
  // Written from the digits, not through the runtime's locale data (newer ICU prints "Sept"; the answer card's chip prints "Sep").
  return real ? `${Number(iso.slice(8, 10))} ${SHORT_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : iso.split("-").reverse().join("/");
}

/** Where a card's whole sum insured is printed ("The whole Term Life sum insured, printed in Certificate of Insurance, page 1"). */
function wholeSumLine(cover: string, doc: string, page: number): string {
  return `The whole ${cover ? cover + " " : ""}sum insured, printed in ${doc}, page ${page}`;
}

/** How an illustration was worked out, in plain words with its sources. */
function basisOf(household: Household, c: Checked): string {
  const po = c.s.percentOf!;
  if (!c.base) return `${po.percent}% of ${po.baseAmount}`;
  const bdoc = household.documents[c.base.found.docIndex];
  const cover = c.base.cover.replace(/\b\w/g, (x) => x.toUpperCase());
  const asOf = c.base.asOf ? `, as of ${printedDay(c.base.asOf)}` : "";
  // 100% of the sum insured is the figure on the card itself: the line says only which sum it is and where it is printed.
  // The person is on the card and the date on its "As printed" chip (DC, 16 Dec: no line that repeats what is shown).
  if (po.percent === 100) return wholeSumLine(cover, docLabel(household, bdoc), c.base.found.page);
  return `${po.percent}% of ${c.person}'s ${cover ? cover + " " : ""}sum insured of ${formatMoney(currencyOf(po.baseAmount, c.base.found.excerpt, bdoc, c.base.found.page).sign, moneyFiguresIn(po.baseAmount)[0].value)} (${docLabel(household, bdoc)}, page ${c.base.found.page}${asOf})`;
}

/** A question for the household's list of documents: what/which/list/show … documents, files, uploads, the library or
 * what is on file. */
const INVENTORY_ASK = /^\s*(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:what(?:[\u2019']s|\s+is|\s+are)?|which|list|show(?:\s+me)?|tell\s+me)\b[^?.!]*\b(?:documents?|files|uploads?|uploaded|paperwork|library|on\s+file)\b/i;
/** Words that make it a question about what the documents say, not which documents there are. */
const INVENTORY_NOT = /\b(?:cover(?:s|ed|age)?|pay(?:s|out)?|paid|claim\w*|benefits?|waiting|exclu\w+|conditions?|say|says|mention\w*|amount|limit|premium\w*|sum|deductible|excess|enough)\b/i;
/** Words a point may hold and still say only "<person> has <documents>" (TE2 #944): kinds of document, and stock words. */
const FILE_ONLY_WORDS = new Set(("has have holds hold owns own the a an and also both with its his her their our your linked uploaded upload uploads on to of is are was "
  + "were file files document documents schedule schedules certificate certificates wording wordings booklet booklets summary summaries leaflet leaflets "
  + "brochure brochures policy policies invoice invoices receipt receipts statement statements letter letters form forms copy copies plan plans pdf pdfs "
  + "photo photos scan scans tax dearpolicy one two three four five six seven eight nine ten eleven twelve").split(" "));

/** A point that says only that a member has some documents: once the member's names, the live documents' own titles,
 * product and insurer words, kinds of document and stock words are taken out, nothing is left. Anything else (a territory,
 * an end date, a scope, a renewal, a condition) keeps the point in its own words (TE2 #944 M2). */
function onlyFilePoint(household: Household, text: string): boolean {
  const known = new Set(FILE_ONLY_WORDS);
  for (const m of household.members) for (const w of tokens(m.name)) known.add(w);
  for (const d of household.documents) if (!d.supersededAt) for (const w of tokens(`${fileTitle(household, d)} ${d.productName ?? ""} ${d.insurer ?? ""}`)) known.add(w);
  return tokens(text).every((w) => known.has(w));
}

/** One relative, named by relationship rather than by name. */
const RELATIVE_WORDS = /\b(?:husband|wife|spouse|partner|son|daughter|child|kids?|baby|mother|mum|mom|father|dad|brother|sister|grand(?:mother|father|ma|pa|son|daughter|child)|(?:mother|father|son|daughter|brother|sister)-in-law)(?:[\u2019']s)?\b/i;
/** Words that point at people without naming them: relationships and groups, in any household. */
const PEOPLE_WORDS = /\b(?:husband|wife|spouse|partner|son|daughter|child|children|kids?|baby|babies|mother|mum|mom|father|dad|parents?|brother|sister|sibling|grand(?:mother|father|ma|pa|son|daughter|child|children|parents?)|in-laws?|family|we|us|our|both|everyone|everybody|all of us)\b/i;
/** `written` is what the household wrote in this conversation (this question first): a stay length is taken only from it. */
/** `serverWords`: statement texts the server wrote itself (the benefit table's row labels, lib/benefit-table/chat.ts). Only a
 * statement whose text is exactly one of them keeps its words without the money filter; everything else is filtered. */
/** `serverFigures`: percentage rows the server worked out from the benefit table (serverFigureChecked), for statements whose
 * text is one of `serverWords`. */
export function verifyAnswer(household: Household, model: ModelAnswer, written: string[] = [], serverWords: ReadonlySet<string> = new Set(), serverFigures: readonly ServerFigure[] = []): { answer: StructuredAnswer; report: VerifyReport } {
  const report: VerifyReport = { dropped: [], sentencesLeftOut: [], questionsLeftOut: [], conditionsLeftOut: [], keptAsFact: [], serverFigureRefused: [] };
  const checked: Checked[] = [];
  const read = proseRead(household);
  const library = libraryClaimsRead(household, report.sentencesLeftOut);
  const aboutFiles = new Set<number>();
  /** Inventory points about a member's files kept in their own words: every person's list still follows them. */
  const keptFilePoints = new Set<ModelStatement>();
  /** A question for the household's documents as a whole ("What documents do we have?"), naming no one. */
  // "What's in our library?" counts too (TE2 #936 M1). A question about one relative ("my son's documents") does not: it
  // names someone, even without a name (TE2 #936 L1). A question about policies is about cover, not the list of files.
  // Only a question for the list itself ("What documents do we have?", "Show me everything we've uploaded"): never one that
  // asks what the documents say about cover, pay, claims or terms (Critic #936 MED: "What am I covered for in our documents?").
  const inventory = INVENTORY_ASK.test(written[0] ?? "") && !INVENTORY_NOT.test(written[0] ?? "") && !READ_STATUS.test(written[0] ?? "")
    && membersNamedIn(household, written[0] ?? "").length === 0 && !RELATIVE_WORDS.test(written[0] ?? "");
  /** A point about one person's files becomes that person's list, as the library records it (once per person). */
  const listPerson = (st: ModelStatement, whose: string): true => {
    const key = -2 - household.members.findIndex((m) => baseName(m.name) === whose);
    if (!aboutFiles.has(key)) { aboutFiles.add(key); checked.push({ s: { ...st, text: libraryList(household, whose), person: null, conditions: [], alternativeGroup: null }, found: null, amount: null, person: null, note: null, libraryPerson: whose }); }
    return true;
  };
  /** Texts written here from the library's own record: never held to that record again. */
  const fromRecord = new Set<string>();
  /** A statement with no person whose quote is one member's own document: the cards it adds (those not in `had`) that have
   * no person are labelled with that member once it is done. By the card itself, never by its place: a later card can
   * remove an earlier one (Critic #444 F1). */
  let ownerLabel: { had: Set<Checked>; who: string } | null = null;
  const labelOwner = () => {
    if (ownerLabel) for (const c of checked) if (!ownerLabel.had.has(c) && c.found && !c.person) c.person = ownerLabel.who;
    ownerLabel = null;
  };
  /** Who the household is asking about: the members its latest message names, or, when it names no one and points at no one
   * else either ("And the death benefit?"), the last earlier message that names someone (Critic #444 F3). A message that
   * points at people without naming them ("my husband", "the kids", "our family", "both of us") is never read with an
   * earlier one (Critic #444 re-review): no one is taken as asked about. */
  const pointsAtPeople = (w: string) => PEOPLE_WORDS.test(w) || household.members.some((m) => {
    const rel = (m.relationship ?? "").toLowerCase().trim();
    return rel.length >= 3 && rel !== "self" && new RegExp(String.raw`\b${rel.replace(/[^a-z ]/g, "")}s?\b`, "i").test(w);
  });
  const askedAbout = (() => {
    for (const w of written) {
      const names = membersNamedIn(household, w);
      if (names.length) return names;
      if (pointsAtPeople(w)) return [];
    }
    return [];
  })();
  for (const st of model.statements) {
    labelOwner();
    const preferred = st.document ? Number(/^D(\d+)$/i.exec(st.document.trim())?.[1] ?? NaN) - 1 : null;
    let found = st.quote ? locateQuote(household, st.quote, Number.isFinite(preferred) ? preferred : null) ?? (st.kind === "amount" && moneyFiguresIn(st.quote).length ? acrossTwoLines(household, st.quote) : null) : null;
    const person = matchMember(household, st.person);
    if (st.kind === "amount") {
      if (!found) { report.dropped.push({ kind: st.kind, why: "quote not found in the stored pages", text: st.text }); continue; }
      // No person the household can be told (none given, "she", "the life assured"), yet the quote sits in a document that
      // is some members' own and not others': the figure is theirs. It is dropped when the question names only other
      // members, and otherwise its card names the one owner, never nobody (TE new-household walk 13 Nov, defect 1:
      // Daniel's S$400,000 shown with no person when Grace's death benefit was asked). Only the label: what is worked out
      // for a statement with no person stays as it was (no percentage of anyone's sum is worked out).
      if (!person) {
        const members = household.members.map((m) => baseName(m.name));
        const owners = members.filter((n) => !someoneElsesDocument(household, found!.docIndex, n));
        if (owners.length && owners.length < members.length) {
          let who: string | null = owners.length === 1 ? owners[0] : null;
          if (askedAbout.length && !askedAbout.some((n) => owners.includes(n))) {
            // As for a named person: the same line printed in an asked-about member's own document is shown from theirs.
            const theirs = askedAbout.map((n) => ({ n, f: household.documents.map((_, di) => di).filter((di) => !someoneElsesDocument(household, di, n))
              .map((di) => locateQuote(household, st.quote!, di)).find((f) => f && !someoneElsesDocument(household, f.docIndex, n)) ?? null })).find((x) => x.f);
            if (!theirs) { report.dropped.push({ kind: st.kind, why: "the quote is from another person's document", text: st.text }); continue; }
            found = theirs.f!;
            const ownersThere = members.filter((n) => !someoneElsesDocument(household, found!.docIndex, n));
            who = ownersThere.length === 1 ? ownersThere[0] : ownersThere.length < members.length && ownersThere.includes(theirs.n) && askedAbout.length === 1 ? theirs.n : null;
          }
          if (who) ownerLabel = { had: new Set(checked), who };
        }
      }
      // A quote placed in another member's own document stands only where the person's own documents print it too.
      if (person && someoneElsesDocument(household, found.docIndex, person)) {
        const own = household.documents.map((_, di) => di).filter((di) => !someoneElsesDocument(household, di, person))
          .map((di) => locateQuote(household, st.quote!, di)).find((f) => f && !someoneElsesDocument(household, f.docIndex, person)) ?? null;
        if (!own) { report.dropped.push({ kind: st.kind, why: "the quote is from another person's document", text: st.text }); continue; }
        found = own;
      }
      // A percentage row the server worked out on the person's own sum is checked from its own words and worked out again.
      // Two such rows read the same and are worked on different sums (two policies of one cover): which one this is, is doubt.
      const sfs = person && serverWords.has(st.text) ? serverFigures.filter((f) => f.text === st.text && f.person === person && f.quote === st.quote) : [];
      const sf = new Set(sfs.map((f) => `${f.base.value}|${f.base.docIndex}|${f.cap?.value ?? ""}`)).size === 1 ? sfs[0] : undefined;
      const served = sf ? serverFigureChecked(sf, st, found, household, person!, otherCaps(serverFigures, sf)) : null;
      if (served && !("refused" in served)) { checked.push(served); continue; }
      // Why the table's worked-out figure was not shown is kept with the turn's report (never shown to the household).
      if (served) report.serverFigureRefused!.push({ why: served.refused, text: st.text });
      let r = checkAmount(st, found, household, person);
      // 100% of the sum insured is the sum insured: when the percentage cannot be tied to a table row ("100% of the Sum
      // Assured will be payable in one lump sum"), the amount is the person's sum insured as their own schedule prints it
      // (live run 22 Oct, A3), only where wholeSumInsured finds it is theirs for this policy (Critic R126-1).
      let whole: string | null = null;
      if (!r.ok && WHOLE_FALLBACK.has(r.why) && st.percentOf?.percent === 100 && person && !limitedWords(household, found)) {
        const bf = wholeSumInsured(st, found, household, person, serverWords);
        const plain = bf ? plainAmount({ ...st, percentOf: null, amount: st.percentOf.baseAmount, quote: bf.excerpt }, bf, household) : null;
        // The card stays on the wording's own page, so its conditions are read there, and says where the sum is printed.
        if (bf && plain?.ok) {
          r = { ...plain, found };
          whole = wholeSumLine("", docLabel(household, household.documents[bf.docIndex]), bf.page);
        }
      }
      if (!r.ok) {
        // The row's own printed cap ("25% of Sum Assured per claim, maximum RM 50,000 per claim") is the most it pays,
        // whatever the percentage works out to: it is shown as that cap, with the row's conditions, while the percentage
        // stays unworked (TE #311 round 3). Only when the percentage is this row's own figure, and rowCap's checks hold.
        // Allow-list (Critic #318 L1): only a refusal about the percentage's base, for a positive percentage, opens the cap.
        const rowCapped = st.percentOf && st.percentOf.percent > 0 && r.baseUnknown && person ? rowCap(st, r.found ?? found, household, person) : null;
        // The cap is the most a claim pays only when the percentage works out to at least the cap: the card shows the lesser
        // of the percentage of the person's own printed sum (capBase) and the cap, and no figure when that sum cannot be
        // found, since "Up to <cap>" would overstate a claim whose percentage is smaller (TE #311 round 4).
        let own = rowCapped && person ? capBase(st, rowCapped.found, household, person, moneyFiguresIn(rowCapped.raw)[0]?.currency ?? "") : null;
        // Or the person's whole sum insured for this policy as wholeSumInsured proves it (its own schedule's plan table).
        if (rowCapped && person && !own) {
          const bf = wholeSumInsured(st, r.found ?? found, household, person, serverWords);
          const plain = bf ? plainAmount({ ...st, percentOf: null, amount: st.percentOf!.baseAmount, quote: bf.excerpt }, bf, household) : null;
          const capSign = rowCapped.amount.text.replace(/^Up to\s+/, "").replace(/[\d,.\s]+$/, "");
          if (bf && plain?.ok && plain.amount.text.replace(/[\d,.\s]+$/, "") === capSign) own = { value: plain.amount.value, raw: plain.amount.text, base: { found: bf, cover: "", asOf: null } };
        }
        const worked = own ? Math.round(own.value * st.percentOf!.percent) / 100 : null;
        const capCurrency = moneyFiguresIn(rowCapped?.raw ?? "")[0]?.currency ?? "";
        const cap = rowCapped && (worked != null ? worked >= rowCapped.amount.value : capBindsForEverySum(st, rowCapped.found, household, person!, rowCapped.amount.value, capCurrency)) ? rowCapped : null;
        if (rowCapped && own && worked != null && worked < rowCapped.amount.value) {
          // The model may also have written the cap as its own card, already turned into this figure: one card.
          const twin = checked.findIndex((c) => c.person === person && c.amount && sameValue(c.amount.value, worked) && c.found?.docIndex === rowCapped.found.docIndex);
          if (twin >= 0) checked.splice(twin, 1);
          const cur = currencyOf(own.raw, own.base.found.excerpt, household.documents[own.base.found.docIndex], own.base.found.page);
          report.keptAsFact!.push({ why: r.why, text: st.text });
          checked.push({ s: { ...st, kind: "amount", percentOf: { ...st.percentOf!, baseAmount: own.raw }, alternativeGroup: null }, found: rowCapped.found, person, note: null, base: own.base,
            amount: { value: worked, text: formatMoney(cur.sign, worked), currencyResolved: cur.resolved, illustration: true } });
          continue;
        }
        if (!r.asFact && !cap) report.dropped.push({ kind: st.kind, why: r.why, text: st.text });
        else report.keptAsFact!.push({ why: r.why, text: st.text });
        // A percentage that is not worked out is kept as the printed percentage, without an amount. A benefit table's label
        // does not print the percentage (the card's own line does), so it is said here.
        if (st.percentOf) {
          const pct = serverWords.has(st.text) ? `${st.text.replace(/\.\s*$/, "")}: ${st.percentOf.percent}% of ${st.percentOf.baseQuote ? "the sum insured" : "the figure its table prints"}.` : st.text;
          if (cap) checked.push({ s: { ...st, text: pct, kind: "amount", amount: cap.raw, percentOf: null, alternativeGroup: null }, found: cap.found, amount: cap.amount, person, note: null });
          else checked.push({ s: { ...st, text: pct, kind: "fact", amount: null, percentOf: null, alternativeGroup: null }, found: r.found ?? found, amount: null, person, note: null });
        }
        continue;
      }
      const at = r.found ?? found;
      if (!st.percentOf && !whole && /^Up to /.test(r.amount.text)) {
        // A plain card quoting the cap of a percentage row ("Up to RM50,000 - her per-claim maximum") is that row's cap: it
        // stands only where the percentage of the person's own printed sum is at least the cap. Below it, the card shows the
        // worked-out figure; with no sum found, no figure (TE #311 round 4).
        const page = household.documents[at.docIndex].pages.find((p) => p.page === at.page);
        const rowText = page ? rowWithContinuation(page.text, at.offset) : "";
        const pct = percentOfRow(rowText);
        if (pct != null) {
          const capCur = moneyFiguresIn(r.amount.text.replace(/^Up to\s+/, ""))[0]?.currency ?? "";
          const own = person ? capBase({ ...st, percentOf: null }, at, household, person, capCur) : null;
          const worked = own ? Math.round(own.value * pct) / 100 : null;
          if (worked == null) {
            report.keptAsFact!.push({ why: "the cap's percentage is of a sum that is not printed for the person", text: st.text });
            checked.push({ s: { ...st, kind: "fact", amount: null, alternativeGroup: null }, found: at, amount: null, person, note: null });
            continue;
          }
          if (worked < r.amount.value) {
            if (checked.some((c) => c.person === person && c.amount && sameValue(c.amount.value, worked) && c.found?.docIndex === at.docIndex)) continue;
            const cur = currencyOf(own!.raw, own!.base.found.excerpt, household.documents[own!.base.found.docIndex], own!.base.found.page);
            checked.push({ s: { ...st, amount: null, percentOf: { percent: pct, baseAmount: own!.raw, baseDocument: null, baseQuote: null }, alternativeGroup: null }, found: at, person, note: null, base: own!.base,
              amount: { value: worked, text: formatMoney(cur.sign, worked), currencyResolved: cur.resolved, illustration: true } });
            continue;
          }
        }
      }
      if (st.percentOf && st.percentOf.percent > 0 && !whole) {
        const base = r.base ? moneyFiguresIn(st.percentOf.baseAmount)[0]?.value ?? null : moneyFiguresIn(st.percentOf.baseAmount)[0]?.value ?? numbersIn(st.percentOf.baseAmount)[0] ?? null;
        const capped = cappedAmount(st, at, household, person, r.amount, base);
        if (!capped) {
          report.keptAsFact!.push({ why: "the row prints a limit that could not be read", text: st.text });
          checked.push({ s: { ...st, kind: "fact", amount: null, percentOf: null, alternativeGroup: null }, found: at, amount: null, person, note: null });
          continue;
        }
        if (!capped.keep) {
          checked.push({ s: { ...st, kind: "amount", amount: capped.cap.raw, percentOf: null, alternativeGroup: null }, found: capped.cap.found, amount: capped.cap.amount, person, note: null });
          continue;
        }
      }
      const stay = !r.amount.illustration && (st.perDay || !model.statements.some((x) => x.perDay)) ? stayPays(st, at, household, r.amount, written) : null;
      // Nights given for a benefit paid by the day: nothing is worked out, and only when the same stay given in days would
      // be (its row prints every term a stay needs) is the household asked for the days.
      const nightsGiven = !stay && !r.amount.illustration ? stayNightsSaid(written) : null;
      const nights = nightsGiven && stayPays({ ...st, perDay: { stayDays: nightsGiven } }, at, household, r.amount, [nightsAsDays(written[0]), ...written.slice(1)]) ? nightsGiven : null;
      const weeksGiven = !stay && !nights && !r.amount.illustration ? stayWeeksSaid(written) : null;
      const weeks = weeksGiven && stayPays({ ...st, perDay: { stayDays: weeksGiven } }, at, household, r.amount, [weeksAsDays(written[0]), ...written.slice(1)]) ? weeksGiven : null;
      checked.push({ s: st, found: at, amount: r.amount, person, note: null, base: r.base ?? null, whole, stay, nights, weeks, count: st.perDay || st.ofBill || st.rowYouPay ? null : countPays(at, household, r.amount, written, st.conditions, st.rowConditions), bill: st.ofBill && !r.amount.illustration ? billAgainst(st, at, household, r.amount, written, person) : null });
    } else if (st.kind === "fact") {
      // A point that also says something about cover, pay, claims or terms ("… under the Shield policy, with a 30-day
      // waiting period") keeps its own words (Critic #936 LOW): a condition is never folded into a list.
      // "What documents do we have?" naming no one: a point about one person's files is that person's list as the library
      // records it, even when it quotes a page; the model's own pick of files left some out (live 16 Dec: "Desmond has the
      // ... schedule" named 2 of his 11 documents).
      // Folded only when nothing beyond "<person> has <documents>" is left (TE2 #944 M2); a kept point about a member's files
      // still gets every person's list after it (TE2 #944 M1).
      if (found && inventory) {
        const named = membersNamedIn(household, st.text);
        if (named.length && !st.amount && !st.conditions?.length && onlyFilePoint(household, st.text)) { for (const who of named) listPerson(st, who); continue; }
        if (named.length) keptFilePoints.add(st);
      }
      if (!found) {
        // A point about a file itself (whether it could be read, whom it is linked to) has no words on any page to quote: it
        // is stated from the library's own record of that file instead, in the server's words (release-set E2, E3).
        const di = Number.isFinite(preferred) ? (preferred as number) : -1;
        // When the question is about the documents themselves ("show me Jamie's documents"), any unquoted point about one
        // file is said the same way (release-set E4).
        if (di >= 0 && di < household.documents.length && (ABOUT_FILE.test(st.text) || aboutLibrary(written[0] ?? ""))) {
          if (!aboutFiles.has(di)) { aboutFiles.add(di); checked.push({ s: { ...st, text: libraryFact(household, household.documents[di], [st.text, written[0] ?? ""].some((t) => ASKS_LINKS.test(t) || membersNamedIn(household, t).length > 0)), person: null, conditions: [], alternativeGroup: null }, found: null, amount: null, person: null, note: null, libraryDoc: di }); }
          continue;
        }
        // For a question about the documents, a point about one person's files is that person's list, as the library records it.
        const named = membersNamedIn(household, st.text);
        const whose = person ?? (named.length === 1 ? named[0] : null);
        if (di < 0 && aboutLibrary(written[0] ?? "") && whose && listPerson(st, whose)) continue;
        // A point about several files at once ("The other documents (D1, D2, ...) were read") is stated as the library's count.
        if (di < 0 && /\bD\d+\b/.test(st.text) && ABOUT_FILE.test(st.text)) {
          if (!aboutFiles.has(-1)) { aboutFiles.add(-1); checked.push({ s: { ...st, text: libraryCount(household), person: null, conditions: [], alternativeGroup: null }, found: null, amount: null, person: null, note: null, libraryCount: true }); }
          continue;
        }
        report.dropped.push({ kind: st.kind, why: "quote not found in the stored pages", text: st.text }); continue;
      }
      checked.push({ s: st, found, amount: null, person, note: null });
    } else {
      checked.push({ s: st, found, amount: null, person, note: null, billed: st.kind === "not_found" && st.ofBill ? billUncovered(st, written) : null });
    }
  }
  labelOwner();
  // For a question about the documents, the points about single files become one list per set of people, wherever the
  // first of them stood (libraryGroups).
  const filePoints = checked.filter((c) => c.libraryDoc != null);
  // A failed file's reason and next step are said once: in its own point when the answer has one, else in the count.
  for (const c of checked) if (c.libraryCount) c.s = { ...c.s, text: libraryCount(household, new Set(filePoints.map((f) => f.libraryDoc!))) };
  // A question about which files were (not) read gets every file not read in full, from the record, beside the ones the
  // model named: one it left out never reads as fully read (launch checklist C10: the unread booklet was missing).
  if (aboutLibrary(written[0] ?? "") && READ_STATUS.test(written[0] ?? "")) {
    const named = new Set(filePoints.map((c) => c.libraryDoc!));
    const template = filePoints[0] ?? null;
    household.documents.forEach((d, di) => {
      if (d.supersededAt || named.has(di) || readInFull(d)) return;
      const base = (template?.s ?? { kind: "fact", text: "", person: null, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null }) as Checked["s"];
      const point = { s: { ...base, kind: "fact", text: libraryFact(household, d), person: null, conditions: [], alternativeGroup: null }, found: null, amount: null, person: null, note: null, libraryDoc: di } as Checked;
      checked.push(point); filePoints.push(point); aboutFiles.add(di);
    });
  }
  // Once one person's list is given for "What documents do we have?", every person with documents gets theirs, after it,
  // and a document linked to no one is said too: an inventory answer never leaves a document out (live 16 Dec: CareShield
  // Life, the information booklet and others went unnamed).
  const listAnchor = checked.length - 1 - [...checked].reverse().findIndex((c) => c.libraryPerson || keptFilePoints.has(c.s));
  if (inventory && listAnchor < checked.length) {
    const at = listAnchor + 1;
    const t = checked[listAnchor];
    // A list is the library's record: it carries no quote, person or condition of the point it follows.
    const template: Checked = { s: { ...t.s, person: null, conditions: [], alternativeGroup: null }, found: null, amount: null, person: null, note: null };
    const live = household.documents.filter((d) => !d.supersededAt);
    const more: Checked[] = [];
    for (const m of household.members) {
      const whose = baseName(m.name), key = -2 - household.members.indexOf(m);
      if (aboutFiles.has(key) || !live.some((d) => d.linkedPeople.some((p) => baseName(p) === whose))) continue;
      aboutFiles.add(key);
      more.push({ ...template, s: { ...template.s, text: libraryList(household, whose) }, libraryPerson: whose });
    }
    household.documents.forEach((d, di) => {
      if (d.supersededAt || d.linkedPeople.length || aboutFiles.has(di)) return;
      aboutFiles.add(di);
      const point = { ...template, s: { ...template.s, text: libraryFact(household, d) }, libraryPerson: undefined, libraryDoc: di } as Checked;
      more.push(point); filePoints.push(point);
    });
    checked.splice(at, 0, ...more);
  }
  report.filesListed = [...new Set(filePoints.map((c) => household.documents[c.libraryDoc!].policyId))];
  // With every file not read in full listed from the record, the model's own count of them goes from the bottom line: one
  // answer never gives two counts (post-#539 check, live f954eb2: the lead said "Two", the list below named four).
  const recordListsAll = aboutLibrary(written[0] ?? "") && READ_STATUS.test(written[0] ?? "") && filePoints.length > 0;
  if (aboutLibrary(written[0] ?? "") && filePoints.length) {
    const listed = new Set(checked.flatMap((c) => (c.libraryPerson ? [c.libraryPerson] : [])));
    const texts = libraryGroups(household, filePoints.map((c) => household.documents[c.libraryDoc!]), listed, ASKS_LINKS.test(written[0] ?? "") || membersNamedIn(household, written[0] ?? "").length > 0);
    for (const t of texts) fromRecord.add(t);
    const at = checked.indexOf(filePoints[0]);
    const after = checked.slice(at).filter((c) => c.libraryDoc == null);
    // A grouped line is the library's record: it cites no page and no one file (Critic R224d).
    checked.splice(at, checked.length - at, ...texts.map((text) => ({ ...filePoints[0], found: null, s: { ...filePoints[0].s, text, document: null } })), ...after);
  }
  // A bill set against a limit is never also said to be uncovered for the same person, and one bill gets one card.
  const carded = new Set<string>();
  for (const c of checked) {
    const key = `${c.person}:${c.billed?.raw}`;
    c.uncovered = c.billed && !carded.has(key) && billMayBeUncovered(household, c, checked) ? c.billed.raw : null;
    if (c.uncovered) carded.add(key);
  }
  // What a source says about the person it is used for: not linked to them, or replaced by a later version.
  for (const c of checked) {
    if (!c.found) continue;
    const doc = household.documents[c.found.docIndex];
    const notes: string[] = [];
    if (c.person && doc.linkedPeople.length && !doc.linkedPeople.some((p) => baseName(p) === c.person)) notes.push(`This document is not linked to ${c.person} in your library.`);
    else if (c.person && !doc.linkedPeople.length) notes.push("This document is not linked to anyone in your library.");
    if (doc.supersededAt) notes.push(`This document was replaced by a later version on ${doc.supersededAt.slice(0, 10)}.`);
    c.note = notes.join(" ") || null;
  }
  // A condition is kept only when its quoted words are printed on the statement's own page, and, when they are a footnote
  // ("*This Benefit can only be claimed ..."), only for a row that carries the same footnote mark (release-set B1).
  for (const c of checked) {
    const fits = (f: Found | null) => c.s.conditions.filter((x) => f && x.quote && conditionApplies(household, f, x.quote));
    let kept = fits(c.found);
    const away = c.s.conditions.filter((x) => !kept.includes(x) && x.quote && c.found && !placesOf(household, c.found.docIndex, x.quote).length && household.documents.some((d, di) => !unreadable(d) && placesOf(household, di, x.quote!).length));
    // A printed amount whose own condition is printed only in another document is moved to that document's line for the
    // same figure, so it never stands without the condition (B1's S$250). A worked-out amount never moves.
    if (c.found && c.amount && !c.amount.illustration && away.length) {
      const line = lineWithCondition(household, c, away.map((x) => x.quote!));
      const moved = line ? plainAmount({ ...c.s, quote: line.excerpt }, line, household) : null;
      if (line && moved?.ok && fits(line).length > kept.length) { c.found = line; c.amount = moved.amount; kept = fits(line); }
    }
    // A condition its own quoted words contradict is said in those words.
    c.conditions = kept.map((x) => (contradictsQuote(x.text, x.quote!, written.join(" ")) ? x.quote!.replace(/\s*\t\s*/g, ": ").replace(/\s+/g, " ").trim() : x.text));
    report.conditionsLeftOut.push(...c.s.conditions.filter((x) => !kept.includes(x)).map((x) => x.text));
  }
  // Either/or is drawn only for one person's amounts printed on one line (one row) of one page: alternatives the model
  // groups across rows or documents (ambulance cost and the recuperation benefit are separate benefits) are separate
  // cards, with a note that they are not a total.
  const groups = new Map<string, Checked[]>();
  for (const c of checked) if (c.amount && c.s.alternativeGroup) groups.set(c.s.alternativeGroup, [...(groups.get(c.s.alternativeGroup) ?? []), c]);
  const groupOf = new Map<Checked, string>();
  const notTotals: Checked[][] = [];
  let g = 0;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    if (oneRow(household, members.map((m) => m.found!)) && new Set(members.map((m) => m.person ?? "")).size === 1) {
      const id = `g${++g}`;
      for (const m of members) groupOf.set(m, id);
    } else notTotals.push(members);
  }
  const citations: ChatCitation[] = [];
  const statements: AnswerStatement[] = [];
  // One card per quoted row: a second statement quoting the same words on the same page (without an amount) adds nothing.
  const seenRows = new Set<string>();
  const uncoveredCard = (c: Checked, i: number) => {
    if (!c.uncovered) return;
    const said = `${billPhrase(c.uncovered)} you gave is not shown to be covered by ${c.person}'s documents; only the insurer can confirm.`;
    statements.push({ id: `s${i + 1}-bill`, kind: "not_found", text: said, fullText: said, personName: c.person, amount: null, basis: null, conditions: [], asOf: null, source: null, group: null });
  };
  const shareCards = new Set<string>();
  const printed = printedPeriods(household);
  const given = numbersSaid([...written, ...checked.flatMap((c) => (c.found ? [c.found.excerpt] : []))].join("\n"));
  const aboveQuote = (f: Found) => (household.documents[f.docIndex].pages.find((p) => p.page === f.page)?.text ?? "").slice(0, f.offset);
  checked.forEach((c, i) => {
    if (c.found && !c.amount) {
      const key = `${c.found.docIndex}:${c.found.page}:${squash(c.found.excerpt).text}`;
      if (seenRows.has(key)) return;
      seenRows.add(key);
    }
    const doc = c.found ? household.documents[c.found.docIndex] : null;
    // The library's own record is never cut by the money filter: a product label with a figure would drop the whole group
    // line (Critic R224c).
    const said = serverWords.has(c.s.text) || fromRecord.has(c.s.text) ? c.s.text : withoutMoney(withoutQuestions(c.s.text, report.questionsLeftOut), report.sentencesLeftOut, read);
    let text = serverWords.has(c.s.text) || fromRecord.has(c.s.text) ? said : library(said, true);
    // A point the library's record or the premium rule leaves out is not shown at all.
    if (said && !text && !c.amount) return;
    // What the quoted words contradict is left out, and the card says what they print instead.
    const quotes = c.found ? [c.found.excerpt, c.s.quote ?? "", c.base?.found.excerpt ?? "", c.whole ?? "", ...c.s.conditions.map((x) => x.quote ?? "")].join("\n") : "";
    let anothers = false;
    if (c.found && !serverWords.has(c.s.text) && !fromRecord.has(c.s.text)) text = withoutOrphans(sentences(text), (x) => promisesUnprinted(x, doc!.pages.map((p) => p.text), household.documents.flatMap((d) => d.pages.map((p) => p.text))) || contradictsQuote(x, quotes, written.join(" ")) || deniesCover(x, quotes, aboveQuote(c.found!)) || statesUnprintedPeriod(x, printed, given) || namesAnotherPlan(household, x, doc!) || speaksOfAll(household, x, doc!, quotes) || (speaksOfAnother(household, x, doc!, quotes) && !!(anothers = true)), report.sentencesLeftOut);
    // Words of one member on another's document are cut, and the card is then the document's own person's.
    if (anothers && c.person && onlyAnothers(doc!, c.person)) c.person = doc!.linkedPeople.length === 1 ? baseName(doc!.linkedPeople[0]) : null;
    // A caution with no page behind it never states a length no page prints; what is said not to be shown may name one.
    if (!c.found && c.s.kind === "uncertainty" && !serverWords.has(c.s.text) && !fromRecord.has(c.s.text)) {
      text = withoutOrphans(sentences(text), (x) => statesUnprintedPeriod(x, printed, given), report.sentencesLeftOut);
      if (!text) return;
    }
    // With no words of its own left, a card says what its source prints (the quoted words carry the benefit's name).
    if (!text && doc && c.found) text = `${docLabel(household, doc)} prints: “${c.found.excerpt}”`;
    // A finding left with no words (its only sentence stated money) still shows the bill it says is uncovered (TE #91 Q8).
    if (!text) { uncoveredCard(c, i); return; }
    const conditions = (c.conditions ?? []).map((x) => withoutMoney(withoutQuestions(x, report.questionsLeftOut), report.sentencesLeftOut, read)).filter(Boolean);
    // A term printed with the sum that neither the card nor its conditions say is added as the page prints it. A row of the
    // benefit table brings its own.
    if (c.amount && !c.amount.illustration && c.found && doc && !c.s.percentOf && !c.s.rowConditions) {
      const pageText = doc.pages.find((p) => p.page === c.found!.page)?.text ?? "", place = figurePlace(pageText, c.found, c.amount.value);
      if (place && !/^Up to /.test(c.amount.text) && CAP_BEFORE.test(pageText.slice(place.start, place.start + place.at).replace(/(?:[A-Z]{1,3}\$|RM|[A-Z]{3}|\$)\s*$/, ""))) c.amount = { ...c.amount, text: "Up to " + c.amount.text };
      conditions.push(...unsaidTerms(pageText, c.found, c.amount.value, [text, c.amount.text, ...conditions, c.whole ?? ""].join(" ")));
    }
    // The table row's own line can print more beside its amount than the model was given or said: it goes with the amount, as
    // on the Benefits page ("S$500" was shown without "or 75% of salary, whichever is lower"; chat loop probe, 26 Dec).
    // Who pays is no word of a term (saysTerm), so "you will pay S$1,000" is looked for by itself.
    const saidSoFar = [text, c.amount?.text ?? "", ...conditions].join(" ");
    if (c.amount && c.s.rowBeside && (!saysTerm(saidSoFar, c.s.rowBeside) || (YOU_PAY.test(c.s.rowBeside) && !c.s.rowYouPay && !YOU_PAY.test(saidSoFar)))) conditions.push(c.s.rowBeside);
    // A figure on a row that is the household's own share of a bill (a deductible, excess, co-payment or out-of-pocket
    // maximum, lib/coverage/benefit-sum-line.ts, the rule Coverage uses) is what they pay, never what the plan pays: it
    // gets no "Up to", and words that do not say it is their share give way to the row's own label (TE2 round 63 #2).
    const share = c.amount && !c.amount.illustration && doc && c.found ? c.s.rowYouPay ? "" : shareRowLabel(doc, c.found, c.amount.value) : null;
    if (share != null && c.amount) {
      shareCards.add(`s${i + 1}`);
      // "You pay up to S$50": the most they pay, as their row prints it (Test engineer, round 55).
      if (!c.s.rowYouPay) c.amount = { ...c.amount, text: c.amount.text.replace(/^Up to /, "") };
      // The table row's own label already says it is the part they pay, and only that label keeps its amount.
      if (!c.s.rowYouPay && (!SAYS_SHARE.test(text) || SAYS_PLAN_PAYS.test(text))) text = share ? `${share}: your own share of the bill, not what the plan pays.` : "Your own share of the bill, not what the plan pays.";
    }
    let source: AnswerStatement["source"] = null;
    if (c.found && doc) {
      const chunkId = `simple-${doc.policyId}-p${c.found.page}-${i + 1}`;
      citations.push({ chunkId, policyId: doc.policyId, policyName: docLabel(household, doc), insurer: doc.insurer ?? undefined, pageStart: c.found.page, pageEnd: c.found.page, documentRole: doc.documentRole ?? undefined, excerpt: c.found.excerpt, documentDate: doc.effectiveDate ?? undefined } as ChatCitation);
      source = { policyName: docLabel(household, doc), page: c.found.page, note: c.note, citationIds: [chunkId] };
      if (c.base) {
        const bdoc = household.documents[c.base.found.docIndex];
        const baseId = `${chunkId}-base`;
        citations.push({ chunkId: baseId, policyId: bdoc.policyId, policyName: docLabel(household, bdoc), insurer: bdoc.insurer ?? undefined, pageStart: c.base.found.page, pageEnd: c.base.found.page, documentRole: bdoc.documentRole ?? undefined, excerpt: c.base.found.excerpt, documentDate: bdoc.effectiveDate ?? undefined } as ChatCitation);
        source.citationIds.push(baseId);
      }
    }
    // A stay that ends before the daily benefit starts is paid nothing: the daily rate is not shown as a card for it, only
    // said with the day it starts (stress run 23 Oct, S088).
    if (c.stay && c.stay.payable === 0 && c.amount) {
      const said = `${text.replace(/[.\s]+$/, "")}. ${aDay(c.stay.stay)}-day stay ends before this daily benefit starts, so it pays nothing for that stay.`;
      // Its working is the same rule a paid stay states, the year of a yearly cap with it ("for at most 365 days per policy
      // year"), so the two never word the row differently (gate SD-L1).
      statements.push({ id: `s${i + 1}`, kind: "fact", text: said, fullText: said, personName: c.person, amount: null, basis: `${c.stay.rule}, for the stay you described`, conditions, asOf: null, source, group: null });
      return;
    }
    const kind: AnswerStatement["kind"] = c.amount ? (c.amount.illustration ? "calculation" : "benefit_terms") : c.s.kind === "fact" || c.s.kind === "amount" ? "fact" : c.s.kind;
    const gid = groupOf.get(c);
    statements.push({
      id: `s${i + 1}`, kind, text, fullText: text, personName: c.person, amount: c.amount ? { text: c.amount.text, currencyResolved: c.amount.currencyResolved, illustration: c.amount.illustration } : null,
      // A currency taken from the household's settings says so on its card, as Home and Coverage do.
      basis: c.amount?.illustration && c.s.percentOf ? basisOf(household, c) : c.whole ?? (c.amount?.fromSettings ? HOUSEHOLD_CURRENCY_NOTE : null),
      conditions, asOf: c.base?.asOf ?? null, source, group: gid ? { id: gid, kind: "either_or", note: ALTERNATIVES_NOTE } : null,
    });
    if (c.stay) {
      const st = c.stay;
      const said = st.payable > 0
        ? `For a ${st.stay}-day stay, this works out to ${st.payable} day${st.payable === 1 ? "" : "s"} of the daily benefit.`
        : `${aDay(st.stay)}-day stay ends before this daily benefit starts, so it pays nothing for that stay.`;
      statements.push({
        id: `s${i + 1}-stay`, kind: "calculation", text: said, fullText: said, personName: c.person,
        amount: st.payable > 0 ? { text: st.text, currencyResolved: st.currencyResolved, illustration: true } : null,
        // The working in full; a yearly cap counts days or amounts already paid that year, which the household has not
        // given, so the figure is for this stay with none paid before it.
        basis: `${st.rule} (${st.working}), for the stay you described${st.yearly ? ", if nothing was already paid under this benefit in the same year, by you or anyone else it covers" : ""}`,
        conditions, asOf: null, source, group: null,
      });
    }
    if (c.count) {
      const k = c.count, children = (n: number) => `${n} ${n === 1 ? "child" : "children"}`;
      const said = k.payable < k.count
        ? `For ${children(k.count)}, this pays for at most ${children(k.payable)}, if this benefit's conditions are met for each child.`
        : `For ${children(k.count)}, this works out to ${k.payable} times the amount ${k.unit}, if this benefit's conditions are met for each child.`;
      statements.push({
        id: `s${i + 1}-count`, kind: "calculation", text: said, fullText: said, personName: c.person,
        amount: { text: k.text, currencyResolved: k.currencyResolved, illustration: true },
        basis: `${k.rule} (${k.payable} × ${c.amount!.text}), for the children you described`,
        conditions, asOf: null, source, group: null,
      });
    }
    if (c.bill) {
      const b = c.bill, limit = b.text.replace(/^Up to /, "");
      const said = b.within
        ? `${billPhrase(b.bill)} you gave is within the ${limit} limit, so it could be reimbursed up to the bill, subject to any co-payment; the insurer decides what is paid.`
        : `${billPhrase(b.bill)} you gave is above the ${limit} limit, so it could be reimbursed only up to ${limit}, subject to any co-payment; the insurer decides what is paid.`;
      statements.push({
        id: `s${i + 1}-bill`, kind: "calculation", text: said, fullText: said, personName: c.person,
        amount: { text: b.text, currencyResolved: b.currencyResolved, illustration: true },
        basis: `${billPhrase(b.bill).replace(/^The/, "the")} you gave, set against the ${limit} limit printed in the document; how the co-payment comes off is not stated`,
        conditions, asOf: null, source, group: null,
      });
    }
    uncoveredCard(c, i);
  });
  // One bill set against two people's limits is one of theirs, and "We paid $800 at A&E" does not say whose: neither card says it.
  const billLines = statements.filter((x) => x.amount && x.id.endsWith("-bill")), billOf = (x: AnswerStatement) => x.text.split(" you gave ")[0];
  for (const x of billLines) if (billLines.some((y) => billOf(y) === billOf(x) && y.personName !== x.personName)) statements.splice(statements.indexOf(x), 1);
  const noted: Checked[] = [];
  for (const members of notTotals) {
    const who = members[0].person;
    const shown = members.filter((m) => statements.some((s) => s.amount?.text === m.amount!.text && s.personName === m.person));
    if (shown.length < 2) continue;
    noted.push(...shown);
    // The person is named only when the answer gives amounts for more than one person.
    const others = statements.some((s) => s.amount && s.personName && s.personName !== who);
    const said = shown.map((m, k) => (k ? m.amount!.text.replace(/^Up to /, "up to ") : m.amount!.text));
    // "S$1,250 and S$120,000": the amounts' own commas never stand in for the list's.
    const list = `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}`;
    const text = `${list}${who && others ? ` for ${who}` : ""} come from different parts of your documents. They are not a total; the insurer decides which applies.`;
    statements.push({ id: `not-total-${statements.length + 1}`, kind: "uncertainty", text, fullText: text, conditions: [] });
  }
  // Said once: the server's note, which names the amounts, is always kept (Critic R121-1). In a point of the model's own,
  // only a sentence that says nothing but "not a total" (or that the documents print different figures and the insurer
  // decides which applies) is left out; any other words (a deadline, a condition) stay, and the point goes only when
  // nothing else is left (Critic R122-1, TE #101).
  if (statements.some((s) => s.id.startsWith("not-total-"))) {
    const covered = new Set(noted.map((m) => `${m.person ?? ""}|${m.amount!.text}`));
    const differOk = statements.filter((s) => s.amount).every((s) => covered.has(`${s.personName ?? ""}|${s.amount!.text}`));
    const docNames = household.documents.flatMap((d) => [docLabel(household, d), d.productName?.trim() ?? "", personalFileName(d.name) ?? ""]).filter((n) => n.length > 2).sort((a, b) => b.length - a.length);
    for (const s of [...statements]) {
      if (s.kind !== "uncertainty" || s.id.startsWith("not-total-")) continue;
      const kept = sentences(s.text).filter((x) => !onlyNotATotal(x, docNames, differOk));
      if (kept.length === sentences(s.text).length) continue;
      if (!kept.length) statements.splice(statements.indexOf(s), 1);
      else if (kept.length < sentences(s.text).length) { s.text = kept.join(" "); s.fullText = s.text; }
    }
  }
  // A left-out amount is always said, so the household never takes the cards shown for all there is. A left-out point that
  // is not an amount stays in the report only: a line saying a point was left out tells the household nothing they can use.
  if (report.dropped.some((d) => d.kind === "amount")) statements.push({ id: "left-out-amount", kind: "uncertainty", text: LEFT_OUT_AMOUNT, fullText: LEFT_OUT_AMOUNT, conditions: [] });
  const leftOut = [report.sentencesLeftOut.length, report.questionsLeftOut.length] as const;
  const plainLine = (text: string) => library(withoutMoney(withoutQuestions(text, report.questionsLeftOut), report.sentencesLeftOut, read));
  const talkless = withoutQuestionTalk(model.bottomLine, report.sentencesLeftOut);
  // The line above the cards never says a length or a cover that everything quoted under it contradicts.
  const allQuoted = checked.flatMap((c) => (c.found ? [c.found.excerpt, c.s.quote ?? "", c.base?.found.excerpt ?? "", ...c.s.conditions.map((x) => x.quote ?? "")] : [])).join("\n");
  // Nor a member's cover where no card is theirs and every card's document is only another's.
  const sources = checked.filter((c) => c.found).map((c) => ({ person: c.person, doc: household.documents[c.found!.docIndex], quote: c.found!.excerpt }));
  const leadOfNoCard = (x: string) => sources.length > 0 && !aboutLibrary(written[0] ?? "") && sources.every((c) => namesAnotherPlan(household, x, c.doc) || speaksOfAnother(household, x, c.doc, c.quote) || (speaksOfAll(household, x, c.doc, c.quote) && sources.every((o) => o.doc.linkedPeople.length === 1 && o.doc.linkedPeople[0] === c.doc.linkedPeople[0]))) && !statements.some((st) => st.personName && membersSpokenOf(household, x).includes(st.personName));
  // Nor a promise no page of the documents it quotes prints ("Your claim will be approved").
  const pagesQuoted = [...new Set(sources.map((c) => c.doc))].flatMap((d) => d.pages.map((p) => p.text)), pagesAll = household.documents.flatMap((d) => d.pages.map((p) => p.text));
  const lineFrom = (text: string) => withoutOrphans(sentences(plainLine(text)), (x) => leadOfNoCard(x) || promisesUnprinted(x, pagesQuoted, pagesAll) || statesUnprintedPeriod(x, printed, given) || contradictsQuote(x, allQuoted, written.join(" ")) || checked.some((c) => c.found && deniesCover(x, c.found.excerpt, aboveQuote(c.found))), report.sentencesLeftOut);
  let bottomLine = lineFrom(talkless);
  // When the rest of the line goes too (an unbacked figure, a question), the model's own words stay rather than a generic
  // line that can name the wrong people (TE2 #948 HIGH 2): the talk is only cut when something of the line is left.
  if (!bottomLine && talkless !== model.bottomLine.trim()) {
    report.sentencesLeftOut.length = leftOut[0]; report.questionsLeftOut.length = leftOut[1];
    bottomLine = lineFrom(model.bottomLine);
  }
  if (recordListsAll) bottomLine = withoutFileCounts(bottomLine, report.sentencesLeftOut);
  const labelled = labelledNumbersRead(citations);
  // Beside the answer's own question, a step that only asks the household to tell DearPolicy more ("If a stay is coming,
  // tell me who it is for…") says the question again (DC, 16 Dec: no line twice; live "What am I covered for if I'm
  // hospitalised?"). Only a whole step whose ask is to tell or let DearPolicy know; any other step stays.
  // Only when nothing is left but the ask for the question's own facts: every word, once "If …," and the "tell me" opener
  // are taken out, is a word of the question or a word of asking (TE2 #933: "… and send the original bill to the insurer
  // within 30 days" or "tell me the hospital name" carry more, and stay).
  // One question back at most: the first one the model asks; any further question is left out.
  const asked = model.question ? sentences(model.question).filter(asks) : [];
  report.questionsLeftOut.push(...asked.slice(1));
  // The days of a stay given in nights are the one fact that changes the amount: that question is asked, and the model's
  // own is left out (one question back at most).
  const askWeeks = !checked.some((c) => c.nights) && checked.some((c) => c.weeks);
  const askDays = askWeeks || checked.some((c) => c.nights);
  if (askDays) report.questionsLeftOut.push(...asked.slice(0, 1));
  const question = askWeeks ? WEEKS_QUESTION : askDays ? NIGHTS_QUESTION : asked.length ? withoutMoney(asked[0], report.sentencesLeftOut, read) : "";
  // Only the question that is shown counts: a model question with no "?" is not shown, so its tell-me step stays
  // (Critic #933 MED).
  const qWords = new Set(askWords(question));
  const asksAgain = (t: string) => !!question && sentences(t).every((x) => TELL_ME.test(x)
    && askWords(x.replace(/^(?:if\b[^,]*,\s*)/i, "")).every((w) => qWords.has(w) || ASK_STOCK.has(w)));
  const nextSteps = model.nextSteps.filter((x) => { if (asksAgain(x)) { report.sentencesLeftOut.push(x); return false; } return true; })
    .map((x) => withoutMoney(withoutQuestions(x, report.questionsLeftOut), report.sentencesLeftOut, (t) => read(labelled(t))))
    .map((x) => withoutUnprintedDeadline(x, printed, given, report.sentencesLeftOut)).filter(Boolean);
  const shownAmounts = statements.filter((s) => s.amount).length;
  // The finding about a bill the household gave leads a dropped bottom line, unless an amount shown for that person may
  // pay it (Critic R77-2, TE #91 Q9).
  const finding = checked.find((c) => c.uncovered);
  const findingText = finding ? statements.find((x) => x.id === `s${checked.indexOf(finding) + 1}`)?.text : undefined;
  if (!bottomLine && findingText) bottomLine = findingText;
  if (!bottomLine) {
    // Built here, without another model call, from the first amount card: whose it is and what the model said it is for.
    const first = statements.find((x) => x.amount);
    const forWhom = first?.personName ? ` for ${first.personName}` : "";
    const said = first && !first.text.includes("prints: “") ? ` ${first.text.replace(/\s+$/, "")}` : "";
    bottomLine = first
      ? `Your documents list ${statements.some((x) => x.amount && shareCards.has(x.id)) ? (shownAmounts > 1 ? "these figures" : "this figure") : shownAmounts > 1 ? "these benefits" : "this benefit"}${forWhom}.${said ? said.replace(/([^.!?])$/, "$1.") : ""} ${shownAmounts > 1 ? "The amounts are shown below." : "The amount is shown below."}`
      : statements.length ? "Here is what your documents say." : NO_ANSWER;
  }
  const questions: ChatQuestion[] = question ? [{ id: "simple_question", text: question, type: "text", why: GENERIC_QUESTION_WHY }] : [];
  const answer: StructuredAnswer = {
    mode: "answer", summary: bottomLine, details: [], claimItems: [], nextSteps, confidence: citations.length ? "partial_match" : "insufficient_evidence",
    citations, disclaimer: DISCLAIMER, claimSessionId: null, questions, knownFacts: [], missingFacts: [],
    bottomLine, statements,
    // The prose carries no figures; the live monetary boundary (lib/chat/monetary-boundary.ts) holds it to that on save and reopen.
    verifiedPolicyFactsOnly: true, verifiedPolicyFigures: [],
  };
  // The household's own file names the answer says ("0a1b2c3d-….pdf", "scan_20260101090000.pdf"), from the library record:
  // the output guard keeps them, so a bottom line naming one is never replaced by "Sorry, I couldn't put that answer
  // together" (overnight run 23 Oct, N186, N187).
  const said = [bottomLine, ...nextSteps, ...statements.map((x) => x.text)].join("\n");
  const names = household.documents.map((d) => d.name).filter((n) => n && said.includes(n));
  if (names.length) answer.libraryNames = [...new Set(names)];
  return { answer, report };
}

/** Benefit-table states (lib/benefit-table/service.ts documentState) under which a document's cover is not in the table,
 * so no amount from it reaches the chat: said in the household's words. "read" is not here. */
const TABLE_STATE_WORDS: Record<string, string> = {
  table_unread: "could not have its benefits read", no_table: "has not had its benefits read", not_readable: "could not be read",
  stalled: "stopped being read", held: "is on hold for its scan", waiting: "is still being read",
};
/** Table states in which a receipt or letter is a misfiled policy pack whose cover was not read (documentState). */
const MISFILED_STATES = new Set(["table_unread", "waiting"]);
/** Why a document's cover may be missing from an answer, or null when it was read in full. */
function notCountedWhy(d: HouseholdDocument, tableStates: ReadonlyMap<string, string> | null): string | null {
  if (stillReading(d)) return "is still being read";
  if (onHold(d)) return onHoldWords(d) === "on hold" ? "is on hold" : "is on hold for its scan";
  if (unreadable(d)) return "could not be read";
  const state = tableStates?.get(d.policyId);
  if (state && TABLE_STATE_WORDS[state]) return TABLE_STATE_WORDS[state];
  if (readInPart(d)) return "was read only in part";
  return null;
}
/** A document the benefit table read with pages read past (lib/benefit-table/service.ts tableStateKey:
 * "read_in_part:23,24"): its other rows are in the answer, so it is said to be possibly incomplete, naming the pages, never
 * "not counted" (TE #404). null when the document is not read in part. */
function readPastWords(d: HouseholdDocument, tableStates: ReadonlyMap<string, string> | null): string | null {
  const state = tableStates?.get(d.policyId);
  if (!state?.startsWith("read_in_part")) return null;
  const pages = state.slice("read_in_part:".length).split(",").filter((n) => /^\d+$/.test(n));
  return pages.length ? `${pages.length === 1 ? `page ${pages[0]}` : `pages ${andList(pages)}`} could not be read` : "some pages could not be read";
}
/** A person's documents: linked to them, or uploaded for them (or for no one) and linked to no one. */
const ownedBy = (d: HouseholdDocument, person: string) =>
  d.linkedPeople.some((p) => baseName(p) === person) || (!d.linkedPeople.length && (!d.uploadedFor || baseName(d.uploadedFor) === person));
/** A sentence that counts the files not read in full ("Two of his documents are not fully read"). */
// Any count of files that says anything about reading them: "could not be read", "haven't been fully read", "are
// unreadable", "are still being read", "Two of Mary's documents…" (Critic #546 MED-2). A count of policies that says
// nothing about reading ("three policies with death cover") is not one.
const FILE_COUNT = new RegExp(`\\b(?:${COUNT_WORDS.join("|")}|\\d+|both|all)\\b(?:\\s+[\\w'’-]+){0,4}?\\s+(?:documents?|files?|policies|uploads?)\\b[^.!?]*?\\b(?:read|unread|unreadable|reading|on hold)\\b`, "i");
/** The bottom line without its sentences counting files not read in full, which are reported. */
function withoutFileCounts(text: string, dropped: string[]): string {
  const all = sentences(text);
  const kept = all.filter((x) => !FILE_COUNT.test(x));
  if (kept.length === all.length) return text;
  dropped.push(...all.filter((x) => FILE_COUNT.test(x)));
  return kept.join(" ");
}

/** "A", "A and B", "A, B and C". */
const andList = (xs: string[]) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

/** Words that say a document was not read in full. Narrow on purpose: they only stop a second line, and a missed line is
 * the worse error, so "read as" ("does not read as an exclusion"), "don't read", "can't read the future" never count
 * (TE #859 MED). */
const READING_SAID = /(?:\bnot (?:yet )?(?:been )?(?:fully|completely|properly) read|\bnot yet read|\bnot (?:yet )?been read|\b(?:is|was)n't (?:yet )?(?:fully |completely |properly )?read|\b(?:has|have|had)n't (?:yet )?been (?:fully |completely |properly )?read|\b(?:only )?(?:partly|partially) read|\bread (?:only )?in part|\bstill being read|(?<!\byou )\b(?:is|are) still reading(?!\s+(?:through|over|up))|\b(?:could not|cannot) be read|\bunreadable|\bfailed to (?:be )?read)\b(?!\s+(?:as|into)\b)/i;
/** An answer that shows amounts for a person while some of that person's documents gave it nothing (not read, read only
 * in part, still being read, or whose benefits the table could not read) never reads as the person's whole cover (fresh-
 * start run 10 Nov: a death answer showed one policy's figure while another policy's benefits were unread). It says so in
 * one short plain line, as the answer's last point (id COVER_NOTE_ID), never in the bottom line (DC, 18 Nov 2026: an
 * overview that opened with a document count, file names, "read only in part", "not counted here" and "not a total" read
 * as a refund request): the documents by their product names, or a count when any has none, never a file name, and never
 * "not a total" (each amount is on its own card already). Documents that hold no cover (receipts, letters, unless the
 * table says one is a misfiled pack still to read) and superseded copies are not counted. With amounts for no named
 * person, every such document counts.
 * `tableStates`: each document's benefit-table state (policy id to state), when the table is on; `charged`: the premium
 * rows' labels (RowReport.premiumLabels). Returns the sentence added, or null. A note an earlier turn gave, which the model
 * may repeat from the history it is sent, is taken out first (TE #402): this turn's note (or none) is the one that holds. */
export function noteCoverNotCounted(answer: StructuredAnswer, household: Household, tableStates: ReadonlyMap<string, string> | null = null, charged: ReadonlySet<string> = new Set(), listed: ReadonlySet<string> = new Set()): string | null {
  // A premium is charged, never claimed: an answer whose every amount is a premium row's own card is not about cover.
  const amounts = (answer.statements ?? []).filter((s) => s.amount && !charged.has(s.text));
  // Today's wording is taken out only from an answer this turn's note speaks for (one with amounts): with no amounts it is
  // the model's own answer, such as to "which of my documents haven't been fully read?", and stays (TE #539 M1). The
  // old wording, which only the server ever wrote, is taken out of any answer, as before.
  const products = amounts.length ? household.documents.map((d) => d.productName ?? "") : null;
  const pattern = products ? coverNotePattern(products) : COVER_NOTE;
  const repeated = (answer.bottomLine ?? answer.summary ?? "");
  const cleaned = repeated.replace(pattern, "").trim();
  if (cleaned !== repeated.trim()) { answer.bottomLine = cleaned; answer.summary = cleaned; }
  if (answer.statements) answer.statements = answer.statements.filter((s) => s.id !== COVER_NOTE_ID && (!!s.amount || !(products ? isCoverNote(s.text, products) : isOldCoverNote(s.text))));
  // An answer that says no cover in the documents pays ("not_found") speaks for the documents too: a document not read in
  // full may hold the very cover it says is missing, so it gets the same line (live 15 Dec: "No cover in Charmaine's
  // documents pays hospital bills" with three documents not fully read, and no line saying so). Missing information is not
  // an exclusion. The model's own words are left as they are (above), and where they already say a document is not fully
  // read, no line is added.
  const verdicts = amounts.length ? [] : (answer.statements ?? []).filter((s) => s.kind === "not_found");
  if (verdicts.length && [answer.bottomLine ?? answer.summary ?? "", ...(answer.statements ?? []).map((s) => s.text)].some((t) => READING_SAID.test(t))) return null;
  const speaking = amounts.length ? amounts : verdicts;
  if (!speaking.length) return null;
  const people = [...new Set(speaking.map((s) => s.personName ?? null))];
  // A receipt or letter holds no cover, unless the table says it is a misfiled pack waiting for Read again or being read
  // (lib/benefit-table/service.ts documentState): then its state decides, as everywhere else (Critic #402).
  const coverHolding = (d: HouseholdDocument) => !NO_COVER_READING_ROLES.includes(d.documentRole ?? "") || MISFILED_STATES.has(tableStates?.get(d.policyId) ?? "");
  const candidates = household.documents.filter((d) => !d.supersededAt && coverHolding(d));
  const named = people.filter((p): p is string => !!p);
  const sayWho = named.length > 0 && !people.includes(null);
  const docs = sayWho ? candidates.filter((d) => named.some((p) => ownedBy(d, p))) : candidates;
  // Not read in full: not read, still being read, on hold, read only in part, or pages its benefits were read past.
  // A file the answer's own points already name from the record (`listed`, VerifyReport.filesListed) is not counted again:
  // one answer never gives two counts (post-#539 check, live f954eb2: a list of four, then "Three documents…").
  const notFull = docs.filter((d) => !listed.has(d.policyId) && (!!readPastWords(d, tableStates) || !!notCountedWhy(d, tableStates)));
  if (!notFull.length) return null;
  const waiting = notFull.every((d) => stillReading(d) || onHold(d) || ["waiting", "held"].includes(tableStates?.get(d.policyId) ?? ""));
  // A document is named only by the product it is: a file name never is. Any without one makes the line a count.
  const names = [...new Set(notFull.map((d) => d.productName?.trim() || ""))];
  const n = notFull.length, one = n === 1;
  const subject = names.every(Boolean) && names.length === n && n <= 2 ? andList(names)
    : `${sentence(COUNT_WORDS[n] ?? String(n))} ${one ? "document" : "documents"}`;
  const said = waiting
    ? `${subject} ${one ? "is" : "are"} still being read, so ${one ? "its" : "their"} details are not included yet.`
    : `${subject} ${one ? "is" : "are"} not fully read, so some details may be missing${names.every(Boolean) && names.length === n && n <= 2 ? "" : " (the Documents page shows which)"}.`;
  answer.statements = [...(answer.statements ?? []), { id: COVER_NOTE_ID, kind: "uncertainty", text: said, fullText: said, conditions: [] } as AnswerStatement];
  return said;
}

/** The text a later turn shows the model for this answer. */
export function answerAsText(answer: Pick<ChatAnswer, "summary" | "nextSteps" | "questions"> & { statements?: AnswerStatement[]; bottomLine?: string | null }): string {
  const lines = [answer.bottomLine || answer.summary, ...(answer.statements ?? []).map((s) => `- ${s.personName ? s.personName + ": " : ""}${s.amount ? s.amount.text + " — " : ""}${s.table ? `${s.text} ${[...(s.table.headers ? [s.table.headers.join(" | ")] : []), ...s.table.rows.map((r) => r.join(" | "))].join("; ")}` : s.text}${s.source ? ` (${s.source.policyName}, page ${s.source.page})` : ""}`), ...answer.nextSteps.map((n) => `Next: ${n}`), ...answer.questions.map((q) => q.text)];
  return lines.filter(Boolean).join("\n");
}
export { documentId };
