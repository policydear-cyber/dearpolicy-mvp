/** A saved chat's title is its first question, stored at most this many characters long. */
export const CHAT_TITLE_MAX = 100;

const TRAILING = /[\s,;:.\-–—…�]+$/u;

/** The title to store for a first question: whole when it fits; otherwise cut between whole
 * letters (never inside an emoji, flag or accented letter) and ended with "…", within the limit. */
export function storedChatTitle(question: string): string {
  if (question.length <= CHAT_TITLE_MAX) return question;
  // Leading blanks would use up the limit and leave nothing to show.
  question = question.trimStart();
  if (question.length <= CHAT_TITLE_MAX) return question;
  // Whole letters where the runtime can tell them; whole code points (never half an emoji) where it cannot.
  const pieces: Iterable<string> = typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(question), (s) => s.segment)
    : Array.from(question);
  let kept = "";
  for (const piece of pieces) {
    if (kept.length + piece.length > CHAT_TITLE_MAX - 1) break;
    kept += piece;
  }
  kept = kept.replace(TRAILING, "");
  // Nothing left to show (only spaces, or one letter longer than the limit): stored empty, shown as "Untitled chat".
  return kept ? kept + "…" : "";
}

/** The title as Previous chats shows it. A stored title that ends with "…" was cut and is shown
 * as it is; an older one cut at exactly the limit (before cut titles were marked) gets "…" too,
 * without a broken last letter; an empty one reads "Untitled chat". */
export function shownChatTitle(title: string): string {
  const t = title.trim();
  if (!t.replace(/…$/, "").replace(TRAILING, "")) return "Untitled chat";
  if (t.endsWith("…")) return t;
  return title.length >= CHAT_TITLE_MAX ? t.replace(/[\uD800-\uDBFF]$/, "").replace(TRAILING, "") + "…" : t;
}
