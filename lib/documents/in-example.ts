/** A payout a policy only tells a story about: "Example: Mr Tan is insured for S$100,000 and is paid S$50,000". The sentence is
 * printed on the page, so a benefit quoted from it passes every check for printed facts, but the figure is the story's and
 * not the household's. Pure.
 *
 * Fails toward keeping the benefit: the passage must begin in the example's own sentence or paragraph, or within the three
 * lines under a heading that says only "Example", and must be printed nowhere else on the page. A blank line or a heading
 * ends the example, unless the line goes on about its person ("He is paid"). "Scenario 1: if you die in an accident, we pay"
 * and "Illustration" over a list are how some policies set out their benefits, so those need a person too (Critic). */
/** "How it works", "How your plan pays", "See how this benefit works", "Meet Mr Tan": a heading over a story as often as over
 * the rule itself, so it needs a person too. */
const SHOWS_HOW = String.raw`(?:(?:see|here(?:'|\u2019)?s|this\s+is)\s+)?how\s+(?:it|this|we|(?:(?:the|your|our|this|each)\s+)?(?:[a-z]+\s+){0,3}(?:benefit|plan|policy|cover|rider|claim)s?)\s+(?:work|pay|(?:is|are)\s+paid)s?|meet\s+(?:Mr|Mrs|Ms|Mdm|Madam|Miss)\.?\s+[a-z]+`;
const WORDS = String.raw`(?:(?:for\s+)?example|for\s+instance|case\s+stud(?:y|ies)|illustration|(?:illustrative|worked)\s+examples?|(?:sample\s+)?scenario|${SHOWS_HOW})s?`;
const OPENS = new RegExp(String.raw`^\W*(?:\d{1,2}[.)]\s*)?${WORDS}\b\s*(?:\d{1,2}|[a-z])?\s*(?:$|[:.,\u2013\u2014-])`, "i");
const HEADING_ONLY = new RegExp(String.raw`^\W*(?:\d{1,2}[.)]\s*)?${WORDS}\b\s*(?:\d{1,2}|[a-z])?\W*$`, "i");
/** A person named under "How your plan works" may be the household's own, so for names only a heading that says example counts. */
const SHOWS = new RegExp(String.raw`^\W*(?:\d{1,2}[.)]\s*)?${SHOWS_HOW}`, "i");
/** A line that starts something new: a numbered or lettered clause, a bullet, or a table row. */
const NEW_ITEM = /^\s*(?:\(?(?:\d{1,3}(?:\.\d{1,3})*|[a-z]|[ivx]{1,4})[.)]|\d{1,3}(?:\.\d{1,3})+\s|section\b|benefit\s+\d|[\u2022\u25aa\u25cf*-]\s)|\t/i;
const SENTENCE_ENDS = /[.!?:]["')\u201d\u2019]?\s*$/;
const PERHAPS_A_RULE = new RegExp(String.raw`^\W*(?:\d{1,2}[.)]\s*)?(?:illustration|scenario|${SHOWS_HOW})`, "i");
/** A line about the example's person. "If the insured is hurt, we pay him" and "he or she" are a rule's own words. */
const PERSON = /\b(?:Mr|Mrs|Ms|Mdm|Madam|Miss|Dr)\.?\s+[A-Z]|^\W*(?:he|she|his|her)\b|\b(?:him|he|she)\b/i;
const ANYONE = /\b(?:he|him|his)\s*(?:\/|or)\s*(?:she|her)\b|\b(?:(?:the|an?|each|any|every)\s+(?:life\s+)?(?:insured|assured|policy\s?holder|policy\s?owner|member|claimant|person|child|employee|beneficiary)|life\s+assured|insured\s+person|your\s+(?:wife|husband|spouse|partner|son|daughter|child|baby|parent|mother|father|helper))\b/i;
const STORY = { test: (text: string) => PERSON.test(text) && (/\b(?:Mr|Mrs|Ms|Mdm|Madam|Miss)\.?\s+[A-Z]/.test(text) || !ANYONE.test(text)) };
const plain = (t: string) => t.replace(/[\s\u00a0]+/g, " ").trim().toLowerCase();

/** True when every place the page prints this passage is inside an example. */
export function quotedOnlyInExamples(pageText: string, quote: string): boolean {
  const lines = String(pageText ?? "").split("\n");
  const wanted = plain(quote);
  if (!wanted) return false;
  if (OPENS.test(wanted) && (!PERHAPS_A_RULE.test(wanted) || STORY.test(quote))) return true;
  const starts: number[] = [];
  let joined = "";
  for (const line of lines) { if (joined && plain(line)) joined += " "; starts.push(joined.length); joined += plain(line); }
  let found = false;
  for (let at = joined.indexOf(wanted); at >= 0; at = joined.indexOf(wanted, at + 1)) {
    found = true;
    let line = starts.length - 1;
    while (starts[line] > at || !plain(lines[line])) line--;
    if (!inExample(lines, line)) return false;
  }
  return found;
}

/** True when every line that prints something, by the caller's test, is inside an example. Used for a person's name, which is
 * itself the story's person, so no title or "he" is asked for, and nothing past the example's own sentence is counted in. */
export function printedOnlyInExamples(pages: readonly { text: string }[], prints: (line: string) => boolean): boolean {
  let printed = false;
  for (const page of pages) {
    const lines = page.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!prints(lines[i])) continue;
      printed = true;
      if (!inExample(lines, i, true)) return false;
    }
  }
  return printed;
}
/** Does this line itself begin an example? */
export const opensExample = (line: string) => OPENS.test(line) && !SHOWS.test(line);

