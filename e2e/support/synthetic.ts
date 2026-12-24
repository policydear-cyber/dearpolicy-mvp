import { PDFDocument, StandardFonts } from "pdf-lib";

/** One run id per test process: every synthetic name/file carries it, so
 * two runs never collide and cleanup can target exactly this run. */
export const RUN_ID = (process.env.E2E_RUN_ID ?? String(Date.now())).replace(/[^A-Za-z0-9]/g, "").slice(-12);
export const PREFIX = `SYNTHETIC-DPTEST-${RUN_ID}`;
export const name = (label: string) => `${PREFIX}-${label}`;

/** Marker the fake VirusTotal API treats as a malicious verdict. Plain text,
 * not malware: nothing real is ever uploaded anywhere. */
export const SYNTHETIC_MALWARE_MARKER = "SYNTHETIC-DPTEST-MALICIOUS-VERDICT-MARKER";
/** Marker the fake VirusTotal API never finishes analysing (poll budget). */
export const SYNTHETIC_PENDING_MARKER = "SYNTHETIC-DPTEST-SCAN-NEVER-COMPLETES-MARKER";
/** Marker the fake VirusTotal API answers with a provider error (HTTP 500). */
export const SYNTHETIC_PROVIDER_ERROR_MARKER = "SYNTHETIC-DPTEST-SCAN-PROVIDER-ERROR-MARKER";

/** The deterministic model stand-in's answer to the per-page benefit catalogue prompt, printed on the synthetic page
 * itself ("DPTEST-CATALOG:<base64 JSON>:DPTEST-END", lib/ai/deterministic-model.ts), in short lines a page can hold.
 * Each quote must be printed verbatim on the same page: the catalogue keeps only quotes it finds there. */
export function syntheticCatalogLines(benefits: { name: string; quote: string; formulaKind: "none" | "sum_insured" | "fixed"; formulaValue: number | null }[]): string[] {
  const json = JSON.stringify({ benefits: benefits.map((b) => ({ ...b, currency: null, factKey: null, offsetDays: null, maximumDays: null, conditions: [] })) });
  const encoded = Buffer.from(json, "utf8").toString("base64");
  return ["DPTEST-CATALOG:", ...(encoded.match(/.{1,72}/g) ?? []), ":DPTEST-END"];
}

/** A small synthetic "policy wording" PDF. The wording/terms-and-conditions
 * phrasing makes DearPolicy classify it deterministically (no model call);
 * every line is invented. */
/** The coverage-ledger answer a synthetic page carries for the ledger reading prompt ("DPTEST-LEDGER:<base64 JSON>:
 * DPTEST-END", lib/ai/deterministic-model.ts), in short lines a page can hold. */
export function syntheticLedgerLines(rows: Record<string, unknown>[]): string[] {
  const encoded = Buffer.from(JSON.stringify({ rows }), "utf8").toString("base64");
  return ["DPTEST-LEDGER:", ...(encoded.match(/.{1,72}/g) ?? []), ":DPTEST-END"];
}

export async function syntheticWordingPdf(label: string, extraLines: string[] = []): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const hospital = "We will reimburse eligible inpatient charges as charged, subject to the terms of this synthetic wording.";
  const critical = "We will pay 100% of the Sum Insured on diagnosis of a covered critical illness.";
  const pages = [
    [`${name(label)} Policy Wording`, "Terms and Conditions", "SYNTHETIC TEST DOCUMENT - NOT A REAL INSURANCE POLICY", "Insurer: Synthetic Test Insurer (fictitious)", ...extraLines],
    ["Section 1 - Hospitalisation Benefit", hospital, "Section 2 - Critical Illness Benefit", critical, `Reference: ${name(label)}`, ...syntheticCatalogLines([
      { name: "Hospitalisation Benefit", quote: hospital, formulaKind: "none", formulaValue: null },
      { name: "Critical Illness Benefit", quote: critical, formulaKind: "sum_insured", formulaValue: 1 },
    ]),
    // No payout rule beyond the two benefits the catalogue already holds (the ledger is seeded from those).
    ...syntheticLedgerLines([])],
  ];
  for (const lines of pages) {
    const page = doc.addPage([595, 842]);
    lines.forEach((line, i) => page.drawText(line, { x: 48, y: 780 - i * 22, size: 11, font }));
  }
  const bytes = Buffer.from(await doc.save());
  // pdf-lib compresses page content, so a scan marker drawn on the page is
  // not visible in the raw bytes a scanner receives. Scanner markers are
  // therefore also appended as a trailing PDF comment (valid PDF).
  const markers = extraLines.filter((l) => l === SYNTHETIC_MALWARE_MARKER || l === SYNTHETIC_PENDING_MARKER || l === SYNTHETIC_PROVIDER_ERROR_MARKER);
  return markers.length ? Buffer.concat([bytes, Buffer.from(markers.map((m) => `\n%${m}\n`).join(""), "latin1")]) : bytes;
}
