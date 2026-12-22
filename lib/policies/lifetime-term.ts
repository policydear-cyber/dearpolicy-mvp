/** A cover term a policy prints in words instead of an end date: "Cover: whole life", "Policy term: Whole of life",
 * "Coverage period: lifetime" (TE2 round 74 #3: a whole-life plan was told "End date not printed … a schedule or renewal
 * notice that prints the date would show it here", though no such date exists). Only a labelled term on its own line is
 * read; a product name or wording that merely mentions whole life is never one. Pure; imports nothing, so pages can use it. */
const LABEL = String.raw`(?:cover(?:age)?|policy|benefit|insurance)?\s*(?:term|period|duration)|cover(?:age)?|term`;
const LIFE = String.raw`whole[\s-]+(?:of[\s-]+)?life|lifetime|for\s+life`;
const TERM_LINE = new RegExp(String.raw`^\s*(?:${LABEL})\s*[:\-–]\s*(?:${LIFE})\s*\.?\s*$`, "im");

/** "Whole life" when a page prints the policy's term as whole life (or lifetime), else null. */
export function printedLifetimeTerm(texts: string[]): "Whole life" | null {
  return texts.some((t) => TERM_LINE.test(String(t ?? ""))) ? "Whole life" : null;
}
