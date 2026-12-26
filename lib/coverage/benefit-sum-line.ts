import { PRINTED_FIGURE, FIGURE_END, printedNumber, groupsInLakhs } from "@/lib/format/printed-number";

/**
 * Is the amount on a schedule line a benefit's sum, or something else the line prints beside a cover's name?
 *
 * A schedule prints more than sums: "Life Cover Premium A$1,200", "TPD Premium Waiver S$3,000", "Life Insurance Fund Value
 * RM45,000", "Deductible S$3,500". Intake files such a line under the cover its words name (lib/insurance.ts
 * normalizeCoverageCategory: "TPD Premium Waiver" is stored as Total Permanent Disability), so its stored category says
 * nothing; only the words the line prints before its figure (policy_coverages.evidence_text) do.
 *
 * Only the label's HEAD decides: the noun phrase directly before the stored amount's figure. Bracketed text, qualifiers
 * ("in excess of S$500", "after deductible", "including service charges", "ohne Selbstbeteiligung", "in addition to the
 * cash value") and dates or ages ("as at 30 Sep 2026", "at age 65") never decide. A line is no benefit sum only when a
 * premium, waiver, fund/surrender/cash value, policy loan, policy fee, tax or the person's own share of a bill ENDS that
 * head ("Term Life Premium", "Fund Value", "Deductible", "Co-insurance cap"). A cover word after it keeps the line ("Excess
 * Waiver Benefit", "Car Rental Excess Cover", "Return of Premium Benefit"), and so does a sum named as an alternative ("higher
 * of sum assured or fund value"). Anything doubtful stays a sum: a figure that stands on its own after a comma ("Hospital &
 * Surgical, 10% co-insurance, up to S$1,000,000"), a line whose stored figure is not printed, a line with no label.
 * Read at read time, so a line already stored this way is left out without a re-read, and nothing is deleted.
 *
 * A closed list in English, Malay, Indonesian, French, German and Chinese.
 */
/** The person's own share of a bill, and the cap on what they pay in a year ("out-of-pocket maximum US$6,000", "OOP",
 * "stop-loss"): what the household spends, never what the plan pays (TE2 round 63). */
