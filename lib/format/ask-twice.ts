/** A page's one answer, asked for again by the page itself when the first try fails, before the person is told to refresh.
 * The first answer after a new version goes live can take the server longer than it will ever take again: Premiums gave up at
 * 20 seconds while the answer came at 25 (live check, 26 Dec). A refusal (signed out, no access) is not asked again, nor an answer already waited for a whole minute: what waits below it is
 * not held longer. */
export const ANSWER_MS = 60_000, AGAIN_MS = 2_000;
export async function askTwice(url: string, waitMs = AGAIN_MS): Promise<Response> {
  for (let again = false; ; again = true) {
    const last = again;
    try {
      const answer = await fetch(url, typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(ANSWER_MS) } : undefined);
      if (answer.ok) return answer;
      if (last || answer.status < 500) throw new Refused();
    } catch (error) { if (last || error instanceof Refused || (error as Error)?.name === "TimeoutError") throw error; }
    await new Promise((done) => setTimeout(done, waitMs));
  }
}
class Refused extends Error {}
