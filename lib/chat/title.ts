/** A saved chat's title is its first question, stored at most this many characters long. */
export const CHAT_TITLE_MAX = 100;

const TRAILING = /[\s,;:.\-–—�]+$/u;

/** The title to store for a first question: whole when it fits; otherwise cut between whole
 * letters (never inside an emoji, flag or accented letter) and ended with "…", within the limit. */
export function storedChatTitle(question: string): string {
  if (question.length <= CHAT_TITLE_MAX) return question;
  let kept = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(question)) {
    if (kept.length + segment.length > CHAT_TITLE_MAX - 1) break;
    kept += segment;
  }
  return kept.replace(TRAILING, "") + "…";
}

/** The title as Previous chats shows it. A stored title that ends with "…" was cut and is shown
 * as it is; an older one cut at exactly the limit (before cut titles were marked) gets "…" too,
 * without a broken last letter; an empty one reads "Untitled chat". */
export function shownChatTitle(title: string): string {
  const t = title.trim();
  if (!t) return "Untitled chat";
  if (t.endsWith("…")) return t;
  return title.length >= CHAT_TITLE_MAX ? t.replace(/[\uD800-\uDBFF]$/, "").replace(TRAILING, "") + "…" : t;
}
