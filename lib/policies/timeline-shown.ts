import type { LifePolicy } from "@/lib/policies/life-stages";

/** Whether Life stages draws its timeline, and what the line above it says. Pure, so the page and its test share it. */
const YEAR = 365.25 * 86_400_000;
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** A timeline is drawn only when some bar reaches past the next two years, or runs on with no printed end. Bars that all
 * end within two years are slivers at the left of a ten-year scale; the cards below already give each date (TE2 round 81 #2). */
export function timelineWorthDrawing(policies: readonly Pick<LifePolicy, "endsOn" | "lifeTerm" | "premiumsEnd" | "matures">[], now: number): boolean {
  return policies.some((p) => (p.endsOn == null && !p.lifeTerm) || !!p.lifeTerm
    || [p.endsOn, p.premiumsEnd?.on, p.matures?.on].some((d) => !!d && dayMs(d) - now > 2 * YEAR));
}

/** The line above the bars: the dashed bar is explained only when one is drawn, and ages only when they are shown. */
export function timelineHow(openBarDrawn: boolean, agesShown: boolean): string {
  return [openBarDrawn ? "A dashed bar has no end printed." : "", agesShown ? "Ages along the bottom." : ""].filter(Boolean).join(" ");
}

/** A policy's printed end in words, under its name in the timeline and on its card (the page's endWords, for a policy
 * with a printed end). Cover that has not started says its first day too, so "Until 24 Jan 2027" is not read as cover
 * running today (TE2 round 149 #3). */
export function datedCoverWords(p: LifePolicy): string {
  const span = p.startsText ? `From ${p.startsText} until ${p.endsText}` : `Until ${p.endsText}`;
  return `${span}${p.endAge ? ` (age ${p.endAge})` : ""}${p.state === "renewed" ? ", from the renewal receipt" : p.renewalOnFile ? `, renewal notice for cover to ${p.renewalOnFile.untilText}` : ""}`;
}
