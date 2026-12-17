/** What Coverage's "Also in your documents" calls a part of a document with no heading of its own (TE2 round 40 #6: "Part
 * with no heading" told the household nothing about what might be missing). It quotes the first words the part prints, up to
 * its first figure, so no amount, share, date or number is ever shown here as if it were cover: `Starts "Hospital cash
 * benefit…"`. A figure is a digit, a currency sign or code, a "%", or a number word ("one hundred thousand dollars",
 * "twenty five percent", "ninety days": Critic #985). Too little to tell parts apart (fewer than three words of letters, or
 * none of four letters or more) keeps "Part with no heading". Pure. */
export const NO_HEADING = "Part with no heading";
const FIGURE = /[\d$€£¥%]|\b(?:S|US|RM|SGD|USD|MYR)\$?(?=\s?\d)|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|percent|per\s?cent|dollars?|cents?)\b/i;
const TRAILING_CODE = /^(?:S|US|RM|SGD|USD|MYR)$/i;
export function untitledPartTitle(excerpt: string | null | undefined): string {
  const text = (excerpt ?? "").replace(/\s+/g, " ").trim();
  const cut = text.search(FIGURE);
  const head = cut >= 0 ? text.slice(0, cut) : text;
  const words = head.split(" ").map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")).filter(Boolean).slice(0, 6);
  while (words.length && TRAILING_CODE.test(words[words.length - 1])) words.pop();
  const lettered = words.filter((w) => /\p{L}{2,}/u.test(w));
  if (lettered.length < 3 && !lettered.some((w) => /\p{L}{4,}/u.test(w))) return NO_HEADING;
  if (lettered.length < 2) return NO_HEADING;
  return `Starts \u201c${words.join(" ")}\u2026\u201d`;
}
