/**
 * The sign-up mode for pages and routes outside a transaction (the sign-up page's note, the email-link callback, the
 * admin console): the admin console's stored switch, else DEARPOLICY_SIGNUP_MODE (lib/auth/signup-gate.ts
 * effectiveSignupMode). Fails closed: a database that can't be asked reads as invite only.
 */
import { query } from "@/lib/db/client";
import { effectiveSignupMode, type SignupMode, type SignupModeSource } from "@/lib/auth/signup-gate";

export async function currentSignupMode(env: Record<string, string | undefined> = process.env): Promise<{ mode: SignupMode; source: SignupModeSource }> {
  return effectiveSignupMode({ query: (text, params) => query(text, params ?? []) }, env);
}
