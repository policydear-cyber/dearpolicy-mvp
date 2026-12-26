/**
 * Payments: when a total leaves a premium out, can uploading a document get it counted? Yes when no premium is printed
 * on file, when how often or in what currency it is paid is not plain, when the document on file is not the current
 * one, or when the premium could not be read. No when the premium is left out on purpose so it is not counted twice,
 * when two documents on file disagree (a third does not settle it), or when it is a short one-off period, which is not
 * a recurring cost. Pure: no imports, no amounts.
 */
export type LeftOutWhy = "not_current" | "maybe_counted" | "two_documents" | "unclear" | "unread" | "unread_old" | "employer_paid" | "lapsed" | "paid_up" | "premium_age" | "premium_years" | "cancelled" | "surrendered" | "lapse_notice" | "matured" | "ended";
const UPLOAD_HELPS: ReadonlySet<LeftOutWhy> = new Set(["not_current", "unclear", "unread", "unread_old"]);
export function uploadCanHelp(missing: number, unclear: number, tableLeftOut: readonly { why: LeftOutWhy }[]): boolean {
  return missing > 0 || unclear > 0 || tableLeftOut.some((x) => UPLOAD_HELPS.has(x.why));
}

/** Payments: does a person's section end with "Upload a policy schedule, renewal notice or receipt"? Only when nothing of
 * theirs is counted and either nothing is on file at all (no note) or what is left out is something an upload can get
 * counted. A premium left out because its document prints that the policy lapsed, because it is counted under another
 * plan, or because two documents disagree is on file already: the note says why, and asking for an upload would say the
 * premium is missing (TE2, PR 1017). A premium the employer pays asks for nothing either. */
export function asksToUpload(p: { items: readonly unknown[]; oneOff: readonly unknown[]; countedElsewhere?: readonly unknown[]; missing: readonly unknown[];
  note: string | null; uploadCanHelp: boolean; employerPaidOnly?: boolean }): boolean {
  const nothingCounted = !p.items.length && !p.oneOff.length && !(p.countedElsewhere?.length && !p.missing.length);
  return nothingCounted && !p.employerPaidOnly && (!p.note || p.uploadCanHelp);
}

/** Payments: a person whose upload row would show with nothing of theirs on file at all: no premium note, no read document
 * that could print one, and no unread document of their own. A PDF uploaded for no one that waits for its password may be
 * theirs, so the row says so, as Home does (TE2 round 81 #4). */
export function mayBeLockedUnowned(x: { premiums: Parameters<typeof asksToUpload>[0]; notRead?: { count: number } | null; read?: number | null }): boolean {
  return asksToUpload(x.premiums) && !x.premiums.note && !(x.notRead?.count) && !x.read;
}

/** Payments: does the empty payment-records card ask for a receipt? Only when someone pays a premium of their own (it is
 * counted for them) or someone's section asks for an upload. A household whose premiums are all paid by an employer or a
 * scheme, or left out for a reason a document cannot fix, has no receipt to upload (TE2 round 85 #4). */
export function receiptsCanHelp(people: readonly { premiums: Parameters<typeof asksToUpload>[0] }[]): boolean {
  return people.some(({ premiums: p }) => p.items.length > 0 || p.oneOff.length > 0 || asksToUpload(p));
}
