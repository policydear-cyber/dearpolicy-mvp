import { useEffect, useRef } from "react";

/**
 * Keyboard focus after a button that is off while it works.
 *
 * Switching a button off drops keyboard focus to the page. Call the returned function when the button is pressed, before
 * it goes off: once `busy` is over, focus goes back to what had it, so the next Tab or Enter carries on from there. It
 * waits for the button to be on again (a button that is off can't take focus), and it never takes focus from anywhere
 * else: someone who has started typing in a box, or gone to another page, is left alone. Taking it then put the next
 * keys nowhere, and a space pressed Sign out again (Test engineer, PR 1433).
 */
export function useFocusBack(busy: boolean): () => void {
  const from = useRef<{ element: HTMLElement; path: string } | null>(null);
  const worked = useRef(false);
  useEffect(() => {
    // Only the end of a busy spell counts: this also runs once when the page starts, which can be just after a very
    // early press, and would then spend what the press noted before the work had begun.
    if (busy) { worked.current = true; return; }
    if (!worked.current) return;
    worked.current = false;
    if (!from.current) return;
    const { element, path } = from.current;
    from.current = null;
    const now = document.activeElement;
    const free = !now || now === document.body || now === element;
    if (free && element.isConnected && window.location.pathname === path) element.focus();
  }, [busy]);
  return () => {
    const now = document.activeElement;
    from.current = now instanceof HTMLElement && now !== document.body ? { element: now, path: window.location.pathname } : null;
  };
}
