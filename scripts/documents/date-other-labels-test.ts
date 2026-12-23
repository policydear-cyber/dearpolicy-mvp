/**
 * Follow-ups on #1188 (Critic and TE2). A date's own label wins over a period join and over a bare end word. A birth date,
 * an issue date, a waiting period's end, a paid-to date or a customer-since date, in Portuguese, Spanish, German, French,
 * Turkish, Polish, Vietnamese, Greek or Russian, is never the policy's start or end. A real period still reads as one.
 */
import assert from "node:assert/strict";
import { dateFitsRole, printedDateKinds } from "@/lib/documents/fact-check";

const kinds = (text: string, iso: string) => printedDateKinds([{ pageNumber: 1, text }], iso);
const fits = (text: string, iso: string, role: "start" | "end") => dateFitsRole([{ pageNumber: 1, text }], iso, role);
const cases: [string, string, string][] = [
  ["Data de emissão 10/02/2026 a 01/03/2026", "2026-02-10", "issue"],
  ["Nascimento 03/04/1980 al 01/03/2026", "1980-04-03", "other"],
  ["Data de nascimento: 03/04/1980", "1980-04-03", "other"],
  ["Fecha de nacimiento: 03/04/1980", "1980-04-03", "other"],
  ["Geburtsdatum: 03.04.1980", "1980-04-03", "other"],
  ["Date de naissance : 03/04/1980", "1980-04-03", "other"],
  ["Doğum tarihi: 03.04.1980", "1980-04-03", "other"],
  ["Data urodzenia: 03.04.1980", "1980-04-03", "other"],
  ["Дата рождения: 03.04.1980", "1980-04-03", "other"],
  ["Pago hasta 10/03/2026", "2026-03-10", "other"],
  ["Pago até 10/03/2026", "2026-03-10", "other"],
  ["Cliente desde 01/01/2010", "2010-01-01", "other"],
  ["Término de carência: 01/06/2026", "2026-06-01", "other"],
  ["Fecha de emisión: 10/02/2026", "2026-02-10", "issue"],
  // Still a period, start and end.
  ["Vigência: 01/03/2026 a 28/02/2027", "2026-03-01", "start"],
  ["Vigência: 01/03/2026 a 28/02/2027", "2027-02-28", "expiry"],
  ["Desde 01/03/2026 hasta 28/02/2027", "2027-02-28", "expiry"],
  ["Término: 28/02/2027", "2027-02-28", "expiry"],
  ["Término de vigência 28/02/2027", "2027-02-28", "expiry"],
  // A product named for a birth is not a birth date; a period word keeps an issue-and-period pair a period (TE2 and Critic on #1194).
  ["Seguro Nascimento Feliz - Vigência: 01/03/2026 a 28/02/2027", "2026-03-01", "start"],
  ["Data de emissão e vigência: 01/03/2026 a 28/02/2027", "2026-03-01", "start"],
  ["Data de emissão e vigência: 01/03/2026 a 28/02/2027", "2027-02-28", "expiry"],
];
for (const [text, iso, kind] of cases) assert.deepEqual(kinds(text, iso), [kind], `${text} ${iso}`);
// A Vietnamese period on the line after a birth date: "đến" joins it, and the birth date's label is never borrowed.
const vn = "Ngày sinh: 12/05/1980\nThời hạn: 01/03/2026 đến 28/02/2027";
assert.deepEqual(kinds(vn, "2027-02-28"), ["expiry"]);
assert.deepEqual(kinds(vn, "2026-03-01"), ["start"]);
assert.deepEqual(kinds(vn, "1980-05-12"), ["other"]);
// A birth date or a paid-to date is never the start or the end it would be read as.
assert.equal(fits("Nascimento 03/04/1980 al 01/03/2026", "1980-04-03", "start"), false);
assert.equal(fits("Data de nascimento: 03/04/1980", "1980-04-03", "end"), false);
assert.equal(fits("Pago hasta 10/03/2026", "2026-03-10", "end"), false);
assert.equal(fits("Vigência: 01/03/2026 a 28/02/2027", "2027-02-28", "end"), true);
console.log(`date-other-labels-test: ${cases.length + 7} passed`);
