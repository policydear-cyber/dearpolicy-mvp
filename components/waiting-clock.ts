/** How long the Ask page has waited for an answer, without the time the phone was locked or the laptop shut: nothing on the page
 * runs then, so a question asked just before locking the phone was given up the moment it was unlocked, often with the answer
 * ready (chat loop, 26 Dec). Pure. */

/** Longer between two looks at the clock than any check on the answer takes (20 s) with its pause: the page was asleep. */
export const ASLEEP_MS = 30_000;

export function waitingClock(start: number, maxWait: number, maxLost: number) {
  let seen = start, giveUpAt = start + maxWait, lostSince: number | null = null;
  return {
    /** Called at every step; time spent asleep moves both limits on by as much. */
    tick(now: number) {
      const gap = now - seen; seen = now;
      if (gap <= ASLEEP_MS) return;
      giveUpAt += gap;
      if (lostSince !== null) lostSince += gap;
    },
    /** A check on the answer, asked at `asked`, got no reply. True when that has gone on too long. */
    lost(asked: number, now: number): boolean {
      this.tick(now);
      lostSince ??= now - asked > ASLEEP_MS ? now : asked;
      return now - lostSince >= maxLost;
    },
    reached() { lostSince = null; },
    tooLong: (now: number) => now > giveUpAt,
  };
}
