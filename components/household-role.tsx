"use client";
import { useEffect, useState } from "react";

/**
 * A household has exactly one owner, who alone changes documents, people and settings (DC, 18 Nov 2026). Members see
 * everything and use Ask DearPolicy. This tells a page which the signed-in person is, so it can leave out the controls a
 * member can't use and say why, instead of offering a button that would only come back refused. The server enforces the
 * rule either way (lib/auth/request-context.ts requireHouseholdOwnerContext).
 *
 * Only a role the server confirmed as "member" hides anything: while it loads, or if it can't be read, the page stays as
 * it was for an owner, and the server still refuses a member's change with "Only the household owner can do this."
 */
type HouseholdRoleState = { activeHouseholdId?: string | null; memberships?: Array<{ householdId: string; role: string }> };

/** How long a confirmed role is shared by the hooks on a page before the server is asked again. */
export const ROLE_SHARED_MS = 5000;
let pending: Promise<"owner" | "member" | null> | null = null;
/** Exported for its scripted test (scripts/policies/household-role-request-test.ts); pages use the hooks below. */
export function loadHouseholdRole(): Promise<"owner" | "member" | null> {
  if (pending) return pending;
  const mine = fetch("/api/household", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<HouseholdRoleState>) : null))
    .then((data) => {
      const role = data?.memberships?.find((m) => m.householdId === data.activeHouseholdId)?.role;
      return role === "owner" || role === "member" ? role : null;
    })
    .catch(() => null);
  pending = mine;
  // One page asks from several places, some of which mount only after their own data loads (Coverage's cards come after
  // the table): a role the server confirmed is shared for a few seconds, so one page load is one request (Test engineer
  // #710: 3 requests on Coverage). A role that could not be read is never kept: the next caller asks again.
  void mine.then((role) => { setTimeout(() => { if (pending === mine) pending = null; }, role ? ROLE_SHARED_MS : 0); });
  return mine;
}
const loadRole = loadHouseholdRole;

/** false only when the signed-in person is a member (not the owner) of the active household. */
export function useCanManageHousehold(): boolean {
  const [role, setRole] = useState<"owner" | "member" | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadRole().then((r) => { if (!cancelled) setRole(r); });
    return () => { cancelled = true; };
  }, []);
  return role !== "member";
}

/** true only once the server has confirmed the signed-in person is the owner: for advice that is new to the page and
 * only the owner can act on, so a member never sees it, even for a moment while the role loads or if it can't be read. */
export function useIsHouseholdOwner(): boolean {
  const [role, setRole] = useState<"owner" | "member" | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadRole().then((r) => { if (!cancelled) setRole(r); });
    return () => { cancelled = true; };
  }, []);
  return role === "owner";
}

/** The short reason shown where a member would otherwise see a control they can't use. */
export function OwnerOnlyNote({ children }: { children: React.ReactNode }) {
  return <p className="muted owner-only-note" data-testid="owner-only-note">{children}</p>;
}

/** The role the server confirmed, or null while it loads or if it can't be read: for a page that says something
 * different to the owner and to a member, and nothing to either until it knows which. */
export function useHouseholdRole(): "owner" | "member" | null {
  const [role, setRole] = useState<"owner" | "member" | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadRole().then((r) => { if (!cancelled) setRole(r); });
    return () => { cancelled = true; };
  }, []);
  return role;
}
