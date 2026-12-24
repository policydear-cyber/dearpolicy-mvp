/** Life stages' line for a person whose read documents gave nothing to show (lib/policies/person-documents-read.ts). Pure. */
export function readButNoDatesLine(name: string, count: number): string {
  return count === 1
    ? `${name}’s document is on file, but no end, premium or maturity date in it could be confirmed yet.`
    : `${name}’s ${count} documents are on file, but no end, premium or maturity date in them could be confirmed yet.`;
}

/** Premiums' line for a person whose read documents confirmed no premium (TE2 round 79 #5). Pure. */
/** Premiums' line for a person whose only papers that could print a premium are applications whose cover has not started
 * (TE2 round 121 #3: a newborn's pending application was asked for "a policy schedule, renewal notice or receipt" while
 * Home said cover had not started). Pure. */
export function applicationPremiumLine(name: string, count: number): string {
  return (count === 1 ? `${name}’s application is on file` : `${name}’s ${count} applications are on file`) + ", but cover has not started, so there is no premium yet.";
}

export function noPremiumInDocumentsLine(name: string, count: number): string {
  return count === 1 ? `No premium could be confirmed in ${name}’s document.` : `No premium could be confirmed in ${name}’s ${count} documents.`;
}

/** Premiums' line for a person whose only premium on file starts after today (a renewal notice's next premium): the folded
 * note names it with its start, and this says no premium for now was found (TE2 round 138 #1). Pure. */
export function laterPremiumOnlyLine(name: string): string {
  return `No current premium could be confirmed in ${name}’s documents.`;
}

/** Life stages' line for a person whose every policy is still being read (lib/policies/policy-dates-load.ts reading): nothing
 * has been looked for yet, so never "No policies on file" or "no date could be confirmed" (TE2 round 109, on #1287). Pure. */
export function readingDatesLine(name: string, count: number): string {
  return count === 1 ? `${name}’s policy is still being read. Its dates show here once it is read.`
    : `${name}’s ${count} policies are still being read. Their dates show here once they are read.`;
}

/** Life stages' line when some of a person's policies are shown or named and others are still being read: the page is not
 * the whole picture yet (TE2 round 147 #4). Pure. */
export function moreBeingReadLine(name: string, count: number): string {
  return count === 1 ? `Another policy of ${name}’s is still being read. Its dates show here once it is read.`
    : `${count} more of ${name}’s policies are still being read. Their dates show here once they are read.`;
}
