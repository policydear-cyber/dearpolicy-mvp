/** Benefits printed as cards or tiles side by side, as web portals print a schedule: each name with its own amount under
 * it, or over it, three to a row. Read line by line, a row of names came first and a row of amounts after it; and where
 * one name ran over two lines, its second line stood beside its neighbour's amount ("permanent disablement | S$150 per
 * day", which is what Hospital cash pays). Here each card is read as one row: its name, then its amount.
 * The same for a list set in two columns ("Dental | S$500 | Optical | S$200"), whose second column was lost. Geometry
 * only; anything that could be a table under plan, person or period headings is left to the table reader. */
import { isValueCell, WORDED_VALUE, type PageLine } from "@/lib/documents/layout";

const TOLERANCE = 4;
const value = (cell: string) => isValueCell(cell) || WORDED_VALUE.test(cell.trim());
/** A name: words, no amount, and not a sentence. */
const name = (cell: string) => !value(cell) && /\p{L}{3}/u.test(cell) && cell.length <= 80 && !/[.;]$/.test(cell.trim()) && !/(?:\p{Sc}|\b[A-Z]{3})\s?\d/u.test(cell);
/** Headings of columns, never the name of one card: a plan, a class of person, a period. */
const HEADS_A_COLUMN = /^(?:(?:plan|option|tier|class|level|package|type|person|insured|member|life|year|month|age|band|ward)\b.{0,12}|(?:basic|essential|standard|classic|bronze|silver|gold|platinum|diamond|premier|deluxe|superior|elite|enhanced|supreme|prestige|executive|lite|plus|value|comprehensive)(?:\s+(?:plan|option|tier|package|cover))?|(?:per\s+)?(?:adults?|child(?:ren)?|spouse|self|employee|dependants?|famil(?:y|ies)|individual|couple|single|male|female|men|women|(?:non-?)?smokers?|you|your\s+\w+)|(?:daily|weekly|monthly|quarterly|half-?yearly|yearly|annual(?:ly)?|annum|january|february|march|april|may|june|july|august|september|october|november|december)\b.{0,12}|(?:private|public|government|restructured|panel|non-panel)\b.{0,24}|asia|asean|worldwide|global|domestic|overseas|regional|[ivx]{1,4}|[a-z]\d?|\d+)$/i;
/** Column headings that say what an amount is: over one row of amounts they are a small table, not cards. */
const SAYS_WHAT_AN_AMOUNT_IS = /\b(?:premiums?|sums?\s+(?:insured|assured)|excess|deductibles?|co-?(?:pay\w*|insurance)|limits?|amounts?|total|sub-?total|gst|tax|fees?|charges?|discount|balance|due|paid|payable|benefits?|cover(?:age)?|value)\b$/i;

/** What goes with the benefit on the same line, and is no benefit of its own: "Hospital bills | S$100,000 | Deductible | S$1,500". */
const OF_THE_ONE_BEFORE = /\b(?:excess|deductibles?|co-?(?:pay\w*|insurance)|you\s+pay|your\s+share|limits?|sub-?limits?|premiums?|waiting|survival|remaining|balance|claimed|paid)\b|^(?:max(?:imum)?|min(?:imum)?|cap(?:ped)?|per|each|every|up\s+to|used|left|of\s+which|then|after|additional|extra|bonus|child(?:ren)?|spouse|overseas|abroad)\b/i;

type Card = { name: string[]; value: string[] };
const row = (label: string, amount: string, y: number): PageLine => ({ cells: [label, amount], text: `${label}\t${amount}`, y });
const joined = (words: string[]) => words.join(" ").replace(/\s+/g, " ").trim();

/** The columns of the cards: where their words start, or, for words set in the middle of a card, where their middles are. */
type Columns = { at: number[]; middle: boolean };
const places = (line: PageLine, middle: boolean) => line.xs!.map((x, i) => (middle ? (x + line.xe![i]) / 2 : x));

