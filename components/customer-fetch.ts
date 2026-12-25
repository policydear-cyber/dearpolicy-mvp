/**
 * A request sent by a button, which always comes back with an answer the screen can show.
 *
 * On a phone the connection drops often. `fetch` then throws, and a button that did not expect that did nothing at
 * all: no message, the form just sat there (first-use walk, 24 Dec: Add person, Save name, Create invitation link).
 * `send` never throws. A dropped connection comes back as an answer that is not ok, carrying one plain sentence in
 * `error`, so the screen's existing "that didn't work" path shows it. An answer that is not JSON (a gateway's error
 * page) comes back with an empty JSON body and its own status, so `response.json()` is always safe; if it claimed
 * success, it comes back as not reached, because nothing of ours answered.
 *
 * A request also has an end. A phone that loses signal mid-request can leave `fetch` waiting for minutes, and a
 * button that sends once per press (components/use-sending.ts) would do nothing all that time. After `timeoutMs` the
 * request is given up and comes back as not reached, so the person is told and can press again.
 */
export const NO_CONNECTION_MESSAGE = "DearPolicy couldn\u2019t be reached. Check your connection and try again.";

const JSON_HEADERS = { "content-type": "application/json" };

function noConnection(status: number): Response {
  return new Response(JSON.stringify({ error: NO_CONNECTION_MESSAGE, noConnection: true }), { status, headers: JSON_HEADERS });
}

/** How long a button's request may go unanswered before the person is told it was not reached. */
export const SEND_TIMEOUT_MS = 30_000;

/** For a request that emails a link (sign-up, reset password). Its answer can carry the cookie that lets the link open
 * in this browser, and giving up throws that away: the email arrives, but its link says "different browser" (Test
 * engineer, PR 1437). So it waits as long as a slow answer could reasonably take. */
export const EMAILED_LINK_TIMEOUT_MS = 120_000;

export async function send(input: string, init?: RequestInit & { timeoutMs?: number }): Promise<Response> {
  const { timeoutMs = SEND_TIMEOUT_MS, signal: callerSignal, ...rest } = init ?? {};
  const limit = new AbortController();
  let gaveUp = false;
  const timer = setTimeout(() => { gaveUp = true; limit.abort(); }, timeoutMs);
  // A request the page itself cancels still cancels.
  const cancel = () => limit.abort();
  if (callerSignal?.aborted) cancel(); else callerSignal?.addEventListener("abort", cancel, { once: true });
  let response: Response;
  let text: string;
  try {
    response = await fetch(input, { ...rest, signal: limit.signal });
    if (response.status === 204 || response.status === 205 || response.status === 304) return response;
    // The limit covers the whole answer, not only its first byte.
    text = await response.text();
  } catch (error) {
    if (gaveUp) return noConnection(504);
    // A request the page itself cancelled is not a lost connection: let the caller's own handling see it.
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return noConnection(503);
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", cancel);
  }
  let body = text;
  try { JSON.parse(text); } catch {
    // "It worked" with a page that is not ours (a guest Wi-Fi's sign-in page, a proxy's notice): nothing was saved, so
    // it must never read as saved. An empty body on a good answer is fine: some routes send none.
    if (response.ok && text.trim()) return noConnection(502);
    body = "{}";
  }
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
