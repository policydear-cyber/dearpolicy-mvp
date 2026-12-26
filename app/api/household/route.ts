import { NextResponse, type NextRequest } from "next/server";
import { requireHouseholdContext, requireHouseholdOwnerContext, routeErrorResponse } from "@/lib/auth/request-context";
import { requireCurrentUser, UnauthenticatedError, requireRecentAuthentication } from "@/lib/auth/session";
import { householdsWithContent, listMemberships, renameHousehold } from "@/lib/household/repo";
import { forgetOpenHousehold, lastOpenHouseholdIsGone } from "@/lib/household/open-household-cookie";
import { SET_PASSWORD_PASS_COOKIE, setPasswordPassIsFor } from "@/lib/auth/set-password-pass";
import { anotherHouseholdIsOpen } from "@/lib/household/shown-household";
import { createUserSupabaseClient } from "@/lib/db/authz-client";
import { requestHouseholdDeletion } from "@/lib/lifecycle/coordinator";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { HouseholdCurrencyNotAvailable, householdCurrencySettingAvailable, setFirstHouseholdDetails, setHouseholdCurrency, storedHouseholdCurrency, withdrawHouseholdCurrency } from "@/lib/household/currency";
import { parseHouseholdCurrencySetting } from "@/lib/documents/household-currency";
import { recorded } from "@/lib/inputs/record";

export const runtime = "nodejs";
// "authenticated" rather than "household-member": a brand-new user with no
// household yet still needs to be able to call GET to see that (an empty
// list), so this route resolves its own membership context below instead
// of requiring requireHouseholdContext() to succeed first.
export const ROUTE_AUTH = "authenticated" as const;

/** Lists every household the caller belongs to, plus which one is
 * currently active (server-resolved -- see lib/auth/request-context.ts).
 * Never 404s for a user with zero households; that's a valid state for a
 * freshly signed-up account before ensureDefaultHousehold() has run, or
 * (in principle) a user who left every household they were in. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireCurrentUser();
    const memberships = await listMemberships(user.id);
    let activeHouseholdId: string | null = null;
    let activeHouseholdName: string | null = null;
    // The household's own currency (lib/documents/household-currency): null = not chosen (nothing is assumed).
    let activeHouseholdCurrency: string | null = null;
    let currencySettingAvailable = false;
    try {
      activeHouseholdId = (await requireHouseholdContext(request)).householdId;
      const active = await createUserSupabaseClient(user.id, (client) =>
        client.query<{ name: string }>(
          `select name from accounts where id = $1 and ${activePredicate()}`,
          [activeHouseholdId],
        ),
      );
      activeHouseholdName = active.rows[0]?.name ?? null;
      activeHouseholdCurrency = await storedHouseholdCurrency(user.id, activeHouseholdId).catch(() => null);
      currencySettingAvailable = await householdCurrencySettingAvailable();
    } catch {
      // No household yet -- memberships is simply [] in that case.
    }
    // Someone in more than one household (their own, and a family's they were invited to) is shown each by name, so
    // they can open the other (app/household/page.tsx). Names are read through the RLS-enforced client: only the
    // caller's own households come back. One household: no extra read.
    let households: Array<{ householdId: string; name: string; role: "owner" | "member"; empty: boolean }> = [];
    if (memberships.length > 1) {
      try {
        const named = await createUserSupabaseClient(user.id, (client) =>
          client.query<{ id: string; name: string }>(
            `select id, name from accounts where id = any($1::uuid[]) and ${activePredicate()}`,
            [memberships.map((m) => m.householdId)],
          ),
        );
        const names = new Map(named.rows.map((r) => [r.id, r.name]));
        // Nothing on file yet: said on the list, so an invited person knows the household of their own is not a mistake.
        // If that can't be read, nothing is called empty.
        const ids = memberships.map((m) => m.householdId);
        const used = await householdsWithContent(user.id, ids).catch(() => new Set(ids));
        households = memberships.filter((m) => names.has(m.householdId)).map((m) => ({ householdId: m.householdId, name: names.get(m.householdId)!, role: m.role, empty: !used.has(m.householdId) }));
      } catch {
        // The page still works without the list.
      }
    }
    return NextResponse.json({ memberships, activeHouseholdId, activeHouseholdName, activeHouseholdCurrency, currencySettingAvailable, households, lastOpenGone: lastOpenHouseholdIsGone(request.cookies, user.id, memberships),
      // Left "Finish setting up" before choosing a password: "here" while this browser may still choose one there, else "link".
      ...(user.passwordUnset ? { choosePassword: setPasswordPassIsFor(request.cookies.get(SET_PASSWORD_PASS_COOKIE)?.value, user.id) ? "here" : "link" } : {}) });
  } catch (error) {
    if (error instanceof UnauthenticatedError) return routeErrorResponse(error);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
}

/** Owner-only: rename the active household. RLS's accounts_update policy
 * (is_household_owner()) is what actually enforces the owner requirement --
 * renameHousehold() surfaces a non-owner's attempt as the same
 * NotFoundError a genuinely missing household would produce (see
 * lib/household/repo.ts's comment on why that's deliberate). */
