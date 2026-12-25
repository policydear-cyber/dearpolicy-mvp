/** What the pages say about the emailed link that proves an address (sent by lib/auth/send-link.ts). */
export const LINK_NOT_SENT_MESSAGE = "We couldn\u2019t email your confirmation link just now. Please try again in a few minutes.";

/** The same after sign-up: the account is made by then, so creating it again would be refused. Signing in sends a new link. */
export const LINK_NOT_SENT_AFTER_SIGNUP_MESSAGE = "Your account is made, but we couldn\u2019t email your confirmation link just now. Wait a few minutes, then sign in and we\u2019ll send a new one.";

/** Signing in with the right password before the address is confirmed: a new link has just gone out (app/api/auth/signin). */
export const NEW_LINK_SENT_MESSAGE = "Your email isn\u2019t confirmed yet. We just sent you a new link. Open that one to finish and sign in.";

/** The same, when a link went out less than a minute ago and the auth service won't send another yet. That one still works. */
export const LINK_SENT_EARLIER_MESSAGE = "Your email isn\u2019t confirmed yet. We sent you a link less than a minute ago. Open it to finish and sign in.";

/** The auth service's answer to a right password on an address that was never confirmed. A wrong password gets the
 * same answer as an unknown address, so acting on this one tells nobody who has an account. */
export function isEmailNotConfirmed(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "email_not_confirmed" || /email not confirmed/i.test(error?.message ?? "");
}
