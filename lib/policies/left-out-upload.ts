/**
 * Payments: when a total leaves a premium out, can uploading a document get it counted? Yes when no premium is printed
 * on file, when how often or in what currency it is paid is not plain, when the document on file is not the current
 * one, or when the premium could not be read. No when the premium is left out on purpose so it is not counted twice,
 * when its document says the employer pays it (no household paper prints it), when two documents on file disagree (a third does not settle it), or when it is a short one-off period, which is not
 * a recurring cost. Pure: no imports, no amounts.
 */
export type LeftOutWhy = "not_current" | "maybe_counted" | "two_documents" | "unclear" | "unread" | "unread_old" | "employer_paid";
const UPLOAD_HELPS: ReadonlySet<LeftOutWhy> = new Set(["not_current", "unclear", "unread", "unread_old"]);
export function uploadCanHelp(missing: number, unclear: number, tableLeftOut: readonly { why: LeftOutWhy }[]): boolean {
  return missing > 0 || unclear > 0 || tableLeftOut.some((x) => UPLOAD_HELPS.has(x.why));
}
