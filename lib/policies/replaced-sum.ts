/** A schedule's sum that a later endorsement of the policy set anew. Coverage shows the new sum alone; the Schedule page lists
 * what each paper prints, so the old S$100,000 stood there beside the new S$150,000 with no word of which counts (follow-up
 * to TE2 round 189 #1). The same rule decides both (lib/benefit-table/assemble.ts, earlierSchedules marked `amended`). Pure. */
import type { BenefitTable } from "@/lib/benefit-table/assemble";
import { printedDay } from "@/lib/benefit-table/dates";
import { isoDateWords } from "@/lib/format/detail-date";
import { formatMoney } from "@/lib/format/currency";
import { normalizeCoverageCategory } from "@/lib/insurance";

export type ReplacedSum = { personId: string; documentId: string; kind: string; sum: number; words: string };
export function replacedSums(people: BenefitTable["people"]): ReplacedSum[] {
  return people.flatMap((p) => p.covers.flatMap((c) => (c.earlierSchedules ?? []).flatMap((e) => {
    if (!e.amended || e.sumInsured == null || c.sumInsured == null || !c.currency || e.sumInsured === c.sumInsured) return [];
    const on = c.setsDeath?.on ? isoDateWords(new Date((printedDay(c.setsDeath.on) ?? NaN) * 86_400_000).toJSON()?.slice(0, 10)) : null;
    return [{ personId: p.id, documentId: e.documentId, kind: normalizeCoverageCategory(c.cover), sum: e.sumInsured,
      words: `This is the old sum. A later endorsement changed it to ${formatMoney(c.sumInsured, c.currency)}${on ? ` from ${on}` : ""}.` }];
  })));
}
/** What a stored row of that schedule says beside its amount, or null for any other row. */
export const replacedSumWords = (sums: readonly ReplacedSum[], row: { policyId: string; benefit: string; value: number | null }): string | null =>
  sums.find((s) => s.documentId === row.policyId && row.value != null && Math.abs(s.sum - row.value) < 0.005 && s.kind === normalizeCoverageCategory(row.benefit))?.words ?? null;
