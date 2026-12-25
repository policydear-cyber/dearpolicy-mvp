/** A document whose first page prints "Page 2 of 4" is part of a document: its first pages are missing, so it shows no
 * policy number and no one's cover, and nothing told the household why (TE2 round 54 #1: Aiko's shield limit showed
 * nowhere). The card says once which part it is and to upload the whole document. Only for a document that is nobody's
 * own cover: a complete schedule that starts on its own page 1 never says this. Pure. */
import { OF_WORD, PAGE_WORD } from "@/lib/documents/page-of";

export type PartialPage = { page: number; of: number };

/** Postgres pattern for the first page footer or header "Page N of M" / "Page N/M" a page prints (used with
 * regexp_match(..., 'i')): it ends its line ("Marlowe Shield Plus | Page 2 of 4"), and the line is no contents entry or
 * cross-reference ("Definitions ........ Page 5 of 40", "see page 3 of 12", "véase página 3 de 12"; Critic on PR 1065). Page and
 * "of" in the languages of lib/documents/page-of.ts ("Página 2 de 4", "Seite 2 von 4"; TE2 round 77 #3). */
export const PAGE_MARK_SQL = "(?:^|\\n)(?![^\\n]*(?:\\.\\.|\\m(?:see|read|refer|contents|continued|ver|v[ée]ase|consulte|voir|siehe|vedi|lihat|zie|bkz|bak[ıi]n[ıi]z|patrz|zob)\\M))[^\\n]*?\\m" + PAGE_WORD + "[ \\t]+(\\d{1,3})[ \\t]*(?:" + OF_WORD + "|/)[ \\t]*(\\d{1,3})[ \\t\\r]*(?:\\n|$)";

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

/** The other end: the last stored page prints "Page 1 of 2", so the pages after it were never uploaded (TE2 round 63 #3:
 * an accident schedule's page 1 showed as the whole plan, while its schedule of losses on page 2 was missing). Shown for
 * any document, a person's own included, since the missing pages may list more of their cover. Pure. */
/** alone: the one stored page is not page 1 ("Page 2 of 3" uploaded alone), so pages before it are missing too. */
export type MissingPages = { last: number; of: number; alone?: true } | { continued: true };
/** Postgres pattern (with '~*') for a page that says it goes on ("Continued on page 2", "continued overleaf", "continued on
 * the next page"): on the LAST stored page, the next one was never uploaded. */
export const CONTINUED_SQL = "\\mcontinued[ \\t]+(?:on[ \\t]+(?:the[ \\t]+)?(?:next[ \\t]+page|page[ \\t]+\\d{1,3}|reverse(?:[ \\t]+side)?|back)|overleaf)\\M";
/** The mark missingLaterPages reads. A last stored page that prints none ("Page 1 of 4" on page 1, nothing on page 2, and no
 * more) is counted on from the page its first one prints: Home and Premiums already say pages are missing from the same
 * pages, and the card said only "Ready" (TE2 round 154 #1). A second file of the rest ("Page 3 of 4", then a page with no
 * count) then ends on page 4, so the two files are the whole document. The file's own page count is used too, so a page
 * that is there but gave no text is never called missing; a file longer than the count (a pack) says nothing. */
export function lastPageMark(first: readonly (string | null)[] | null | undefined, last: readonly (string | null)[] | null | undefined, storedPages: number | null | undefined, filePages: number | null | undefined): readonly (string | null)[] | null {
  if (last) return last;
  if (first?.length !== 2 || !storedPages) return null;
  const start = Number(first[0]), end = start + Math.max(storedPages, filePages ?? 0) - 1;
  return start >= 1 && end <= Number(first[1]) ? [String(end), first[1]] : null;
}
export function missingLaterPages(mark: readonly (string | null)[] | null | undefined, storedPages: number | null | undefined, continued = false): MissingPages | null {
  if (!mark || mark.length < 2) return continued ? { continued: true } : null;
  const last = Number(mark[0]), of = Number(mark[1]);
  if (!Number.isInteger(last) || !Number.isInteger(of) || last < 1 || of < last || of > 999) return null;
  // The last page alone ("Page 3 of 3", one stored page): nothing later is missing, but the pages before it are (TE2 round 102 #2).
  if (of === last) return storedPages === 1 && last > 1 ? { last, of, alone: true } : null;
  // The printed page number must be the last stored page's own, so a re-paginated pack ("Page 1 of 2" on the 5th of 5 pages
  // of a bundle) never claims pages are missing. Two exceptions say the same page is not the end: a single stored page (a
  // lone "Page 2 of 3" is no pack), and a last page that prints "Continued on page 3" (TE2 round 100 #2: a person's own
  // schedule, page 2 of 3 only, said nothing).
  if (storedPages != null && storedPages !== last && storedPages !== 1 && !continued) return null;
  // A lone page that is not page 1 is no copy that "stops at page 2": page 1 is missing too (TE2 on PR 1258).
  return storedPages === 1 && last > 1 ? { last, of, alone: true } : { last, of };
}

