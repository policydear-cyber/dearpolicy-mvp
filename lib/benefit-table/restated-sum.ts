import { PERIODIC_CATEGORIES, linePaysOver, linePeriodWords, printedLinePeriod } from "@/lib/coverage/line-period";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { periodWords, shortFigure, splitRowDetail, type SummaryRow } from "@/lib/benefit-table/headline";

/** Words that only say "this is the sum insured": a row named with nothing else adds no benefit to the cover's card. */
const SUM_WORDS = new Set(["sum", "insured", "assured", "amount", "benefit", "for", "the", "of", "on", "and", "basic", "plan", "cover", "coverage"]);
const words = (text: string | null | undefined) => (text ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

type Source = { documentId: string; page: number };
type CoverLike = { product: string; cover: string; plan: string | null; sumInsured: number | null; currency: string | null; source: Source };
type RowLike = SummaryRow & { source: Source };

/** Whether a cover's only benefit row restates the sum insured its card already shows: the same amount in the same
 * currency, printed on the same page of the same document, paid as a plain amount with no period, share, qualifier or
 * day limit, under a name that, beside the person's name and "sum insured" words, names exactly the cover ("Critical Illness -
 * Sum Insured for <person>" under a Critical Illness card), or nothing else. Coverage then shows the figure once, on the card (new-household
 * score round 14: a new household read the two as two amounts). Any other word in the name ("Death Benefit" under a plan
 * named for something else), a name of one part of the cover ("Death" under "Death and TPD"), any difference in figure, page or document, or a second row keeps the row. No figure is
 * ever hidden: the one this drops is the card's own. */
export function restatesSum(cover: CoverLike, rows: RowLike[], person: string): boolean {
  if (rows.length !== 1 || cover.sumInsured == null) return false;
  const r = rows[0];
  // A period is kept only with a limit the card then says in full ("Up to S$100,000 a year", sumLimitPeriod; TE2 round 43 #2):
  // a plain amount with a period ("S$500 a month") is an income, never the sum insured.
  if (r.figure.kind !== "printed" || (r.figure.period && r.figure.unit !== "up_to")) return false;
  // A plain amount, or a limit the row prints "up to" (a hospital plan's one limit): the card then says "Up to" too
  // (sumUpTo). A limit Coverage shows without "Up to" (an own share: a deductible) is never folded.
  const plain = r.pays === "amount" && r.figure.unit === "lump_sum";
  const upTo = r.pays === "up_to" && r.figure.unit === "up_to" && shortFigure(r).text.startsWith("Up to ");
  if (!plain && !upTo) return false;
  if (r.figure.amount !== cover.sumInsured || (r.figure.currency ?? null) !== (cover.currency ?? null)) return false;
  if (r.source.documentId !== cover.source.documentId || r.source.page !== cover.source.page) return false;
  if (r.qualifier || r.fromDay != null || r.maxDays != null || r.valueAt || r.percent != null || r.base || r.combinedLimit || r.coverEnded || r.notInForce) return false;
  // Its conditions ("A waiting period of 90 days applies") are the sum's own: Coverage shows them under the card's figure
  // instead (sumConditions), so a row that differs only by them is still the same figure said twice (round 15).
  if (shortFigure(r).note) return false;
  // What the row names beyond "sum insured" words and the person's name must be exactly what the cover names: a row that
  // names one part of a cover of several ("Death" under "Death and TPD") says the figure pays for that part only, so it
  // stays (Test engineer on #885). Nothing but sum words ("Sum Insured") names the whole cover.
  const person_ = new Set(words(person));
  const content = (text: string) => new Set(words(text).filter((w) => !SUM_WORDS.has(w) && !person_.has(w)));
  const name = words(r.benefit), named = content(r.benefit), own = content(cover.cover);
  const same = named.size === own.size && [...named].every((w) => own.has(w));
  return name.length > 0 && (named.size === 0 || same);
}

/** The conditions of a row that restatesSum folds into its card, short ones as one line and long ones whole, so the card
 * says every word the row said (round 15: "A waiting period of 90 days applies" stays, under the card's figure). */
export function sumConditions(row: SummaryRow): { line: string; long: string[] } {
  return splitRowDetail(row);
}

/** Whether the card's sum insured stands for a row restatesSum folds that prints the figure as a limit ("Up to S$25,000"):
 * the card then shows "Up to" before it, so the one line says every word the row said (TE2 round 40 #4). */
export function sumUpTo(cover: CoverLike, rows: RowLike[], person: string): boolean {
  return restatesSum(cover, rows, person) && rows[0].figure.kind === "printed" && rows[0].figure.unit === "up_to";
}

/** The period a folded limit row printed ("a year"), said after the card's "Up to" figure so the card keeps every word the
 * row said (TE2 round 43 #2: "S$100,000" on the card above "Up to S$100,000 a year" read as a lump sum). Null otherwise. */
export function sumLimitPeriod(cover: CoverLike, rows: RowLike[], person: string): string | null {
  if (!sumUpTo(cover, rows, person)) return null;
  const f = rows[0].figure;
  return f.kind === "printed" && f.period ? periodWords(f.period) : null;
}

// "Retirement Income Plan | S$200,000 | Monthly | S$95.00", whatever stands between the columns: the word is how often the next
// amount is paid. Not where that amount has a period of its own, or is a term, a count or a date ("monthly S$10,200 yearly").
const PREMIUM_COLUMN = /\d[\s|]*\b(?:weekly|monthly|yearly|annual(?:ly)?)\b[\s|]*(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\b|RM)?\s*\d[\d,]*(?:\.\d+)?(?![\d,/-]|\.\d)(?![\s|]*(?:per\b|an?\b|each\b|every\b|\/|weekly|monthly|yearly|annual|years?\b|yrs?\b|months?\b|mths?\b|payments?\b|instal?ments?\b|times\b|in\s+total\b))/iu;
// Paid over and over by its nature, or named so on the line. "Mortgage Protection S$200,000 Monthly" is a premium's column.
const INCOME_LINE = /\b(?:income|annuity|pension)\b/iu;
// Long-term care that is paid over and over says so in words ("Monthly care benefit: S$600", "S$600 per month"). A lone
// "Monthly" column beside its sum is how often the premium is paid.
const PAID_CARE = /\b(?:daily|weekly|monthly)\s+(?:\p{L}[\p{L}-]*\s+){0,3}(?:benefit|payouts?|cash)\b(?!\s+premium)|\b(?:per|an?|each|every)\s+(?:day|week|month)\b/iu;
const isPaidCare = (cover: string, line: string) => normalizeCoverageCategory(cover) === "Long-term Care" && PAID_CARE.test(line);
/** The period the cover's own line prints beside its sum ("Annuity income: S$850.00 per month for life"), as words, or null.
 * Only for an income: any other cover is one sum, and a period on its line is how often the premium is paid (Critic on #1498). */
export function incomePeriod(cover: { cover: string; sumInsured: number | null; currency?: string | null; source: { excerpt?: string } & Partial<Source> }, rows: readonly (RowLike & { source: { excerpt?: string } })[] = []): string | null {
  return ownLinePeriod(cover) ?? rowPeriod(cover, rows);
}
/** The row read from the very line the card's figure was ("Monthly benefit: S$3,000 while you cannot work"), with a period:
 * the card says it too, never a bare "S$3,000" (TE2 round 171). Another line's period is never lent ("Health screening S$200
 * per year" under hospital cash, Critic on #1525). Every row of that line must agree. */
function rowPeriod(cover: { cover: string; sumInsured: number | null; currency?: string | null; source: { excerpt?: string } & Partial<Source> }, rows: readonly (RowLike & { source: { excerpt?: string } })[]): string | null {
  if (cover.sumInsured == null || !PERIODIC_CATEGORIES.has(normalizeCoverageCategory(cover.cover))) return null;
  const line = (s: { excerpt?: string }) => (s.excerpt ?? "").replace(/\s+/g, " ").trim(), own = line(cover.source);
  if (!own || !linePaysOver(own, cover.sumInsured)) return null;
  const same = rows.flatMap((r) => r.figure.kind === "printed" && r.figure.amount === cover.sumInsured && (r.figure.currency ?? null) === (cover.currency ?? null)
    && r.source.documentId === cover.source.documentId && r.source.page === cover.source.page && line(r.source) === own ? [r.figure.unit === "up_to" || r.figure.most || r.percent != null || r.qualifier || r.perUnit || r.coverEnded || r.notInForce ? null : r.figure.period ?? (r.figure.unit === "per_day" ? "day" : null)] : []);
  // A yearly figure on an income's line is most often a cap or a premium.
  return same.length && same[0] && /^(?:day|week|month)$/.test(same[0]) && new Set(same).size === 1 ? periodWords(same[0]) : null;
}
function ownLinePeriod(cover: { cover: string; sumInsured: number | null; source: { excerpt?: string } }): string | null {
  const line = cover.source.excerpt ?? "";
  if (cover.sumInsured == null || !(PERIODIC_CATEGORIES.has(normalizeCoverageCategory(cover.cover)) || INCOME_LINE.test(line) || isPaidCare(cover.cover, line))) return null;
  if (!PERIODIC_CATEGORIES.has(normalizeCoverageCategory(cover.cover)) && PREMIUM_COLUMN.test(line)) return null;
  return linePeriodWords(printedLinePeriod(line, cover.sumInsured, !isPaidCare(cover.cover, line))) || null;
}

/** A card with several rows whose sum insured was read from the very line one of its rows prints as a limit ("Hospital and
 * surgical: Up to HK$500,000 a year"): the card's figure is that limit, so its head says "Up to" and the period too, and a
 * bare "HK$500,000" never reads like a lump sum (TE2 on #999). Only for exactly one shown row, from the same page and printed
 * line as the cover's sum, in the same amount and currency, paid "up to" and shown with "Up to". Null otherwise. */
export function headLimit(cover: CoverLike & { source: Source & { excerpt?: string } }, rows: (RowLike & { source: Source & { excerpt?: string } })[]): { period: string | null } | null {
  if (cover.sumInsured == null || rows.length < 2) return null;
  const line = (s: { excerpt?: string }) => (s.excerpt ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const own = line(cover.source);
  if (!own) return null;
  const hits = rows.filter((r) => r.figure.kind === "printed" && r.figure.amount === cover.sumInsured && (r.figure.currency ?? null) === (cover.currency ?? null)
    && r.pays === "up_to" && r.figure.unit === "up_to" && shortFigure(r).text.startsWith("Up to ")
    && r.source.documentId === cover.source.documentId && r.source.page === cover.source.page && line(r.source) === own
    // A limit that is itself conditioned (per condition, for 30 days, in a private hospital, a share) is never the card's
    // plain limit: the head stays bare (Critic #1003).
    && !r.perUnit && !r.qualifier && r.fromDay == null && r.maxDays == null && !r.valueAt && r.percent == null && !r.base && !r.combinedLimit && !r.coverEnded && !r.notInForce);
  if (hits.length !== 1) return null;
  const f = hits[0].figure;
  return { period: f.kind === "printed" && f.period ? periodWords(f.period) : null };
}
