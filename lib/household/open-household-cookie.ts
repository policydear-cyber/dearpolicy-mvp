import type { NextResponse } from "next/server";
import { ACTIVE_HOUSEHOLD_COOKIE } from "@/lib/auth/request-context";

/** Whose choice the open-household cookie is. A browser can be shared: without this, the next person to sign in would be
 * told they are no longer in a household that was never theirs. Names no one else and grants nothing. */
export const OPEN_HOUSEHOLD_FOR_COOKIE = "dp_household_for";

const YEAR = 60 * 60 * 24 * 365;

/** Remembers which household this person has open, on this browser. Membership is checked again on every request. */
export function rememberOpenHousehold(response: NextResponse, householdId: string, userId: string): void {
  const common = { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR } as const;
  response.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, householdId, { ...common, httpOnly: false });
  response.cookies.set(OPEN_HOUSEHOLD_FOR_COOKIE, userId, { ...common, httpOnly: true });
}

/** They left it, or deleted it, themselves: there is nothing to tell them later. */
export function forgetOpenHousehold(response: NextResponse): void {
  response.cookies.delete(ACTIVE_HOUSEHOLD_COOKIE);
  response.cookies.delete(OPEN_HOUSEHOLD_FOR_COOKIE);
}

/** True when the household this person last had open here is no longer one of theirs: its owner removed them or deleted
 * it, or they left on another device. The server opens another of their households instead, so the page says so. */
export function lastOpenHouseholdIsGone(cookies: { get(name: string): { value: string } | undefined }, userId: string, memberships: { householdId: string }[]): boolean {
  const open = cookies.get(ACTIVE_HOUSEHOLD_COOKIE)?.value;
  return !!open && cookies.get(OPEN_HOUSEHOLD_FOR_COOKIE)?.value === userId && !memberships.some((m) => m.householdId === open);
}
