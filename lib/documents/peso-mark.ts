/** The everyday Philippine peso mark, a capital "P" right before a figure ("P150,000", "P 1,500.00"; TE2 on PR 1101:
 * an HMO certificate's cover was never confirmed). Case-sensitive, never inside a word or a number, and only before a
 * figure grouped in thousands or printed with centavos, so "P1", "P.12" or "Plan 2" (a page, a part, a plan) is never one, nor a P labelled by the word before it ("Page P1,000",
 * "Part P 1,500.00"; Critic on PR 1104). */
export const PESO_P = String.raw`(?<![A-Za-z0-9.,])(?<!\b(?:[Pp]age|[Pp]art|[Ss]ection|[Pp]lan|[Ll]evel|[Oo]ption|[Cc]lause|[Ii]tem|[Tt]able|[Cc]lass|PAGE|PART|SECTION|PLAN|LEVEL|OPTION|CLAUSE|ITEM|TABLE|CLASS)[ \u00a0]+)P(?=[ \u00a0]?(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{2})(?![\d,]))[ \u00a0]?`;
/** The figure after a peso mark, read in its own group: "P150,000" -> "150,000". */
export const PESO_FIGURE = new RegExp(PESO_P + String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{2})(?![\d,])`, "g");