/** What a paper's missing later pages may list (TE2 round 68 #5: page 1 of 3 of an annual statement was told only "later
 * pages may list more cover"): a receipt's list payments; a statement's may list cover (sum assured, riders) or payments
 * (Critic on PR 1141). */
const laterPagesList = (role: string | null | undefined) =>
  role === "premium_receipt" ? "" : role === "annual_statement" || role === "renewal_statement" ? "; later pages may list more cover or payments" : "; later pages may list more cover";

export function missingLaterPagesLine(p: MissingPages, canManage: boolean, role?: string | null): string {
  const more = laterPagesList(role);
  const which = "continued" in p ? `This copy stops before the document ends${more}.`
    : p.alone ? `This is only page ${p.last} of ${p.of}${more.replace("later pages", "the other pages")}.`
    : `This copy stops at page ${p.last} of ${p.of}${more}.`;
  return canManage ? `${which} Upload the whole document.` : `${which} The household owner can upload the whole document.`;
}

/** One upload's place in its document, for pagesOnFileElsewhere: its policy number and insurer as printed, and the
 * first and last "Page N of M" its stored pages print (null when none). */
export type UploadPages = { id: string; policy_number: string | null; insurer: string | null; first: PartialPage | null; last: { last: number; of: number } | null;
  /** Whose upload it is and its document role, which parts of one document share (null only with null), and its printed
   * start: a later part rarely repeats the period, so a part with none joins the one start its group prints. */
  member?: string | null; role?: string | null; start?: string | null };

/** The uploads whose missing pages are on file as another upload of the same document (TE2 round 117 #1: a schedule
 * uploaded as two files, "Page 1 of 2" and "Page 2 of 2", each told to upload the whole document). Only the same printed
 * policy number (5 or more letters and digits) and insurer, the same page count, and only when the uploads together hold
 * every page from 1 to that count; anything less keeps the note. Pure. */
export function pagesOnFileElsewhere(uploads: readonly UploadPages[]): Set<string> {
  const key = (u: UploadPages) => {
    const number = (u.policy_number ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase(), insurer = (u.insurer ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
    // Last year's schedule and this year's renewal share number, insurer and layout, and two people's certificates share a
    // group number: whose upload and its role keep those apart, and a group printing two different starts is two
    // documents (Critic on #1295). A part with no printed start (page 2 rarely repeats the period, TE2 on #1295) joins
    // the group's one start. Where no start is printed at all, member, role and the no-overlap check are the floor.
    return number.length >= 5 && insurer ? [number, insurer, u.member ?? "", u.role ?? ""].join("|") : null;
  };
  const span = (u: UploadPages): { from: number; to: number; of: number } | null => {
    const of = u.first?.of ?? u.last?.of;
    if (!of || (u.first && u.last && u.first.of !== u.last.of)) return null;
    const from = u.first?.page ?? 1, to = u.last?.last ?? of;
    return from <= to ? { from, to, of } : null;
  };
  const groups = new Map<string, { id: string; from: number; to: number; start: string | null }[]>();
  for (const u of uploads) {
    const k = key(u), s = span(u);
    if (!k || !s) continue;
    const g = k + "|" + s.of;
    groups.set(g, [...(groups.get(g) ?? []), { id: u.id, from: s.from, to: s.to, start: u.start ?? null }]);
  }
  const whole = new Set<string>();
  for (const [g, parts] of groups) {
    if (parts.length < 2 || new Set(parts.flatMap((p) => (p.start ? [p.start] : []))).size > 1) continue;
    const of = Number(g.split("|").pop());
    const pages = parts.flatMap((p) => Array.from({ length: p.to - p.from + 1 }, (_, i) => p.from + i)), held = new Set(pages);
    // A true split holds each page once: two uploads holding the same page are two copies, never parts of one.
    if (held.size !== pages.length) continue;
    if (Array.from({ length: of }, (_, i) => i + 1).every((n) => held.has(n))) for (const p of parts) whole.add(p.id);
  }
  return whole;
}
