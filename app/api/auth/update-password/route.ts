import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireCurrentUser, UnauthenticatedError, type SessionUser } from "@/lib/auth/session";
import { cookies } from "next/headers";
import { currentPasswordIsRight, CURRENT_PASSWORD_REQUIRED_MESSAGE, CURRENT_PASSWORD_WRONG_MESSAGE } from "@/lib/auth/current-password";
import { SET_PASSWORD_PASS_COOKIE, setPasswordPassIsFor, withoutSetPasswordPass } from "@/lib/auth/set-password-pass";
import { PASSWORD_UNSET } from "@/lib/auth/signup-gate";
import { createDbRateLimiter } from "@/lib/http/db-rate-limit";

export const runtime = "nodejs";
export const ROUTE_AUTH = "authenticated" as const;

/** Sets a new password for the CURRENTLY SIGNED-IN account only. Who may do it without the current password is
 * decided HERE, never by what the page sends:
 *  - a session an emailed link has just created and sent to the set-password page (password reset, or the first
 *    proof of an invited address) carries a short-lived signed pass for that account (lib/auth/set-password-pass.ts,
 *    set by app/api/auth/callback and app/api/auth/confirm): it has no current password to give;
 *  - every other signed-in session must send the correct current password (lib/auth/current-password.ts). A missing
 *    or wrong one changes nothing, so someone holding an unlocked phone cannot lock the owner out.
 * There is no separate "reset token" accepted here, which is why this route is deliberately NOT in middleware.ts's
 * OPEN_PATHS allowlist. */
// Guesses at the current password, per signed-in person (the Auth service only sees the server's address).
const currentPasswordAttempts = createDbRateLimiter({ name: "current-password", windowMs: 15 * 60 * 1000, max: 10 });

export async function POST(request: Request) {
  let user: SessionUser;
  try {
    user = await requireCurrentUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    throw error;
  }

  const body = await request.json().catch(() => ({}));
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const hasPass = setPasswordPassIsFor(cookieStore.get(SET_PASSWORD_PASS_COOKIE)?.value, user.id);
  if (!hasPass) {
    const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
    if (!current) {
      return NextResponse.json({ error: CURRENT_PASSWORD_REQUIRED_MESSAGE, reasonCode: "CURRENT_PASSWORD_REQUIRED" }, { status: 400 });
    }
    const attempt = await currentPasswordAttempts.attempt(user.id);
    if (!attempt.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(Math.ceil(attempt.retryAfterMs / 1000)) } },
      );
    }
    if (!user.email || !(await currentPasswordIsRight(user.email, current))) {
      return NextResponse.json({ error: CURRENT_PASSWORD_WRONG_MESSAGE, reasonCode: "CURRENT_PASSWORD_WRONG" }, { status: 400 });
    }
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password, data: { [PASSWORD_UNSET]: null } });
  if (error) {
    const same = error.code === "same_password";
    const refused = NextResponse.json({ error: error.message, ...(same ? { reasonCode: "SAME_PASSWORD" } : {}) }, { status: 400 });
    // The page says this is its second press of a password whose first answer was lost. It is the account's password, so
    // the first press saved it and the pass has been used: it ends here, as it would have with the lost answer (Test
    // engineer, PR 1515). What the page sends can only end a pass, never grant anything.
    return same && body.again === true ? withoutSetPasswordPass(refused) : refused;
  }
  // The password is theirs again: any other device still signed in with the old one is signed out (best effort).
  await supabase.auth.signOut({ scope: "others" }).catch(() => undefined);
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SET_PASSWORD_PASS_COOKIE); // one use
  return response;
}