export const PATCH = recorded("detail", "household", async (request: NextRequest) => {
  try {
    const ctx = await requireHouseholdOwnerContext(request);
    const elsewhere = anotherHouseholdIsOpen(ctx.householdId, request.nextUrl.searchParams.get("household"));
    if (elsewhere) return elsewhere;
    const body = await request.json().catch(() => ({}));
    // The page an invited person's first emailed link opens (app/update-password): name and currency together, once.
    if (body.firstSetUp === true) {
      const setting = parseHouseholdCurrencySetting(body.currency);
      if (!setting) return NextResponse.json({ error: "Choose one of the listed currencies." }, { status: 400 });
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length > 200) return NextResponse.json({ error: "Enter a household name up to 200 characters." }, { status: 400 });
      try {
        return NextResponse.json({ ok: true, applied: await setFirstHouseholdDetails(ctx.userId, ctx.householdId, { currency: setting, name: name || null }) });
      } catch (error) {
        if (error instanceof HouseholdCurrencyNotAvailable) return NextResponse.json({ error: "The currency setting is not available yet. Please try again later." }, { status: 503 });
        throw error;
      }
    }
    // The household's own currency (owner-only, like the name): saved on its own.
    if (body.currency !== undefined && body.name === undefined) {
      const setting = parseHouseholdCurrencySetting(body.currency);
      if (!setting) return NextResponse.json({ error: "Choose one of the listed currencies." }, { status: 400 });
      try {
        await setHouseholdCurrency(ctx.userId, ctx.householdId, setting);
      } catch (error) {
        if (error instanceof HouseholdCurrencyNotAvailable) return NextResponse.json({ error: "The currency setting is not available yet. Please try again later." }, { status: 503 });
        throw error;
      }
      // Amounts that took the old setting's currency are taken back now, so no wrong currency stays on screen
      // (Test engineer #526 F4); a document read again applies the new one.
      const withdrawn = await withdrawHouseholdCurrency(ctx.householdId, { keep: setting === "NONE" ? "__none__" : setting }).catch(() => 0);
      return NextResponse.json({ ok: true, currency: setting, withdrawn });
    }
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 200) {
      return NextResponse.json({ error: "Enter a household name up to 200 characters." }, { status: 400 });
    }
    await renameHousehold(ctx.userId, ctx.householdId, name);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return routeErrorResponse(error);
  }
});

/** Owner-only, destructive: permanently deletes the active household and
 * (via ON DELETE CASCADE) every policy, claim, family member, and document
 * record it owns. Requires the caller to type the household's current name
 * as `confirmName` in the request body, AND (D35, Wave 2 adversarial
 * audit) a recently-verified session (requireRecentAuthentication()) --
 * an explicit, deliberate confirmation step for an irreversible action,
 * now with both a re-authentication guard and idempotency/deletion-audit
 * recording via the shared lifecycle coordinator. */
export async function DELETE(request: NextRequest) {
  try {
    const ctx = await requireHouseholdOwnerContext(request);
    const elsewhere = anotherHouseholdIsOpen(ctx.householdId, request.nextUrl.searchParams.get("household"));
    if (elsewhere) return elsewhere;
    requireRecentAuthentication(ctx.user);
    const body = await request.json().catch(() => ({}));
    const confirmName = typeof body.confirmName === "string" ? body.confirmName.trim() : "";
    // Re-fetch the real household name to compare against, rather than
    // trusting anything client-supplied for the comparison itself.
    // D2/D29 fix: this read must exclude a non-active household the same
    // way every other ordinary accounts read does (lib/lifecycle/scopes.ts's
    // activePredicate()) -- the lifecycle query-guard scanner previously
    // missed this because it wrote its SQL in lowercase.
    const nameRows = await createUserSupabaseClient(ctx.userId, (client) =>
      client.query<{ name: string }>(`select name from accounts where id = $1 and ${activePredicate()}`, [ctx.householdId]),
    );
    const actualName = nameRows.rows[0]?.name ?? "";
    if (!confirmName || confirmName !== actualName) {
      return NextResponse.json(
        { error: "Type the household's exact name to confirm deletion." },
        { status: 400 },
      );
    }
    const idempotencyKey = request.headers.get("idempotency-key") || `delete:${ctx.householdId}`;
    const outcome = await requestHouseholdDeletion({ actorUserId: ctx.userId, householdId: ctx.householdId, idempotencyKey });
    const response = NextResponse.json({ ok: true, deletionRequestId: outcome.deletionRequestId, status: outcome.status });
    forgetOpenHousehold(response);
    return response;
  } catch (error) {
    return routeErrorResponse(error);
  }
}
