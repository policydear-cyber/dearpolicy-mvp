/** What the Benefits page says after its "Try again" (new-household score round 19: the page came back to the very same
 * message, so a person could not tell whether anything had happened). started: the read was accepted at least once;
 * unread: something is still not read afterwards. Said only in words that are true either way: never "it keeps
 * trying on its own", which not every failed read does. */
export type RetryOutcome = "not_started" | "still_unread" | null;

export function retryOutcome(started: boolean, unread: boolean): RetryOutcome {
  if (!unread) return null;
  return started ? "still_unread" : "not_started";
}

/** The words, for one unread document ("it") or several ("they"; Test engineer LOW on #902). */
export function retryOutcomeText(outcome: Exclude<RetryOutcome, null>, unreadCount: number): string {
  if (outcome === "not_started") return "Trying again didn’t start this time. Wait a few minutes, then try again.";
  return unreadCount === 1 ? "Tried again, and it still couldn’t be read." : "Tried again, and they still couldn’t be read.";
}
