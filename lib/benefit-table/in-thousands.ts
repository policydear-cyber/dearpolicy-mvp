/**
 * Whether the figure a row prints counts thousands or millions: "Figures in S$'000" over the table, "Limit (S$'000)" over
 * the column, "Sum insured (S$'000): 500" on the line. The bare figure was kept as the amount, so a S$5,000,000 limit read
 * S$5,000 (chat loop probe, 25 Dec). The row or cover stays with no amount, as printed on its page: the figure is never
 * multiplied here, since the wrong scale would be out a thousand times. Pure.
 */
const CODE = "s\\$|sgd|usd|us\\$|rm|myr|hkd|hk\\$|aud|a\\$|nt\\$|eur|gbp|rs\\.?|\\$", UNIT = "thousands?|millions?|hundreds?|lakhs?|mil|mn|mio";
const NAMED = new RegExp(String.raw`['\u2018\u2019${"`"}]\s?0{3}s?\b|\b0{3}'?s\b|(?:\$|\b(?:${CODE}))\s?0{3}\b|\b(?:in|(?<=\b(?:read|shown|stated|expressed|given|printed|quoted|presented|reported|written)\s(?:(?!same\b)[\p{L}']+\s){0,5})as)\s+(?:${UNIT})\b|\(\s*(?:in\s+)?(?:${UNIT})(?:\s+(?:of\s+)?(?:${CODE}|\p{L}+\s+dollars|dollars|ringgit))?\s*\)|\(\s*(?:in\s+)?(?:${CODE})\s?(?:${UNIT}|m|k)\s*\)|(?:\$|\b(?:${CODE}))\s?(?:${UNIT}|m|k)\b`, "iu");
/** "Limit (k)": a bare letter counts only beside a word for money. "Ana Reyes (M)" and "Plan (K)" say nothing of the figures. */
const LETTER = /\(\s*(?:in\s+)?[km]\s*\)/i, MONEY_WORD = /\$|\b(?:sgd|usd|rm|myr|hkd|aud|eur|gbp|limits?|amounts?|sums?|premiums?|payouts?)\b/i;
const SCALED = { test: (s: string) => NAMED.test(s) || (LETTER.test(s) && MONEY_WORD.test(s)) };
/** The unit a page counts in, printed as a figure: "All figures in S$1,000", "Limits shown x 1,000", "Multiply all figures by 1,000". Never a price for a unit or a limit of S$1,000. */
const COUNTED = new RegExp(String.raw`^\W*(?:(?:please\s+)?note:?\s*(?:that\s+)?)?(?:(?:all|the|benefit|plan|maximum)\s+){0,3}(?:figures|amounts|sums(?:\s+(?:insured|assured))?|values|limits|benefits)(?:\s+(?:are|shown|stated|expressed|given))*\s+(?:in|x|\u00d7)\s+(?:(?:units|multiples)\s+of\s+)?(?:${CODE})?\s?1,?0{3}(?:,0{3})?(?:['\u2019]?s)?\s*[).]?$|^\W*(?:please\s+)?multiply\s+(?:all\s+)?(?:the\s+)?(?:figures|amounts|limits|values)(?:\s+\p{L}+){0,3}\s+by\s+1,?0{3}(?:,0{3})?\s*[).]?$`, "iu");
/** A sentence about the amounts that ends with their scale: "All amounts of cover are shown in thousands of Singapore dollars." Never one about people or money paid. */
const SAYS = new RegExp(String.raw`^(?!.*\b(?:we(?!\s+(?:will\s+)?pay\s+(?:is|are)\b)|paid|claims|customers|families)\b).*\b(?:amounts?|sums?|figures|values|benefits|limits?|premiums?)\b[^.]{0,70}?\b(?:in|(?<=\b(?:read|shown|stated|expressed|given|printed|quoted|presented|reported|written)\s(?:(?!same\b)[\p{L}']+\s){0,5})as)\s+(?:units\s+of\s+)?(?:(?:${CODE})\s?(?:['\u2018\u2019]?\s?0{3}s?|${UNIT})|(?:${UNIT})(?:\s+(?:of\s+)?(?:\p{L}+\s+){0,2}(?:dollars|ringgit|rupees|rupiah|baht|pesos|pounds|euros|${CODE}))?)\s*[.)]*$`, "iu");
/** Every other word of a line that says only its scale. */
const SCALE_LINE = new Set("all the figures figure amounts amount sums sum insured assured limits limit benefits benefit values value schedule table document policy plan plans cover maximum minimum payable please that and by of are is shown stated expressed quoted given in unit units currency omitted note notes below above this page dollars dollar ringgit rupees singapore malaysian us nt hk s$ us$ rm rs sgd usd myr hkd aud eur gbp $ thousand thousands million millions hundreds lakh lakhs mil mn mio m k 000 000s".split(" "));
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const words = (line: string) => line.toLowerCase().replace(/['\u2018\u2019`]/g, "").replace(/\b(?:unless|except)\b.*$/, "").match(/(?:s|us)?\$|0{3}s?|[a-z]+|\d+/g) ?? [];
const only = (line: string) => words(line).every((w) => SCALE_LINE.has(w));
const ONLY_ZEROS = /['\u2018\u2019`]\s?0{3}s?\b|\b0{3}'?s?\b/g;

const YEAR = /(?<![\d,.$])(?:19|20)\d{2}(?![\d,.])/g;
/** A line that says only what scale the figures are in, or a table's title that ends with it in brackets. */
const saysScale = (line: string) => {
  if (line.length >= 110 || line.includes("\t")) return false;
  if (COUNTED.test(line.trim())) return true;
  if (!SCALED.test(line) || /\d/.test(line.replace(ONLY_ZEROS, "").replace(YEAR, ""))) return false;
  const bracket = /\([^()]*\)\s*$/.exec(line)?.[0];
  return only(line) || SAYS.test(line.trim()) || (!!bracket && NAMED.test(bracket) && only(bracket) && !line.includes(":"));
};
/** The answer for each line of the document being read: every figure asks it again of every line of every page. */
type Said = { note: Map<string, boolean>; /** By a page's text: whether it holds a note, and whether that note has no row of figures beside it. */ page: Map<string, { note: boolean; alone: boolean }> };
let said: Said = { note: new Map(), page: new Map() };
const saidOf = new WeakMap<object, Said>();
const isNote = (line: string) => {
  let is = said.note.get(line);
  if (is === undefined) said.note.set(line, is = saysScale(line));
  return is;
};
const pageSays = (text: string) => {
  let is = said.page.get(text);
  if (!is) { const lines = text.split("\n"), note = lines.some(isNote); said.page.set(text, is = { note, alone: note && !lines.some(isRow) }); }
  return is;
};
const isTabRow = (line: string) => line.split("\t").slice(1).some((c) => /^\W*(?:[a-z]{1,3}\$?)?\s*\d/i.test(c.trim()));
/** A row of figures however it is laid out: "Premiums: 900", "Premiums earned 900". A page number, a date or a policy number is none. */
const isRow = (line: string) => isTabRow(line) || (!isNote(line) && !/^\W*(?:page|policy|plan|certificate|contract|date|version|form|tel|phone|uen|reg)\b/i.test(line)
  && !/\s(?:19|20)\d{2}\s*$/.test(line) && /^[^\d\t]{2,60}(?::\s*|\s)(?:[a-z]{0,3}\$|[a-z]{2,3}\s)?\s?\d[\d,]*(?:\.\d{1,2})?\s*$/i.test(line));
const isHeader = (line: string) => line.includes("\t") && !isTabRow(line);
/** A short line of words over what follows: "Your cover". */
const isHeading = (line: string) => /\p{L}/u.test(line) && line.length < 60 && !/[\d\t:]|[.,;]\s*$/.test(line) && !isNote(line);
const MONEY_NAMED = /\$|\b(?:sgd|usd|rm|myr|hkd|aud|eur|gbp)\b/i, SIGNED = /(?:\$|\b(?:sgd|usd|rm|myr|hkd|aud|eur|gbp))\s?\d/i;

/** "S$500,000" is written out in full: a note on another page (a company's results) says nothing of it. */
const FULL = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/, SIGN_BEFORE = /(?:\$|\b(?:sgd|usd|rm|myr|hkd|aud|eur|gbp))\s?$/i;

/** `row`: the words the figure was read from; `value`: the figure as read, or as multiplied out. */
export function inThousands(pages: readonly { page: number; text: string }[], page: number, row: string, value: number): boolean {
  said = saidOf.get(pages) ?? { note: new Map(), page: new Map() };
  saidOf.set(pages, said);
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
      if (SCALED.test(lead) || scaledAbove(lines, at, line, m.index!) || (!(FULL.test(m[0]) && SIGN_BEFORE.test(lead)) && !pageSays(text).note && pages.some((p) => p.page !== page && pageSays(p.text).alone))) return true;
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
  // Under a new heading, a figure with its own sign is another table's than bare ones the note was over.
  let noted = false, rows = 0, bare = false;
  const signed = SIGNED.test(line);
  for (const l of lines.slice(0, at)) {
    if (isNote(l)) { noted = true; rows = 0; bare = false; }
    else if (isRow(l)) { rows++; bare ||= !SIGNED.test(l); }
    else if (rows && bare && signed && isHeading(l)) noted = false;
    else if (rows && isHeader(l) && MONEY_NAMED.test(l) && !SCALED.test(l)) noted = false;
  }
  if (noted) return true;
  // Under the table it belongs to, with no other table after it.
  const after = lines.slice(at + 1), note = after.findIndex(isNote);
  return note >= 0 && !after.slice(note).some(isRow) && !after.slice(0, note).some(isHeader);
}
