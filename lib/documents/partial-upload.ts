/** A document whose first page prints "Page 2 of 4" is part of a document: its first pages are missing, so it shows no
 * policy number and no one's cover, and nothing told the household why (TE2 round 54 #1: Aiko's shield limit showed
 * nowhere). The card says once which part it is and to upload the whole document. Only for a document that is nobody's
 * own cover: a complete schedule that starts on its own page 1 never says this. Pure. */
export type PartialPage = { page: number; of: number };

/** Postgres pattern for the first "Page N of M" / "Page N/M" a page prints (used with regexp_match(..., 'i')). */
export const PAGE_MARK_SQL = "\\mpage\\s+(\\d{1,3})\\s*(?:of|/)\\s*(\\d{1,3})\\M";

export function partialPage(mark: readonly (string | null)[] | null | undefined, personalCoverConfirmed: boolean): PartialPage | null {
  if (personalCoverConfirmed || !mark || mark.length < 2) return null;
  const page = Number(mark[0]), of = Number(mark[1]);
  if (!Number.isInteger(page) || !Number.isInteger(of) || page < 2 || of < page || of > 999) return null;
  return { page, of };
}

export function partialPageLine(p: PartialPage, canManage: boolean): string {
  const which = `This is page ${p.page} of ${p.of} of a document.`;
  return canManage ? `${which} Upload the whole document so its cover can be shown.` : `${which} The household owner can upload the whole document so its cover can be shown.`;
}
