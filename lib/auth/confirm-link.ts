/**
 * Whether the emailed link that proves an address (invite-only sign-up, lib/auth/signup-gate.ts) was really sent.
 *
 * The auth service answers a refused send (its email limit, a mail fault) with an error in the result, not a throw, so
 * "Check your email. We sent you a link" was shown for a link that never left (Test engineer, PR 1433). A second press
 * within a minute is refused too ("you can only request this after …"), but there the first link is on its way.
 */
export const LINK_NOT_SENT_MESSAGE = "We couldn\u2019t email your confirmation link just now. Please try again in a few minutes.";

export async function confirmLinkSent(sending: Promise<{ error: { message?: string } | null }>): Promise<boolean> {
  try {
    const { error } = await sending;
    return !error || /only request this after/i.test(error.message ?? "");
  } catch {
    return false;
  }
}
