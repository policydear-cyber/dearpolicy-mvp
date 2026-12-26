import { NextResponse } from "next/server";

/** A page left open can show one household while another is open now: the person opened it in another tab, or was removed
 * from the first. "Leave", "Remove", "Make owner" or an invitation pressed there would then act on the wrong household.
 * The page says which household it shows; this only ever refuses, and never chooses a household from what the page sent. */
export function anotherHouseholdIsOpen(openNow: string, shown: unknown): NextResponse | null {
  if (typeof shown !== "string" || !shown || shown === openNow) return null;
  return NextResponse.json({ error: "Nothing was changed, because this page shows a household that isn\u2019t the one open now. Refresh the page.", reasonCode: "ANOTHER_HOUSEHOLD_OPEN" }, { status: 409 });
}
