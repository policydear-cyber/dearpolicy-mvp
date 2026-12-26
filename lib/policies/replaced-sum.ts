/** A schedule's sum that a later endorsement of the policy set anew. Coverage shows the new sum alone; the Schedule page lists
 * what each paper prints, so the old S$100,000 stood there beside the new S$150,000 with no word of which counts (follow-up
 * to TE2 round 189 #1). The same rule decides both (lib/benefit-table/assemble.ts, earlierSchedules marked `amended`). Pure. */
import type { BenefitTable } from "@/lib/benefit-table/assemble";
import { printedDay } from "@/lib/benefit-table/dates";
import { isoDateWords } from "@/lib/format/detail-date";
import { formatMoney } from "@/lib/format/currency";
import { normalizeCoverageCategory } from "@/lib/insurance";

export type ReplacedSum = { personId: string; documentId: string; kind: string; cover: string; sum: number; words: string; othersKeepIt?: true };
/** `member`: the one person asked about. For the whole household, a sum the same paper still gives somebody else (a joint
 * schedule of which one person's sum was changed) is marked: its row is not called old, and it is still not that person's sum now. */
export function replacedSums(people: BenefitTable["people"], member?: string | null): ReplacedSum[] {
  const stillPrinted = (documentId: string, kind: string, sum: number) => people.some((p) => p.covers.some((c) => c.sumInsured === sum && normalizeCoverageCategory(c.cover) === kind
    && (c.source.documentId === documentId || (c.copyDocuments ?? []).some((d) => d.documentId === documentId))));
  return people.filter((p) => !member || p.id === member).flatMap((p) => p.covers.flatMap((c) => (c.earlierSchedules ?? []).flatMap((e) => {
    if (!e.amended || e.sumInsured == null || c.sumInsured == null || !c.currency || e.sumInsured === c.sumInsured) return [];
    const kind = normalizeCoverageCategory(c.cover);
    const othersKeepIt = !member && stillPrinted(e.documentId, kind, e.sumInsured);
    const on = c.setsDeath?.on ? isoDateWords(new Date((printedDay(c.setsDeath.on) ?? NaN) * 86_400_000).toJSON()?.slice(0, 10)) : null;
    return [{ personId: p.id, documentId: e.documentId, kind, cover: c.cover, sum: e.sumInsured, ...(othersKeepIt ? { othersKeepIt } : {}),
      words: `This is the old sum. A later endorsement changed it to ${formatMoney(c.sumInsured, c.currency)}${on ? ` from ${on}` : ""}.` }];
  })));
}
/** The words that make a row's name the cover's own: "Death benefit", "Basic sum assured". "Child death benefit", "Death benefit
 * for spouse" and "Additional death benefit on public transport" are other benefits, whatever they pay (Critic on #1583). */
const plainName = (name: string) => name.toLowerCase().match(/\p{L}+/gu)?.filter((w) => !/^(?:the|your|of|basic|sum|amount|insured|assured|benefits?|cover(?:age)?|payable)$/.test(w)).join(" ") ?? "";
const namesTheCover = (benefit: string, s: ReplacedSum) => { const name = plainName(benefit); return name === "" || name === plainName(s.cover) || (s.kind === "Death" && /^(?:death|life|on death)$/.test(name)); };
/** What a stored row of that schedule says beside its amount, or null for any other row. */
export const replacedSumWords = (sums: readonly ReplacedSum[], row: { policyId: string; benefit: string; value: number | null }): string | null =>
  sums.find((s) => !s.othersKeepIt && s.documentId === row.policyId && row.value != null && Math.abs(s.sum - row.value) < 0.005 && namesTheCover(row.benefit, s))?.words ?? null;
