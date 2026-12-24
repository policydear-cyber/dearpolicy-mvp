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
export function rememberHomeSeen() {
  try { localStorage.setItem(HOME_SEEN_KEY, "1"); } catch { /* storage unavailable */ }
}
export function homeSeenBefore(): boolean {
  try { return localStorage.getItem(HOME_SEEN_KEY) === "1"; } catch { return false; }
}

export function clearHouseholdDeviceMemory() {
  try { localStorage.removeItem(NOT_FAMILY_KEY); localStorage.removeItem(LAST_PERSON_KEY); localStorage.removeItem(HOME_SEEN_KEY); } catch { /* storage unavailable */ }
}
