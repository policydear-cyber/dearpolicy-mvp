import { periodWords, type SummaryRow } from "@/lib/benefit-table/headline";

/** A name that says premium... */
const PREMIUM = /\bpremiums?\b/i;
/** ...as the premium charged: premium is the last word ("Annual Premium", "Rider premium"), or the name says it is
 * payable, paid, due or by mode ("Critical Illness premium payable each month"). "Premium" as a plan tier or ward class
 * ("Premium Ward", "Hospital Cash (Premium plan)", "Maternity (Premium)") is never this (Test engineer D2 and LOW on #900). */
const CHARGED = /(?<!\(\s*)\bpremiums?\s*[.:]*\s*$|\b(?:payable|paid|due|annual(?:ly)?|monthly|yearly|quarterly|half[\s-]?yearly|modal|instal+ments?|per\s+(?:month|year|annum|quarter)|each\s+(?:month|year|quarter)|a\s+(?:month|year))\b/i;
/** A tier, ward, limit, sum, term or cap named "premium" is a benefit or a rule, not the premium charged (Critic LOW on #900). */
const TIER = /\b(?:ward|class|room|plan|tier|package|limit|sum|cash|accommodation|hospital\w*|outpatient|treatment|board|bed|term|period|cap|maximum|max|\d+\s*(?:years?|months?))\b/i;
/** ...and so is a row that pays a premium back or waives it ("Waiver of Premium", "Return of Premium", "Premium Refund",
 * "premiums paid back", "premium holiday", "Premium Payor Benefit", "Premium Reimbursement"; Critic LOW on #900: any
 * row named a benefit stays one). */
const PAYS_BACK = /\b(?:waiv\w*|refund\w*|return\w*|rebate\w*|back|bonus\w*|reinstat\w*|holiday|paid[\s-]+up|surrender\w*|cash\s+value|death|tpd|benefits?|payor|payer|reimburs\w*|relief|credit\w*|guarantee\w*|protect\w*)\b/i;

const NOT_THE_CHARGE = /\bpaid\b|\bto[\s-]+date\b|\b(?:accumulated|cumulative|ytd|year[\s-]+to[\s-]+date|lifetime|overpaid|excess|advance|unpaid|outstanding|arrears|loans?|projected|future|estimated|illustrated|discounts?|gst|tax(?:es)?|levy|stamp\s+duty|balance|allocated|invested|value\s+of|due\s+date)\b/i;

type Source = { documentId: string; page: number };

/** Whether a benefit-table row is the premium the policy charges, not something it pays: its name says premium and
 * nothing that pays one back, and it carries a printed amount. Coverage shows it as a quiet line on the card, never as
 * one of the cover's benefits (new-household score round 18: "1 cover · 2 benefits", the second being "Critical Illness
 * premium payable each month S$55 a month", which also kept the card's sum insured showing twice). The figure itself is
 * never hidden unless the card already shows that same premium from the same page. */
export function isPremiumRow(r: Pick<SummaryRow, "benefit" | "pays" | "figure">): boolean {
  // Read with any pays a printed premium can carry: "amount", or "per_period" for "S$55 a month" (Test engineer D1 on #900).
  if (r.pays === "as_charged" || r.pays === "not_covered") return false;
  // A premium the reading stored as a plain value with no period ("Basic Premium 399.24" under a "Monthly ($)" heading) is
  // still the premium charged, never a benefit of the cover (stored readings, 25 Dec). Not a running total the page prints
  // ("Total premiums paid to date"), and not a value as at a date: those stay as they were.
  // Nor a total so far, a balance, a part of the premium or one not charged yet ("Accumulated premium", "Overpaid premium",
  // "GST on premium", "Projected premium"; Critic LOW on #1415): as a bare value those are not the premium charged.
  if (r.figure.kind === "value" ? r.figure.asOf != null || NOT_THE_CHARGE.test(r.benefit) : r.figure.kind !== "printed") return false;
  if (charged(r.benefit)) return true;
  // "Instalment Premium - Comprehensive Critical Illness Benefit": the premium named first, then the cover it is for. The
  // cover's own word "Benefit" does not make the row a payout (Live tester 16 Dec on #900: it stayed a benefit beside the
  // card's same premium). Only the part before the dash is read as the premium; the part after must name a cover with no
  // other benefit word (death, waiver, refund, tier, cash... keep the row a benefit as before).
  const m = /^(.+?)\s+[-\u2013\u2014]\s+(.+)$/.exec(r.benefit);
  if (!m) return false;
  const forCover = m[2].replace(/\bbenefits?\b/gi, " ").trim();
  return charged(m[1]) && /\w/.test(forCover) && !PREMIUM.test(forCover) && !TIER.test(forCover) && !PAYS_BACK.test(forCover);
}

function charged(name: string): boolean {
  return PREMIUM.test(name) && CHARGED.test(name) && !TIER.test(name) && !PAYS_BACK.test(name);
}

/** A section that holds the policy's own fees: "Fees and Charges Provisions: Policy Fee". */
const CHARGE_SECTION = /^(?:policy\s+|plan\s+)?(?:fees?\s*(?:and|&|\/)\s*charges?|charges?\s*(?:and|&|\/)\s*fees?)(?:\s+(?:provisions?|section|table))?(?:\s*[:\u2013\u2014-]\s*.+)?$/i;
const BEFORE = String.raw`^(?:(?:the|total|monthly|annual|yearly|initial|full|partial|first\s+policy\s+year\s+reduction\s+of(?:\s+the)?)\s+)*`;
const AFTER = String.raw`(?:\s+(?:to[\s-]date|rate|factors?|reduction|for\s+(?:this|the|your)\s+(?:plan|policy)))?(?:,\s*policy\s+years?\s+[\d\s\u2013\u2014-]+)?$`;
/** Charges only an insurance policy takes, by their whole name. */
const POLICY_CHARGE = new RegExp(String.raw`${BEFORE}(?:(?:policy\s+fees?|(?:premium\s+holiday|(?:early\s+)?surrender|benefit|fund\s+management|mortality)\s+(?:fees?|charges?))|costs?\s+of\s+insurance|bid[\s-]+offer\s+spread|(?:premium\s+)?allocation\s+charges?|distribution\s+costs?)${AFTER}`, "i");
/** Charges an airline, a bank or a landlord takes too: the policy's own only under its fees heading, or when the quote ties
 * them to the policy. */
const ANY_CHARGE = new RegExp(String.raw`${BEFORE}(?:(?:plan|(?:account\s+)?maintenance|account|administration|admin|management|(?:fund\s+)?switching|premium|(?:partial\s+)?withdrawal|insurance|(?:policy\s+)?reinstatement)\s+(?:fees?|charges?)|early\s+withdrawal\s+(?:fees?|charges?|penalty)|stamp\s+dut(?:y|ies))${AFTER}`, "i");
const TIED = /\b(?:charged|deducted|levied|imposed|payable|taken)\s+(?:\w+\s+){0,2}?(?:to|from|on|against|out\s+of|under|by\s+cancelling)\s+(?:your|the|this|each)\s+(?:policy|plan|policy\s+account|units?|fund|premiums?|policy\s+value|account\s+value)\b|\bdeducted\s+(?:each\s+month|every\s+month|monthly)\b/i;
/** The policy pays it, gives it back or limits it, or somebody else takes it: a benefit, or not ours to say. */
const NOT_OURS = /\b(?:reimburs\w*|refund\w*|we\s+(?:will\s+|shall\s+)?(?:pay|cover)|waiv\w*|covers?|covered|insured\s+for|up\s+to|as\s+charged|maximum|limit\w*|charged\s+by|(?:payable|paid)\s+(?:to|by\s+us)|(?:levied|imposed)\s+by)\b/i;
/** The part of the premium that pays for one cover: "Waiver of Premium on TPD Benefit included in monthly premium", from
 * "... the premiums payable for Waiver of Premium on TPD Benefit of $3.99." The quote must price that same cover. */
const IN_PREMIUM = /^(.+?)\s+included\s+in\s+(?:the\s+|your\s+)?(?:total\s+)?(?:(?:monthly|annual|yearly|quarterly|basic|regular)\s+)?premiums?$/i;
const flat = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
function pricesPart(cover: string, quote: string): boolean {
  const q = flat(quote), c = flat(cover);
  return ["for ", "for the ", "of ", "of the "].some((w) => ["premium ", "premiums ", "premium payable ", "premiums payable "].some((p) => {
    const at = q.indexOf(p + w + c);
    return at >= 0 && /^\s*(?:of|is|:|=)\s*(?:[a-z]{0,3}\$|[a-z]{2,3}|[£€])?\s*\d/.test(q.slice(at + (p + w + c).length));
  }));
}

/** Whether a row is a fee, a charge or a part of the premium that the person pays, not something the policy pays them
 * (live check, 26 Dec: "Policy Fee S$5 a month", "Premium Holiday Charge S$50 a month" and "Waiver of Premium ... included
 * in monthly premium S$3.99" stood among a cover's benefits). In doubt it stays a benefit: a fee listed there is untidy, a
 * benefit listed as a charge misleads (Critic on #1563). */
export function isChargeRow(r: Pick<SummaryRow, "benefit" | "pays"> & { section?: string | null; source?: { excerpt?: string | null } | null }): boolean {
  const name = r.benefit.trim(), quote = r.source?.excerpt ?? "";
  if (r.pays === "not_covered") return false;
  const part = IN_PREMIUM.exec(name);
  if (part) return pricesPart(part[1], quote);
  if (NOT_OURS.test(quote) || NOT_OURS.test(name)) return false;
  return POLICY_CHARGE.test(name) || (ANY_CHARGE.test(name) && (CHARGE_SECTION.test((r.section ?? "").trim()) || TIED.test(quote)));
}

/** The card already says this premium: same amount, currency and page as its own premium line. */
export function premiumOnCard(r: Pick<SummaryRow, "figure"> & { source: Source },
  cover: { premium: number | null; premiumSource?: Source | null; source: Source }, currency: string | null): boolean {
  if (cover.premium == null || (r.figure.kind !== "printed" && r.figure.kind !== "value")) return false;
  const at = cover.premiumSource ?? cover.source;
  return r.figure.amount === cover.premium && (r.figure.currency ?? null) === (currency ?? null) && r.source.documentId === at.documentId && r.source.page === at.page;
}

/** The words a label uses for each period a premium figure can carry. */
const LABEL_PERIOD: Record<string, RegExp> = {
  month: /\b(?:monthly|(?:each|every|per|a)\s+month)\b/i,
  year: /\b(?:annual(?:ly)?|yearly|per\s+annum|(?:each|every|per|a)\s+year)\b|\bp\.\s?a\.(?!\w)/i,
  quarter: /\b(?:quarterly|(?:each|every|per|a)\s+quarter)\b/i,
  half_year: /\b(?:half[\s-]?yearly|semi[\s-]?annual(?:ly)?|(?:each|every|per|a)\s+half[\s-]?year)\b/i,
};

/** The premium line's figure, without its period words when the label already says that same period ("Critical Illness
 * premium payable each month: S$55", never "...each month: S$55 a month"; new-household score round 26). Only the same
 * period: a label naming another period, or none, keeps the figure's own words. */
export function premiumLineFigure(r: Pick<SummaryRow, "benefit" | "figure">, text: string): string {
  const f = r.figure;
  if (f.kind !== "printed" || f.unit !== "per_period" || !f.period) return text;
  const said = LABEL_PERIOD[f.period];
  if (!said || !said.test(r.benefit)) return text;
  // Another period named too ("monthly or yearly"): keep the figure's own words.
  if (Object.entries(LABEL_PERIOD).some(([k, re]) => k !== f.period && re.test(r.benefit))) return text;
  const words = " " + periodWords(f.period);
  return text.endsWith(words) ? text.slice(0, -words.length) : text;
}
