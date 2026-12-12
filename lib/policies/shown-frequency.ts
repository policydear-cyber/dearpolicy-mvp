/** How often a payment record says it is paid, as Payments prints it. Documents and receipts print it in any case
 * ("monthly", "Monthly", "ANNUAL"), and the same household then saw the same thing written two ways in one list (Live
 * tester 12 Dec). Shown with one capital at the start; the words themselves are never changed or guessed. */
export function shownFrequency(frequency: string | null | undefined): string | null {
  const text = (frequency ?? "").trim().replace(/\s+/g, " ");
  if (!text) return null;
  const lower = text === text.toUpperCase() ? text.toLowerCase() : text;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
