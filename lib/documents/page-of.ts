/** The words a document prints in its own page count, "Page 1 of 3", in the languages policies are printed in: Spanish and
 * Portuguese "Página 1 de 3", French "Page 1 sur 3", German "Seite 1 von 3", Italian "Pagina 1 di 3", Dutch "Pagina 1 van
 * 3", Malay and Indonesian "Halaman 1 dari 3" (TE2 round 77 #3: a Mexican schedule's "Página 1 de 3" was never seen as a
 * partial copy). Regular-expression sources, for JavaScript (with \b and the i flag) and for Postgres (with \m and ~* or
 * the 'i' flag) alike. */
export const PAGE_WORD = "(?:page|p[áa]gina|seite|halaman)";
export const OF_WORD = "(?:of|de|sur|von|di|dari|van)";
