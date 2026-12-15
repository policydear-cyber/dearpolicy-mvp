import { shortFigure, splitRowDetail, type SummaryRow } from "@/lib/benefit-table/headline";

/** Words that only say "this is the sum insured": a row named with nothing else adds no benefit to the cover's card. */
const SUM_WORDS = new Set(["sum", "insured", "assured", "amount", "benefit", "for", "the", "of", "on", "and", "basic", "plan", "cover", "coverage"]);
const words = (text: string | null | undefined) => (text ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

type Source = { documentId: string; page: number };
type CoverLike = { product: string; cover: string; plan: string | null; sumInsured: number | null; currency: string | null; source: Source };
type RowLike = SummaryRow & { source: Source };

/** Whether a cover's only benefit row restates the sum insured its card already shows: the same amount in the same
 * currency, printed on the same page of the same document, paid as a plain amount with no condition, period, share or
 * detail, under a name made only of the cover's own words, the person's name and "sum insured" words ("Critical Illness -
 * Sum Insured for <person>" under a Critical Illness card). Coverage then shows the figure once, on the card (new-household
 * score round 14: a new household read the two as two amounts). Any other word in the name ("Death Benefit" under a plan
 * named for something else), any difference in figure, page or document, or a second row keeps the row. No figure is
 * ever hidden: the one this drops is the card's own. */
export function restatesSum(cover: CoverLike, rows: RowLike[], person: string): boolean {
  if (rows.length !== 1 || cover.sumInsured == null) return false;
  const r = rows[0];
  if (r.pays !== "amount" || r.figure.kind !== "printed" || r.figure.unit !== "lump_sum" || r.figure.period) return false;
  if (r.figure.amount !== cover.sumInsured || (r.figure.currency ?? null) !== (cover.currency ?? null)) return false;
  if (r.source.documentId !== cover.source.documentId || r.source.page !== cover.source.page) return false;
  if (r.qualifier || r.fromDay != null || r.maxDays != null || r.valueAt || r.percent != null || r.base || r.combinedLimit || r.coverEnded || r.notInForce) return false;
  const split = splitRowDetail(r);
  if (split.line || split.long.length || shortFigure(r).note) return false;
  const own = new Set([...words(cover.product), ...words(cover.cover), ...words(cover.plan), ...words(person)]);
  const name = words(r.benefit);
  return name.length > 0 && name.every((w) => own.has(w) || SUM_WORDS.has(w));
}
