import { PRIVACY_NOTICE_FINAL } from "@/lib/privacy/published";

/**
 * Whether masked layouts can be shared at all. Both must be true, so nothing is offered or kept by accident:
 * - the privacy notice that explains it is published (lib/privacy/published.ts), and
 * - DEARPOLICY_LAYOUT_SHARING=on in the deployment's settings.
 * Even then a household shares nothing until its owner chooses to (household_reading_choices; no row means no).
 */
export function layoutSharingOffered(env: Record<string, string | undefined> = process.env, noticePublished: boolean = PRIVACY_NOTICE_FINAL): boolean {
  return noticePublished && env.DEARPOLICY_LAYOUT_SHARING?.trim().toLowerCase() === "on";
}

/** The wording the owner agrees to on Account settings. Change this when what is kept, why or for how long changes: a
 * choice made under another version no longer counts, so the owner is asked again. */
export const SHARING_WORDING_VERSION = "2026-12-26";
