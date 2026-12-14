/** A saved chat's title is its first question, stored cut to this many characters. */
export const CHAT_TITLE_MAX = 100;

/** The title as Previous chats shows it: a stored title that reached the limit was cut,
 * so it ends with "…" rather than stopping mid-sentence; an empty one reads "Untitled chat". */
export function shownChatTitle(title: string): string {
  const t = title.trim();
  if (!t) return "Untitled chat";
  return title.length >= CHAT_TITLE_MAX ? t.replace(/[\s,;:.\-–—]+$/, "") + "…" : t;
}
