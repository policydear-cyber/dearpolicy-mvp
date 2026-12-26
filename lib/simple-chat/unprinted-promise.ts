/** Promises the line above the cards may make only where the documents print them: "Your claim will be approved", "Your whole bill
 * will be paid", "no limit", "no waiting period" beside a printed one, "anywhere in the world", "at any hospital", and a cover the
 * page excludes in so many words. A line with a figure in it was checked; a line without one was shown as the model wrote it (chat
 * loop probe, 26 Dec). A closed list: any other sentence is left as it is. */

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
const NAMED_COVERS: [RegExp, RegExp][] = [
  [/\b(?:maternity|pregnanc(?:y|ies)|childbirth)\b/i, /matern|pregnan|(?<!\b(?:date|day|place|year|country|time)\s+of\s+)\b(?:child-?)?births?\b(?!\s*(?:date|day|year|cert|place|country|no\b|:|\t\s*\d{1,2}[\/.\s-]))|c-section|deliver|caesar|cesar|newborn|obstetric|antenatal|prenatal/i],
  [/\b(?:dental|dentist|teeth|tooth)\b/i, /dental|dentist|oral\s+surg|dentur|teeth|tooth|orthodon/i],
  [/\b(?:optical|spectacles|eyeglasses|contact\s+lens(?:es)?)\b/i, /optic|spectacle|glasses|lens|vision|eye/i],
  [/\b(?:baggage|luggage)\b/i, /baggage|luggage|\bbags?\b|suitcase|belonging|personal\s+(?:effects|property|possessions)/i],
  [/\b(?:funeral|burial)\b/i, /funeral|burial|cremat|mortal|repatriation\s+of\s+(?:the\s+)?remains|last\s+expense|final\s+expense/i],
];
/** The places a cover "worldwide excluding ..." leaves out, each in its own words ("USA", "Canada"). */
const LEFT_OUT = /\bworld\w*(?:-wide)?(?:\s+cover(?:age)?)?[\s,(:-]{1,3}(?:but\s+)?(?:excluding|excl\b\.?|except(?:\s+for)?|not\s+including)\s+([^\t\n.;)]{2,80})/gi;
const USA_SAID = /\b(?:USA|US(?!\s?\$|\w|\s+dollars?\b|\s+\d)|United\s+States(?!\s+dollars?\b)|(?<!\b(?:South|Latin|Central|North)\s)America)(?![a-z])/;
const usaPlain = (t: string) => t.replace(/\bU\.\s?S\.(?:\s?A\b\.?)?/g, "USA");
const placeKey = (t: string) => /\b(?:usa?|united\s+states(?:\s+of\s+america)?|america)(?![a-z])/i.test(t) ? "usa" : t.toLowerCase().replace(/^\s*(?:the|in|to)\s+/, "").trim();
const namesPlace = (place: string, t: string) => place === "usa" ? USA_SAID.test(t) : new RegExp(`\\b${place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t);
/** The place is where a trip starts or the household lives, not where it is covered. */
const STARTS_THERE = /\b(?:from|leav\w+|depart\w*(?:\s+from)?|return\w*\s+to|back\s+(?:in|to)|(?:start|begin|live|based|issued|bought)\w*\s+(?:in|from)|flights?\s+to)\s+(?:the\s+)?$|\(\s*$/i;
const NOT_COVERED_THERE = /\b(?:excluding|excludes?|excluded|except\w*|besides|barring|aside|needs?|add-?ons?|if|unless|only|outside|but|apart|other\s+than|no|without|minus|less|left\s+out|leaves?\s+out|stops?|ends?)\b/i;
/** Another area printed on the same pages, in any words: a benefit's own row ("Travel delay | any country") wins over the plan's. */
const OTHER_AREA = /\bworld-?wide\b|\bin\s+the\s+world\b|\bglobal(?:ly)?\b|\b(?:anywhere|everywhere)\b|\b(?:any|all|every)\s+(?:other\s+)?countr(?:y|ies)\b/i;
/** "You are covered worldwide, including the USA" where the page prints "Worldwide excluding USA" (Critic, PR 1566). Never where
 * the same pages print another area ("Plan 2: Worldwide", "Worldwide including USA"), or a line about cover in that place
 * ("Emergency treatment in the USA: up to 30 days"), nor where another document does: the sentence may well speak of that. */
function coversPlaceLeftOut(said: string, pages: string[], rows: string[]): boolean {
  const sentence = usaPlain(said);
  if (!/\bcover(?:ed|s)?\b|\bpays?\b|\binsured\b/i.test(sentence) || NOT_COVERED_THERE.test(sentence)) return false;
  const places = [...usaPlain(pages.join("\n")).matchAll(LEFT_OUT)].filter((m) => !/\b(?:other\s+than|except|unless|but)\b/i.test(m[1])).flatMap((m) => m[1].split(/,|\band\b|&|\//).map(placeKey)).filter((p) => p.length > 2 && !/\b(?:emergenc|home|country|treatments?|tests?|trips?|travel)/.test(p));
  if (!places.length) return false;
  const rest = usaPlain([...pages, ...rows].join("\n")).replace(LEFT_OUT, " ");
  if (OTHER_AREA.test(rest)) return false;
  return places.some((p) => {
    if (!namesPlace(p, sentence)) return false;
    const at = sentence.search(p === "usa" ? USA_SAID : new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    return !STARTS_THERE.test(sentence.slice(0, at)) && !rest.split("\n").some((l) => namesPlace(p, l) && /\b(?:cover\w*|includ\w*|emergenc\w*|treat\w*|hospital\w*|benefits?|pays?|area|region|zone|countr(?:y|ies))\b|\d{3}/i.test(l) && !DENIED.test(l));
  });
}
/** Whether a sentence promises what no page of these documents prints, or a cover one of them excludes. `pages`: every page of the
 * documents the answer quotes; `rows`: every page of the household's documents, where the same thing may be a benefit. */
export function promisesUnprinted(sentence: string, pages: string[], rows: string[] = pages): boolean {
  if (!pages.length || HEDGED.test(sentence.replace(/\bUnited\s+States\b/gi, ""))) return false;
  const text = pages.join("\n"), plain = pages.flatMap(sentencesOn).filter((s) => !DENIED.test(s.replace(BUT_FOR, ""))).join("\n");
  if (PROMISES.some((p) => p.said.test(sentence) && without(sentence, p.unlessSaid ?? /(?!)/) && (!p.needs || p.needs.test(text)) && (!p.printed || !p.printed.test(p.plainly ? plain : text)))) return true;
  if (coversPlaceLeftOut(sentence, pages, rows)) return true;
  if (!SAYS_COVERED.test(sentence)) return false;
  const all = rows.join("\n");
  if (NAMED_COVERS.some(([name, printed]) => name.test(sentence) && !printed.test(all))) return true;
  const said = new Set(stems(sentence));
  return excludedThings(pages).some((thing) => {
    const own = stems(thing);
    // The same thing paid for or printed with a sum elsewhere, in this document or another ("Dental treatment after an accident:
    // S$500"), may be what the sentence speaks of.
    return own.length > 0 && own.length <= 4 && own.every((w) => said.has(w)) && !rows.some((p) => sentencesOn(p).some((l) => PAYS.test(l) && !DENIED.test(l) && own.every((w) => stems(l).includes(w))));
  });
}
