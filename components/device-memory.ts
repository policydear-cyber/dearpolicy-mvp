import { safeInviteNext } from "@/lib/auth/invite-return";

/** Household answers this browser keeps when the server cannot remember them yet. They belong to the signed-in
 * household, so signing out clears them (another household may sign in on the same device). */
export const NOT_FAMILY_KEY = "dearpolicy.notFamily";
/** The person last chosen on Home, so the next visit opens on them, not always on the household's opening person: a member
 * (a spouse who signs in) otherwise lands on the owner every time (TE2 round 97 #1). Only an id; the server still checks it
 * is someone in the household and falls back to its own opening person when not. */
export const LAST_PERSON_KEY = "dearpolicy.lastPerson";

export function rememberPerson(id: string) {
  try { if (id) localStorage.setItem(LAST_PERSON_KEY, id); } catch { /* storage unavailable */ }
}
export function rememberedPerson(): string | null {
  try { const id = localStorage.getItem(LAST_PERSON_KEY); return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null; } catch { return null; }
}

/** Whether Home has shown this household's cover on this browser before. A new household's very first Home is the
 * getting-started steps, so while it loads the page must not show the returning household's heading and buttons and
 * then swap them out. Only a flag; it decides nothing but what the loading state looks like. */
export const HOME_SEEN_KEY = "dearpolicy.homeSeen";
/** The same flag on <html>, where CSS can read it before the first paint (app/layout.tsx copies it there on load). */
export const HOME_SEEN_ATTRIBUTE = "data-home-seen";
export function rememberHomeSeen() {
  try { localStorage.setItem(HOME_SEEN_KEY, "1"); } catch { /* storage unavailable */ }
  try { document.documentElement.setAttribute(HOME_SEEN_ATTRIBUTE, "1"); } catch { /* no document */ }
}

export function clearHouseholdDeviceMemory() {
  try { localStorage.removeItem(NOT_FAMILY_KEY); localStorage.removeItem(LAST_PERSON_KEY); localStorage.removeItem(HOME_SEEN_KEY); localStorage.removeItem(INVITE_KEY); localStorage.removeItem(HOUSEHOLD_OPENED_KEY); } catch { /* storage unavailable */ }
  try { document.documentElement.removeAttribute(HOME_SEEN_ATTRIBUTE); } catch { /* no document */ }
}

/** The household last opened in this browser, so a page still open in another tab can tell it shows a different one
 * (components/opened-elsewhere.tsx). Only an id, and only ever compared: the server decides which household is open. */
export const HOUSEHOLD_OPENED_KEY = "dearpolicy.householdOpened";
export function rememberHouseholdOpened(id: unknown) {
  try { if (typeof id === "string" && id) localStorage.setItem(HOUSEHOLD_OPENED_KEY, id); } catch { /* storage unavailable */ }
}
export function lastHouseholdOpened(): string | null {
  try { return localStorage.getItem(HOUSEHOLD_OPENED_KEY); } catch { return null; }
}

/** Set as a household is deleted, for the page that says so (app/household/deleted): opened later from the history or a
 * bookmark, it told someone with a household that theirs had been deleted. Kept for this tab only. */
const JUST_DELETED_KEY = "dearpolicy.householdDeleted";
export function rememberJustDeleted() {
  try { sessionStorage.setItem(JUST_DELETED_KEY, "1"); } catch { /* storage unavailable */ }
}
export function wasJustDeleted(): boolean {
  try { return sessionStorage.getItem(JUST_DELETED_KEY) === "1"; } catch { return false; }
}
export function forgetJustDeleted() {
  try { sessionStorage.removeItem(JUST_DELETED_KEY); } catch { /* storage unavailable */ }
}

/** The invitation someone was on their way to joining when they had to choose a password first: the reset email does not
 * carry it, so they landed in an empty household of their own. Kept a day on this browser, until the join page opens.
 * It opens that page and nothing more: only the address the invitation was sent to can join with it. */
const INVITE_KEY = "dearpolicy.invite";
const INVITE_KEPT_MS = 24 * 60 * 60 * 1000;
export function rememberInvite(path: string) {
  try { localStorage.setItem(INVITE_KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* storage unavailable */ }
}
export function rememberedInvite(): string | null {
  try {
    const kept = JSON.parse(localStorage.getItem(INVITE_KEY) ?? "null") as { path?: unknown; at?: unknown } | null;
    const age = Date.now() - Number(kept?.at);
    return age >= 0 && age < INVITE_KEPT_MS ? safeInviteNext(kept?.path) : null;
  } catch { return null; }
}
export function forgetInvite() {
  try { localStorage.removeItem(INVITE_KEY); } catch { /* storage unavailable */ }
}
