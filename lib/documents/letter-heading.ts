/** A letter's or notice's own heading on its first page ("CONFIRMATION OF REINSTATEMENT" -> "Confirmation of reinstatement"):
 * the first line in capitals of two to eight words near the top, not the insurer's or a company's name. Null when none. */
export function letterHeading(page: string, d: { insurer: string | null; product: string | null }): string | null {
  const own = new Set(((d.insurer ?? "") + " " + (d.product ?? "")).toUpperCase().split(/[^A-Z]+/).filter((w) => w.length >= 3));
  for (const line of page.split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 20)) {
    const raw = line.replace(/^(?:RE|SUBJECT|SUBJ)\s*:\s*/, "");
    const words = raw.split(/\s+/);
    if (raw.length < 8 || raw.length > 60 || words.length < 2 || words.length > 8 || !/^[A-Z][A-Z '&-]+$/.test(raw)) continue;
    // Default-safe: only a line that names a kind of letter or notice. An addressee ("MR <NAME>"), an address, a
    // company or a greeting names none, so it is never taken for the heading (TE2 #917 D1).
    if (!LETTER_KIND.test(raw) || /^(?:MR|MRS|MS|MDM|MADAM|MISS|DR|ENCIK|PUAN|TUAN|DEAR)\b/.test(raw)) continue;
    if (words.filter((w) => own.has(w.replace(/[^A-Z]/g, ""))).length >= Math.ceil(words.length / 2)) continue;
    return raw.charAt(0) + raw.slice(1).toLowerCase();
  }
  return null;
}
const LETTER_KIND = /\b(?:NOTICE|NOTIFICATION|CONFIRMATION|REINSTATEMENT|LAPSE|STATEMENT|REMINDER|DECISION|LETTER|ADVICE|RENEWAL|ENDORSEMENT|CANCELLATION|TERMINATION|SURRENDER|MATURITY|CLAIM|PREMIUM|REVISION|ADJUSTMENT|APPROVAL|REJECTION|ACKNOWLEDGEMENT|RECEIPT|INVOICE|BILL|REFUND|ALTERATION|AMENDMENT|DISCHARGE|REPRICING|INCREASE)\b/;
