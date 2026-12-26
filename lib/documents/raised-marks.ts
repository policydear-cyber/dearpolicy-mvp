import type { TextItem } from "./layout";
/**
 * Small print that belongs beside a word or an amount, not in it, and print that is one line though its parts are not level.
 * - "S$150" with a raised note number 1 was read as "S$1501", and raised cents "S$150" + "00" as "S$15000". The mark is now
 *   written "(1)", which no reader takes for a digit (a superscript character would become one again under NFKC).
 * - A figure printed a few points lower than its label, or a hair across a rounding step, was read as a line of its own.
 * - Letters spaced out for looks ("P o l i c y") were read as single letters.
 * - A page whose words all run up, down or upside down was read in the wrong order.
 * Geometry only: no model, and nothing here depends on an insurer. Pure functions.
 */
const NOTE = /^\(?(\d{1,2}(?:\s?[,&\u2013-]\s?\d{1,2})*|[a-h])\)?$/;

/** A note mark written by withRaised at the end of a cell's words or figure. */
export const withoutNote = (cell: string) => cell.replace(/ \((?:\d{1,2}(?:\s?[,&\u2013-]\s?\d{1,2})*|[a-h])\)(?=\s|$)/g, "");

const MONEY_BEFORE = "(?:[$\u00a3\u20ac]|\\b(?:SGD|USD|EUR|GBP|AUD|HKD|MYR|NZD|CAD|RM))";
/** `mark`, printed raised or small right after `host`, as text. */
export function withRaised(host: string, mark: string): string {
  const m = mark.trim(), before = host.replace(/\s+$/, "");
  if (!m || !before) return host + mark;
  // "S$150" with raised "00" is its cents, also where the column's heading gives the currency: no note is numbered 00.
  if (m === "00" && /(?<![\d.])\d[\d,]*$/.test(before)) return `${before}.00`;
  // Other raised cents ("S$149" and "95"): two digits after a whole amount of money that begin with 0 or are 30 and over, which
  // note numbers seldom reach. As a note, 95 cents would be missing from the amount.
  if (/^(?:0\d|[3-9]\d)$/.test(m) && new RegExp(`${MONEY_BEFORE}\\s?\\d[\\d,]*$`).test(before)) return `${before}.${m}`;
  // An area or a volume ("100 m" and a raised 2).
  if (/^[23]$/.test(m) && /(?:^|[\d\s])(?:[ckm]?m|ft|in)$/.test(before)) return before + m;
  const note = NOTE.exec(m);
  return note && !/[$\u00a3\u20ac]$/.test(before) ? `${before} (${note[1]})` : before + mark;
}

/** Superscript characters after a figure ("S$150\u00b9"): the same mark, written so that it stays apart from the amount. */
const SUPERS = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079";
export const apartFromFigures = (text: string) => text.replace(new RegExp(`(\\d)([${SUPERS}]{1,2})(?![${SUPERS}])`, "g"), (_all, digit: string, marks: string, at: number, whole: string) =>
  { const number = [...marks].map((c) => SUPERS.indexOf(c)).join(""), money = /(?:[$\u00a3\u20ac]|\b[A-Z]{2,3})\s?[\d,]*$/.test(whole.slice(0, at)) ? "$" : "";
    return withRaised(money + digit, number).slice(money.length); });

