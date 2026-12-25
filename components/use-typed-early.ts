import { useEffect } from "react";

/**
 * Keeps what someone typed (or their browser filled in) before the page's scripts had loaded.
 *
 * The boxes are on screen first, so on a slow phone people start typing before React is listening. The text stayed on
 * screen, but the page never heard of it: a household name typed early was dropped without a word, and a button that
 * waits for an email stayed grey beside a filled box. Read once, when the page starts listening.
 * `boxes` is each box's id and the setter for its value.
 */
export function useTypedEarly(boxes: Record<string, (value: string) => void>): void {
  useEffect(() => {
    for (const [id, set] of Object.entries(boxes)) {
      const box = document.getElementById(id);
      if ((box instanceof HTMLInputElement || box instanceof HTMLSelectElement) && box.value) set(box.value);
    }
    // Only what was there before the page was listening; everything after that arrives as it is typed.
  }, []);
}
