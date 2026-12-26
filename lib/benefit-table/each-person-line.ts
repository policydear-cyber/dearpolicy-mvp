/** A benefit row whose own printed line, whole, says its figure is each insured person's ("Accident medical expenses, each
 * insured person: up to S$2,000 per accident", "Dental: S$500 per insured person each policy year"): shown for everyone the
 * certificate names (TE2 round 157 #4: shown for none of them). Pure.
 *
 * The line is a closed shape: its label, the phrase, one money figure and how often. And since the line alone can't show
 * that the certificate leaves someone out ("Kiran Rao is covered for accidental death only."), the document's other lines
 * must not either (Critic on #1481): a line naming an insured person is a list of the insured, one of a few particulars, or
 * one benefit with that person's own figure; no line limits a benefit to some people, shares it, or takes it away; and no
 * plan's, option's or rider's heading stands on the page. */
const EACH = String.raw`(?:for\s+)?(?:each|every|per)\s+(?:insured\s+(?:person|member)|person\s+insured|insured)`;
const MONEY = String.raw`(?:[A-Z]{2,3}\s?|[A-Z]{0,2}[$£€]\s?)\d[\d,]*(?:\.\d{2})?`;
const LIMIT = String.raw`(?:up\s+to\s+|maximum\s+(?:of\s+)?)?${MONEY}`;
const OFTEN = String.raw`(?:,?\s+(?:per|each|every|a|for\s+(?:each|any\s+one))\s+(?:accident|event|trip|journey|claim|illness|disability|injury|(?:policy\s+)?year|day|visit))?`;
const LINE = new RegExp(String.raw`^([\p{L}][\p{L} &/'’-]{2,70}?)(?:,?\s+\(?${EACH}\)?\s*[:\t]\s*${LIMIT}${OFTEN}|\s*[:\t]\s*${LIMIT}(?:${OFTEN},?\s+${EACH}|,?\s+${EACH}${OFTEN}))\s*\.?$`, "iu");

/** Words that limit, share or take away a benefit, wherever they stand. */
const LIMITS = /\b(?:only|main|principal|primary|employees?|policy\s*holders?|policy\s*owners?|aggregate|in\s+all|in\s+total|altogether|removed|deleted|withdrawn|cancell?ed|selected|chosen|opted|optional|riders?|if|unless|except(?:ion)?s?|exclud\w*|not|never|no\s+longer|whole\s+policy|per\s+(?:policy|family|household)|combined|shared|joint(?:ly)?|appl(?:y|ies)\s+to|restricted|reduc\w*|instead|ceas\w*|ended|(?:family|household|group|joint)\s+(?:limit|maximum|max|cap|total)|(?:the\s+|whole\s+|entire\s+)(?:family|household)|all\s+(?:the\s+)?(?:insured\s+)?(?:persons|members|lives)(?:\s+insured)?\s+(?:together|limit)|previous|former|managers|directors|executives)\b/i;
/** Lines a certificate prints that hold such a word and say nothing of who has a benefit. */
const FINE = [
  /^if\s+you\s+have\s+(?:any\s+)?(?:questions?|queries)\b[^.]{0,80}\.?$/i, /^(?:this\s+is\s+a\s+computer[\s-]generated\s+\w+[.,;]?\s*(?:and\s+)?)?no\s+signature\s+is\s+(?:required|needed)\.?$/i,
  /^premiums?\s+(?:is|are)\s+paid\s+by\s+(?:the\s+|your\s+)?(?:employer|employees?|policy\s*holder)\.?$/i,
];
/** A row of particulars naming people: "Insured persons: …", "Employee: …", "Policyholder: …". */
const PEOPLE_ROW = /^(?:(?:names?\s+of\s+)?(?:the\s+)?(?:insured(?:\s+(?:persons?|members?|lives|employees?))?|persons?\s+insured|lives\s+(?:insured|assured)|life\s+(?:insured|assured)|employees?|members?|policy\s*(?:holder|owner)|main\s+insured|spouse|child(?:ren)?|dependa?nts?|names?)|(?:certificate|policy|schedule)\s*(?:number|no\.?)?\s*[\w/-]*\s*[\t|]\s*(?:insured\s+persons?|persons?\s+insured))\s*[:\t]\s*[\p{L}.,'’ &()\t-]+$/iu;
const PLAN_HEAD = /^(?:[\p{L}]+\s+)?(?:plan|option|class|category|tier|package)\s+[a-z\d]{1,3}\b(?!\s*:)/iu;

const flat = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");

/** Whether the row's own line gives its label's figure to each insured person. */
export function eachPersonLine(line: string | null | undefined, label: string): boolean {
  const m = LINE.exec(String(line ?? "").trim());
  const bare = (s: string) => flat(s.replace(new RegExp(EACH, "giu"), " "));
  return !!m && !!bare(label) && bare(m[1]) === bare(label);
}

/** Whether nothing else the document prints may leave an insured person out of such a row. */
export function noOneLeftOut(pages: readonly { text: string }[], line: string, people: readonly string[]): boolean {
  const names = [...new Set(people.map((p) => p.trim()).filter(Boolean))], words = new Set(names.flatMap((n) => flat(n).split(" ")).filter((w) => w.length > 1));
  const whole = names.length ? `(?:${names.map(escaped).sort((a, b) => b.length - a.length).join("|")})` : null;
  // One benefit, one person, one figure: "Accidental death, Asha Rao: S$100,000", "Asha Rao: S$100,000".
  const own = whole ? new RegExp(String.raw`^(?:[\p{L}][\p{L} &/'’-]{2,70}?(?:,|\s[-–]|\s*:|\s+for)?\s+)?\(?${whole}\)?\s*[:\t–-]\s*${LIMIT}${OFTEN}\s*\.?$`, "iu") : null;
  const dear = whole ? new RegExp(String.raw`^dear\s+(?:(?:mr|mrs|ms|miss|mdm|madam|dr)\.?\s+)?(?:${whole}|[\p{L}'’-]+)\s*,?$`, "iu") : null;
  // Who someone is, and nothing else: "Poppy Hale is covered as a grandchild under legal guardianship." (TE2 round 220).
  const kin = whole ? new RegExp(String.raw`^${whole}\s+is\s+(?:covered|insured|included)\s+as\s+(?:an?|the|your)\s+(?:(?:legal(?:ly)?|adopted|foster|step|depend[ae]nt)[\s-]*)*(?:spouse|partner|husband|wife|child|son|daughter|parent|mother|father|grand(?:child|son|daughter|parent|mother|father)|sibling|brother|sister|ward|depend[ae]nt)(?:\s+under\s+(?:a\s+)?legal\s+guardianship)?\.?$`, "iu") : null;
  const mine = flat(line);
  // A line wraps when the next one starts in lower case.
  const lines = pages.flatMap((p) => String(p.text ?? "").normalize("NFKC").replace(/\n(?=[ \t]*\p{Ll})/gu, " ").split(/\n|(?<=[.;])\s+/u)).map((l) => l.trim()).filter(Boolean);
  return lines.every((l) => {
    if (flat(l) === mine || PEOPLE_ROW.test(l) || FINE.some((re) => re.test(l)) || dear?.test(l) || kin?.test(l)) return true;
    if (LIMITS.test(l) || PLAN_HEAD.test(l)) return false;
    return own?.test(l) || !flat(l).split(" ").some((w) => words.has(w));
  });
}
