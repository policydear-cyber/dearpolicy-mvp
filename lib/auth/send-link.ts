/**
 * Emails a link through the auth service without breaking the one already sent.
 *
 * A link can need a second half kept in this browser's cookies (its "code verifier"). The auth library writes a new half
 * as it asks for the email, before the answer is known. When the service then refused (one email a minute, its hourly
 * limit, a mail fault), nothing new was sent and the earlier, good link said "expired" (Test engineer, PR 1455). So the
 * earlier half is put back unless the new link was accepted.
 */
import { cookies } from "next/headers";
import { DEFAULT_COOKIE_OPTIONS } from "@supabase/ssr";

type Answer = { error: { message?: string } | null };

/** The auth service's "one email a minute" refusal: a link went to this address moments ago. */
export function isSentMomentsAgo(error: { message?: string } | null): boolean {
  return /only request this after/i.test(error?.message ?? "");
}

export async function keepEarlierLink<T extends Answer>(send: () => Promise<T>): Promise<T> {
  // No cookies outside a request (tests, scripts): nothing to keep.
  const store = await (async () => cookies())().catch(() => null);
  const earlier = store?.getAll().filter((c) => c.name.endsWith("-code-verifier")) ?? [];
  const putBack = () => { for (const { name, value } of earlier) store?.set(name, value, DEFAULT_COOKIE_OPTIONS); };
  try {
    const answer = await send();
    if (answer.error) putBack();
    return answer;
  } catch (e) {
    putBack();
    throw e;
  }
}

/**
 * Whether the emailed link that proves an address was really sent. The auth service answers a refused send with an error
 * in the result, not a throw, so "We sent you a link" was shown for a link that never left (Test engineer, PR 1433).
 * "earlier": this one was refused because one went out less than a minute ago, and that one still works.
 */
export async function sendConfirmLink(send: () => Promise<Answer>): Promise<"sent" | "earlier" | "failed"> {
  try {
    const { error } = await keepEarlierLink(send);
    return !error ? "sent" : isSentMomentsAgo(error) ? "earlier" : "failed";
  } catch {
    return "failed";
  }
}
