/** The line under a counted premium whose policy's printed end has passed (lib/policies/premium-end-passed.ts). "Renewed?" is
 * Home's question, answered by the household's owner. Kept apart from the database reading so the page can use it. */
export const endPassedLine = (endsText: string) => `Its printed end date, ${endsText}, has passed. Still counted, as “Renewed?” on Home isn’t answered yet.`;
/** The line under a counted premium whose cover has not started: the total beside it is not all paid today (TE2 round 190 #3).
 * With no total shown (no premium's currency is known) none is spoken of. */
export const startsLaterLine = (startsText: string, added: boolean) => `Cover starts on ${startsText}.${added ? " Already counted in the total." : ""}`;