const SHARE_TERM = [
  String.raw`\bdeductibles?`, String.raw`\bdeduktibel`, String.raw`\bexcess`, String.raw`\bco-?(?:payments?|pay|insurance)`, String.raw`\brisiko\s+sendiri`,
  String.raw`\bfranchise`, String.raw`selbstbeteiligung`, String.raw`selbstbehalt`,
  String.raw`\bout[\s-]of[\s-]pocket(?:\s+(?:expenses?|costs?|spending))?`, String.raw`\bOOP`, String.raw`\bstop[\s-]loss`,
];
const NOT_A_SUM_TERM = [
  // A premium or contribution the person pays (Takaful "contribution", Malay "caruman", French "cotisation").
  String.raw`\bpremi(?:um|ums|a)?`, String.raw`\bcontributions?`, String.raw`\bcaruman`, String.raw`\biuran`, String.raw`\bcotisations?`,
  String.raw`\bprimes?\s+(?:annuelle|mensuelle|totale|d['’]assurance|nette|brute)`, String.raw`prämie`, String.raw`\bbeitr[aä]g\w*`, "保费", "保費",
  // A waiver of premium: what is waived is a premium, never the cover's sum.
  String.raw`\bwaiver`,
  // A value the policy holds, not a sum it pays on a claim.
  String.raw`\b(?:fund|surrender|cash|account|policy|cash[\s-]in|transfer|units?|bid|investment)\s+values?`,
  String.raw`\bnilai\s+(?:tunai|serahan|dana|akaun|penyerahan)`, String.raw`\bvaleur\s+de\s+rachat`, String.raw`r[uü]ckkaufswert`, "现金价值", "現金價值", "退保金",
  // A loan against the policy, or a fee or tax charged on it.
  String.raw`\bpolicy\s+loans?(?:\s+(?:outstanding|balance|interest))?`, String.raw`\bloans?\s+(?:outstanding|balance|interest)`, String.raw`\bpinjaman\s+polisi`,
  String.raw`\b(?:policy|admin(?:istration)?|surrender|management|service|processing)\s+(?:fees?|charges?)`, String.raw`\bstamp\s+duty`,
  String.raw`\b(?:gst|vat|sst)`, String.raw`\blev(?:y|ies)`,
  // The person's own share of a bill.
  ...SHARE_TERM,
];
/** Words that may follow the term and still leave it the head's end ("Premium payable", "Co-insurance cap", "Prime annuelle"). */
const TRAILER = String.raw`(?:\s+(?:amount|payable|due|cap|max(?:imum)?|limit|outstanding|total|p\.?\s?a\.?|yearly|annual(?:ly)?|monthly|quarterly|tahunan|bulanan|annuelle|mensuelle|jährlich))*`;
const ENDS_NOT_A_SUM = new RegExp("(?:" + NOT_A_SUM_TERM.join("|") + ")" + TRAILER + "$", "iu");
const ENDS_ON_SHARE = new RegExp("(?:" + SHARE_TERM.join("|") + ")" + TRAILER + "$", "iu");
/** A cover that pays the person's excess or a rental car's excess: a benefit, though its head ends in "excess". */
const EXCESS_COVER = /\b(?:rental\s+(?:vehicle|car)|car\s+rental|vehicle|motor|car|hire\s+car)\s+excess\b/i;
/** A payout of the premiums paid back ("Return of Premium S$20,000", "Pengembalian premi"): a sum the policy pays. */
const RETURN_OF_PREMIUM = /\breturn\s+of\s+(?:premiums?|contributions?)\b|\bpremiums?\s+refund\b|\bpengembalian\s+(?:premi|kontribusi)\b|\bpemulangan\s+(?:premium|caruman|sumbangan)\b|\bremboursement\s+des\s+primes\b|\bBeitragsr[uü]ckgew[aä]hr\b|退还保费|返还保费/iu;
/** A sum or benefit named as one alternative ("…or Sum Assured", "higher of sum assured or fund value"). */
const NAMES_A_SUM = /\bsum\s+(?:assured|insured|covered|at\s+risk)\b|\bbenefits?\b|\blimits?\b|\bcover(?:ed|age)?\b|\bcapital\b/iu;
const CURRENCY_AT_END = /(?:[A-Z]{1,3}\$|R\$|(?<![A-Za-z])(?:Rp\.?|RM)|€|£|¥|₹|₩|₱|฿|₫|Fr\.|kr\.?|\$|\b(?:SGD|MYR|USD|EUR|GBP|IDR|HKD|AUD|NZD|INR|CHF|JPY|CNY|RMB|THB|PHP|VND|KRW|TWD|AED|SAR|QAR|BHD|KWD|OMR|CAD|ZAR))\s*$/u;
const LINK_AT_END = /\s*(?:\b(?:up\s+to|capped\s+at|max(?:imum)?(?:\s+of)?|limited\s+to|of|is|at|sebanyak|sehingga|hingga|jusqu['’]à|bis\s+zu)\b|[=:])\s*$/iu;
const QUALIFIER = /(?:^|\s+)(?:in\s+addition\s+to|including|inclusive\s+of|incl\.?|in\s+excess\s+of|after|without|excluding|excl\.?|net\s+of|less|on\s+top\s+of|ohne|mit|sans|avec|termasuk|tidak\s+termasuk|selepas|setelah|tanpa|不含|包括|含)(?=\s|$).*$/iu;
const WHEN = /\s+(?:as\s+(?:at|of)|at|on|per|for|pada|au|am|zum)\s+.*$/iu;

/** A space-grouped figure ("1 200 €", "€150 000", "CHF 12 500,50") read only with a currency printed right beside it. */
function spaceGrouped(raw: string, before: string, after: string): number | null {
  const m = /^(\d{1,3}(?:[   ]\d{3})+)(?:,(\d{1,2}))?$/.exec(raw);
  if (!m) return null;
  const sign = /(?:€|£|¥|₹|\$|\b[A-Z]{3})\s?$/u.test(before) || /^\s?(?:€|£|¥|₹|\b[A-Z]{3}\b)/u.test(after);
  return sign ? Number(m[1].replace(/\D/g, "") + (m[2] ? "." + m[2] : "")) : null;
}

/** The words a line prints before the stored amount's own figure, back to the start of its row. "" when the figure is not printed. */
export function lineLabel(evidenceText: string | null | undefined, amount: number | null | undefined): string {
  return lineLabels(evidenceText, amount)[0] ?? "";
}

/** The label before the first place the line prints the stored amount's figure, then before every other place on that same
 * row ("Choice PPO 1500 per person: deductible US$1,500" prints 1,500 twice in one row: once in the plan's name, once as its
 * deductible). Another row printing the same figure ("Death Benefit S$100,000\nWaiver of Premium S$100,000", "up to S$500 a
 * day; co-payment capped at S$500") never decides for this one (Critic and TE2 on PR 1115). [] when the figure is not printed. */
function lineLabels(evidenceText: string | null | undefined, amount: number | null | undefined): string[] {
  const text = String(evidenceText ?? "");
  if (!text.trim() || amount == null) return [];
  const lakh = groupsInLakhs(text);
  const places = [...text.matchAll(new RegExp("(?<![\\d.,'’])" + PRINTED_FIGURE + FIGURE_END, "g"))]
    .filter((m) => (printedNumber(m[0], null, { lakh }) ?? spaceGrouped(m[0], text.slice(0, m.index), text.slice(m.index! + m[0].length))) === amount);
  if (!places.length) return [];
  const rowBreak = /[\n;|]/;
  const rowEnd = (() => { const rest = text.slice(places[0].index! + places[0][0].length); const i = rest.search(rowBreak); return i < 0 ? text.length : places[0].index! + places[0][0].length + i; })();
  return places.filter((m, i) => i === 0 || m.index! < rowEnd)
    .map((at) => {
      const before = text.slice(0, at.index);
      // The label runs back to the start of its own line or row, never into the row before ("…S$500,000\nPremium S$1,200").
      const start = Math.max(before.lastIndexOf("\n"), before.lastIndexOf(";"), before.lastIndexOf("|"));
      return before.slice(start + 1).trim();
    });
}

/** A unit a benefit's limit is counted by. A person, a life, a policy or the insured event itself is not one: "S$100,000 per life", "per accident" and "per trip" may be the sum. */
const LIMIT_UNIT = String.raw`(?:condition|claim|day|night|visit|session|treatment|consultation|week|month|item|tooth|fracture|admission|hospitali[sz]ation|confinement|procedure|surgery)`;
const PER_UNIT_AFTER = new RegExp(String.raw`^[\s,;(]*(?:(?:per|each|every|for\s+each|for\s+every|a|an)\s+(?:\p{L}+\s+)?${LIMIT_UNIT}\b|(?:up\s+to|max(?:imum)?(?:\s+of)?|limited\s+to)\s+\d+\s+(?:claims?|times|payments?|conditions?|days|nights|visits|weeks|months)\b)`, "iu");
/**
 * Does the line print, right after the stored amount's own figure and on its own row, a limit counted per unit or a number
 * of claims ("S$20,000 per condition, up to 5 claims", "S$200 per day", "RM 500 a visit")? Such a figure is one benefit's
 * limit, never the policy's sum insured, so no share "of the sum insured" is worked out against it (benefit-catalog.ts
 * coverageForBenefit; fresh review round 2, 12 Dec: a critical illness schedule's "25% of the sum assured" was shown against
 * its special-conditions line's S$20,000 per condition). False when the figure is not printed or nothing follows it.
 */
export function perUnitLimitLine(evidenceText: string | null | undefined, amount: number | null | undefined): boolean {
  const text = String(evidenceText ?? "");
  if (!text.trim() || amount == null) return false;
  const lakh = groupsInLakhs(text);
  const at = [...text.matchAll(new RegExp("(?<![\\d.,'’])" + PRINTED_FIGURE + FIGURE_END, "g"))]
    .find((m) => (printedNumber(m[0], null, { lakh }) ?? spaceGrouped(m[0], text.slice(0, m.index), text.slice(m.index! + m[0].length))) === amount);
  if (!at) return false;
  const after = text.slice(at.index! + at[0].length).split(/[\n\t|]/)[0];
  return PER_UNIT_AFTER.test(after);
}

/** The words of a line stored with no figure: its first cell, up to a tab or a placeholder dash ("WAIVER OF PREMIUM ON TPD
 * BENEFIT\t-", "Premium Waiver -"), when that cell prints no figure. The same head rules then decide: a waiver or premium
 * line stored under a cover's category ("Waiver of Premium on TPD" under TPD) is no cover there. "" when the first cell
 * holds a figure or no words, so the line stays a cover. */
function labelWithoutFigure(evidenceText: string | null | undefined): string {
  const first = String(evidenceText ?? "").split("\n").find((l) => l.trim()) ?? "";
  const cell = (first.split("\t").find((c) => c.trim()) ?? "").replace(/\s+[-–—]+\s*$/u, "").trim();
  return /\d/.test(cell) || !/\p{L}{3}/u.test(cell) ? "" : cell;
}

const WAIVER_LINE = /^(?:(?:waiver|exemption)\s+of\s+(?:future\s+)?(?:premiums?|contributions?)\b|(?:premiums?|contributions?)\s+(?:waiver|exemption)\b|payor['’]?s?\s+(?:benefit|rider|waiver)\b|payer\s+(?:benefit|rider)\b|(?:pengecualian|pembebasan)\s+(?:sumbangan|caruman|premium|premi|kontribusi)\b|exon[ée]ration\s+des\s+(?:primes|cotisations)\b|beitragsbefreiung|保费豁免|保費豁免|豁免保费|豁免保費)/iu;

/** A line whose whole label is a waiver of premium: the waiver phrase, then at most "Rider" / "Benefit", one "on/for <cover>"
 * phrase and brackets. A joiner after it ("and", "plus", "with", "&", "/", ";", ",", 及, 和, dan, et, und) names a cover of
 * its own ("Premium Waiver and Critical Illness Benefit", "Payor Benefit with TPD cover", "保费豁免及全残保险金"), so that
 * line is kept (Critic H1, TE V1 on #292). An allow-list: any other words after the waiver keep the line too. */
const WAIVER_JOINER = /(?:^|[^\p{L}])(?:and|plus|with|or|including|incl|dan|atau|serta|et|ou|avec|und|oder|mit)(?:[^\p{L}]|$)|[&;/,+–—:及和与與或并並含]|\s-\s/iu;
const WAIVER_REST = /^(?:(?:rider|benefit|cover|plan|manfaat|rider|avenant|garantie|zusatzversicherung|附加险|附加險|附約|附加保障|附加保險|附加保险)\s*)*(?:(?:(?:on|for|upon|in\s+respect\s+of|atas|bagi|sur|pour|bei|für)\s+|en\s+cas\s+d(?:e\s+|['’]\s*))(?:the\s+)?(?:[\p{L}'’.]+\s*){1,6})?$/iu;
function waiverOnly(label: string): boolean {
  const s = label.replace(/\([^()]*\)|\[[^\[\]]*\]|（[^（）]*）|［[^［］]*］|【[^【】]*】/gu, " ").replace(/\s+/g, " ").trim();
  const m = s.match(WAIVER_LINE);
  if (!m) return false;
  const rest = s.slice(m[0].length).trim();
  return !WAIVER_JOINER.test(rest) && WAIVER_REST.test(rest);
}

/** The label with brackets, the currency and linking words before the figure taken off. */
function trimmedLabel(label: string): string {
  // Brackets, also the full-width ones Chinese and Japanese schedules print ("身故保险金（保费豁免除外）").
  let s = label.replace(/\([^()]*\)|\[[^\[\]]*\]|（[^（）]*）|［[^［］]*］|【[^【】]*】/gu, " ").replace(/\s+/g, " ").trim();
  s = s.replace(CURRENCY_AT_END, "").trim();
  for (let prev = ""; prev !== s;) { prev = s; s = s.replace(LINK_AT_END, "").trim(); }
  return s;
}

/** The noun phrase directly before the figure (see above), or "" when the figure stands on its own. */
const CLAUSE_BREAK = /\s*[,:;—–\/]\s*|\s+-\s+/u;

export function labelHead(label: string): string {
  let s = trimmedLabel(label);
  // A figure after a comma stands on its own: the comma ends the phrase before it ("Hospital & Surgical, 10% co-insurance, up to").
  if (/[,;]$/.test(s) || !s) return "";
  // Qualifiers and dates never decide ("Annual limit after deductible", "Fund value as at 30 Sep 2026").
  // Taken off the last clause only, so "per person" or "for each member" before a colon never takes the clause after it.
  const lastClause = (t: string) => t.split(CLAUSE_BREAK).pop() ?? "";
  if (lastClause(s.replace(QUALIFIER, "").replace(WHEN, "")).trim() === "" || !/[,:;—–\/]|\s-\s/.test(s)) s = s.replace(QUALIFIER, "").replace(WHEN, "");
  else { const cut = s.length - lastClause(s).length; s = s.slice(0, cut) + lastClause(s).replace(QUALIFIER, "").replace(WHEN, ""); }
  s = s.replace(/[\s,:;—–\/-]+$/u, "").trim();
  // The last clause: after the last separator, or after an earlier figure on the same row ("Life Cover S$500,000 Premium").
  const clauses = s.split(/\s*[,:;—–\/]\s*|\s+-\s+|\s*(?:[A-Z]{1,3}\$|(?:(?<![A-Za-z])|(?<=[a-z])(?=[A-Z]{2,3}\s?\d))(?:RM|Rp\.?)|€|£)?\s?\d[\d.,'’ ]*\s?(?:%|€|£)?\s+/u);
  return (clauses.pop() ?? "").trim();
}

/**
 * A premium, waiver, contribution, value or share word INSIDE the head, with a cover word after it ("Waiver of premium
 * benefit", "Premium waiver cover", "Fund value benefit", "Excess Waiver Benefit"): the figure may be the premium it waives
 * or the value it holds, so the line stays but its amount is withheld. A plan tier ("Premium Plan", "Premium ward",
 * "Contribution Takaful Plan") is a product's name, not a premium. Loans and fees decide only at the head's end, since a
 * mortgage cover's sum is the "outstanding loan balance covered".
 */
const HOLDS_NOT_A_SUM = new RegExp([
  String.raw`\bpremi(?:um|ums|a)?\b(?!\s+(?:plans?|tiers?|class|wards?|rooms?|edition|option|package|series|shield|saver|select|gold|platinum|version)\b)`,
  String.raw`\bcontributions?\b(?!\s+(?:takaful|plans?)\b)`, String.raw`\bcaruman\b|\biuran\b|\bcotisations?\b|prämie|\bbeitr[aä]g|保费|保費`,
  String.raw`\bwaiver\b|\bpayor\b|\bpayer\s+benefit\b|払込免除|保费豁免|保費豁免`,
  String.raw`\b(?:fund|surrender|cash|account|policy|units?|investment)\s+values?\b|\bnilai\s+(?:tunai|serahan|dana|akaun|penyerahan)\b|\bvaleur\s+de\s+rachat\b|r[uü]ckkaufswert|现金价值|現金價值`,
  String.raw`\bdeductibles?\b|\bexcess\b|\bco-?(?:payments?|pay|insurance)\b|\bfranchise\b|selbstbeteiligung|selbstbehalt`,
].join("|"), "iu");
/** Who in the household pays a share: adults, children, you, members, the insured, spouses, dependants, employees. Never
 * the insurer ("we pay", "the plan pays", "death benefit paid": Critic and TE2 on PR 1092). */
const PAYER = String.raw`(?:adults?|children|child|kids?|you|members?|(?:the\s+)?insured(?:\s+persons?)?|policy\s*holders?|spouses?|partners?|dependants?|dependents?|employees?|patients?|each\s+person)`;
// Between the payer and the verb only "of <group>" ("Spouses of employees pay") or a helper word: never another subject
// ("If you are admitted we pay", "For members the insurer pays"; TE2 on PR 1092).
const PAYS_HEAD = new RegExp(String.raw`\b${PAYER}(?:\s+of\s+${PAYER})?(?:\s+(?:only|also|each|must|will|shall|may|then|still|always|usually|themselves|yourself))*\s+(?:pays?|contributes?)(?:\s+(?:a|an|the|up\s+to))?$`, "iu");
const PAYER_GROUP = new RegExp(String.raw`^${PAYER}$`, "iu");
const SHARE_FIRST = /^(?:deductibles?|excess(?:es)?|co-?(?:payments?|pays?|insurance)|gap\s+payments?)\s*[:\-–—]/iu;
const SHARE_ON_LINE = /\b(?:deductibles?|excess(?:es)?|co-?(?:payments?|pays?|insurance)|gap\s+payments?|franchise)\b|selbstbeteiligung|selbstbehalt/iu;
/** The printed line the label is on: from the start of its line to its end. */
function figureLine(evidenceText: string | null | undefined, label: string): string {
  const text = String(evidenceText ?? "");
  const at = text.indexOf(label);
  if (at < 0) return label;
  const start = text.lastIndexOf("\n", at) + 1, end = text.indexOf("\n", at);
  return text.slice(start, end < 0 ? undefined : end);
}
/** A share of a bill that is said not to apply ("no excess", "nil deductible", "zero co-payment", "without excess"). */
const NO_SHARE = /\b(?:no|nil|zero|without)\s+(?:deductibles?|excess(?:es)?|co-?(?:payments?|pays?|insurance)|gap\s+payments?)\b/iu;
/** A value term, then "of the policy/plan" ("Surrender value of the policy"): still the value. */
const OF_THE_POLICY = /\s+of\s+(?:the|this|your)\s+(?:policy|plan|contract|certificate)$/i;

export type BenefitSumKind = "sum" | "not_a_sum" | "withhold";

/**
 * "not_a_sum": the line's own label names a premium, waiver, value, loan, fee, tax or share, so it is no cover at all.
 * "withhold": the line is a cover, but its figure may be something else (see HOLDS_NOT_A_SUM), so it shows no figure.
 * "sum": the figure is the cover's sum. Anything doubtful is kept as a cover, never dropped on a guess.
 */
export function benefitSumKind(line: { evidenceText?: string | null; amount?: number | null }): BenefitSumKind {
  // A figure printed more than once on its line is read at every place: if any place names it a premium, value or share,
  // that decides, never the friendliest reading (TE2 round 63: "Choice PPO 1500 …: deductible US$1,500" stored 1,500).
  const labels = line.amount == null ? [labelWithoutFigure(line.evidenceText)] : lineLabels(line.evidenceText, line.amount);
  const kinds = labels.map((label) => labelKind(line, label));
  return kinds.includes("not_a_sum") ? "not_a_sum" : kinds.includes("withhold") ? "withhold" : "sum";
}

function labelKind(line: { evidenceText?: string | null; amount?: number | null }, label: string): BenefitSumKind {
  if (!label) return "sum";
  // A line with no figure that is a waiver of premium by its first words pays nothing out: it is no cover of the category
  // it is stored under, in any of the closed languages ("Waiver of Premium Rider (Critical Illness)", "Payor Benefit").
  if (line.amount == null && waiverOnly(label)) return "not_a_sum";
  const kind = kindOfLabel(label);
  // "Deductible waived for children; adults pay $1,000.", "Adults pay $1,000 excess": the figure is what someone pays as
  // their share, named elsewhere on its line, never the cover's sum (TE2 on PR 1089). Shown as a cover with no figure.
  // "Excess: adults $750, children nil": the share's label opens the row and names who pays it (TE2 on PR 1092).
  if (kind === "sum" && line.amount != null && (PAYS_HEAD.test(labelHead(label)) && SHARE_ON_LINE.test(figureLine(line.evidenceText, label))
    || PAYER_GROUP.test(labelHead(label)) && SHARE_FIRST.test(trimmedLabel(label)))) return "withhold";
  // Strict (coordinator, 31 Oct): a not-a-sum term ANYWHERE inside a bracket ("Death Benefit (Premium Waiver)",
  // "身故保险金（保费豁免）", "(Excess: S$100)", "(excluding premium waiver)") means the line keeps its cover but shows no
  // figure. No exemptions: not for a figure of its own, not for a negation, not for a plan tier. Withholding never
  // overpays; real sums this withholds are won back later with closed lists.
  return kind === "sum" && bracketNamesNotASum(label) ? "withhold" : kind;
}

const BRACKETED = /\(([^()]*)\)|\[([^\[\]]*)\]|（([^（）]*)）|［([^［］]*)］|【([^【】]*)】/gu;
/** The closed not-a-sum list, matched anywhere in a bracket with no exemptions, plus "payor" and Chinese/Japanese forms. */
const IN_BRACKET_NOT_A_SUM = new RegExp("(?:" + [...NOT_A_SUM_TERM, String.raw`\bpayor`, String.raw`\bpayer\s+benefit`, "豁免", "保険料", "払込免除"].join("|") + ")", "iu");
function bracketNamesNotASum(label: string): boolean {
  for (const m of label.matchAll(BRACKETED)) {
    const note = m.slice(1).find((g) => g != null) ?? "";
    if (IN_BRACKET_NOT_A_SUM.test(note)) return true;
  }
  return false;
}

function lastAlternative(alternatives: string[]): string {
  return (alternatives.pop() ?? "").replace(/[.\s]+$/, "").replace(OF_THE_POLICY, "");
}

/** The line is no cover because its label ends on the person's own share of a bill ("Deductible US$1,500", "OOP max US$6,000").
 * Also read by the chat (lib/simple-chat/verify.ts), so a share is never shown there as what the plan pays. */
export function shareOfBill(line: { evidenceText?: string | null; amount?: number | null }): boolean {
  if (benefitSumKind(line) !== "not_a_sum") return false;
  const labels = line.amount == null ? [labelWithoutFigure(line.evidenceText)] : lineLabels(line.evidenceText, line.amount);
  return labels.some((label) => {
    if (labelKind(line, label) !== "not_a_sum") return false;
    const head = labelHead(label);
    return !!head && ENDS_ON_SHARE.test(lastAlternative(head.split(/\s+(?:or|atau|ou|oder)\s+|或/iu)));
  });
}

function kindOfLabel(label: string): BenefitSumKind {
  const head = labelHead(label);
  if (!head) {
    // A figure on its own after a comma belongs to the row's first words: a share or premium named there withholds it
    // ("Co-insurance 10%, capped at S$3,000"); a cover named there keeps it ("Hospital & Surgical, 10% co-insurance, up to").
    const first = trimmedLabel(label).split(/\s*[,;:—–]\s*/u)[0] ?? "";
    return new RegExp("^(?:" + HOLDS_NOT_A_SUM.source + ")", "iu").test(first.trim()) ? "withhold" : "sum";
  }
  if (EXCESS_COVER.test(head) || RETURN_OF_PREMIUM.test(head)) return "sum";
  // "No excess for dependants", "Dependants pay no excess", "nil deductible": no share is charged, so the line is about the
  // cover, never the person's share of a bill; its figure (if any) is withheld (TE2 round 59 #1: a hospital cover was hidden).
  if (NO_SHARE.test(head)) return "withhold";
  const alternatives = head.split(/\s+(?:or|atau|ou|oder)\s+|或/iu);
  const last = lastAlternative(alternatives);
  const ends = ENDS_NOT_A_SUM.test(last);
  // A sum named as the other choice ("higher of sum assured or fund value"): the cover stays, the figure is withheld.
  if (alternatives.some((a) => NAMES_A_SUM.test(a))) return ends || HOLDS_NOT_A_SUM.test(last) ? "withhold" : "sum";
  if (ends) return "not_a_sum";
  return HOLDS_NOT_A_SUM.test(last) ? "withhold" : "sum";
}

/** True when the line is no cover at all (see benefitSumKind). */
export function notABenefitSum(line: { evidenceText?: string | null; amount?: number | null }): boolean {
  return benefitSumKind(line) === "not_a_sum";
}

/** What a zero may mean instead of "pays nothing": the person's share, the price of an extra, what has been used, a debt. */
const OTHER_ZERO = /\b(?:you|your|pays?|paid|payable|member|patient|co-?pay\w*|co-?insurance|contributions?|out[\s-]?of[\s-]?pocket|responsib\w*|gap|excess|deductibles?|shares?|charges?|fees?|costs?|bills?|prices?|premiums?|cashless|panel|optional|add-?ons?|included|extra|used|utili[sz]ed|claim(?:s|ed)|to\s+date|accumulated|balance|remaining|left|loans?|outstanding|waiv\w*)\b/iu;
/** The figure is said to be the most, or the sum, the plan pays. */
const IS_THE_LIMIT = /\b(?:limits?|sum\s+(?:insured|assured)|maximum(?:\s+benefit)?|benefit\s+amount|we\s+pay|plan\s+pays|insurer\s+pays)\b/iu;
/** A column that is nothing but the plan's own limit; "Benefits and limits" is only a table's title. */
const LIMIT_COLUMN = /^(?:(?:benefit|cover(?:age)?|maximum|annual|policy|overall)\s+)*(?:limits?|sum\s+(?:insured|assured)|benefit\s+amount)(?:\s*\((?:S\$|SGD|\p{Sc}|[A-Z]{3})\))?$/iu;
const ZERO_SUM = /^(?<label>[^\d%\n]*?)[\s:\t–—-]+(?<upTo>up\s+to\s+)?(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}|RM)\s?0(?:\.0{1,2})?(?:\s+(?:a|an|per|each|every)\s+[\p{L} ]{3,24})?\s*[.]?$/iu;
/** A line that prints a zero as the most a benefit pays ("Dialysis limit: S$0", "Maternity: up to S$0"): it is not shown as cover held
 * (TE2 round 186). A bare "Specialist visit: $0" is as often what the person pays, so only words that make the figure the
 * plan's own limit, in the line or as the row's whole `heading`, count; otherwise the cover stays (Critic on #1553). Pure. */
export function paysNothing(evidenceText: string | null | undefined, amount: number | null | undefined, heading?: string | null): boolean {
  const m = amount === 0 ? ZERO_SUM.exec((evidenceText ?? "").normalize("NFKC").trim())?.groups : undefined, above = heading ?? "";
  if (!m || !/\p{L}{3}/u.test(m.label)) return false;
  if (OTHER_ZERO.test(above) || OTHER_ZERO.test(m.label.replace(/\b(?:we|plan|insurer)\s+pays?\b/giu, " "))) return false;
  return LIMIT_COLUMN.test(above.trim()) || !!m.upTo || IS_THE_LIMIT.test(m.label);
}

/**
 * For a reader of stored lines: null when the line is no cover (leave it out), else the line with its amount withheld
 * when the figure may not be the cover's sum. The amount keeps the reader's own type (text from SQL, or a number).
 */
export function asBenefitLine<T extends { amount: string | number | null }>(row: T, evidenceText: string | null | undefined): T | null {
  const kind = benefitSumKind({ evidenceText, amount: row.amount == null ? null : Number(row.amount) });
  if (kind === "not_a_sum" || paysNothing(evidenceText, row.amount == null || row.amount === "" ? null : Number(row.amount))) return null;
  return kind === "withhold" ? { ...row, amount: null } : row;
}

/**
 * asBenefitLine over one person's stored lines. A share of a bill stored under a cover ("Family medical: deductible US$1,500;
 * OOP US$6,000" under Hospitalisation) says that cover is held: when it is the only line its document gives that cover, it
 * stays as the cover with no figure, so the plan is never shown as no cover (TE2 round 63). Its figure is never shown.
 * Lines are grouped by person, document and stored category; a row without one groups on what it has.
 */
export function asBenefitLines<T extends { amount: string | number | null; policy_id?: string | null; category?: string | null; family_member_id?: string | null }>(
  rows: T[], evidenceOf: (row: T) => string | null | undefined,
): T[] {
  const key = (r: T) => `${r.family_member_id ?? ""}|${r.policy_id ?? ""}|${r.category ?? ""}`;
  const kept = rows.map((r) => asBenefitLine(r, evidenceOf(r)));
  const covered = new Set(rows.filter((_, i) => kept[i]).map(key));
  const out: T[] = [];
  rows.forEach((r, i) => {
    const line = kept[i];
    if (line) { out.push(line); return; }
    const k = key(r);
    if (covered.has(k) || !shareOfBill({ evidenceText: evidenceOf(r), amount: r.amount == null ? null : Number(r.amount) })) return;
    covered.add(k);
    out.push({ ...r, amount: null });
  });
  return out;
}
