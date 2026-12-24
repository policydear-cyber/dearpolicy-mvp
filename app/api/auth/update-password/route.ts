import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireCurrentUser, UnauthenticatedError, type SessionUser } from "@/lib/auth/session";
import { currentPasswordIsRight, CURRENT_PASSWORD_WRONG_MESSAGE } from "@/lib/auth/current-password";

import { createDbRateLimiter } from "@/lib/http/db-rate-limit";

export const runtime = "nodejs";
export const ROUTE_AUTH = "authenticated" as const;

/** Sets a new password for the CURRENTLY SIGNED-IN session only -- either an
 * ordinary authenticated user changing their password, or the short-lived
 * recovery session middleware.ts already accepted after
 * app/api/auth/callback/route.ts exchanged a password-reset link's code.
 * There is no separate "reset token" accepted here: Supabase's own
 * short-lived recovery session IS the authorization, which is why this
 * route is deliberately NOT in middleware.ts's OPEN_PATHS allowlist.
 *
 * Account settings sends `currentPassword` as well; it is then checked first
 * (lib/auth/current-password.ts) and a wrong one changes nothing. A recovery
 * session has no current password to give, so the field stays optional here. */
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

  if (body.currentPassword !== undefined) {
    const attempt = await currentPasswordAttempts.attempt(user.id);
    if (!attempt.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(Math.ceil(attempt.retryAfterMs / 1000)) } },
      );
    }
    const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
    if (!user.email || !(await currentPasswordIsRight(user.email, current))) {
      return NextResponse.json({ error: CURRENT_PASSWORD_WRONG_MESSAGE }, { status: 400 });
    }
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