/** "Hospital cash: S$200 a day", "Hospital cash S$200 a day": a row of its own, whatever the line above left unfinished. */
const OWN_ROW = { test: (text: string) => /^\s*[A-Z][a-z]/.test(text) && /(?:\$|\u20ac|\u00a3|\b[A-Z]{2,3}\s?)\d|\d\s?%/.test(text) && !/^\s*(?:We|You|This|The|That|It|In|So)\b/.test(text) && !STORY.test(text) };

/** Does a line that prints a person's name go on with the unfinished line above it? "Jon Tan, spouse, Plan A" under an example
 * that lost its full stop is a row of real people; "the life assured, / Jon Tan, dies in year 3" is one sentence. */
const goesOn = (above: string, line: string) => /^\s*[a-z]/.test(line) || /(?:,|\b(?:and|or|of|for|to|by|the|a|an|with|when|if|is|insured|assured|Mr|Mrs|Ms|Mdm|Madam|Miss|Dr)\.?)\s*$/i.test(above)
  || /\b(?:is|was|are|were|has|had|have|dies|died|pays|paid|gets|receives|claims|buys|stays|breaks|falls|suffers|makes|needs|would|will)\b/.test(line);

function inExample(lines: string[], line: number, person = false): boolean {
  const story = !person && STORY.test(lines[line]);
  // "for" at the end of the line above: "for / example, crutches" goes on with the rule.
  const opens = (n: number, told: boolean) => OPENS.test(lines[n]) && !(person && SHOWS.test(lines[n])) && (told || (!PERHAPS_A_RULE.test(lines[n]) && !/\bfor\s*$/i.test(lines[n - 1] ?? "")));
  if (opens(line, story || person)) return true;
  let told = story || person, printed = 0;
  for (let above = line - 1; above >= 0 && printed < (story ? 8 : 3); above--) {
    const text = lines[above], under = lines.slice(above + 1).find((l) => plain(l)) ?? "";
    if (NEW_ITEM.test(under)) return false;
    // The gap under "Example" itself is not the end of it.
    if (!plain(text)) { if (!story && !HEADING_ONLY.test(lines.slice(0, above).filter((l) => plain(l)).pop() ?? "")) return false; continue; }
    printed++;
    told ||= STORY.test(text);
    if (HEADING_ONLY.test(text) && !(person && SHOWS.test(text))) return told || !PERHAPS_A_RULE.test(text);
    // A story that began beside the word "Example" goes on only while its lines are unfinished, or about its person.
    if (opens(above, told)) return (person ? goesOn(lines[line - 1], lines[line]) : !lines.slice(above + 1, line + 1).some((l) => OWN_ROW.test(l))) && lines.slice(above, line).filter((l) => plain(l)).every((l, i) => !SENTENCE_ENDS.test(l) || (story && (i === 0 || STORY.test(l))));
    if (isTitle(text) && /^\W*[A-Z]/.test(under)) return false;
  }
  return false;
}
/** "Death benefit": a few words that end nothing, over a line of their own. */
const isTitle = (text: string) => /^\s*[A-Z]/.test(text) && !/[\d.,;:!?]\s*$/.test(text) && !/\d/.test(text) && text.trim().split(/\s+/).length <= 7 && !STORY.test(text);
