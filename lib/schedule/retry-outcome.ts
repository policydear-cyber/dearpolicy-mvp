/** What the Benefits page says after its "Try again" (new-household score round 19: the page came back to the very same
 * message, so a person could not tell whether anything had happened). started: the read was accepted at least once;
 * unread: something is still not read afterwards. Said only in words that are true either way: never "it keeps
 * trying on its own", which not every failed read does. */
export type RetryOutcome = "not_started" | "still_unread" | null;

export function retryOutcome(started: boolean, unread: boolean): RetryOutcome {
  if (!unread) return null;
  return started ? "still_unread" : "not_started";
}

export const RETRY_OUTCOME_TEXT: Record<Exclude<RetryOutcome, null>, string> = {
  still_unread: "Tried again just now, and it still couldn’t be read.",
  not_started: "Trying again didn’t start this time. Wait a few minutes, then try again.",
};
