import { NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import { clearHouseholdDeviceMemory } from "@/components/device-memory";

/**
 * Signs this device out, for every Sign out button. Returns "" once the person is signed out, or the sentence to show
 * when they are NOT.
 *
 * The session cookie is the server's to clear. The person is still signed in when the answer never came from the
 * server (a lost connection, a page that is not ours), and when the server answered anything but "done" or "you were
 * not signed in" (an error, too many requests, a blocked request). Going on to the sign-in page then told someone on
 * a shared device they had signed out when they had not (Test engineer, PR 1412). Only ok and 401 (the sign-in had
 * already ended) count as signed out, and only then is what this device remembers about the household cleared.
 */
export async function signOutHere(): Promise<string> {
  const response = await send("/api/auth/signout", { method: "POST" });
  if (response.ok || response.status === 401) { clearHouseholdDeviceMemory(); return ""; }
  const body = await response.json().catch(() => null);
  return body?.noConnection === true ? NO_CONNECTION_MESSAGE : SIGN_OUT_FAILED_MESSAGE;
}

export const SIGN_OUT_FAILED_MESSAGE = "Signing out didn\u2019t work. Try again in a moment.";
