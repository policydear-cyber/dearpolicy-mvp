/** The words a document prints in its own page count, "Page 1 of 3", in the languages policies are printed in: Spanish and
 * Portuguese "Página 1 de 3", French "Page 1 sur 3", German "Seite 1 von 3", Italian "Pagina 1 di 3", Dutch "Pagina 1 van
 * 3", Malay and Indonesian "Halaman 1 dari 3", Turkish "Sayfa 1 / 3", Polish "Strona 1 z 3", Vietnamese "Trang 1/3" and Finnish "Sivu 1 / 3" (TE2 round 77 #3: a Mexican schedule's "Página 1 de 3" was never seen as a
 * partial copy; round 78 #4: a Turkish certificate's "Sayfa 1 / 3"). Regular-expression sources, for JavaScript (with \b and the i flag) and for Postgres (with \m and ~* or
 * the 'i' flag) alike. */
export const PAGE_WORD = "(?:page|p[áa]gina|seite|halaman|sayfa|strona|trang|sivu)";
export const OF_WORD = "(?:of|de|sur|von|di|dari|van|z)";
/** Between the two figures: one of those words, or a slash ("Page 1 / 3", "Sayfa 1/3"). Always after a page word, so a
 * bare "1/3" (a date, a share) is never a page count. */
export const OF_SEP = String.raw`(?:\s+${OF_WORD}\s+|\s*/\s*)`;
/** After the count's second figure: no date or figure goes on ("Page 1/3/2026", "Page 1 of 3.5"), so a date printed after
 * a page word is never a page count (Critic on #1190). For JavaScript and Postgres alike. */
export const PAGE_END = String.raw`(?![/.-]?\d)`;
