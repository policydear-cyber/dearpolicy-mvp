import type { SummaryRow } from "@/lib/benefit-table/headline";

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

type Source = { documentId: string; page: number };

/** Whether a benefit-table row is the premium the policy charges, not something it pays: its name says premium and
 * nothing that pays one back, and it carries a printed amount. Coverage shows it as a quiet line on the card, never as
 * one of the cover's benefits (new-household score round 18: "1 cover · 2 benefits", the second being "Critical Illness
 * premium payable each month S$55 a month", which also kept the card's sum insured showing twice). The figure itself is
 * never hidden unless the card already shows that same premium from the same page. */
export function isPremiumRow(r: Pick<SummaryRow, "benefit" | "pays" | "figure">): boolean {
  // Read with any pays a printed premium can carry: "amount", or "per_period" for "S$55 a month" (Test engineer D1 on #900).
  if (r.pays === "as_charged" || r.pays === "not_covered" || r.figure.kind !== "printed") return false;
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

/** The card already says this premium: same amount, currency and page as its own premium line. */
export function premiumOnCard(r: Pick<SummaryRow, "figure"> & { source: Source },
  cover: { premium: number | null; premiumSource?: Source | null; source: Source }, currency: string | null): boolean {
  if (cover.premium == null || r.figure.kind !== "printed") return false;
  const at = cover.premiumSource ?? cover.source;
  return r.figure.amount === cover.premium && (r.figure.currency ?? null) === (currency ?? null) && r.source.documentId === at.documentId && r.source.page === at.page;
}
