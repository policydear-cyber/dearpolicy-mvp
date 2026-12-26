/**
 * A document's report card: which kinds of problem its reading had, as fixed codes (problems.ts), and what kind of file it
 * was. Built from what lib/rag/ingest.ts already knows when a reading ends. It never holds anything the document prints.
 * Pure.
 */
import type { SupportedUploadFormat } from "@/lib/documents/formats";
import { detailProblems, failureProblems, unique, type ReadingProblem } from "./problems";

export type FileKind = "pdf" | "scan" | "photo" | "word" | "unknown";
export type ReportCard = { outcome: "read" | "read_in_part" | "not_read"; fileKind: FileKind; pageCount: number; scannedPages: number; problems: ReadingProblem[] };

type PageFacts = { extractionMethod?: string; unchecked?: boolean; partChecked?: boolean; unreadable?: boolean; notRead?: boolean };

const isScanned = (p: PageFacts) => p.extractionMethod === "ocr";
export function fileKind(format: SupportedUploadFormat | null, scannedPages: number): FileKind {
  if (!format) return "unknown";
  if (format === "docx") return "word";
  if (format !== "pdf") return "photo";
  return scannedPages > 0 ? "scan" : "pdf";
}

export function readCard(facts: {
  format: SupportedUploadFormat; pages: readonly PageFacts[];
  /** What the fact check threw out (lib/documents/fact-check.ts). */
  dropped: readonly string[];
  documentRole: string | null | undefined;
  /** The document was finished without its cover reading. */
  readInPart: boolean;
  /** Its list of people or cover was too long to read in one go (LONG_LIST_NOTE). */
  listShortened?: boolean;
  /** Cover amounts printed but not confirmed on their page. */
  amountsNotConfirmed: number;
  /** People named as insured who match no one in the family, and a reading that named someone the document doesn't print. */
  peopleNotMatched: number; namedNobodyPrinted: boolean;
}): ReportCard {
  const { pages } = facts;
  const scannedPages = pages.filter(isScanned).length;
  const missingPages = pages.some((p) => p.unreadable || p.notRead);
  const inPart = facts.readInPart || missingPages;
  const problems: ReadingProblem[] = [
    ...(inPart ? ["read_in_part" as const] : []),
    ...(facts.listShortened ? ["list_shortened" as const] : []),
    ...(pages.some((p) => p.unchecked || p.partChecked) ? ["pages_not_checked" as const] : []),
    ...(facts.documentRole ? [] : ["type_unknown" as const]),
    ...detailProblems(facts.dropped),
    ...(facts.namedNobodyPrinted ? ["person" as const] : []),
    ...(facts.peopleNotMatched > 0 ? ["person_not_matched" as const] : []),
    ...(facts.amountsNotConfirmed > 0 ? ["amount_not_confirmed" as const] : []),
  ];
  return { outcome: inPart ? "read_in_part" : "read", fileKind: fileKind(facts.format, scannedPages), pageCount: pages.length, scannedPages, problems: unique(problems) };
}

/** `message`: the fixed reason the document's card shows. */
export function failedCard(format: SupportedUploadFormat | null, message: string): ReportCard {
  return { outcome: "not_read", fileKind: fileKind(format, 0), pageCount: 0, scannedPages: 0, problems: failureProblems(message) };
}
