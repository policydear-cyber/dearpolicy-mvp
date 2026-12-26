import { NextResponse } from "next/server";
import { requireCurrentUser, UnauthenticatedError } from "@/lib/auth/session";
import { invitedHousehold } from "@/lib/auth/signup-invited";
import { clientKey } from "@/lib/http/rate-limit";
import { createDbRateLimiter } from "@/lib/http/db-rate-limit";

export const runtime = "nodejs";
// "authenticated" for the reason the accept route is: the person is not in the household yet.
export const ROUTE_AUTH = "authenticated" as const;

const lookAttempts = createDbRateLimiter({ name: "invitations-look", windowMs: 15 * 60 * 1000, max: 30 });

/** What the join page may say before anything is pressed: which household the link opens, for the signed-in address it
 * was sent to. It only reads. Every other case (no such link, expired, used, another address) gets one identical answer
 * naming only the caller's own address, as the accept route does, so a guessed link reveals nothing. A POST so that the
 * token stays out of request logs. */
export async function POST(request: Request) {
  try {
    const user = await requireCurrentUser();
    const attempt = await lookAttempts.attempt(clientKey(request));
    if (!attempt.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(Math.ceil(attempt.retryAfterMs / 1000)) } },
      );
    }
    const body = await request.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    if (!token) return NextResponse.json({ error: "A token is required." }, { status: 400 });
    const found = await invitedHousehold(token, user.id, user.email ?? "");
    return NextResponse.json(found ? { forYou: true, ...found } : { forYou: false, email: user.email ?? null });
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}
