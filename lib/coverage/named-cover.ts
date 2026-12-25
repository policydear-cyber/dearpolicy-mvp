import { normalizeCoverageCategory } from "@/lib/insurance";

/** The kind of cover a printed phrase names, only when it is a kind's own name with nothing left over ("critical illness",
 * "any critical illnesses", "your hospital and surgical cover"). "Critical illness except cancer", "non critical illness",
 * "your spouse critical illness" and "no critical illness" each say something else, so they name none (Critic on #1484). */
const NAME = /^(?:(?:early[\s-]+(?:stage\s+)?)?critical\s+illness(?:es)?|hospitali[sz]ations?|hospital(?:\s+(?:and|&)\s+surgical)?|hospital\s+cash|daily\s+hospital\s+cash|death|total\s+(?:and\s+|&\s+)?permanent\s+disab(?:ility|lement)|tpd|(?:personal\s+)?accidents?|disability\s+income|outpatient|long[\s-]term\s+care|travel)$/i;
export function namedCover(phrase: string | null | undefined): string | null {
  const p = String(phrase ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().replace(/^(?:any|all|your|the)\s+/i, "").replace(/\s+(?:claims?|benefits?|cover(?:age)?|treatments?)$/i, "");
  return NAME.test(p) ? normalizeCoverageCategory(p) : null;
}
