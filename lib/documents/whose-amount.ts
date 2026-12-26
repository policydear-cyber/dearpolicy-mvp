/**
 * Whose amount a line prints, on a paper that covers several people. The check of a cover asks that the person is named on the
 * page and the figure on its line, so "Accidental death S$50,000" from one person's block passed as another's. An amount is
 * someone else's only where the page itself shows both: the other person's row, column or block prints it, and this person has
 * their own. A page that is not laid out so says nothing here. Pure functions.
 */
const nameKey = (t: string) => t.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const cellsOf = (line: string) => line.split(/\t+| {2,}|\s*\|\s*/).map((c) => c.trim()).filter(Boolean);
/** Money-shaped figures of a line: with a thousands group, two decimals, or a currency before them. */
const figuresOf = (line: string) => [...line.matchAll(/(?<![\d.,/-])(?:((?:[A-Z]{0,3}\$|[£€]|\b[A-Z]{2,3})[ \u00a0]?)?(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+\.\d{2}|\d+))(?![\d/-]|[.,]\d)/g)]
  .filter((m) => m[1] || /[,.]/.test(m[2]!)).map((m) => Number(m[2]!.replace(/,/g, "")));
const labelOf = (line: string) => nameKey(line.replace(/(?:[A-Z]{0,3}\$|[£€]|\b[A-Z]{2,3}[ \u00a0]?(?=\d))?[ \u00a0]?\d[\d,.]*/g, " "));
/** Labels of people a paper names beside the insured: a line with one opens no one's block of cover. */
const NOT_THE_INSURED = /\b(?:policy\s*(?:holder|owner)|proposer|payer|payor|nominee|beneficiar\w+|trustee|contact|advis[eo]r|agent|witness|employer)\b/i;

export function printedForAnother(page: string, evidence: string, amount: number, person: string, everyone: string[]): boolean {
  const me = nameKey(person), others = [...new Set(everyone.map(nameKey))].filter((n) => n && n !== me);
  // A name inside another ("Tan Mei" and "Tan Mei Ling") cannot be told apart line by line.
  if (!me || !others.length || others.some((n) => n.includes(me) || me.includes(n))) return false;
  const lines = page.split("\n"), keys = lines.map(nameKey), names = [me, ...others];
  const named = (i: number) => names.filter((n) => ` ${keys[i]} `.includes(` ${n} `));
  const prints = (line: string) => figuresOf(line).some((v) => Math.abs(v - amount) < 0.005);
  const cited = new Set(evidence.split("\n").filter(prints).map(nameKey).filter(Boolean));
  const at = lines.flatMap((l, i) => (cited.has(keys[i]!) && prints(l) ? [i] : []));
  if (!at.length) return false;
  const headings = lines.flatMap((l, i) => (named(i).length === 1 && !figuresOf(l).length && !NOT_THE_INSURED.test(l) ? [i] : []));

  const anothers = (i: number): boolean => {
    // Columns: "Insured person | Oriel | Corvin" over "Accidental death | S$100,000 | S$50,000".
    for (let j = i - 1; j >= 0 && j >= i - 60; j--) {
      if (named(j).length < 2) continue;
      const head = cellsOf(lines[j]!).map(nameKey), row = cellsOf(lines[i]!), mine = head.indexOf(me);
      if (mine < 0 || head.length !== row.length || head.filter((c) => names.includes(c)).length < 2) break;
      return !prints(row[mine]!) && figuresOf(row[mine]!).length > 0 && row.some((c, k) => k !== mine && names.includes(head[k]!) && prints(c));
    }
    // Rows: "Corvin | Spouse | S$50,000" beside "Oriel | Self | S$100,000".
    const here = named(i);
    if (here.includes(me)) return false;
    if (here.length) return lines.some((l, j) => named(j).length === 1 && named(j)[0] === me && figuresOf(l).length > 0 && !prints(l) && cellsOf(l).length === cellsOf(lines[i]!).length);
    // Blocks: the nearest person above is another, and this person's own block prints the same line with another figure.
    const over = headings.filter((h) => h < i).pop();
    if (over == null || named(over)[0] === me) return false;
    const label = labelOf(lines[i]!);
    return !!label && headings.some((h, n) => named(h)[0] === me && lines.slice(h + 1, headings[n + 1] ?? lines.length).some((l) => labelOf(l) === label && figuresOf(l).length > 0 && !prints(l)));
  };
  return at.every(anothers);
}