/** Which column each cell of a line stands in; null when one stands in none, or runs into the next one. */
function placed(line: PageLine, cols: Columns): number[] | null {
  if (!line.xs || !line.xe) return null;
  const at = places(line, cols.middle).map((x) => cols.at.findIndex((col) => Math.abs(col - x) <= TOLERANCE));
  if (at.some((col, i) => col < 0 || (i > 0 && col <= at[i - 1]) || (col + 1 < cols.at.length && line.xe![i] > cols.at[col + 1] + 1))) return null;
  return at;
}

/** One row of cards from `from` on: its cards and the line after it. */
function band(lines: PageLine[], from: number, cols: Columns, amountFirst: boolean): { cards: Card[]; next: number; gap: number } | null {
  const first = placed(lines[from], cols);
  // A row of cards fills its columns from the left; only the last one may be short.
  if (!first || first.some((col, i) => col !== i) || !lines[from].cells.every(amountFirst ? value : name)) return null;
  const cards: Card[] = lines[from].cells.map((cell) => (amountFirst ? { name: [], value: [cell] } : { name: [cell], value: [] }));
  const nameAt = cards.map(() => lines[from].y);
  let next = from + 1, gap = 0;
  const done = () => cards.every((card) => card.name.length && card.value.length);
  for (; next < lines.length; next++) {
    const line = lines[next], at = placed(line, cols), step = lines[next - 1].y - line.y;
    if (!at || at.some((col) => col >= cards.length) || step <= 0) break;
    // A line further away than the lines of one card are from each other starts something else.
    if (gap && step > gap * 1.6) break;
    const fits = at.every((col, i) => {
      const card = cards[col], cell = line.cells[i];
      if (amountFirst) return name(cell) && (!card.name.length || !done() || step <= gap * 1.15);
      // A name goes on straight under its own last line; one further down is the next card's, and this card has no amount.
      if (!card.value.length) return value(cell) || (name(cell) && nameAt[col] - line.y <= (gap || step) * 1.6);
      return /^[\p{Ll}(\/]/u.test(cell) && !value(cell); // "per day" under "S$150"
    });
    if (!fits) break;
    at.forEach((col, i) => { const card = cards[col], cell = line.cells[i]; (amountFirst || (!card.value.length && !value(cell)) ? card.name : card.value).push(cell); if (card.name.at(-1) === cell) nameAt[col] = line.y; });
    gap = Math.max(gap, step);
  }
  return done() ? { cards, next, gap } : null;
}

/** The cards from `from` on, as rows, and the line after them. */
function cardsFrom(lines: PageLine[], from: number, middle: boolean): { rows: PageLine[]; next: number } | null {
  if (!lines[from].xs || !lines[from].xe || lines[from].cells.length < 2 || lines[from].cells.length > 6) return null;
  const cols: Columns = { at: places(lines[from], middle), middle };
  const amountFirst = lines[from].cells.every(value);
  const bands: { cards: Card[]; y: number; gap: number }[] = [];
  let next = from, unclear = false;
  while (next < lines.length) {
    const read = band(lines, next, cols, amountFirst);
    if (!read) break;
    // The next row of cards is no nearer than a card's own lines are to each other: else which name an amount goes with is not shown.
    if (bands.length && lines[next - 1].y - lines[next].y < bands[bands.length - 1].gap * 0.95) unclear = true;
    bands.push({ cards: read.cards, y: lines[next].y, gap: read.gap });
    next = read.next;
    if (read.cards.length < cols.at.length) break;
  }
  if (!bands.length) return null;
  // Such lines are left as they are printed, all of them: the last two alone would look like a row of cards.
  if (unclear) return { rows: lines.slice(from, next), next };
  // Another row of figures straight under the first one: names over a table's columns.
  const under = lines[next] && (placed(lines[next], cols) ?? placed(lines[next], { at: places(lines[from], !middle), middle: !middle }));
  if (!amountFirst && under && lines[next].cells.length > 1 && lines[next].cells.some(value)) return null;
  // The same with each row's own name set lower than its figures.
  for (let i = next, gap = bands[bands.length - 1].gap; !amountFirst && i > 0 && i < lines.length && lines[i - 1].y - lines[i].y <= gap * 1.6; i++) {
    if (lines[i].cells.length < 2) continue;
    if (lines[i].cells.every(value)) return null;
    break; // names again: the next cards, under a title of their own
  }
  const above = lines[from - 1];
  // Amounts first, with a row of names or of more amounts over them: a table's.
  if (amountFirst && above && above.cells.length > 1) return null;
  // Names with an amount over them that is no further away than the one under them: which one is theirs is not shown.
  if (!amountFirst && above?.cells.some(value)) {
    const under = lines.slice(from + 1, next).find((l) => l.cells.some(value));
    if (under && above.y - lines[from].y <= (lines[from].y - under.y) * 1.05) return null;
  }
  for (const { cards } of bands) {
    const names = cards.map((card) => joined(card.name).toLowerCase());
    if (new Set(names).size < names.length || names.some((n) => HEADS_A_COLUMN.test(n.replace(/:$/, "")))) return null;
    if (bands.length === 1 && names.some((n) => SAYS_WHAT_AN_AMOUNT_IS.test(n))) return null;
    if (!cards.some((card) => /\d/.test(joined(card.value)))) return null;
  }
  return { rows: bands.flatMap(({ cards, y }) => cards.map((card) => row(joined(card.name), joined(card.value), y))), next };
}

/** A list set in two or three columns of names and amounts: every line is name, amount, name, amount. */
function pairedColumns(lines: PageLine[], from: number): { rows: PageLine[]; next: number } | null {
  const pairs = lines[from].cells.length / 2;
  if (!Number.isInteger(pairs) || pairs < 2 || pairs > 3 || !lines[from].xs) return null;
  const starts = lines[from].xs!.filter((_x, i) => i % 2 === 0);
  const fits = (line: PageLine | undefined) => !!line?.xs && line.cells.length % 2 === 0 && line.cells.length <= pairs * 2
    && line.cells.every((cell, i) => (i % 2 ? value(cell) : name(cell) && !HEADS_A_COLUMN.test(cell.trim()) && Math.abs(line.xs![i] - starts[i / 2]) <= TOLERANCE));
  let next = from;
  while (fits(lines[next])) { next++; if (lines[next - 1].cells.length < pairs * 2) break; }
  const read = lines.slice(from, next);
  if (read.length < 2 || !read.some((line) => /\d/.test(line.text))) return null;
  // Under headings of their own ("Benefit | Limit | Where | Co-pay") the later cells are more about the same row.
  const heads = lines[from - 1]?.cells.map((c) => c.trim()) ?? [];
  if (heads.length > 2 && !heads.some(value) && heads.some((h, i) => i > 1 && h.toLowerCase() !== heads[i - 2].toLowerCase())) return null;
  const names = read.flatMap((line) => line.cells.filter((_c, i) => i % 2 === 0).map((c) => c.toLowerCase()));
  if (read.some((line) => line.cells.some((cell, i) => i > 0 && i % 2 === 0 && OF_THE_ONE_BEFORE.test(cell.trim())))) return { rows: read, next }; // all of them as printed: the lines under it alone would look like two lists
  // The same names on both sides are two people's, or two plans', lists.
  if (new Set(names).size < names.length) return null;
  const rows: PageLine[] = [];
  for (let pair = 0; pair < pairs; pair++) for (const line of read) if (line.cells[pair * 2]) rows.push(row(line.cells[pair * 2], line.cells[pair * 2 + 1], line.y));
  return { rows, next };
}

/** A page's lines, with cards and two-column lists read as rows of a name and its amount. */
export function cardsAsRows(lines: PageLine[]): PageLine[] {
  const out: PageLine[] = [];
  for (let i = 0; i < lines.length;) {
    const read = lines[i].cells.length > 1 ? cardsFrom(lines, i, false) ?? cardsFrom(lines, i, true) ?? pairedColumns(lines, i) : null;
    if (read) { out.push(...read.rows); i = read.next; } else out.push(lines[i++]);
  }
  return out;
}
