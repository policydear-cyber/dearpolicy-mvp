import { NextResponse } from "next/server";
import { notAnInput } from "@/lib/inputs/context";
import { ANOTHER_HOUSEHOLD_MESSAGE } from "@/lib/household/another-household-message";

/** A page left open can show one household while another is open now: the person opened it in another tab, or was removed
 * from the first. "Leave", "Remove", "Make owner" or an invitation pressed there would then act on the wrong household.
 * The page says which household it shows; this only ever refuses, and never chooses a household from what the page sent. */
export function anotherHouseholdIsOpen(openNow: string, shown: unknown): NextResponse | null {
  if (typeof shown !== "string" || !shown || shown === openNow) return null;
  notAnInput(); // It was meant for the other household, so it says nothing about how this one's inputs go.
  return NextResponse.json({ error: ANOTHER_HOUSEHOLD_MESSAGE, reasonCode: "ANOTHER_HOUSEHOLD_OPEN" }, { status: 409 });
}
