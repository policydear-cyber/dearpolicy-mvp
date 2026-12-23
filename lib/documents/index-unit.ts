/**
 * A cover amount printed in an inflation-linked unit of account, not a currency: Mexico's UDI ("1,500,000 UDIS"),
 * Chile's UF ("UF 3.000"), Colombia's UVR and Argentina's UVA. The fact check refuses such a figure as money (it is
 * not pesos), so the line is left unconfirmed, which is right. But the household was then told the amount "could not be
 * checked word for word" and that reading again or uploading the insurer's PDF "usually fixes this", an errand that
 * can never help: the page prints the figure plainly, in a unit that is not money (new-household score r77 #4).
 *
 * indexUnitOf is the unit a line prints its own stored amount in, figure and unit side by side with nothing else
 * between them, or null. Only these four units, written as their usual abbreviation in capitals ("UDIS", "UDI", "Udis",
 * "UF", "U.F.", "UVR", "UVA"); a lower-case "uf" or a unit beside another figure is null, so the line is counted as one
 * that could not be checked, as before. Pure.
 */
const UNIT = String.raw`(UDIS|UDIs|UDI|Udis|U\.F\.|UF|UVR|UVA)`;
const FIGURE = String.raw`(\d{1,3}(?:[.,\u00a0 ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;
const AFTER = new RegExp(String.raw`(?<![\d.,])${FIGURE}[ \u00a0]?${UNIT}(?![\p{L}\d])`, "gu");
const BEFORE = new RegExp(String.raw`(?<![\p{L}\d.])${UNIT}[ \u00a0]?${FIGURE}(?![\d]|[.,]\d)`, "gu");

/** The values a printed figure can stand for: comma or dot as the thousands mark, the other as the decimal mark. */
function valuesOf(figure: string): number[] {
  const plain = figure.replace(/[\u00a0 ]/g, "");
  const out: number[] = [];
  for (const [group, decimal] of [[",", "."], [".", ","]]) {
    const parts = plain.split(decimal);
    if (parts.length > 2) continue;
    const whole = parts[0];
    if (whole.includes(decimal)) continue;
    const groups = whole.split(group);
    if (groups.length > 1 && (groups[0].length > 3 || groups.slice(1).some((g) => g.length !== 3))) continue;
    const value = Number(groups.join("") + (parts[1] !== undefined ? "." + parts[1] : ""));
    if (Number.isFinite(value)) out.push(value);
  }
  return out;
}

const NAME: Record<string, string> = { UDIS: "UDIs", UDIs: "UDIs", UDI: "UDIs", Udis: "UDIs", "U.F.": "UF", UF: "UF", UVR: "UVR", UVA: "UVA" };

export function indexUnitOf(c: { amount?: number | string | null; evidenceText?: string | null; evidence_text?: string | null }): string | null {
  const amount = c.amount == null ? NaN : Number(c.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const text = String(c.evidenceText ?? c.evidence_text ?? "");
  for (const m of text.matchAll(AFTER)) if (valuesOf(m[1]).some((v) => Math.abs(v - amount) < 0.005)) return NAME[m[2]];
  for (const m of text.matchAll(BEFORE)) if (valuesOf(m[2]).some((v) => Math.abs(v - amount) < 0.005)) return NAME[m[1]];
  return null;
}

/** The sentence the Documents card shows for such lines (lib/documents/failure-advice.ts reads it back word for word). */
export function indexUnitSentence(count: number, units: string[]): string {
  const named = [...new Set(units)].join(" and ");
  return `${count} cover amount${count === 1 ? " is" : "s are"} printed in ${named}, an inflation-linked unit rather than a currency, so ${count === 1 ? "it is" : "they are"} not shown as ${count === 1 ? "an amount" : "amounts"}.`;
}
