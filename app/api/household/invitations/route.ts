import { NextResponse, type NextRequest } from "next/server";
import { requireHouseholdContext, requireHouseholdOwnerContext, routeErrorResponse } from "@/lib/auth/request-context";
import { listInvitations, createInvitation, type Role } from "@/lib/household/repo";
import { anotherHouseholdIsOpen } from "@/lib/household/shown-household";
import { clientKey } from "@/lib/http/rate-limit";
import { createDbRateLimiter } from "@/lib/http/db-rate-limit";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-owner" as const;

// Backed by the shared Postgres counter (lib/http/db-rate-limit.ts), so this
// bounds how fast an owner account (or a compromised session) can spam
// invitation emails across every serverless instance, not just whichever
// one answers a given request.
const inviteAttempts = createDbRateLimiter({ name: "invitations-create", windowMs: 60 * 60 * 1000, max: 20 });

// A household has exactly one owner: an invitation only ever adds a member.
// Ownership moves by transfer (PATCH /api/household/members/[userId]).
function isRole(value: unknown): value is Role {
  return value === "member" || value === undefined;
}

/** Owner-only: lists pending invitations for the active household. RLS
 * itself enforces the owner requirement (a member's query would just
 * return zero rows), but the classification here still labels this
 * "household-owner" so the route inventory reflects intent. */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireHouseholdContext(request);
    const invitations = await listInvitations(ctx.userId, ctx.householdId);
    return NextResponse.json({ invitations });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

/** Owner-only: creates an invitation and returns the plaintext token once
 * (see createInvitation()'s doc comment -- only its hash is ever stored).
 * The caller is responsible for delivering the token to the invitee (e.g.
 * embedding it in an emailed accept link); this route does not send email
 * itself yet (tracked in the PR description -- invitation delivery is
 * currently a manual/out-of-band step). */
export async function POST(request: NextRequest) {
  try {
    const ctx = await requireHouseholdOwnerContext(request);
    const elsewhere = anotherHouseholdIsOpen(ctx.householdId, request.nextUrl.searchParams.get("household"));
    if (elsewhere) return elsewhere;
    const attempt = await inviteAttempts.attempt(`${ctx.userId}:${clientKey(request)}`);
    if (!attempt.allowed) {
      return NextResponse.json(
        { error: "Too many invitations sent. Try again later." },
        { status: 429, headers: { "Retry-After": String(Math.ceil(attempt.retryAfterMs / 1000)) } },
      );
    }
    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email : "";
    if (!isRole(body.role)) {
      return NextResponse.json({ error: "An invitation can only add a member. To hand over the household, transfer ownership." }, { status: 400 });
    }
    const { token, expiresAt } = await createInvitation(ctx.userId, ctx.householdId, email, body.role ?? "member");
    return NextResponse.json({ token, expiresAt }, { status: 201 });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
