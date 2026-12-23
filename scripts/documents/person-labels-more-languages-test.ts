/**
 * TE2 round 78 #1: a Turkish schedule labels its number and people "Poliçe No:", "Sertifika No:", "Sigortalı:" and
 * "Sigorta Ettiren:". No rule knew them, so every read document lost its kind: no cover rows, no premiums, no Home cards,
 * and "no policies" on Life stages. Polish, Vietnamese, Greek and Russian schedules were nulled the same way. Their labels,
 * with a number printed and a person named after a colon or with a capital, keep the document personal. Running text and a
 * label with no number stay as they were.
 */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";

const personal: string[] = [
  "Tamamlayıcı Sağlık Sigortası Poliçesi\nPoliçe No: TSS-2026-88412\nSigortalı: Ayşe Yılmaz\nSigorta Ettiren: Mehmet Yılmaz\nYıllık prim: 18.450,00 TL",
  "POLİÇE NO: 55120\nSİGORTALI: AYŞE YILMAZ",
  "Poliçe numarası: 7731\nPoliçe sahibi: Mehmet Yılmaz",
  "Polisa nr PZU-2026-0091\nUbezpieczony: Jan Kowalski\nUbezpieczający: Anna Kowalska",
  "Numer polisy: 88123\nUbezpieczona: Anna Kowalska",
  "Số hợp đồng: 0099123\nNgười được bảo hiểm: Nguyễn Văn Đức\nBên mua bảo hiểm: Trần Thị Hồng",
  "Αριθμός συμβολαίου: 4471-22\nΑσφαλισμένος: Γιώργος Παπαδόπουλος",
  "Номер полиса: 001-77231\nЗастрахованное лицо: Иван Петров\nСтрахователь: Иван Петров",
  // A qualifier before the colon, like English "Insured child:" (TE2 on #1191).
  "Sertifika No: 0042\nSigortalı öğrenci: Elif Yılmaz",
  "Polisa nr 0091\nUbezpieczone dziecko: Zofia Kowalska",
  "Ασφαλιστήριο αρ. 77-1209\nΑσφαλισμένη: Μαρία Παπαδοπούλου",
  "Αριθμός ασφαλιστηρίου: 4471\nΑσφαλισμένος: Νίκος Γεωργίου",
];
for (const text of personal) assert.equal(plausibleRole("personal_schedule", text), "personal_schedule", text);
for (const heading of ["Sigorta Sertifikası", "Okul Ferdi Kaza Sigortası - Sertifika", "Certyfikat ubezpieczenia", "Giấy chứng nhận bảo hiểm", "Πιστοποιητικό ασφάλισης", "Страховой сертификат"])
  assert.equal(plausibleRole("certificate", `${heading}\nSertifika No: 0042\nSigortalı: Elif Demir`), "certificate", heading);
// Running text that explains the words, a lower-case wrapped line and a label with no number stay as they were.
for (const text of [
  "Genel Şartlar\nSigortalı, hasarı derhal bildirmekle yükümlüdür.",
  "Poliçe No: 55120\nsigortalı olan kişi hasarı bildirir",
  "Sigortalı: Ayşe Yılmaz\nTeminat: Hayat",
  "Ogólne warunki ubezpieczenia\nubezpieczony ma obowiązek zgłosić szkodę",
  "Полис действует 2 года\nЗастрахованное лицо: Иван Петров",
  "Poliçe No: 55120\nsigortalı olan kişi: bildirir",
  "Apólice nº 123456\nSegurado deverá comunicar: o sinistro em 30 dias",
  "Polisa nr 0091\nUbezpieczony musi zgłosić: szkodę",
]) assert.equal(plausibleRole("personal_schedule", text), null, text);
console.log(`person-labels-more-languages-test: ${personal.length + 14} passed`);