/** Page items with each raised or small mark joined to what it stands beside. */
export function withoutRaisedMarks(items: TextItem[]): TextItem[] {
  const small = items.filter((i) => i.h && i.text.trim().length <= 8 && (NOTE.test(i.text.trim()) || /^(?:st|nd|rd|th|[*\u2020\u2021\u00a7#]+)$/i.test(i.text.trim())));
  if (!small.length) return items;
  const gone = new Set<TextItem>(), grown = new Map<TextItem, TextItem>();
  for (const mark of [...small].sort((a, b) => a.x - b.x)) {
    let host: TextItem | null = null, nearest = Infinity;
    for (const i of items) {
      if (i === mark || gone.has(i) || !i.h || !i.text.trim() || mark.h! > i.h * 0.8 || /[$\u00a3\u20ac]\s*$/.test(i.text)) continue;
      const now = grown.get(i) ?? i, gap = mark.x - (now.x + now.w), rise = mark.y - i.y;
      if (gap < -0.3 * i.h || gap > 0.3 * i.h || rise < -0.1 * i.h || rise > 0.9 * i.h) continue;
      // Level with the line, it is a mark only where it would otherwise lengthen a number.
      if (rise < 0.1 * i.h && !(/\d$/.test(now.text) && /^\d/.test(mark.text.trim()))) continue;
      if (Math.abs(gap) < nearest) { nearest = Math.abs(gap); host = i; }
    }
    if (!host) {
      // Printed before the words it marks ("\u00b9 90 days from the start date", or a note before a figure): never their first digit.
      if (!/^\(?\d/.test(mark.text.trim())) continue;
      const next = items.find((i) => i !== mark && !gone.has(i) && i.h && i.text.trim() && mark.h! <= i.h * 0.8 && mark.y - i.y >= 0.1 * i.h && mark.y - i.y <= 0.9 * i.h
        && i.x - (mark.x + mark.w) >= -0.3 * i.h && i.x - (mark.x + mark.w) <= 0.3 * i.h);
      const words = next && (grown.get(next) ?? next), note = NOTE.exec(mark.text.trim());
      if (words && note) { gone.add(mark); grown.set(next, { ...words, text: `(${note[1]}) ${words.text}`, x: mark.x, w: words.x + words.w - mark.x }); }
      continue;
    }
    const now = grown.get(host) ?? host;
    gone.add(mark); grown.set(host, { ...now, text: withRaised(now.text, mark.text), w: Math.max(now.w, mark.x + mark.w - now.x) });
  }
  return gone.size ? items.filter((i) => !gone.has(i)).map((i) => grown.get(i) ?? i) : items;
}

const SPACED = /^\S(?: \S)+$/;
/** Letters spaced out for looks, put back into words. Single letters are only a word's where the page prints nearly all its text
 * so, or for a heading of five letters or more: "A B C" may be three plans, and "1 5 0 3 2 0 2 6" the boxes of a form. */
export function withoutSpacedLetters(items: TextItem[]): TextItem[] {
  const long = items.filter((i) => i.text.replace(/\s/g, "").length >= 3);
  const whole = long.length >= 5 && long.filter((i) => SPACED.test(i.text.trim())).length >= long.length * 0.6;
  return items.map((i) => {
    const t = i.text.trim();
    if (!SPACED.test(t)) return i;
    const word = t.replace(/ /g, "");
    const heading = /^\p{L}{5,}$/u.test(word) && !"ABCDEFGHIJKLMNOPQRSTUVWXYZ".includes(word.toUpperCase());
    return whole || heading ? { ...i, text: word } : i;
  });
}

/** Rows of a page (highest first) that are one printed line: their baselines are closer than any two lines can be, and nothing of
 * one stands over the other. Without the letters' height nothing is joined. */
export function levelRows(rows: TextItem[][]): TextItem[][] {
  const out: TextItem[][] = [];
  const middleOf = (row: TextItem[], of: (i: TextItem) => number) => { const v = row.map(of).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]!; };
  for (const row of rows) {
    const above = out[out.length - 1];
    if (above && [...above, ...row].every((i) => i.h) && middleOf(above, (i) => i.y) - middleOf(row, (i) => i.y) <= 0.4 * Math.min(middleOf(above, (i) => i.h!), middleOf(row, (i) => i.h!))
      && !above.some((a) => row.some((b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5))) above.push(...row);
    else out.push([...row]);
  }
  return out;
}

/** Which way a page's words run when most of them do not run across it: quarter turns from left-to-right (1 = up the page, 2 =
 * upside down, 3 = down the page), or 0. `stored` holds each item's own matrix. */
export function quarterTurn(stored: number[][]): 0 | 1 | 2 | 3 {
  const counts = [0, 0, 0, 0];
  for (const t of stored) { const turn = Math.atan2(t[1] ?? 0, t[0] ?? 1) / (Math.PI / 2); if (Math.abs(turn - Math.round(turn)) < 0.07) counts[((Math.round(turn) % 4) + 4) % 4]!++; }
  const most = counts.indexOf(Math.max(...counts)) as 0 | 1 | 2 | 3;
  return stored.length >= 3 && counts[most]! * 2 > stored.length ? most : 0;
}
/** Where a point of a page of this size stands once those quarter turns are undone. */
export const turnedBack = (x: number, y: number, turn: 0 | 1 | 2 | 3, width: number, height: number): [number, number] =>
  turn === 1 ? [y, width - x] : turn === 2 ? [width - x, height - y] : turn === 3 ? [height - y, x] : [x, y];
