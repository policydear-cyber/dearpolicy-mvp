/**
 * TE2 round 76 #1: a schedule or certificate that names its people with another language's labels ("Titular Rafael
 * Oliveira: R$ 500.000,00 hospital", "Segurado: …", "Asegurado: …") and numbers itself the same way ("Apólice nº …") keeps
 * its personal role. Before this, a Brazilian health certificate was nobody's cover: no Home tile, no end date, and its
 * premium silently left out. A wording that explains those words in running text never becomes a person's document.
 */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";

const brazil = "Certificado de Seguro Saúde\nFamília Ouro\nApólice nº FO-2026-4471\nTitular Rafael Oliveira: R$ 500.000,00 hospital\nDependente Juliana Souza: R$ 500.000,00 hospital\nMensalidade: R$ 1.845,90";
const personal: string[] = [
  brazil,
  "Apólice nº 88-2231\nSegurado: Juliana Souza\nCobertura: Vida",
  "Número da apólice: 4471\nBeneficiário titular Rafael Oliveira",
  "Póliza núm. 7731\nAsegurado: Ana Ruiz\nTomador del seguro: Ana Ruiz",
  "Polizza n. 123456\nAssicurato: Marco Bianchi",
  "Versicherungsnummer: 55-1209\nVersicherte Person: Jonas Weber",
  "Police n° 55120\nAssuré : Marie Dubois",
  "Nomor Polis: 0099123\nTertanggung: Budi Santoso",
];
for (const text of personal) assert.equal(plausibleRole("personal_schedule", text), "personal_schedule", text);
assert.equal(plausibleRole("certificate", "CERTIFICADO DE SEGURO\n" + brazil), "certificate");
// Running text that explains the words is not a person's particulars: a wording stays a wording.
const wording = "Policy Wording — Condições Gerais\nApólice nº 0001\nO segurado deverá comunicar o sinistro. O titular e seus dependentes têm direito à cobertura.";
// (A wording that names its people as a label would print one person's particulars, so it is still read as theirs.)
assert.equal(plausibleRole("policy_wording", wording), "policy_wording");
assert.equal(plausibleRole("personal_schedule", "Condições Gerais\nO segurado deverá comunicar o sinistro ao titular da apólice."), null);
// A wrapped wording line that starts with the word, lower case after it, is not a label (Critic on #1181).
for (const line of ["segurado deverá comunicar o sinistro", "titular do cartão", "Verzekerde heeft recht op", "tertanggung wajib melapor"])
  assert.equal(plausibleRole("personal_schedule", "Apólice nº 123456\n" + line), null, line);
// A label with no number printed anywhere is not enough.
assert.equal(plausibleRole("personal_schedule", "Segurado: Juliana Souza\nCobertura: Vida"), null);
console.log(`person-labels-other-languages-test: ${personal.length + 8} passed`);
