/** What Coverage's "Also in your documents" calls a part of a document with no heading of its own (TE2 round 40 #6: "Part
 * with no heading" told the household nothing about what might be missing). It quotes the first words the part prints, up to
 * its first figure, so no amount, date or number is ever shown here as if it were cover: `Starts "Hospital cash benefit…"`.
 * Too few words to tell parts apart (fewer than two words of letters) keeps "Part with no heading". Pure. */
export const NO_HEADING = "Part with no heading";
export function untitledPartTitle(excerpt: string | null | undefined): string {
  const text = (excerpt ?? "").replace(/\s+/g, " ").trim();
  // Up to the first digit or currency sign: an amount, date, age or number is never quoted out of its row.
  const head = text.split(/[\d$€£¥]|\b(?:S|US|RM|SGD|USD|MYR)\$?(?=\s?\d)/)[0] ?? "";
  const words = head.split(" ").map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")).filter(Boolean).slice(0, 6);
  if (words.filter((w) => /\p{L}{2,}/u.test(w)).length < 2) return NO_HEADING;
  return `Starts \u201c${words.join(" ")}\u2026\u201d`;
}
