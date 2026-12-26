import { personNamed } from "@/lib/documents/fact-check";

/** The pages the first reading would otherwise miss that name someone of this household.
 *
 * The first reading is shown at most five pages of a document. An employer's list of members, or a pack of certificates, can
 * run to more, and the page that names the household's own person may not be among them: the paper then links to nobody and
 * nothing says why (Test engineer: eight pages of lists showed 112 of 196 people). Pure. */
export const FAMILY_PAGES_MOST = 4;
/** Each page's share when a reading is tried again because its reply was cut short: the person's row and a few around it.
 * Whole pages of other people would cut the second reply short too, and then nothing of the paper is read. */
export const SHORT_FAMILY_CHARS = 700;
/** The top of a page: its title and column headings. */
const HEAD_CHARS = 250;

/** A name that can tell one person from the many of a list: at least two words. */
const tellsApart = (name: string) => name.trim().split(/\s+/).filter((w) => /\p{L}{2}/u.test(w)).length >= 2;

/** An amount: "S$90,000", "RM 500", "90,000.00". Not a birth date ("01 JAN 1990") or a member number ("HRB 55120"). */
const AMOUNT = /(?:\$|\u20ac|\u00a3|\u20b1|\b(?:(?!JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|AGE)[A-Z]{3}(?!\s?\d{4,}(?![,.\d]))|RM|Rs\.?|HK|US)\s?)\s?\d|\b\d{1,3}(?:,\d{3})+\b/;
/** A line that prints the name beside an amount: the person's own row of cover. */
const ownRow = (text: string, who: Who) => text.split("\n").find((line) => AMOUNT.test(line) && names(line, who));

/** A person of the household, with the others whose longer names hold theirs: a row of the longer name is not one of
 * the shorter when the household has both (Test engineer). */
type Who = { name: string; longer: string[] };
const names = (text: string, { name, longer }: Who) => personNamed(text, name) && (!longer.length
  || text.split("\n").some((line, i, all) => personNamed(all.slice(i, i + 3).join("\n"), name) && !longer.some((l) => personNamed(line, l) || personNamed(all.slice(i, i + 3).join("\n"), l))));

/** Further page text for the reading, "" when the sample already shows what the document says of the household's people. A
 * name the sample lacks brings the page with that person's row of cover, or else the first page that prints it. A name it
 * shows only without an amount ("Dear Nadia Rahman" in the covering letter) brings the page with the row. The page is given
 * from its top, or from a little above the name where that is lower than one page's share, under the lines that head the
 * page: a row without its column headings can be read as another benefit's amount. */
export function familyPages(sample: string, pages: readonly { pageNumber: number; text: string }[], familyNames: readonly string[], perPageChars: number): string {
  let shown = sample;
  const added: { page: number; from: number; block: string }[] = [];
  const family = [...new Set(familyNames)].filter(tellsApart);
  for (const name of family) {
    const who: Who = { name, longer: family.filter((f) => f !== name && personNamed(f, name) && !personNamed(name, f)) };
    if (added.length >= FAMILY_PAGES_MOST) break;
    if (ownRow(shown, who)) continue;
    const rowPage = pages.find((p) => ownRow(p.text, who));
    const page = rowPage ?? (names(shown, who) ? undefined : pages.find((p) => names(p.text, who)));
    if (!page) continue;
    const row = rowPage && ownRow(rowPage.text, who);
    const at = row ? page.text.indexOf(row) : nameAt(page.text, who);
    // Whole lines only: a row cut inside its amount would show another figure.
    const rowEnd = at + (row?.length ?? name.length + 40);
    const head = rowEnd <= perPageChars ? "" : page.text.slice(0, page.text.lastIndexOf("\n", HEAD_CHARS) + 1);
    const above = Math.max(0, Math.min(Math.floor(perPageChars / 3), perPageChars - head.length - (rowEnd - at)));
    const from = rowEnd <= perPageChars ? 0 : page.text.lastIndexOf("\n", Math.max(0, at - above)) + 1;
    const rest = page.text.slice(from), most = perPageChars - head.length;
    const end = rest.length <= most ? rest.length : Math.max(rest.lastIndexOf("\n", most), Math.min(rowEnd - from, most));
    const block = `--- PAGE ${page.pageNumber} ---\n${head}${rest.slice(0, end)}`;
    added.push({ page: page.pageNumber, from, block });
    shown += "\n\n" + block;
  }
  return added.sort((a, b) => a.page - b.page || a.from - b.from).map((x) => x.block).join("\n\n");
}

/** Where on the page the name begins: the first line that prints it, alone or with the two lines under it. */
function nameAt(text: string, who: Who): number {
  const lines = text.split("\n");
  for (const together of [1, 3]) {
    let at = 0;
    for (let i = 0; i < lines.length; i++) {
      if (names(lines.slice(i, i + together).join("\n"), who)) return at;
      at += lines[i].length + 1;
    }
  }
  return 0;
}
