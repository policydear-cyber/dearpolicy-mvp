/** A payout a policy only tells a story about: "Example: Mr Tan is insured for S$100,000 and is paid S$50,000". The sentence is
 * printed on the page, so a benefit quoted from it passes every check for printed facts, but the figure is the story's and
 * not the household's. Pure.
 *
 * Fails toward keeping the benefit: the passage must begin in the example's own sentence or paragraph, or within the three
 * lines under a heading that says only "Example", and must be printed nowhere else on the page. */
const WORDS = String.raw`(?:(?:for\s+)?example|for\s+instance|case\s+stud(?:y|ies)|illustration|(?:illustrative|worked)\s+examples?|(?:sample\s+)?scenario)s?`;
const OPENS = new RegExp(String.raw`^\W*(?:\d{1,2}[.)]\s*)?${WORDS}\b\s*(?:\d{1,2}|[a-z])?\s*(?:$|[:.,\u2013\u2014-])`, "i");
const HEADING_ONLY = new RegExp(String.raw`^\W*(?:\d{1,2}[.)]\s*)?${WORDS}\b\s*(?:\d{1,2}|[a-z])?\W*$`, "i");
/** A line that starts something new: a numbered or lettered clause, a bullet, or a table row. */
const NEW_ITEM = /^\s*(?:\(?(?:\d{1,3}(?:\.\d{1,3})*|[a-z]|[ivx]{1,4})[.)]|\d{1,3}(?:\.\d{1,3})+\s|section\b|benefit\s+\d|[\u2022\u25aa\u25cf*-]\s)|\t/i;
const SENTENCE_ENDS = /[.!?:]["')\u201d\u2019]?\s*$/;
const plain = (t: string) => t.replace(/[\s\u00a0]+/g, " ").trim().toLowerCase();

/** True when every place the page prints this passage is inside an example. */
export function quotedOnlyInExamples(pageText: string, quote: string): boolean {
  const lines = String(pageText ?? "").split("\n").filter((line) => plain(line));
  const wanted = plain(quote);
  if (!wanted) return false;
  if (OPENS.test(wanted)) return true;
  const starts: number[] = [];
  let joined = "";
  for (const line of lines) { if (joined) joined += " "; starts.push(joined.length); joined += plain(line); }
  let found = false;
  for (let at = joined.indexOf(wanted); at >= 0; at = joined.indexOf(wanted, at + 1)) {
    found = true;
    let line = starts.length - 1;
    while (starts[line] > at) line--;
    if (!inExample(lines, line)) return false;
  }
  return found;
}

function inExample(lines: string[], line: number): boolean {
  if (OPENS.test(lines[line])) return true;
  for (let above = line - 1; above >= Math.max(0, line - 3); above--) {
    if (NEW_ITEM.test(lines[above + 1])) return false;
    if (HEADING_ONLY.test(lines[above])) return true;
    // A story that began beside the word "Example" goes on only while its lines are unfinished.
    if (OPENS.test(lines[above])) return lines.slice(above, line).every((text) => !SENTENCE_ENDS.test(text));
  }
  return false;
}
