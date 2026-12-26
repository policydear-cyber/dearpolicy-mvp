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
const NOT_THE_INSURED = /\b(?:policy\s*(?:holder|owner)|proposer|payer|payor|nominee|beneficiar\w+|trustee|contact|advis[eo]r|agent|witness|employer|dear|attn|attention|signed|signature|prepared\s+(?:for|by)|issued\s+to|paid\s+by|address|mailing|name\s+of\s+spouse|spouse['’]s\s+name)\b|\bc\/o\b/i;
/** What stands for everybody, or for the policy, ends one person's block: "All insured persons", "Family total", a new title. */
const EVERYONES = /\b(?:all|each|every|everyone|family|households?|total(?!\s+(?:and|&)\s+permanent)|joint(?:ly)?|both|combined|aggregate|overall|shared|per\s+policy|insured\s+persons|lives\s+insured|policy\s+(?:schedule|benefits|limits?)|schedule\s+of\s+benefits)\b/i;
/** The first cell of a new table's heading row. */
const NEW_TABLE = /^(?:benefits?|cover(?:age)?s?|items?|descriptions?|sections?|types?\s+of\s+cover|names?|beneficiar\w+)$/i;
/** What may stand beside a name on the line that opens that person's block: a label or a family word. "Signed by", "Witnessed by"
 * and "Beneficiary" are not among them, so such a line opens nothing. */
const BESIDE_NAME = /^(?:(?:name|of|the|main|principal|primary|first|second|third|other|additional|joint|insured|assured|covered|protected|persons?|members?|lives|life|spouse|wife|husband|partner|child|son|daughter|father|mother|parent|dependan?t|dependent|employee|self|subscriber|age|aged|born|dob|date|birth|male|female|m|f|mr|mrs|ms|miss|mdm|dr|s|cover|covers|benefits?|for|schedule|plan|\d+|[a-d])(?:\s+|$))*$/;
const DEPENDANTS = /^(?:(?:covered|insured|your)\s+)?(?:depend[ae]nts?|spouse|child(?:ren)?|family\s+members?)$/i;

export function printedForAnother(page: string, evidence: string, amount: number, person: string, everyone: string[]): boolean {
  const me = nameKey(person), sorted = (n: string) => n.split(" ").sort().join(" "), printed = [...new Set(everyone.map(nameKey))].filter((n) => n && n !== me);
  // "TAMSIN ORIEL" is Oriel Tamsin: the same words in another order are read as this person.
  const same = printed.filter((n) => sorted(n) === sorted(me)), others = printed.filter((n) => !same.includes(n));
  const keyOf = (t: string) => same.reduce((k, n) => ` ${k} `.replaceAll(` ${n} `, ` ${me} `).trim(), nameKey(t));
  // A name inside another ("Tan Mei" and "Tan Mei Ling") cannot be told apart line by line.
  if (!me || !others.length || others.some((n) => n.includes(me) || me.includes(n))) return false;
  const lines = page.split("\n"), keys = lines.map(keyOf), names = [me, ...others];
  const named = (i: number) => names.filter((n) => ` ${keys[i]} `.includes(` ${n} `));
  const prints = (line: string) => figuresOf(line).some((v) => Math.abs(v - amount) < 0.005);
  const cited = new Set(evidence.split("\n").filter(prints).map(keyOf).filter(Boolean));
  const at = lines.flatMap((l, i) => (cited.has(keys[i]!) && prints(l) ? [i] : []));
  if (!at.length) return false;
  const headings = lines.flatMap((l, i) => (named(i).length === 1 && !figuresOf(l).length && !NOT_THE_INSURED.test(l) && BESIDE_NAME.test(` ${keys[i]} `.replace(` ${named(i)[0]} `, " ").trim()) ? [i] : []));

  const anothers = (i: number): boolean => {
    // Columns: "Insured person | Oriel | Corvin" over "Accidental death | S$100,000 | S$50,000".
    for (let j = i - 1; j >= 0 && j >= i - 60; j--) {
      if (named(j).length < 2) continue;
      const row = cellsOf(lines[i]!), cells = cellsOf(lines[j]!).map(keyOf);
      // A heading of names alone leaves out the empty cell over the benefits ("Oriel | Corvin" over "Death | S$100,000 | S$50,000").
      const head = cells.length === row.length - 1 && cells.every((c) => names.includes(c)) ? ["", ...cells] : cells, mine = head.indexOf(me);
      // Another table's own heading row in between: these columns are no longer the people's.
      if (lines.slice(j + 1, i).some((l) => cellsOf(l).length > 1 && !figuresOf(l).length && NEW_TABLE.test(cellsOf(l)[0]!))) break;
      if (mine < 0 || head.length !== row.length || head.filter((c) => names.includes(c)).length < 2) break;
      return !prints(row[mine]!) && figuresOf(row[mine]!).length > 0 && row.some((c, k) => k !== mine && names.includes(head[k]!) && prints(c));
    }
    // Rows: "Corvin | Spouse | S$50,000" beside "Oriel | Self | S$100,000".
    const here = named(i);
    if (here.includes(me)) return false;
    // Only in one table: between the two rows stand rows with figures, rows of people, or "Dependants", never another heading row.
    const oneTable = (a: number, b: number) => lines.slice(Math.min(a, b) + 1, Math.max(a, b)).every((l, n) => !l.trim() || named(Math.min(a, b) + 1 + n).length > 0 || figuresOf(l).length > 0 || DEPENDANTS.test(l.trim()));
    // A row is a person's when it opens with the name: "Death | S$100,000 | Anya" may name who is paid.
    const opens = (j: number, n: string) => keyOf(cellsOf(lines[j]!)[0] ?? "") === n || keys[j]!.startsWith(`${n} `);
    if (here.length) return here.length === 1 && opens(i, here[0]!) && !NOT_THE_INSURED.test(lines[i]!) && lines.some((l, j) => named(j).length === 1 && named(j)[0] === me && figuresOf(l).length > 0 && !prints(l) && cellsOf(l).length === cellsOf(lines[i]!).length && oneTable(i, j));
    // Blocks: the nearest person above is another, and this person's own block prints the same line with another figure.
    const over = headings.filter((h) => h < i).pop();
    if (over == null || named(over)[0] === me) return false;
    if (lines.slice(over + 1, i + 1).some((l, n, part) => (EVERYONES.test(l) && (!figuresOf(l).length || n === part.length - 1)) || (named(over + 1 + n).length > 1 && !figuresOf(l).length))) return false;
    // This person is named in between, on a line this can't read as a heading ("Corvin Tamsin - top-up"): it may be their block.
    if (lines.slice(over + 1, i).some((l, n) => named(over + 1 + n).includes(me) && !figuresOf(l).length && !NOT_THE_INSURED.test(l))) return false;
    // Names listed together, with no figure between them, head what follows for all of them ("Lives insured", both names, one table).
    for (let n = headings.indexOf(over); n > 0 && !lines.slice(headings[n - 1]!, headings[n]!).some((l) => figuresOf(l).length); n--) if (named(headings[n - 1]!)[0] === me) return false;
    const label = labelOf(lines[i]!);
    return !!label && headings.some((h, n) => named(h)[0] === me && lines.slice(h + 1, headings[n + 1] ?? lines.length).some((l) => labelOf(l) === label && figuresOf(l).length > 0 && !prints(l)));
  };
  return at.every(anothers);
}
