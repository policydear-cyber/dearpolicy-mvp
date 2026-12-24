/**
 * A request sent by a button, which always comes back with an answer the screen can show.
 *
 * On a phone the connection drops often. `fetch` then throws, and a button that did not expect that did nothing at
 * all: no message, the form just sat there (first-use walk, 24 Dec: Add person, Save name, Create invitation link).
 * `send` never throws. A dropped connection comes back as an answer that is not ok, carrying one plain sentence in
 * `error`, so the screen's existing "that didn't work" path shows it. An answer that is not JSON (a gateway's error
 * page) comes back with an empty JSON body and its own status, so `response.json()` is always safe.
 */
export const NO_CONNECTION_MESSAGE = "DearPolicy couldn\u2019t be reached. Check your connection and try again.";

const JSON_HEADERS = { "content-type": "application/json" };

export async function send(input: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (error) {
    // A request the page itself cancelled is not a lost connection: let the caller's own handling see it.
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return new Response(JSON.stringify({ error: NO_CONNECTION_MESSAGE, noConnection: true }), { status: 503, headers: JSON_HEADERS });
  }
  if (response.status === 204 || response.status === 205 || response.status === 304) return response;
  const text = await response.text().catch(() => "");
  let body = text;
  try { JSON.parse(text); } catch { body = "{}"; }
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
