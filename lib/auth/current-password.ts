/**
 * Checks a signed-in person's CURRENT password before it is changed, so someone who picks up an unlocked
 * phone cannot lock the owner out (Critic and Test engineer, PR 1379). Required by the route for every
 * session that does not hold the emailed-link pass (lib/auth/set-password-pass.ts).
 *
 * A separate Auth client that keeps nothing: the check signs in with the email and password, then
 * drops that one extra session. The person's own cookie session is never read or replaced here.
 * Any failure (wrong password, the Auth service unreachable) answers false: nothing changes.
 */
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseClientEnv } from "@/lib/supabase/env";

export const CURRENT_PASSWORD_REQUIRED_MESSAGE = "Enter your current password to change it.";
export const CURRENT_PASSWORD_WRONG_MESSAGE = "Your current password isn't right. Check it and try again.";

export async function currentPasswordIsRight(email: string, password: string): Promise<boolean> {
  if (!email || !password) return false;
  try {
    const { url, anonKey } = requireSupabaseClientEnv();
    const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.user) return false;
    await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}
