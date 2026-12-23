/**
 * TE2 round 76 LOW: Portuguese and Spanish period labels and joins ("Início de vigência", "Fim de vigência", "Término",
 * "01/03/2026 a 28/02/2027", "até", "hasta") were read as unlabelled dates, so a schedule's start and end could not be told
 * apart. They are read as the start and the expiry; "Vencimento" (also a bill's due date) is never an expiry.
 */
import assert from "node:assert/strict";
import { printedDateKinds } from "@/lib/documents/fact-check";

const page = (text: string) => [{ pageNumber: 1, text }] as unknown as Parameters<typeof printedDateKinds>[0];
const has = (text: string, iso: string, kind: string) => assert.ok(printedDateKinds(page(text), iso).includes(kind as never), `${text} → ${iso} ${kind}: ${printedDateKinds(page(text), iso)}`);
has("Vigência: 01/03/2026 a 28/02/2027", "2026-03-01", "start");
has("Vigência: 01/03/2026 a 28/02/2027", "2027-02-28", "expiry");
has("Vigencia: 01/03/2026 hasta 28/02/2027", "2027-02-28", "expiry");
has("Período de cobertura 01/03/2026 até 28/02/2027", "2027-02-28", "expiry");
has("Versicherungsdauer 01.03.2026 bis 28.02.2027", "2027-02-28", "expiry");
has("Início de vigência: 01/03/2026", "2026-03-01", "start");
has("Fim de vigência: 28/02/2027", "2027-02-28", "expiry");
has("Término: 28/02/2027", "2027-02-28", "expiry");
has("Fin de vigencia: 28/02/2027", "2027-02-28", "expiry");
has("Fecha de inicio: 01/03/2026", "2026-03-01", "start");
has("Versicherungsende: 28.02.2027", "2027-02-28", "expiry");
has("Válido até 28/02/2027", "2027-02-28", "end");
// A bill's due date is never the cover's expiry.
has("Vencimento: 10/03/2026", "2026-03-10", "due");
assert.ok(!printedDateKinds(page("Vencimento: 10/03/2026"), "2026-03-10").includes("expiry"));
// Unchanged: English labels and joins.
has("Period of insurance: 01/03/2026 to 28/02/2027", "2027-02-28", "expiry");
has("Expiry date: 28/02/2027", "2027-02-28", "expiry");
console.log("date-labels-other-languages-test: pass");
