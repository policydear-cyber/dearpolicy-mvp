/**
 * Whether the figure a row prints counts thousands or millions: "Figures in S$'000" over the table, "Limit (S$'000)" over
 * the column, "Sum insured (S$'000): 500" on the line. The bare figure was kept as the amount, so a S$5,000,000 limit read
 * S$5,000 (chat loop probe, 25 Dec). The row or cover stays with no amount, as printed on its page: the figure is never
 * multiplied here, since the wrong scale would be out a thousand times. Pure.
 */
const SCALED = /['\u2018\u2019`]\s?0{3}s?\b|\b0{3}s\b|\$\s?0{3}\b|\bin\s+(?:thousands?|millions?|hundreds?)\b|\(\s*(?:[^()\d]*\s)?(?:thousands?|millions?|hundreds?|mil|mn|mio)\s*\)|\(\s*(?:in\s+)?[km]\s*\)|(?:\$|\b(?:rm|sgd|usd|myr))\s?(?:thousands?|millions?|mil|mn|mio|m|k)\b/i;
/** The unit a page counts in, printed as a figure: "All figures in S$1,000", "Amounts shown in units of 1,000". Never a price for a unit or a limit of S$1,000. */
const COUNTED = /^\W*(?:note:?\s*)?(?:all\s+)?(?:the\s+)?(?:figures|amounts|sums(?:\s+(?:insured|assured))?|values|limits|benefits)(?:\s+(?:are|shown|stated|expressed|given))*\s+in\s+(?:(?:units|multiples)\s+of\s+)?(?:(?:s|us)?\$|rm|sgd|usd|myr)?\s?1,?0{3}(?:,0{3})?(?:['\u2019]?s)?\s*[).]?$/i;
/** Every other word of a line that says only its scale. */
const SCALE_LINE = new Set("all the figures figure amounts amount sums sum insured assured limits limit benefits benefit values value schedule table of are is shown stated expressed quoted given in unit units currency omitted note notes below above this page dollars dollar singapore us s$ us$ rm sgd usd myr hkd aud eur gbp $ thousand thousands million millions hundreds mil mn mio m k 000 000s".split(" "));
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const words = (line: string) => line.toLowerCase().replace(/\b(?:unless|except)\b.*$/, "").match(/(?:s|us)?\$|0{3}s?|[a-z]+|\d+/g) ?? [];
const ONLY_ZEROS = /['\u2018\u2019`]\s?0{3}s?\b|\b0{3}s?\b/g;

const isNote = (line: string) => line.length < 90 && !line.includes("\t") && (COUNTED.test(line.trim())
  || (SCALED.test(line) && !/\d/.test(line.replace(ONLY_ZEROS, "")) && (words(line).every((w) => SCALE_LINE.has(w)) || /\([^()]*\)\s*$/.test(line) && SCALED.test(line.slice(line.lastIndexOf("("))) && !line.includes(":"))));
const isRow = (line: string) => line.split("\t").slice(1).some((c) => /^\W*(?:[a-z]{1,3}\$?)?\s*\d/i.test(c.trim()));
const isHeader = (line: string) => line.includes("\t") && !isRow(line);
const MONEY_NAMED = /\$|\b(?:sgd|usd|rm|myr|hkd|aud|eur|gbp)\b/i;

/** `row`: the words the figure was read from; `value`: the figure as read, or as multiplied out. */
export function inThousands(pages: readonly { page: number; text: string }[], page: number, row: string, value: number): boolean {
  const text = pages.find((p) => p.page === page)?.text ?? "", flat = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const lines = text.split("\n"), quoted = flat(row);
  const asRead = (n: number) => [1, 1_000, 1_000_000].some((k) => Math.abs(n * k - value) < 0.005);
  for (const [at, line] of lines.entries()) {
    const own = flat(line);
    if (!own || !(quoted.includes(own) || own.includes(quoted))) continue;
    let before = 0;
    for (const m of line.matchAll(NUMBER)) {
      const lead = line.slice(before, m.index), next = line.slice(m.index! + m[0].length);
      before = m.index! + m[0].length;
      if (/^0{3}$/.test(m[0]) || /['\u2018\u2019`]\s?$/.test(lead) || !asRead(Number(m[0].replace(/,/g, "")))) { if (/^0{3}$/.test(m[0])) before = Math.max(0, m.index! - lead.length); continue; }
      // A percentage, or a figure that carries its own scale ("S$5 million"), is as printed.
      if (/^\s?(?:%|per\s?cent|thousand|million|mil\b|mn\b|m\b|k\b)/i.test(next)) continue;
      if (SCALED.test(lead) || scaledAbove(lines, at, line, m.index!) || (!lines.some(isNote) && pages.some((p) => p.page !== page && p.text.split("\n").some(isNote) && !p.text.split("\n").some(isRow)))) return true;
    }
  }
  return false;
}

function scaledAbove(lines: string[], at: number, line: string, index: number): boolean {
  const col = line.slice(0, index).split("\t").length - 1, wide = line.split("\t").length;
  if (col > 0) {
    const header = lines.slice(0, at).filter(isHeader).at(-1), cells = header?.split("\t") ?? [];
    if (header && (cells.length === wide ? SCALED.test(cells[col] ?? "") : SCALED.test(header))) return true;
  }
  // A note reaches the rows after it, up to a table whose own column names a currency with no scale.
  let noted = false, rows = 0;
  for (const l of lines.slice(0, at)) {
    if (isNote(l)) { noted = true; rows = 0; }
    else if (isRow(l)) rows++;
    else if (rows && isHeader(l) && MONEY_NAMED.test(l) && !SCALED.test(l)) noted = false;
  }
  if (noted) return true;
  // Under the table it belongs to, with no other table after it.
  const after = lines.slice(at + 1), note = after.findIndex(isNote);
  return note >= 0 && !after.slice(note).some(isRow) && !after.slice(0, note).some(isHeader);
}
