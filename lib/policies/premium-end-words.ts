/** The line under a counted premium whose policy's printed end has passed (lib/policies/premium-end-passed.ts). "Renewed?" is
 * Home's question, answered by the household's owner. Kept apart from the database reading so the page can use it. */
export const endPassedLine = (endsText: string) => `Its printed end date, ${endsText}, has passed. Still counted, as “Renewed?” on Home isn’t answered yet.`;
